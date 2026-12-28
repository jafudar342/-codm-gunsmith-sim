#!/usr/bin/env python3
"""
Factual CODM 5-attachment build & Gunsmith Share Code importer from https://bestloadout.com/mobile.
Extracts ONLY factual structured fields (weapon name, 5-attachment slot map, in-game CODM Share Code,
mode tag, published date, and canonical URL) — NEVER copies or stores any guide/article prose.
Caches structured records in ./data/bestloadout_cache.json (gitignored).
Uses Python stdlib only.
"""

import concurrent.futures
import datetime
import html
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from sync_wiki_attachments import (
    NON_CLASSIC_ECOSYSTEMS,
    FORBIDDEN_CLASSIC_RX,
    ARTIFACT_RX,
    build_attachment_obj,
    build_infobox_db,
    load_cache as load_wiki_cache,
)

CATALOG_FILE = ROOT / "data" / "weapons_catalog.json"
INDEX_FILE = ROOT / "data" / "weapons" / "index.json"
CACHE_FILE = ROOT / "data" / "bestloadout_cache.json"

BASE_URL = "https://bestloadout.com"
USER_AGENT = "CODM-Gunsmith-Sim/2.0 (https://github.com/jafudar342/-codm-gunsmith-sim)"

SLOT_MAP = {
    "muzzle": "muzzle",
    "barrel": "barrel",
    "optic": "optic",
    "stock": "stock",
    "comb": "stock",
    "perk": "perk",
    "perks": "perk",
    "fire mods": "perk",
    "laser": "laser",
    "underbarrel": "underbarrel",
    "guard": "underbarrel",
    "ammunition": "ammunition",
    "ammo": "ammunition",
    "magazine": "ammunition",
    "mag": "ammunition",
    "rear grip": "rear_grip",
    "reargrip": "rear_grip",
    "grip": "rear_grip",
}

WEAPON_ALIASES = {
    "fsshuricane": "fsshurricane",
    "fsshurricane": "fsshurricane",
    "m4": "m4",
    "krm": "krm262",
    "3line": "3linerifle",
    "uss9": "uss9",
    "by15": "by15",
    "krm262": "krm262",
    "dlq33": "dlq33",
    "ak47": "ak47",
    "ak117": "ak117",
    "drh": "drh",
    "hvk30": "hvk30",
    "qq9": "qq9",
    "bp50": "bp50",
    "bal27": "bal27",
    "statichv": "statichv",
    "switchbladex9": "switchblade",
    "switchblade": "switchblade",
    "type19": "type19",
    "type25": "type25",
    "type63": "type63",
    "lw3tundra": "lw3tundra",
    "tundra": "lw3tundra",
    "3linerifle": "3linerifle",
    "lachmann556": "lachmann556",
    "isohemlock": "isohemlock",
    "ram7": "ram7",
    "vmp": "vmp",
    "mg42": "mg42",
    "kilo141": "kilo141",
    "grau556": "grau556",
    "grau": "grau556",
    "krig6": "krig6",
    "xm4": "xm4",
    "oden": "oden",
    "asval": "asval",
    "icr1": "icr1",
    "lk24": "lk24",
    "kn44": "kn44",
    "peacekeepermk2": "peacekeeper",
    "ffar1": "ffar1",
    "em2": "em2",
    "pp19bizon": "bizon",
    "bizon": "bizon",
    "rus79u": "rus79u",
    "striker45": "striker45",
    "tec9": "tec9",
    "ksp45": "ksp45",
    "pdw57": "pdw57",
    "ppsh41": "ppsh41",
    "ots9": "ots9",
    "mac10": "mac10",
    "hg40": "hg40",
    "zrg20mm": "zrg20mm",
    "arctic50": "arctic50",
    "rytecamr": "rytec",
    "xpr50": "xpr50",
    "m21ebr": "m21ebr",
    "na45": "na45",
    "holger26": "holger26",
    "bruenmk9": "bruenmk9",
    "raalmg": "raalmg",
    "dp27": "dp27",
    "r90": "r90",
    "hs0405": "hs0405",
    "jak12": "jak12",
    "hs2126": "hs2126",
    "vlkrogue": "vlkrogue",
    "so14": "so14",
    "lms": "lms",
    "spr208": "spr208",
    "kiloboltaction": "kilobolt",
    "lcar9": "lcar9",
    "machinepistol": "machinepistol",
    "50gs": "deagle",
    "deagle": "deagle",
}

SHARE_CODE_RX = re.compile(r"^[A-Za-z0-9 .-]{2,24}-[A-Za-z0-9]{6,16}$")


def norm_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def load_cache() -> dict:
    if CACHE_FILE.exists():
        try:
            return json.loads(CACHE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"urls": [], "records": {}}


def save_cache(cache: dict):
    CACHE_FILE.write_text(json.dumps(cache, indent=2), encoding="utf-8")


def fetch_html(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xml"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return resp.read().decode("utf-8", errors="ignore")


def discover_loadout_urls(cache: dict) -> list:
    found = set(cache.get("urls") or [])

    # 1. Check sitemap.xml first for complete discovery
    try:
        sm = fetch_html(f"{BASE_URL}/sitemap.xml")
        for m in re.findall(r"<loc>(https://bestloadout\.com/mobile/loadouts/[^<]+)</loc>", sm):
            if m.count("/") >= 6:
                found.add(m.rstrip("/"))
    except Exception:
        pass

    # 2. Crawl /mobile + category indexes
    index_pages = [
        f"{BASE_URL}/mobile",
        f"{BASE_URL}/mobile/loadouts/ar",
        f"{BASE_URL}/mobile/loadouts/smg",
        f"{BASE_URL}/mobile/loadouts/lmg",
        f"{BASE_URL}/mobile/loadouts/marksman",
        f"{BASE_URL}/mobile/loadouts/sniper",
        f"{BASE_URL}/mobile/loadouts/shotgun",
        f"{BASE_URL}/mobile/loadouts/pistol",
    ]
    for page_url in index_pages:
        try:
            h = fetch_html(page_url)
            for rel in re.findall(r'href="(/mobile/loadouts/[^"?#]+)"', h):
                if rel.count("/") >= 4:
                    found.add(BASE_URL + rel.rstrip("/"))
            time.sleep(0.15)
        except Exception as exc:
            print(f"  [warn] Index {page_url} skipped: {exc}", flush=True)

    urls = sorted(found)
    cache["urls"] = urls
    return urls


def parse_loadout_page(url: str, raw_html: str) -> dict:
    """Extract ONLY factual structured fields (strictly before INTEL:// prose)."""
    # Extract published date from meta or JSON-LD
    pub_m = (
        re.search(r'"datePublished"\s*:\s*"([^"]+)"', raw_html)
        or re.search(r'property="article:published_time"\s+content="([^"]+)"', raw_html)
        or re.search(r'<time[^>]+datetime="([^"]+)"', raw_html)
    )
    published_at = (pub_m.group(1)[:10] if pub_m else "")

    # Strip scripts/styles and convert to clean lines
    cleaned = re.sub(r"<script[^>]*>.*?</script>|<style[^>]*>.*?</style>", " ", raw_html, flags=re.S | re.I)
    cleaned = re.sub(r"<[^>]+>", "\n", cleaned)
    lines = [html.unescape(ln).strip() for ln in cleaned.splitlines() if ln.strip()]

    # Hard cutoff before INTEL:// so we NEVER read or store any guide prose
    cutoff = len(lines)
    for i, ln in enumerate(lines):
        if "INTEL://" in ln.upper():
            cutoff = i
            break
    header_lines = lines[:cutoff]

    share_code = ""
    title = ""
    slots = {}

    for i, ln in enumerate(header_lines):
        if ln == "Copy" and i + 1 < len(header_lines):
            cand = header_lines[i + 1].strip()
            if cand.lower() != "no code" and SHARE_CODE_RX.match(cand):
                share_code = cand
            # Title usually follows category tag right after code
            for j in range(i + 2, min(i + 6, len(header_lines))):
                if len(header_lines[j]) > 10 and "loadout" in header_lines[j].lower():
                    title = header_lines[j]
                    break

        low = ln.lower()
        if low in SLOT_MAP and i + 1 < len(header_lines):
            slot_key = SLOT_MAP[low]
            att_name = re.sub(r"\s+", " ", header_lines[i + 1]).strip()
            if (
                att_name
                and att_name.lower() not in SLOT_MAP
                and "intel://" not in att_name.lower()
                and 2 <= len(att_name) <= 48
                and not ARTIFACT_RX.search(att_name)
            ):
                slots[slot_key] = att_name

    # Fallback date from visible header line (e.g. "Dec 18, 2026")
    if not published_at:
        for ln in header_lines:
            m_dt = re.match(r"^([A-Z][a-z]{2}\s+\d{1,2},\s+\d{4})$", ln)
            if m_dt:
                try:
                    published_at = datetime.datetime.strptime(m_dt.group(1), "%b %d, %Y").strftime("%Y-%m-%d")
                    break
                except ValueError:
                    pass

    # Fallback title from <title> tag
    if not title:
        tm = re.search(r"<title>(.*?)</title>", raw_html, re.S | re.I)
        if tm:
            title = html.unescape(tm.group(1)).split("|")[0].strip()

    slug = url.rstrip("/").split("/")[-1]
    combined = f"{title} {slug}".lower()
    is_br = bool(re.search(r"\b(br|battle royale|long[- ]?range)\b", combined))
    modes = ["BR_250", "BR_300"] if is_br else ["MP"]

    return {
        "url": url,
        "slug": slug,
        "title": title,
        "publishedAt": published_at,
        "shareCode": share_code,
        "modes": modes,
        "slots": slots,
    }


def match_weapon_id(record: dict, catalog_lookup: dict) -> str:
    # 1. Try prefix before " - " in title
    title = record.get("title") or ""
    prefix = title.split(" - ")[0].split(" Loadout")[0].strip()
    nk = norm_key(prefix)
    if nk in WEAPON_ALIASES:
        return WEAPON_ALIASES[nk]
    if nk in catalog_lookup:
        return catalog_lookup[nk]

    # 2. Try matching longest known weapon key against slug/title
    slug_norm = norm_key(record.get("slug") or "")
    for alias, wid in sorted(WEAPON_ALIASES.items(), key=lambda x: len(x[0]), reverse=True):
        if slug_norm.startswith(alias) or nk.startswith(alias):
            return wid
    for cname, wid in sorted(catalog_lookup.items(), key=lambda x: len(x[0]), reverse=True):
        if len(cname) >= 3 and (slug_norm.startswith(cname) or nk.startswith(cname)):
            return wid
    return ""


def normalize_att_display(name: str) -> str:
    s = re.sub(r"\bDOT\b", "Dot", name)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def resolve_or_add_attachment(weapon: dict, slot: str, raw_name: str, infobox_db: dict, allow_add: bool) -> str:
    pool = weapon.setdefault("attachments", {}).setdefault(slot, [])
    target_norm = norm_key(raw_name)

    # 1. Exact or normalized match
    for a in pool:
        if norm_key(a.get("name", "")) == target_norm:
            return a["id"]

    # 2. Substring fuzzy match (e.g. "OWC Ranger" vs "OWC Ranger Barrel")
    for a in pool:
        an = norm_key(a.get("name", ""))
        if len(target_norm) >= 5 and (target_norm in an or an in target_norm):
            return a["id"]

    if not allow_add:
        return ""

    # 3. Cleanly add real attachment if it respects ecosystem rules
    eco = weapon.get("ecosystem", "classic_codm")
    clean_name = normalize_att_display(raw_name)
    if eco in NON_CLASSIC_ECOSYSTEMS and FORBIDDEN_CLASSIC_RX.search(clean_name):
        return ""
    if ARTIFACT_RX.search(clean_name) or len(clean_name) < 2 or len(clean_name) > 48:
        return ""

    att_obj = build_attachment_obj(weapon["id"], slot, clean_name, infobox_db)
    # Prevent duplicate IDs
    existing_ids = {a["id"] for a in pool}
    if att_obj["id"] in existing_ids:
        att_obj["id"] = f"{att_obj['id']}_bl"
    pool.append(att_obj)
    return att_obj["id"]


def has_slot_conflicts(weapon: dict, equipped: dict) -> bool:
    for slot, aid in equipped.items():
        att = next((a for a in weapon.get("attachments", {}).get(slot, []) if a["id"] == aid), None)
        if not att:
            return True
        for c_slot in att.get("conflictsWith") or []:
            if c_slot in equipped:
                return True
    return False


def main():
    cache = load_cache()
    wiki_cache = load_wiki_cache()
    infobox_db = build_infobox_db(wiki_cache)

    catalog = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    index_entries = json.loads(INDEX_FILE.read_text(encoding="utf-8")).get("weapons", [])
    override_files = {e["id"]: ROOT / e["file"].lstrip("./") for e in index_entries}

    catalog_by_id = {w["id"]: w for w in catalog.get("weapons", [])}
    catalog_lookup = {norm_key(w["name"]): w["id"] for w in catalog.get("weapons", [])}
    for w in catalog.get("weapons", []):
        catalog_lookup[norm_key(w["id"])] = w["id"]

    print("=== Step 1: Discovering BestLoadout CODM loadouts ===", flush=True)
    urls = discover_loadout_urls(cache)
    print(f"  Discovered {len(urls)} loadout URLs", flush=True)

    records_cache = cache.setdefault("records", {})
    to_fetch = [u for u in urls if u not in records_cache or len(records_cache[u].get("slots") or {}) < 5]
    fetched_new = 0

    def _fetch_one(u):
        raw_html = fetch_html(u)
        return u, parse_loadout_page(u, raw_html)

    if to_fetch:
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
            futs = [ex.submit(_fetch_one, u) for u in to_fetch]
            for fut in concurrent.futures.as_completed(futs):
                try:
                    u, rec = fut.result()
                    records_cache[u] = rec
                    fetched_new += 1
                except Exception as exc:
                    print(f"  [warn] Fetch failed: {exc}", flush=True)

    save_cache(cache)
    print(f"  Fetched {fetched_new} new pages (total cached factual records: {len(records_cache)})", flush=True)

    # Sort newest first so most recent build wins per weapon + mode
    all_records = sorted(
        records_cache.values(),
        key=lambda r: (r.get("publishedAt") or "0000-00-00", bool(r.get("shareCode"))),
        reverse=True,
    )

    matched_catalog = 0
    codes_added_overrides = 0
    codes_added_catalog = 0
    skipped = []

    for rec in all_records:
        raw_slots = rec.get("slots") or {}
        if len(raw_slots) != 5:
            skipped.append((rec.get("slug"), f"only {len(raw_slots)} slots"))
            continue

        wid = match_weapon_id(rec, catalog_lookup)
        if not wid or wid not in catalog_by_id:
            skipped.append((rec.get("slug"), "unmatched weapon"))
            continue

        # Handle the 22 hand-verified overrides: NEVER overwrite curated builds, only attach missing shareCode if 5 attachments match
        if wid in override_files:
            if not rec.get("shareCode"):
                continue
            ov_path = override_files[wid]
            ov = json.loads(ov_path.read_text(encoding="utf-8"))
            updated_ov = False
            for mode_id in rec["modes"]:
                pb = ov.get("perfectBuilds", {}).get(mode_id)
                if not pb or pb.get("shareCode"):
                    continue
                # Check if all 5 scraped attachments match the curated build's 5 slots
                cur_eq = pb.get("equipped") or {}
                if set(cur_eq.keys()) != set(raw_slots.keys()):
                    continue
                all_match = True
                for s, raw_att in raw_slots.items():
                    cur_att = next((a for a in ov.get("attachments", {}).get(s, []) if a["id"] == cur_eq[s]), None)
                    if not cur_att or norm_key(cur_att["name"]) != norm_key(raw_att):
                        all_match = False
                        break
                if all_match:
                    pb["shareCode"] = rec["shareCode"]
                    pb["buildSourceLabel"] = "BestLoadout"
                    pb["buildSourceUrl"] = rec["url"]
                    updated_ov = True
                    codes_added_overrides += 1
            if updated_ov:
                ov_path.write_text(json.dumps(ov, indent=2) + "\n", encoding="utf-8")
            continue

        # Handle the other 84 catalog weapons
        w = catalog_by_id[wid]
        pbuilds = w.setdefault("perfectBuilds", {})
        for mode_id in rec["modes"]:
            if mode_id in pbuilds and pbuilds[mode_id].get("verified"):
                continue  # Already got a newer verified build for this mode

            resolved_eq = {}
            ok = True
            for s, raw_att in raw_slots.items():
                aid = resolve_or_add_attachment(w, s, raw_att, infobox_db, allow_add=True)
                if not aid:
                    ok = False
                    break
                resolved_eq[s] = aid

            if not ok or len(resolved_eq) != 5 or has_slot_conflicts(w, resolved_eq):
                skipped.append((rec.get("slug"), f"{wid}:{mode_id} resolution/conflict skip"))
                continue

            pb_obj = {
                "verified": True,
                "equipped": resolved_eq,
                "why": f"Verified {mode_id.replace('_', ' ')} 5-attachment loadout sourced from BestLoadout.",
                "buildSourceLabel": "BestLoadout",
                "buildSourceUrl": rec["url"],
            }
            if rec.get("shareCode"):
                pb_obj["shareCode"] = rec["shareCode"]
                codes_added_catalog += 1

            pbuilds[mode_id] = pb_obj
            w["verifiedBuild"] = True
            matched_catalog += 1

    CATALOG_FILE.write_text(json.dumps(catalog, indent=2) + "\n", encoding="utf-8")

    # Summary counts
    total_verified_weapons = len(override_files) + sum(
        1 for w in catalog.get("weapons", []) if w["id"] not in override_files and w.get("verifiedBuild")
    )
    total_share_codes = 0
    for wid, p in override_files.items():
        d = json.loads(p.read_text(encoding="utf-8"))
        if any(pb.get("shareCode") for pb in (d.get("perfectBuilds") or {}).values()):
            total_share_codes += 1
    for w in catalog.get("weapons", []):
        if w["id"] not in override_files and any(pb.get("shareCode") for pb in (w.get("perfectBuilds") or {}).values()):
            total_share_codes += 1

    print("\n=== BestLoadout Sync Summary ===", flush=True)
    print(f"  Total loadouts fetched/cached:      {len(records_cache)}")
    print(f"  Catalog weapon-mode builds added:   {matched_catalog}")
    print(f"  Share codes attached (overrides):   {codes_added_overrides}")
    print(f"  Share codes attached (catalog):     {codes_added_catalog}")
    print(f"  Total verified weapons (of 106):    {total_verified_weapons}")
    print(f"  Weapons with CODM Share Codes:      {total_share_codes}")
    print(f"  Skipped/unmatched entries:          {len(skipped)}")
    for slug, reason in skipped[:15]:
        print(f"    - {slug}: {reason}")


if __name__ == "__main__":
    main()
