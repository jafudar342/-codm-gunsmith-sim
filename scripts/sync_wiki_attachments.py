#!/usr/bin/env python3
"""
Two-Pass Call of Duty Wiki MediaWiki API scraper for CODM Gunsmith attachments.
- Pass 1: Batch-fetches weapon pages (with opensearch fallback) and parses the
  Call of Duty: Mobile Gunsmith attachment lists per slot.
- Pass 2: Batch-fetches Category:Call_of_Duty:_Mobile_Attachments + discovered
  attachment pages (50 titles per request) and parses infobox % stat modifiers
  and slot conflicts.
- Caches raw API responses in ./data/wiki_cache.json for instant re-runs.
- Safely merges real per-weapon attachments into ./data/weapons_catalog.json
  without overwriting the 22 hand-verified ./data/weapons/*.json files.
Uses Python stdlib only.
"""

import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG_FILE = ROOT / "data" / "weapons_catalog.json"
INDEX_FILE = ROOT / "data" / "weapons" / "index.json"
CACHE_FILE = ROOT / "data" / "wiki_cache.json"
WIKI_API = "https://callofduty.fandom.com/api.php"
USER_AGENT = "CODM-Gunsmith-WikiSync/2.0 (https://github.com/jafudar342/-codm-gunsmith-sim)"

VALID_SLOTS = (
    "muzzle", "barrel", "optic", "stock", "perk",
    "laser", "underbarrel", "ammunition", "rear_grip"
)

SLOT_ALIASES = {
    "muzzle": "muzzle",
    "muzzles": "muzzle",
    "barrel": "barrel",
    "barrels": "barrel",
    "optic": "optic",
    "optics": "optic",
    "sights": "optic",
    "stock": "stock",
    "stocks": "stock",
    "perk": "perk",
    "perks": "perk",
    "laser": "laser",
    "lasers": "laser",
    "underbarrel": "underbarrel",
    "underbarrels": "underbarrel",
    "ammunition": "ammunition",
    "ammo": "ammunition",
    "magazine": "ammunition",
    "rear grip": "rear_grip",
    "rear grips": "rear_grip",
    "grip": "rear_grip",
    "grips": "rear_grip"
}

WIKI_TITLE_OVERRIDES = {
    "dlq33": "Intervention",
    "qq9": "MP5",
    "drh": "FN Scar 17",
    "ak47": "AK-47",
    "ak117": "AK117",
    "uss9": "Uzi",
    "cbr4": "P90",
    "fennec": "Vector",
    "bizon": "PP19 Bizon",
    "rus79u": "AKS-74U",
    "qxr": "MP7",
    "by15": "W1200",
    "r90": "R9-0 Shotgun",
    "deagle": ".50 GS",
    "mw11": "M1911",
    "j358": ".357",
    "shorty": "725",
    "kilobolt": "Kar98k",
    "mk2": "MK2 Carbine",
    "holger26": "Holger-26",
    "chopper": "Chain SAW",
    "s36": "QBB LSW",
    "ul736": "L86 LSW",
    "arctic50": "AS50",
    "lw3tundra": "LW3 - Tundra",
    "statichv": "Static-HV",
    "bal27": "Bal-27",
    "lk24": "G37H",
    "hs0405": "Model 1887",
    "hs2126": "M1216",
    "dobvra": "Sykov",
    "bruenmk9": "Bruen Mk9",
    "kilo141": "Kilo 141",
    "grau556": "Grau 5.56",
    "krig6": "Krig 6",
    "asval": "AS VAL",
    "icr1": "ICR-1",
    "kn44": "KN-44",
    "peacekeeper": "Peacekeeper MK2",
    "ffar1": "FFAR 1",
    "ram7": "RAM-7",
    "fsshurricane": "FSS Hurricane",
    "striker45": "Striker 45",
    "tec9": "TEC-9",
    "ksp45": "KSP 45",
    "pdw57": "PDW-57",
    "ppsh41": "PPSh-41",
    "ots9": "OTs 9",
    "mac10": "MAC-10",
    "hg40": "HG 40",
    "zrg20mm": "ZRG 20mm",
    "rytec": "Rytec AMR",
    "xpr50": "XPR-50",
    "m21ebr": "M21 EBR",
    "na45": "NA-45",
    "raalmg": "RAAL MG",
    "krm262": "KRM-262",
    "jak12": "JAK-12",
    "vlkrogue": "VLK Rogue",
    "type63": "Type 63",
    "so14": "SO-14",
    "lms": "LM-S",
    "spr208": "SP-R 208",
    "lcar9": "L-CAR 9",
    "machinepistol": "Machine Pistol",
    "lachmann556": "Lachmann-556",
    "isohemlock": "ISO Hemlock",
    "3linerifle": "3-Line Rifle"
}

NON_CLASSIC_ECOSYSTEMS = {"bocw", "vanguard", "mw2_mw3"}
FORBIDDEN_CLASSIC_RX = re.compile(r"\b(RTC|OWC|MIP|YKM)\b", re.IGNORECASE)


def load_cache() -> dict:
    if CACHE_FILE.exists():
        try:
            return json.loads(CACHE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"pages": {}, "opensearch": {}, "category_members": []}


def save_cache(cache: dict):
    CACHE_FILE.write_text(json.dumps(cache, indent=2), encoding="utf-8")


def api_get(params: dict) -> dict:
    url = f"{WIKI_API}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_pages_batched(titles: list, cache: dict, batch_size: int = 25) -> dict:
    pages_cache = cache.setdefault("pages", {})
    missing_titles = [t for t in dict.fromkeys(titles) if t and t not in pages_cache]

    for i in range(0, len(missing_titles), batch_size):
        chunk = missing_titles[i : i + batch_size]
        try:
            data = api_get({
                "action": "query",
                "prop": "revisions",
                "rvprop": "content",
                "rvslots": "main",
                "redirects": "1",
                "format": "json",
                "formatversion": "2",
                "titles": "|".join(chunk)
            })
            # Map redirects back to requested title
            redir_map = {}
            for r in data.get("query", {}).get("redirects", []):
                redir_map[r["to"]] = r["from"]
            norm_map = {}
            for n in data.get("query", {}).get("normalized", []):
                norm_map[n["to"]] = n["from"]

            returned_keys = set()
            for p in data.get("query", {}).get("pages", []):
                title = p.get("title", "")
                content = ""
                if not p.get("missing"):
                    revs = p.get("revisions") or []
                    if revs:
                        content = revs[0].get("slots", {}).get("main", {}).get("content", "") or revs[0].get("content", "")
                pages_cache[title] = content
                returned_keys.add(title)
                if title in redir_map:
                    orig = redir_map[title]
                    pages_cache[orig] = content
                    returned_keys.add(orig)
                    if orig in norm_map:
                        pages_cache[norm_map[orig]] = content
                        returned_keys.add(norm_map[orig])
                if title in norm_map:
                    pages_cache[norm_map[title]] = content
                    returned_keys.add(norm_map[title])

            for t in chunk:
                if t not in returned_keys and t not in pages_cache:
                    pages_cache[t] = ""
        except Exception as exc:
            print(f"  [warn] Batch fetch failed ({len(chunk)} titles): {exc}", flush=True)
        time.sleep(0.18)

    return {t: pages_cache.get(t, "") for t in titles}


def opensearch_title(query: str, cache: dict) -> str:
    os_cache = cache.setdefault("opensearch", {})
    if query in os_cache:
        return os_cache[query]
    try:
        data = api_get({"action": "opensearch", "search": query, "limit": 3, "format": "json"})
        hits = data[1] if isinstance(data, list) and len(data) > 1 else []
        best = hits[0] if hits else ""
        os_cache[query] = best
        time.sleep(0.15)
        return best
    except Exception:
        return ""


def fetch_category_attachments(cache: dict) -> list:
    if cache.get("category_members"):
        return cache["category_members"]
    members = []
    cmcontinue = None
    while True:
        params = {
            "action": "query",
            "list": "categorymembers",
            "cmtitle": "Category:Call_of_Duty:_Mobile_Attachments",
            "cmlimit": "500",
            "format": "json",
            "formatversion": "2"
        }
        if cmcontinue:
            params["cmcontinue"] = cmcontinue
        try:
            data = api_get(params)
        except Exception as exc:
            print(f"  [warn] Category fetch stopped: {exc}", flush=True)
            break
        for m in data.get("query", {}).get("categorymembers", []):
            if m.get("ns") == 0 and m.get("title"):
                members.append(m["title"])
        cmcontinue = data.get("continue", {}).get("cmcontinue")
        if not cmcontinue:
            break
        time.sleep(0.18)
    cache["category_members"] = members
    return members


def extract_codm_section(wikitext: str) -> str:
    if not wikitext:
        return ""
    m = re.search(r"==\s*Call of Duty: Mobile\s*==(.*?)(?=\n==[^=]|\Z)", wikitext, re.S | re.I)
    return m.group(1) if m else ""


def clean_wiki_label(raw: str) -> str:
    s = re.sub(r"<ref[^>]*>.*?</ref>", "", raw, flags=re.S)
    s = re.sub(r"<[^>]+>", "", s)
    s = re.sub(r"\{\{[^}]+\}\}", "", s)
    s = re.sub(r"\[\[[^\]|]+\|([^\]]+)\]\]", r"\1", s)
    s = re.sub(r"\[\[([^\]]+)\]\]", r"\1", s)
    s = s.replace("'''", "").replace("''", "").strip()
    # Strip trailing parenthetical unlock levels like "(Unlocked at Lv. 12)"
    s = re.sub(r"\s*\((?:Unlocked|Lv\.|Level)[^)]*\)\s*$", "", s, flags=re.I).strip()
    return s


def parse_weapon_codm_attachments(wikitext: str) -> dict:
    section = extract_codm_section(wikitext)
    if not section:
        return {}

    # Focus on Attachments / Gunsmith subsection if present
    am = re.search(r"===\s*(?:Attachments|Gunsmith)\s*===(.*?)(?=\n===[^=]|\Z)", section, re.S | re.I)
    target = am.group(1) if am else section

    slots = {}
    current_slot = None

    for line in target.splitlines():
        st = line.strip()
        if not st:
            continue

        # Detect slot heading: ==== Muzzle ====, ;Muzzle, '''Muzzle''', or table header ! Muzzle
        hdr_m = (
            re.match(r"^={3,5}\s*([^=]+?)\s*={3,5}$", st)
            or re.match(r"^;\s*([A-Za-z ]+?)\s*$", st)
            or re.match(r"^'''\s*([A-Za-z ]+?)\s*'''$", st)
            or re.match(r"^!\s*(?:[^|]*\|)?\s*([A-Za-z ]+?)\s*$", st)
        )
        if hdr_m:
            key = clean_wiki_label(hdr_m.group(1)).lower()
            if key in SLOT_ALIASES:
                current_slot = SLOT_ALIASES[key]
                slots.setdefault(current_slot, [])
                continue

        if not current_slot:
            continue

        # Bullet item: * [[Page|Display]] or * Name
        if st.startswith("*") and not st.startswith("**"):
            raw_item = st.lstrip("*").strip()
            link_m = re.search(r"\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]", raw_item)
            if link_m:
                page = link_m.group(1).strip()
                label = clean_wiki_label(link_m.group(2) or link_m.group(1))
            else:
                page = ""
                label = clean_wiki_label(raw_item)

            if label and 2 <= len(label) <= 52 and not label.lower().startswith(("file:", "image:", "category:")):
                if not any(x["name"].lower() == label.lower() for x in slots[current_slot]):
                    slots[current_slot].append({"name": label, "page": page or label})

    # Drop empty slots
    return {k: v for k, v in slots.items() if v}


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


def parse_attachment_infobox(wikitext: str) -> dict:
    if not wikitext:
        return {}
    # Prefer the Call of Duty: Mobile section on multi-game attachment pages
    codm_sec = extract_codm_section(wikitext)
    src = codm_sec if codm_sec and ("|add" in codm_sec or "|pros" in codm_sec) else wikitext

    pros, cons, conflicts = [], [], []
    modifiers = {}

    for field_rx, target_list in ((r"(?:add|pros)", pros), (r"(?:lose|cons)", cons)):
        m = re.search(rf"\|\s*{field_rx}\s*=(.*?)(?=\n\s*\||\n\s*\}}\}}|\Z)", src, re.S | re.I)
        if m:
            raw = m.group(1)
            for part in re.split(r"<br\s*/?>|\n|\*", raw):
                cleaned = clean_wiki_label(part)
                if cleaned and len(cleaned) <= 72:
                    target_list.append(cleaned)
                    parse_stat_line(cleaned, modifiers)

    cm = re.search(r"\|\s*(?:conf|conflicts?)\s*=(.*?)(?=\n\s*\||\n\s*\}}\}}|\Z)", src, re.S | re.I)
    if cm:
        clow = clean_wiki_label(cm.group(1)).lower()
        for alias, slot_key in SLOT_ALIASES.items():
            if alias in clow and slot_key not in conflicts:
                conflicts.append(slot_key)

    return {"pros": pros[:4], "cons": cons[:4], "modifiers": modifiers, "conflictsWith": conflicts}


def infer_visual_type(slot: str, name: str) -> str:
    low = name.lower()
    if slot == "muzzle":
        if "suppress" in low or "silenc" in low:
            return "suppressor_short" if "light" in low or "short" in low else "suppressor_long"
        if "flash" in low:
            return "flash_hider"
        return "muzzle_brake"
    if slot == "barrel":
        if "silenc" in low or "suppress" in low or "integral" in low:
            return "barrel_silenced"
        if "short" in low or "light" in low or "mini" in low or "compact" in low:
            return "barrel_short"
        return "barrel_long"
    if slot == "optic":
        if "holo" in low:
            return "optic_holo"
        if "6x" in low or "sniper" in low or "8x" in low:
            return "optic_sniper"
        if "3x" in low or "4x" in low or "scope" in low:
            return "optic_scope_mid"
        return "optic_reddot"
    if slot == "stock":
        if "no stock" in low or "stockless" in low or "removed" in low:
            return "stock_none"
        if "heavy" in low or "steady" in low or "padded" in low or "strike" in low:
            return "stock_heavy"
        return "stock_skeleton"
    if slot == "laser":
        if "5mw" in low or "red" in low or "tiger" in low:
            return "laser_red"
        if "1mw" in low or "cyan" in low:
            return "laser_cyan"
        return "laser_green"
    if slot == "underbarrel":
        if "bipod" in low:
            return "grip_bipod"
        if "angled" in low or "handstop" in low or "sharkfin" in low or "paracord" in low:
            return "grip_angled"
        if "operator" in low or "bruiser" in low or "stubby" in low:
            return "grip_stubby"
        return "grip_vertical"
    if slot == "ammunition":
        if "drum" in low or "belt" in low:
            return "mag_drum"
        if "fast" in low and "ext" not in low:
            return "mag_standard"
        return "mag_extended"
    if slot == "rear_grip":
        return "grip_tape"
    return "none"


def fallback_modifiers_for_attachment(slot: str, name: str) -> tuple:
    low = name.lower()
    mods = {}
    pros, cons = [], []

    if slot == "muzzle":
        if "suppress" in low or "silenc" in low:
            mods = {"silenced": True, "rangePct": 18 if "mono" in low or "agency" in low or "polar" in low else 8, "adsTimePct": 6}
            pros = ["Silenced", f"+{mods['rangePct']}% Damage Range"]
            cons = ["+6% ADS Time"]
        elif "booster" in low:
            mods = {"rpmPct": 8, "verticalRecoilPct": 10}
            pros = ["+8% Fire Rate"]
            cons = ["+10% Vertical Recoil"]
        else:
            mods = {"verticalRecoilPct": -12, "horizontalRecoilPct": -8, "adsTimePct": 5}
            pros = ["-12% Vertical Recoil", "-8% Horizontal Recoil"]
            cons = ["+5% ADS Time"]
    elif slot == "barrel":
        if "silenc" in low or "suppress" in low or "integral" in low:
            mods = {"silenced": True, "rangePct": 16, "bulletSpeedPct": 14, "adsTimePct": 4}
            pros = ["Integrated Suppressor", "+16% Damage Range"]
            cons = ["+4% ADS Time"]
        elif "short" in low or "light" in low or "mini" in low or "compact" in low:
            mods = {"adsTimePct": -10, "movementSpeedPct": 3, "rangePct": -10}
            pros = ["-10% ADS Time", "+3% Movement Speed"]
            cons = ["-10% Damage Range"]
        else:
            mods = {"rangePct": 24, "bulletSpeedPct": 20, "verticalRecoilPct": -10, "adsTimePct": 10}
            pros = ["+24% Damage Range", "+20% Bullet Speed", "-10% Vertical Recoil"]
            cons = ["+10% ADS Time"]
    elif slot == "optic":
        mods = {"adsTimePct": 3}
        pros = ["Enhanced Sight Picture"]
        cons = ["+3% ADS Time"]
    elif slot == "stock":
        if "no stock" in low or "stockless" in low or "removed" in low:
            mods = {"adsTimePct": -14, "movementSpeedPct": 5, "adsMovementSpeedPct": 12, "verticalRecoilPct": 14, "hitFlinchPct": 12}
            pros = ["-14% ADS Time", "+5% Movement Speed"]
            cons = ["+14% Vertical Recoil", "+12% Hit Flinch"]
        elif "steady" in low or "heavy" in low or "strike" in low or "padded" in low:
            mods = {"verticalRecoilPct": -12, "hitFlinchPct": -18, "adsTimePct": 6}
            pros = ["-12% Vertical Recoil", "-18% Hit Flinch"]
            cons = ["+6% ADS Time"]
        else:
            mods = {"adsTimePct": -7, "adsMovementSpeedPct": 12, "hitFlinchPct": 8}
            pros = ["-7% ADS Time", "+12% ADS Strafe"]
            cons = ["+8% Hit Flinch"]
    elif slot == "laser":
        if "5mw" in low or "hip" in low or "tiger" in low:
            mods = {"hipfireSpreadPct": -20, "sprintToFirePct": -16}
            pros = ["-20% Hipfire Spread", "-16% Sprint-to-Fire"]
            cons = ["Visible Laser"]
        else:
            mods = {"adsTimePct": -8, "adsSpreadPct": -12}
            pros = ["-8% ADS Time", "-12% ADS Spread"]
            cons = ["Visible ADS Laser"]
    elif slot == "underbarrel":
        mods = {"verticalRecoilPct": -12, "adsSpreadPct": -8, "adsTimePct": 5}
        pros = ["-12% Vertical Recoil", "-8% ADS Spread"]
        cons = ["+5% ADS Time"]
    elif slot == "ammunition":
        rm = re.search(r"(\d+)\s*(?:round|rnd|rd)", low)
        if rm and 4 <= int(rm.group(1)) <= 200:
            sz = int(rm.group(1))
            mods = {"magSizeSet": sz, "adsTimePct": 5}
            pros = [f"{sz} Round Capacity"]
            cons = ["+5% ADS Time"]
        elif "fast" in low:
            mods = {"reloadTimePct": -16}
            pros = ["-16% Reload Time"]
        else:
            mods = {"magSizeDelta": 10, "adsTimePct": 4}
            pros = ["+10 Magazine Capacity"]
            cons = ["+4% ADS Time"]
    elif slot == "rear_grip":
        if "stippled" in low or "serpent" in low or "airborne" in low:
            mods = {"adsTimePct": -8, "sprintToFirePct": -14, "adsSpreadPct": 6}
            pros = ["-8% ADS Time", "-14% Sprint-to-Fire"]
            cons = ["+6% ADS Spread"]
        else:
            mods = {"adsSpreadPct": -12, "hitFlinchPct": -10}
            pros = ["-12% ADS Spread", "-10% Hit Flinch"]
    elif slot == "perk":
        if "sleight" in low:
            mods = {"reloadTimePct": -18}
            pros = ["-18% Reload Time"]
        elif "fmj" in low:
            mods = {"bulletSpeedPct": 8}
            pros = ["Wallbang Penetration", "+8% Bullet Speed"]
        elif "long" in low:
            mods = {"rangePct": 10}
            pros = ["+10% Damage Range"]
        else:
            mods = {"hitFlinchPct": -10}
            pros = ["Tactical Perk Bonus"]

    return pros, cons, mods


def slug_id(wid: str, slot: str, name: str) -> str:
    clean = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:28]
    return f"{wid}_{slot[:3]}_{clean}"


def main():
    cache = load_cache()
    catalog = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    verified_ids = {w["id"] for w in json.loads(INDEX_FILE.read_text(encoding="utf-8")).get("weapons", [])}

    weapons = catalog.get("weapons", [])
    print(f"=== Pass 1: Fetching {len(weapons)} weapon pages from Call of Duty Wiki ===", flush=True)

    # Resolve initial titles
    title_by_wid = {}
    for w in weapons:
        wid = w["id"]
        title_by_wid[wid] = WIKI_TITLE_OVERRIDES.get(wid, w["name"])

    pages = fetch_pages_batched(list(title_by_wid.values()), cache, batch_size=25)

    # Opensearch fallback for missing weapon pages
    fallback_titles = []
    for w in weapons:
        wid = w["id"]
        t = title_by_wid[wid]
        if not pages.get(t):
            alt = opensearch_title(w["name"], cache)
            if alt and alt != t:
                title_by_wid[wid] = alt
                fallback_titles.append(alt)

    if fallback_titles:
        extra = fetch_pages_batched(fallback_titles, cache, batch_size=25)
        pages.update(extra)

    parsed_by_wid = {}
    discovered_att_pages = set()
    for w in weapons:
        wid = w["id"]
        wt = pages.get(title_by_wid[wid], "")
        parsed_slots = parse_weapon_codm_attachments(wt)
        if parsed_slots:
            parsed_by_wid[wid] = parsed_slots
            for items in parsed_slots.values():
                for it in items:
                    discovered_att_pages.add(it["page"])

    print(f"[Pass 1] Parsed CODM Gunsmith sections for {len(parsed_by_wid)} / {len(weapons)} weapons", flush=True)

    print("=== Pass 2: Fetching Attachment Infobox Stats & Conflicts ===", flush=True)
    cat_members = fetch_category_attachments(cache)
    all_att_titles = list(dict.fromkeys(cat_members + sorted(discovered_att_pages)))
    print(f"[Pass 2] Fetching {len(all_att_titles)} attachment pages in batches of 50...", flush=True)
    att_pages = fetch_pages_batched(all_att_titles, cache, batch_size=50)

    infobox_db = {}
    parsed_infobox_count = 0
    for title, content in att_pages.items():
        if not content:
            continue
        info = parse_attachment_infobox(content)
        if info.get("modifiers") or info.get("conflictsWith"):
            parsed_infobox_count += 1
            infobox_db[title.lower()] = info

    print(f"[Pass 2] Extracted real % stat modifiers/conflicts from {parsed_infobox_count} attachment infoboxes", flush=True)
    save_cache(cache)

    # Merge into weapons_catalog.json (never overwrite the 22 verified ./data/weapons/*.json overrides)
    wiki_synced_count = 0
    fallback_count = 0
    verified_kept = 0

    for w in weapons:
        wid = w["id"]
        if wid in verified_ids:
            verified_kept += 1
            continue

        eco = w.get("ecosystem", "classic_codm")
        raw_slots = parsed_by_wid.get(wid)
        if not raw_slots or len(raw_slots) < 2:
            w.pop("attachments", None)
            w["attachmentsSource"] = "ecosystem_fallback"
            fallback_count += 1
            continue

        built_attachments = {}
        total_atts = 0
        for slot in VALID_SLOTS:
            items = raw_slots.get(slot, [])
            slot_list = []
            seen_ids = set()
            for it in items[:12]:
                name = it["name"]
                # Guard against cross-game classic prefixes leaking onto BOCW/Vanguard/MW2-3 guns
                if eco in NON_CLASSIC_ECOSYSTEMS and FORBIDDEN_CLASSIC_RX.search(name):
                    continue
                aid = slug_id(wid, slot, name)
                if aid in seen_ids:
                    continue
                seen_ids.add(aid)

                ib = infobox_db.get(it["page"].lower()) or infobox_db.get(name.lower())
                if ib and ib.get("modifiers"):
                    pros = ib["pros"]
                    cons = ib["cons"]
                    mods = dict(ib["modifiers"])
                    conflicts = list(ib.get("conflictsWith") or [])
                else:
                    pros, cons, mods = fallback_modifiers_for_attachment(slot, name)
                    conflicts = []

                # Auto-detect integrated suppressor barrel conflict
                if slot == "barrel" and ("silenc" in name.lower() or "suppress" in name.lower() or "integral" in name.lower()):
                    if "muzzle" not in conflicts:
                        conflicts.append("muzzle")

                att_obj = {
                    "id": aid,
                    "name": name,
                    "visualType": infer_visual_type(slot, name),
                    "pros": pros,
                    "cons": cons,
                    "modifiers": mods
                }
                if conflicts:
                    att_obj["conflictsWith"] = conflicts
                slot_list.append(att_obj)
                total_atts += 1

            built_attachments[slot] = slot_list

        if total_atts >= 4:
            w["attachments"] = built_attachments
            w["attachmentsSource"] = "cod_wiki"
            wiki_synced_count += 1
        else:
            w.pop("attachments", None)
            w["attachmentsSource"] = "ecosystem_fallback"
            fallback_count += 1

    CATALOG_FILE.write_text(json.dumps(catalog, indent=2) + "\n", encoding="utf-8")
    print("\n=== Wiki Sync Coverage Summary ===", flush=True)
    print(f"  Hand-Verified Core Roster: {verified_kept}")
    print(f"  Wiki-Synced (cod_wiki):    {wiki_synced_count}")
    print(f"  Ecosystem Fallback:        {fallback_count}")
    print(f"  Total Catalog Weapons:     {len(weapons)}")
    print(f"  Attachment Infoboxes w/ %: {parsed_infobox_count}")


if __name__ == "__main__":
    main()
