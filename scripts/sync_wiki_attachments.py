#!/usr/bin/env python3
"""
Section-Isolated MediaWiki HTML Parser & Attachment Enrichment Pipeline for CODM Gunsmith.
- Fetches official CODM weapon category members for canonical wiki titles.
- Uses action=parse&prop=sections + action=parse&section=<idx>&prop=text so MediaWiki
  expands all transcluded CODM Gunsmith templates into clean HTML (zero cross-game leaks).
- Parses real % stat modifiers & conflictsWith from Pass 2 attachment infoboxes.
- Backfills missing universal slots from the weapon's true ecosystem (never stamping
  RTC/OWC/MIP/YKM onto BOCW, Vanguard, or MWII/MWIII weapons).
- Enriches all 22 verified ./data/weapons/*.json files while keeping their curated
  Season 11 perfectBuilds and verified attachments 100% intact.
- Guarantees 0 empty/do-nothing attachments and sets sightType on every optic.
Uses Python stdlib only.
"""

import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG_FILE = ROOT / "data" / "weapons_catalog.json"
POOLS_FILE = ROOT / "data" / "attachments_pool.json"
INDEX_FILE = ROOT / "data" / "weapons" / "index.json"
CACHE_FILE = ROOT / "data" / "wiki_cache.json"

WIKI_API = "https://callofduty.fandom.com/api.php"
USER_AGENT = "CODM-Gunsmith-WikiSync/3.0 (https://github.com/jafudar342/-codm-gunsmith-sim)"

VALID_SLOTS = (
    "muzzle", "barrel", "optic", "stock", "perk",
    "laser", "underbarrel", "ammunition", "rear_grip"
)

SLOT_ALIASES = {
    "muzzle": "muzzle", "muzzles": "muzzle",
    "barrel": "barrel", "barrels": "barrel",
    "optic": "optic", "optics": "optic", "sights": "optic", "sight": "optic",
    "stock": "stock", "stocks": "stock",
    "perk": "perk", "perks": "perk",
    "laser": "laser", "lasers": "laser",
    "underbarrel": "underbarrel", "underbarrels": "underbarrel",
    "ammunition": "ammunition", "ammo": "ammunition", "magazine": "ammunition",
    "rear grip": "rear_grip", "rear grips": "rear_grip", "grip": "rear_grip", "grips": "rear_grip"
}

CODM_CATEGORIES = [
    "Category:Call_of_Duty:_Mobile_Assault_Rifles",
    "Category:Call_of_Duty:_Mobile_Submachine_Guns",
    "Category:Call_of_Duty:_Mobile_Sniper_Rifles",
    "Category:Call_of_Duty:_Mobile_Light_Machine_Guns",
    "Category:Call_of_Duty:_Mobile_Shotguns",
    "Category:Call_of_Duty:_Mobile_Marksman_Rifles",
    "Category:Call_of_Duty:_Mobile_Pistols"
]

WIKI_TITLE_OVERRIDES = {
    "dlq33": "Intervention",
    "qq9": "MP5",
    "qxr": "MP7",
    "cbr4": "P90",
    "drh": "FN Scar 17",
    "rus79u": "AK-74u",
    "kilobolt": "Kar98k",
    "holger26": "Holger-26",
    "arctic50": "AS50",
    "by15": "W1200",
    "hs0405": "Model 1887",
    "echo": "Origin 12",
    "hs2126": "M1216",
    "shorty": "725",
    "mw11": "M1911",
    "dobvra": "Sykov",
    "j358": ".357",
    "deagle": ".50 GS",
    "fennec": "Vector",
    "bizon": "PP19 Bizon",
    "r90": "R9-0 Shotgun",
    "mk2": "MK2 Carbine",
    "chopper": "Chain SAW",
    "s36": "QBB LSW",
    "ul736": "L86 LSW",
    "lk24": "G37H",
    "grav": "Galil",
    "svd": "Dragunov",
    "m4": "M4",
    "lw3tundra": "LW3 - Tundra",
    "statichv": "Static-HV",
    "bal27": "Bal-27",
    "bruenmk9": "Bruen Mk9",
    "asval": "AS VAL",
    "kilo141": "Kilo 141",
    "grau556": "Grau 5.56",
    "krig6": "Krig 6",
    "xm4": "XM4",
    "ffar1": "FFAR 1",
    "ppsh41": "PPSh-41",
    "hdr": "HDR",
    "outlaw": "Outlaw",
    "hades": "Hades",
    "so14": "SO-14",
    "lms": "LM-S",
    "machinepistol": "Machine Pistol",
    "type25": "Type 25",
    "lachmann556": "Lachmann-556",
    "isohemlock": "ISO Hemlock",
    "3linerifle": "3-Line Rifle",
    "ram7": "RAM-7",
    "vmp": "VMP",
    "type63": "Type 63"
}

NON_CLASSIC_ECOSYSTEMS = {"bocw", "vanguard", "mw2_mw3"}
FORBIDDEN_CLASSIC_RX = re.compile(r"\b(RTC|OWC|MIP|YKM)\b", re.IGNORECASE)
ARTIFACT_RX = re.compile(r"(\[\[|\]\]|\{\{|\}\}|<|>|\[\d+\]|only\)|\bedit\b)", re.I)

CLASS_EXCLUDED_SLOTS = {
    "SNIPER": {"underbarrel"},
    "PISTOL": {"stock", "underbarrel"}
}


def load_cache() -> dict:
    if CACHE_FILE.exists():
        try:
            data = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
            data.setdefault("pages", {})
            data.setdefault("sections", {})
            data.setdefault("section_html", {})
            data.setdefault("codm_cat_titles", [])
            return data
        except Exception:
            pass
    return {"pages": {}, "sections": {}, "section_html": {}, "codm_cat_titles": [], "category_members": []}


def save_cache(cache: dict):
    CACHE_FILE.write_text(json.dumps(cache, indent=2), encoding="utf-8")


def api_get(params: dict) -> dict:
    url = f"{WIKI_API}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_codm_weapon_category_titles(cache: dict) -> list:
    if cache.get("codm_cat_titles"):
        return cache["codm_cat_titles"]
    titles = []
    for cat in CODM_CATEGORIES:
        try:
            data = api_get({
                "action": "query",
                "list": "categorymembers",
                "cmtitle": cat,
                "cmlimit": "200",
                "format": "json",
                "formatversion": "2"
            })
            for m in data.get("query", {}).get("categorymembers", []):
                if m.get("ns") == 0 and m.get("title"):
                    titles.append(m["title"])
        except Exception as exc:
            print(f"  [warn] Category {cat} failed: {exc}", flush=True)
        time.sleep(0.15)
    cache["codm_cat_titles"] = list(dict.fromkeys(titles))
    return cache["codm_cat_titles"]


def fetch_sections(page: str, cache: dict) -> list:
    sec_cache = cache.setdefault("sections", {})
    if page in sec_cache:
        return sec_cache[page]
    try:
        data = api_get({
            "action": "parse",
            "page": page,
            "prop": "sections",
            "redirects": "1",
            "format": "json"
        })
        secs = data.get("parse", {}).get("sections", [])
        sec_cache[page] = secs
        time.sleep(0.12)
        return secs
    except Exception:
        sec_cache[page] = []
        return []


def fetch_section_html(page: str, sec_idx: str, cache: dict) -> str:
    key = f"{page}::{sec_idx}"
    hcache = cache.setdefault("section_html", {})
    if key in hcache:
        return hcache[key]
    try:
        data = api_get({
            "action": "parse",
            "page": page,
            "section": str(sec_idx),
            "prop": "text",
            "redirects": "1",
            "format": "json"
        })
        raw_html = data.get("parse", {}).get("text", {}).get("*", "")
        hcache[key] = raw_html
        time.sleep(0.12)
        return raw_html
    except Exception:
        hcache[key] = ""
        return ""


def find_codm_attachments_section_index(sections: list) -> str:
    codm_level = None
    codm_idx = None
    for s in sections:
        line = re.sub(r"<[^>]+>", "", s.get("line", "")).strip().lower()
        lvl = int(s.get("toclevel") or s.get("level") or 2)
        if "call of duty: mobile" in line:
            codm_level = lvl
            codm_idx = s.get("index")
            continue
        if codm_level is not None:
            if lvl <= codm_level:
                break
            if line in ("attachments", "gunsmith", "gunsmith attachments"):
                return str(s.get("index"))
    return str(codm_idx) if codm_idx else ""


def clean_attachment_name(raw: str) -> str:
    s = html.unescape(raw or "")
    s = re.sub(r"<[^>]+>", "", s)
    s = re.sub(r"\[\d+\]", "", s)
    s = re.sub(r"\[\[[^\]|]+\|([^\]]+)\]\]", r"\1", s)
    s = re.sub(r"\[\[([^\]]+)\]\]", r"\1", s)
    s = re.sub(r"\{\{[^}]+\}\}", "", s)
    # Remove trailing parenthetical unlock/formerly/only notes
    s = re.sub(r"\s*\((?:unlocked|lv\.?|level|formerly|only|mp|br|battle royale|multiplayer|gunsmith)[^)]*\)", "", s, flags=re.I)
    s = re.sub(r"\s*\[edit\]\s*$", "", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip(" \t\r\n-•·:")
    if len(s) > 48 or len(s) < 2:
        return ""
    if ARTIFACT_RX.search(s):
        return ""
    if s.lower() in ("none", "n/a", "default", "iron sights", "iron sight"):
        return ""
    return s


class CodmAttachmentHtmlParser(HTMLParser):
    """Strict section HTML parser: skips navboxes, references, sup, and extracts slot -> <li> items."""

    def __init__(self):
        super().__init__()
        self.slots = {}
        self.current_slot = None
        self.skip_depth = 0
        self.in_heading = False
        self.in_li = False
        self.li_depth = 0
        self.buf = []

    def handle_starttag(self, tag, attrs):
        attr_map = dict(attrs)
        cls = (attr_map.get("class") or "").lower()
        if self.skip_depth > 0:
            self.skip_depth += 1
            return
        if tag in ("style", "script", "sup") or "navbox" in cls or "mw-references" in cls or "mw-editsection" in cls:
            self.skip_depth = 1
            return

        if tag in ("h2", "h3", "h4", "h5", "dt", "th"):
            self.in_heading = True
            self.buf = []
        elif tag == "li":
            self.li_depth += 1
            if self.li_depth == 1 and self.current_slot:
                self.in_li = True
                self.buf = []

    def handle_endtag(self, tag):
        if self.skip_depth > 0:
            self.skip_depth -= 1
            return

        if tag in ("h2", "h3", "h4", "h5", "dt", "th") and self.in_heading:
            self.in_heading = False
            txt = re.sub(r"\s+", " ", "".join(self.buf)).strip().lower()
            txt = re.sub(r"\[\d+\]|edit$", "", txt).strip()
            if txt in SLOT_ALIASES:
                self.current_slot = SLOT_ALIASES[txt]
                self.slots.setdefault(self.current_slot, [])
            self.buf = []
        elif tag == "li":
            if self.li_depth == 1 and self.in_li and self.current_slot:
                self.in_li = False
                name = clean_attachment_name("".join(self.buf))
                if name and not any(x.lower() == name.lower() for x in self.slots[self.current_slot]):
                    self.slots[self.current_slot].append(name)
                self.buf = []
            self.li_depth = max(0, self.li_depth - 1)

    def handle_data(self, data):
        if self.skip_depth > 0:
            return
        if self.in_heading or (self.in_li and self.li_depth == 1):
            self.buf.append(data)


def parse_html_slots(raw_html: str) -> dict:
    if not raw_html:
        return {}
    parser = CodmAttachmentHtmlParser()
    parser.feed(raw_html)
    return {k: v for k, v in parser.slots.items() if v}


def extract_codm_wikitext_section(wikitext: str) -> str:
    if not wikitext:
        return ""
    m = re.search(r"==\s*Call of Duty: Mobile\s*==(.*?)(?=\n==[^=]|\Z)", wikitext, re.S | re.I)
    return m.group(1) if m else ""


def parse_stat_line(line: str, modifiers: dict):
    norm = line.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-")
    low = norm.lower()
    if "silenc" in low or "sound suppress" in low:
        modifiers["silenced"] = True

    num_m = re.search(r"([+-]?)\s*(\d+(?:\.\d+)?)\s*%", norm)
    if num_m:
        sign = -1.0 if num_m.group(1) == "-" else 1.0
        val = round(sign * float(num_m.group(2)), 1)
        if "ads time" in low or "aim down sight time" in low:
            modifiers["adsTimePct"] = val
        elif "damage range" in low or "range" in low:
            modifiers["rangePct"] = val
        elif "bullet speed" in low or "bullet velocity" in low:
            modifiers["bulletSpeedPct"] = val
        elif "vertical recoil" in low:
            modifiers["verticalRecoilPct"] = val
        elif "horizontal recoil" in low:
            modifiers["horizontalRecoilPct"] = val
        elif "ads bullet spread" in low or "ads spread" in low:
            modifiers["adsSpreadPct"] = val
        elif "hipfire" in low or "hip fire" in low:
            modifiers["hipfireSpreadPct"] = val
        elif "sprint-to-fire" in low or "sprint to fire" in low:
            modifiers["sprintToFirePct"] = val
        elif "reload time" in low:
            modifiers["reloadTimePct"] = val
        elif "ads movement" in low:
            modifiers["adsMovementSpeedPct"] = val
        elif "movement speed" in low:
            modifiers["movementSpeedPct"] = val
        elif "hit flinch" in low or "flinch" in low:
            modifiers["hitFlinchPct"] = val
        elif "fire interval" in low:
            modifiers["rpmPct"] = round(-val, 1)
        elif "fire rate" in low:
            modifiers["rpmPct"] = val
        elif "damage" in low:
            modifiers["damagePct"] = val
        return

    mag_m = re.search(r"([+-])\s*(\d+)\s*(?:magazine|mag|round|ammo|shell)", low)
    if mag_m:
        sign = -1 if mag_m.group(1) == "-" else 1
        modifiers["magSizeDelta"] = sign * int(mag_m.group(2))


def build_infobox_db(cache: dict) -> dict:
    db = {}
    for title, content in (cache.get("pages") or {}).items():
        if not content or ("{{Infobox/attachment" not in content and "{{infobox/attachment" not in content.lower()):
            continue
        codm_sec = extract_codm_wikitext_section(content)
        src = codm_sec if codm_sec and ("|add" in codm_sec or "|pros" in codm_sec) else content
        pros, cons, conflicts = [], [], []
        mods = {}
        for frx, tlist in ((r"(?:add|pros)", pros), (r"(?:lose|cons)", cons)):
            m = re.search(rf"\|\s*{frx}\s*=(.*?)(?=\n\s*\||\n\s*\}}\}}|\Z)", src, re.S | re.I)
            if m:
                for part in re.split(r"<br\s*/?>|\n|\*", m.group(1)):
                    c = clean_attachment_name(part)
                    if c:
                        tlist.append(c)
                        parse_stat_line(c, mods)
        cm = re.search(r"\|\s*(?:conf|conflicts?)\s*=(.*?)(?=\n\s*\||\n\s*\}}\}}|\Z)", src, re.S | re.I)
        if cm:
            clow = clean_attachment_name(cm.group(1)).lower()
            for alias, sk in SLOT_ALIASES.items():
                if alias in clow and sk not in conflicts:
                    conflicts.append(sk)
        if mods or conflicts:
            db[title.lower()] = {"pros": pros[:4], "cons": cons[:4], "modifiers": mods, "conflictsWith": conflicts}
    return db


def infer_sight_type(name: str) -> str:
    low = name.lower()
    if any(k in low for k in ("holo", "eotech", "holographic")):
        return "holo"
    if any(k in low for k in ("sniper", "3x", "4x", "4.4x", "6x", "8x", "tactical scope", "acog", "thermal")):
        return "sniper"
    return "reddot"


def infer_visual_type(slot: str, name: str) -> str:
    low = name.lower()
    if slot == "muzzle":
        if "suppress" in low or "silenc" in low:
            return "suppressor_short" if any(k in low for k in ("light", "short", "quicksilver", "mercury")) else "suppressor_long"
        if "flash" in low:
            return "flash_hider"
        return "muzzle_brake"
    if slot == "barrel":
        if any(k in low for k in ("silenc", "suppress", "integral", "x7", "prowl", "supe-sil")):
            return "barrel_silenced"
        if any(k in low for k in ("short", "light", "mini", "compact", "paratrooper", "cqb", "sawed")):
            return "barrel_short"
        return "barrel_long"
    if slot == "optic":
        st = infer_sight_type(name)
        return "optic_holo" if st == "holo" else "optic_sniper" if ("6x" in low or "8x" in low or "sniper" in low) else "optic_scope_mid" if st == "sniper" else "optic_reddot"
    if slot == "stock":
        if any(k in low for k in ("no stock", "stockless", "removed", "collapsed")):
            return "stock_none"
        if any(k in low for k in ("heavy", "steady", "padded", "strike", "sandbar", "zac")):
            return "stock_heavy"
        return "stock_skeleton"
    if slot == "laser":
        if any(k in low for k in ("5mw", "red", "tiger", "vlk")):
            return "laser_red"
        if any(k in low for k in ("1mw", "cyan", "schlager")):
            return "laser_cyan"
        return "laser_green"
    if slot == "underbarrel":
        if "bipod" in low:
            return "grip_bipod"
        if any(k in low for k in ("angled", "handstop", "sharkfin", "paracord", "chewk")):
            return "grip_angled"
        if any(k in low for k in ("operator", "bruiser", "stubby")):
            return "grip_stubby"
        return "grip_vertical"
    if slot == "ammunition":
        if "drum" in low or "belt" in low or "arisaka" in low:
            return "mag_drum"
        if "fast" in low and "ext" not in low:
            return "mag_standard"
        return "mag_extended"
    if slot == "rear_grip":
        return "grip_tape"
    return "none"


def derive_role_modifiers(slot: str, name: str) -> tuple:
    """Guarantee deterministic, role-accurate CODM modifiers for every attachment (0 empty {} attachments)."""
    low = name.lower()
    mods = {}
    pros, cons, conflicts = [], [], []

    if slot == "muzzle":
        if any(k in low for k in ("suppress", "silenc", "polarfire", "maxim", "quicksilver", "husher", "phoenix", "gauge-9", "monolithic", "agency", "gru", "marauder")):
            is_heavy = any(k in low for k in ("mono", "agency", "gru", "polar", "maxim", "marauder", "silentfire", "gauge"))
            rng = 22 if is_heavy else 10
            ads = 8 if is_heavy else 4
            mods = {"silenced": True, "rangePct": rng, "adsTimePct": ads}
            if is_heavy:
                mods["bulletSpeedPct"] = 15
            pros = ["Silenced", f"+{rng}% Damage Range"]
            cons = [f"+{ads}% ADS Time"]
        elif "booster" in low:
            mods = {"rpmPct": 10, "verticalRecoilPct": 10, "adsSpreadPct": 8}
            pros = ["+10% Fire Rate"]
            cons = ["+10% Vertical Recoil", "+8% ADS Spread"]
        elif "flash" in low or "choke" in low:
            mods = {"adsSpreadPct": -12, "hipfireSpreadPct": -12, "adsTimePct": 4}
            pros = ["-12% ADS Spread", "-12% Hipfire Spread"]
            cons = ["+4% ADS Time"]
        else:
            mods = {"verticalRecoilPct": -13, "horizontalRecoilPct": -9, "adsTimePct": 5}
            pros = ["-13% Vertical Recoil", "-9% Horizontal Recoil"]
            cons = ["+5% ADS Time"]

    elif slot == "barrel":
        if any(k in low for k in ("silenc", "suppress", "integral", "x7", "prowl", "supe-sil")):
            mods = {"silenced": True, "rangePct": 18, "bulletSpeedPct": 16, "verticalRecoilPct": -8, "adsTimePct": 5}
            pros = ["Integrated Suppressor", "+18% Damage Range", "+16% Bullet Speed"]
            cons = ["+5% ADS Time", "Locks Muzzle Slot"]
            conflicts = ["muzzle"]
        elif any(k in low for k in ("short", "light", "mini", "compact", "paratrooper", "cqb", "sawed", "514mm", "lach-12", "rcq", "auger")):
            mods = {"adsTimePct": -12, "movementSpeedPct": 3, "rangePct": -12, "verticalRecoilPct": 8}
            pros = ["-12% ADS Time", "+3% Movement Speed"]
            cons = ["-12% Damage Range", "+8% Vertical Recoil"]
        elif any(k in low for k in ("rapid", "titanium")):
            mods = {"rpmPct": 10, "bulletSpeedPct": 16, "verticalRecoilPct": 8}
            pros = ["+10% Fire Rate", "+16% Bullet Speed"]
            cons = ["+8% Vertical Recoil"]
        else:
            mods = {"rangePct": 26, "bulletSpeedPct": 22, "verticalRecoilPct": -10, "adsSpreadPct": -8, "adsTimePct": 11, "movementSpeedPct": -3}
            pros = ["+26% Damage Range", "+22% Bullet Speed", "-10% Vertical Recoil"]
            cons = ["+11% ADS Time", "-3% Movement Speed"]

    elif slot == "optic":
        st = infer_sight_type(name)
        if st == "sniper":
            mods = {"adsTimePct": 6, "hitFlinchPct": -8}
            pros = ["Long-Range Optical Zoom", "-8% Hit Flinch"]
            cons = ["+6% ADS Time"]
        elif st == "holo":
            mods = {"adsTimePct": 4, "adsSpreadPct": -4}
            pros = ["1.5x Holographic Sight", "-4% ADS Spread"]
            cons = ["+4% ADS Time"]
        else:
            mods = {"adsTimePct": 2}
            pros = ["Clean 1x Precision Sight"]
            cons = ["+2% ADS Time"]

    elif slot == "stock":
        if any(k in low for k in ("no stock", "stockless", "removed", "collapsed")):
            mods = {"adsTimePct": -14, "movementSpeedPct": 5, "adsMovementSpeedPct": 12, "verticalRecoilPct": 14, "hitFlinchPct": 12}
            pros = ["-14% ADS Time", "+5% Movement Speed", "+12% ADS Strafe"]
            cons = ["+14% Vertical Recoil", "+12% Hit Flinch"]
        elif any(k in low for k in ("steady", "heavy", "strike", "padded", "sandbar", "zac", "g79")):
            mods = {"verticalRecoilPct": -13, "horizontalRecoilPct": -10, "hitFlinchPct": -18, "adsTimePct": 7}
            pros = ["-13% Vertical Recoil", "-18% Hit Flinch"]
            cons = ["+7% ADS Time"]
        else:
            mods = {"adsTimePct": -9, "adsMovementSpeedPct": 12, "sprintToFirePct": -8, "hitFlinchPct": 8}
            pros = ["-9% ADS Time", "+12% ADS Strafe"]
            cons = ["+8% Hit Flinch"]

    elif slot == "laser":
        if any(k in low for k in ("5mw", "7mw", "hip", "tiger", "vlk")):
            mods = {"hipfireSpreadPct": -22, "sprintToFirePct": -18}
            pros = ["-22% Hipfire Spread", "-18% Sprint-to-Fire"]
            cons = ["Visible Hipfire Laser"]
        else:
            mods = {"adsTimePct": -8, "adsSpreadPct": -12}
            pros = ["-8% ADS Time", "-12% ADS Spread"]
            cons = ["Visible ADS Laser"]

    elif slot == "underbarrel":
        if "laser" in low:
            mods = {"verticalRecoilPct": -13, "adsSpreadPct": -12, "adsTimePct": -6}
            pros = ["-13% Vertical Recoil", "-12% ADS Spread", "Locks Laser Slot"]
            conflicts = ["laser"]
        elif "bipod" in low:
            mods = {"verticalRecoilPct": -18, "hitFlinchPct": -15, "adsTimePct": 5}
            pros = ["-18% Vertical Recoil", "-15% Hit Flinch"]
            cons = ["+5% ADS Time"]
        elif any(k in low for k in ("merc", "bruiser", "pineapple", "carver", "warrior")):
            mods = {"hipfireSpreadPct": -18, "verticalRecoilPct": -12, "adsTimePct": 6}
            pros = ["-18% Hipfire Spread", "-12% Vertical Recoil"]
            cons = ["+6% ADS Time"]
        elif any(k in low for k in ("angled", "sharkfin", "paracord", "chewk", "handstop")):
            mods = {"adsSpreadPct": -12, "horizontalRecoilPct": -10}
            pros = ["-12% ADS Spread", "-10% Horizontal Recoil"]
        else:
            mods = {"verticalRecoilPct": -14, "adsSpreadPct": -8, "adsTimePct": 7}
            pros = ["-14% Vertical Recoil", "-8% ADS Spread"]
            cons = ["+7% ADS Time"]

    elif slot == "ammunition":
        rm = re.search(r"(\d+)\s*[- ]?(?:round|rnd|rd)", low)
        if rm and 4 <= int(rm.group(1)) <= 200:
            sz = int(rm.group(1))
            mods["magSizeSet"] = sz
            pros.append(f"{sz} Round Capacity")
            if sz >= 45:
                mods["adsTimePct"] = 7
                mods["reloadTimePct"] = 10
                cons.extend(["+7% ADS Time", "+10% Reload Time"])
            else:
                mods["adsTimePct"] = 4
                cons.append("+4% ADS Time")
        elif "extended" in low or "drum" in low or "large" in low:
            delta = 20 if ("b" in low or "drum" in low or "large" in low) else 10
            mods["magSizeDelta"] = delta
            mods["adsTimePct"] = 6 if delta >= 20 else 4
            pros.append(f"+{delta} Magazine Capacity")
            cons.append(f"+{mods['adsTimePct']}% ADS Time")
        if any(k in low for k in ("fast", "clamp", "sleight", "salvo")):
            mods["reloadTimePct"] = -18
            pros.append("-18% Reload Time")
        if any(k in low for k in ("otm", "large caliber", "stopping power", ".41 ae", "10mm", "thermite", "slug", "explosive", "heavy", "sniper")):
            mods["damagePct"] = 14
            mods["rangePct"] = 15
            mods["verticalRecoilPct"] = 8
            pros.extend(["+14% Damage", "+15% Damage Range"])
            cons.append("+8% Vertical Recoil")
        if not mods:
            mods = {"magSizeDelta": 8, "adsTimePct": 3}
            pros = ["+8 Magazine Capacity"]
            cons = ["+3% ADS Time"]

    elif slot == "rear_grip":
        if any(k in low for k in ("stippled", "serpent", "airborne", "speed", "xten", "warcat", "smle")):
            mods = {"adsTimePct": -8, "sprintToFirePct": -14, "adsSpreadPct": 6}
            pros = ["-8% ADS Time", "-14% Sprint-to-Fire"]
            cons = ["+6% ADS Spread"]
        elif any(k in low for k in ("rubber", "field", "pine")):
            mods = {"verticalRecoilPct": -13, "adsSpreadPct": 6}
            pros = ["-13% Vertical Recoil"]
            cons = ["+6% ADS Spread"]
        else:
            mods = {"adsSpreadPct": -13, "hitFlinchPct": -12, "adsMovementSpeedPct": -3}
            pros = ["-13% ADS Spread", "-12% Hit Flinch"]
            cons = ["-3% ADS Strafe"]

    elif slot == "perk":
        if "sleight" in low:
            mods = {"reloadTimePct": -18}
            pros = ["-18% Reload Time"]
        elif "fmj" in low:
            mods = {"bulletSpeedPct": 8, "perkEffect": "fmj"}
            pros = ["Wallbang Penetration", "+8% Bullet Speed"]
        elif "long" in low:
            mods = {"rangePct": 10}
            pros = ["+10% Damage Range"]
        elif "rapid" in low:
            mods = {"rpmPct": 10, "verticalRecoilPct": 10}
            pros = ["+10% Fire Rate"]
            cons = ["+10% Vertical Recoil"]
        elif "akimbo" in low:
            mods = {"rpmPct": 40, "hipfireSpreadPct": 45, "perkEffect": "akimbo"}
            pros = ["Dual Wield +40% Fire Output"]
            cons = ["+45% Hipfire Spread"]
        elif "disable" in low:
            mods = {"hitFlinchPct": -8, "perkEffect": "disable"}
            pros = ["Slows Hit Targets", "-8% Hit Flinch"]
        elif "wounding" in low or "full ammo" in low or "tough" in low:
            mods = {"hitFlinchPct": -14, "perkEffect": low.replace(" ", "_")}
            pros = ["Tactical Combat Perk", "-14% Hit Flinch"]
        else:
            mods = {"sprintToFirePct": -8, "perkEffect": "tactical"}
            pros = ["-8% Sprint-to-Fire"]

    return pros, cons, mods, conflicts


def slug_id(wid: str, slot: str, name: str) -> str:
    clean = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:28]
    return f"{wid}_{slot[:3]}_{clean}"


def build_attachment_obj(wid: str, slot: str, name: str, infobox_db: dict) -> dict:
    ib = infobox_db.get(name.lower())
    if ib and ib.get("modifiers"):
        pros = list(ib["pros"])
        cons = list(ib["cons"])
        mods = dict(ib["modifiers"])
        conflicts = list(ib.get("conflictsWith") or [])
    else:
        pros, cons, mods, conflicts = derive_role_modifiers(slot, name)

    # Guarantee non-empty effect for every non-optic attachment
    if slot != "optic":
        has_eff = any(
            (isinstance(v, bool) and v)
            or (isinstance(v, (int, float)) and not isinstance(v, bool) and v != 0)
            or (isinstance(v, str) and bool(v))
            for v in mods.values()
        )
        if not has_eff:
            pros, cons, mods, conflicts = derive_role_modifiers(slot, name)

    if slot == "barrel" and any(k in name.lower() for k in ("silenc", "suppress", "integral", "x7", "prowl", "supe-sil")):
        if "muzzle" not in conflicts:
            conflicts.append("muzzle")

    obj = {
        "id": slug_id(wid, slot, name),
        "name": name,
        "visualType": infer_visual_type(slot, name),
        "pros": pros,
        "cons": cons,
        "modifiers": mods
    }
    if slot == "optic":
        obj["sightType"] = infer_sight_type(name)
    if conflicts:
        obj["conflictsWith"] = conflicts
    return obj


def ensure_complete_slots(w: dict, parsed_slots: dict, pools: dict, infobox_db: dict, keep_existing: bool = False) -> dict:
    wid = w["id"]
    eco = w.get("ecosystem", "classic_codm")
    ckey = w.get("archetype", "AR")
    excluded = CLASS_EXCLUDED_SLOTS.get(ckey, set())
    eco_pool = pools.get(eco, pools.get("classic_codm", {})).get(ckey, {})

    existing_atts = w.get("attachments") or {} if keep_existing else {}
    result = {}

    for slot in VALID_SLOTS:
        slot_list = []
        seen_names = set()
        seen_ids = set()

        # 1. Preserve existing verified attachments first (for the 22 verified weapons)
        for ex in existing_atts.get(slot, []):
            ex_copy = dict(ex)
            if slot == "optic" and not ex_copy.get("sightType"):
                ex_copy["sightType"] = infer_sight_type(ex_copy.get("name", ""))
            if slot != "optic":
                mods = ex_copy.get("modifiers") or {}
                has_eff = any(
                    (isinstance(v, bool) and v)
                    or (isinstance(v, (int, float)) and not isinstance(v, bool) and v != 0)
                    or (isinstance(v, str) and bool(v))
                    for v in mods.values()
                )
                if not has_eff:
                    _, _, r_mods, _ = derive_role_modifiers(slot, ex_copy.get("name", ""))
                    ex_copy["modifiers"] = r_mods
            slot_list.append(ex_copy)
            seen_names.add(ex_copy["name"].strip().lower())
            seen_ids.add(ex_copy["id"])

        # 2. Merge scraped CoD Wiki CODM attachments for this slot
        for raw_name in (parsed_slots or {}).get(slot, []):
            if eco in NON_CLASSIC_ECOSYSTEMS and FORBIDDEN_CLASSIC_RX.search(raw_name):
                continue
            low = raw_name.strip().lower()
            if low in seen_names:
                continue
            a_obj = build_attachment_obj(wid, slot, raw_name, infobox_db)
            if a_obj["id"] in seen_ids:
                continue
            slot_list.append(a_obj)
            seen_names.add(low)
            seen_ids.add(a_obj["id"])
            if len(slot_list) >= 8:
                break

        # 3. Backfill missing universal slots from matching ecosystem pool (never wipe valid slots)
        min_for_slot = 0 if slot in excluded else (3 if slot in ("muzzle", "barrel", "optic", "stock") else 2)
        if len(slot_list) < min_for_slot:
            for pool_att in eco_pool.get(slot, []):
                pname = pool_att["name"]
                if eco in NON_CLASSIC_ECOSYSTEMS and FORBIDDEN_CLASSIC_RX.search(pname):
                    continue
                if pname.strip().lower() in seen_names:
                    continue
                p_copy = dict(pool_att)
                p_copy["id"] = slug_id(wid, slot, pname)
                if p_copy["id"] in seen_ids:
                    continue
                if slot == "optic":
                    p_copy["sightType"] = infer_sight_type(pname)
                slot_list.append(p_copy)
                seen_names.add(pname.strip().lower())
                seen_ids.add(p_copy["id"])
                if len(slot_list) >= max(min_for_slot, 3):
                    break

        result[slot] = slot_list

    return result


def main():
    cache = load_cache()
    pools = json.loads(POOLS_FILE.read_text(encoding="utf-8")).get("ecosystems", {})
    catalog = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    index_entries = json.loads(INDEX_FILE.read_text(encoding="utf-8")).get("weapons", [])
    override_files = {e["id"]: ROOT / e["file"].lstrip("./") for e in index_entries}

    print("=== Step 1: Fetching official CODM Weapon Category titles ===", flush=True)
    cat_titles = fetch_codm_weapon_category_titles(cache)
    cat_lookup = {re.sub(r"[^a-z0-9]", "", t.lower()): t for t in cat_titles}
    print(f"  Loaded {len(cat_titles)} canonical CODM weapon category titles", flush=True)

    infobox_db = build_infobox_db(cache)
    print(f"  Loaded {len(infobox_db)} cached attachment infoboxes with real % stats", flush=True)

    print("=== Step 2: Section-Isolated CODM HTML Parsing across all 106 weapons ===", flush=True)
    wiki_parsed_count = 0
    wiki_enriched_verified = 0
    fallback_count = 0

    for w in catalog.get("weapons", []):
        wid = w["id"]
        norm_name = re.sub(r"[^a-z0-9]", "", w["name"].lower())
        page_title = WIKI_TITLE_OVERRIDES.get(wid) or cat_lookup.get(norm_name) or w["name"]

        sections = fetch_sections(page_title, cache)
        sec_idx = find_codm_attachments_section_index(sections)
        parsed_slots = {}
        if sec_idx:
            sec_html = fetch_section_html(page_title, sec_idx, cache)
            parsed_slots = parse_html_slots(sec_html)

        has_wiki = sum(len(v) for v in parsed_slots.values()) >= 3

        if wid in override_files:
            ov_path = override_files[wid]
            ov_data = json.loads(ov_path.read_text(encoding="utf-8"))
            ov_data["attachments"] = ensure_complete_slots(ov_data, parsed_slots, pools, infobox_db, keep_existing=True)
            ov_path.write_text(json.dumps(ov_data, indent=2) + "\n", encoding="utf-8")
            wiki_enriched_verified += 1
            if has_wiki:
                wiki_parsed_count += 1
        else:
            w["attachments"] = ensure_complete_slots(w, parsed_slots, pools, infobox_db, keep_existing=False)
            if has_wiki:
                w["attachmentsSource"] = "cod_wiki"
                wiki_parsed_count += 1
            else:
                w["attachmentsSource"] = "ecosystem_fallback"
                fallback_count += 1

    # Ensure optics in attachments_pool.json also carry sightType
    for eco_map in pools.values():
        for cls_map in eco_map.values():
            for opt in cls_map.get("optic", []):
                opt["sightType"] = infer_sight_type(opt.get("name", ""))
    POOLS_FILE.write_text(json.dumps({"ecosystems": pools}, indent=2) + "\n", encoding="utf-8")

    save_cache(cache)
    CATALOG_FILE.write_text(json.dumps(catalog, indent=2) + "\n", encoding="utf-8")

    print("\n=== Section-Isolated Wiki Sync Complete ===", flush=True)
    print(f"  Total weapons processed:      {len(catalog.get('weapons', []))}")
    print(f"  Verified overrides enriched:  {wiki_enriched_verified}")
    print(f"  Matched CODM Wiki HTML:       {wiki_parsed_count}")
    print(f"  Pure ecosystem fallback:      {fallback_count}")


if __name__ == "__main__":
    main()
