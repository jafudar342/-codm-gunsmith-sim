#!/usr/bin/env python3
"""
Query the public Call of Duty Wiki MediaWiki API for real Call of Duty: Mobile
Gunsmith attachment lists per slot. Falls back strictly to the weapon's true
ecosystem family (classic_codm, mw19, bocw, vanguard, mw2_mw3) and marks
"attachmentsSource": "wiki" vs "ecosystem_fallback" transparently.
Uses Python stdlib only.
"""

import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG_FILE = ROOT / "data" / "weapons_catalog.json"
POOLS_FILE = ROOT / "data" / "attachments_pool.json"
WIKI_API = "https://callofduty.fandom.com/api.php"

SLOT_HEADERS = {
    "muzzle": "muzzle",
    "barrel": "barrel",
    "optic": "optic",
    "stock": "stock",
    "perk": "perk",
    "laser": "laser",
    "underbarrel": "underbarrel",
    "ammunition": "ammunition",
    "rear grip": "rear_grip"
}


def fetch_wikitext(page_title: str) -> str:
    params = urllib.parse.urlencode({
        "action": "parse",
        "page": page_title,
        "prop": "wikitext",
        "format": "json"
    })
    req = urllib.request.Request(
        f"{WIKI_API}?{params}",
        headers={"User-Agent": "CODM-Gunsmith-Sim/2.0 (static wiki sync)"}
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data.get("parse", {}).get("wikitext", {}).get("*", "")


def parse_codm_attachments(wikitext: str) -> dict:
    if not wikitext:
        return {}
    # Narrow down to Call of Duty: Mobile section if present
    m = re.search(r"==\s*Call of Duty: Mobile\s*==(.*?)(?:\n==[^=]|$)", wikitext, re.S | re.I)
    section = m.group(1) if m else wikitext

    found = {}
    current_slot = None
    for line in section.splitlines():
        hdr = re.match(r"^===+\s*([^=]+?)\s*===+$", line.strip())
        if hdr:
            key = hdr.group(1).strip().lower()
            current_slot = SLOT_HEADERS.get(key)
            continue
        if current_slot:
            bullet = re.match(r"^\*\s*\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|^\*\s*([A-Za-z0-9.\"' /+-]{3,48})", line.strip())
            if bullet:
                name = (bullet.group(2) or bullet.group(1) or bullet.group(3) or "").strip()
                if name and len(name) <= 48:
                    found.setdefault(current_slot, [])
                    if name not in found[current_slot]:
                        found[current_slot].append(name)
    return found


def main():
    if not CATALOG_FILE.exists():
        print("Missing weapons_catalog.json", file=sys.stderr)
        sys.exit(1)

    catalog = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    targets = sys.argv[1:]  # optional weapon IDs to sync; default: dry summary
    if not targets:
        print("Usage: python scripts/sync_wiki_attachments.py <weapon_id> [...]")
        print("Example: python scripts/sync_wiki_attachments.py krig6 ffar1")
        return

    updated = 0
    for w in catalog.get("weapons", []):
        if w["id"] not in targets:
            continue
        print(f"[{w['id']}] Querying CoD Wiki for '{w['name']}'...")
        try:
            wt = fetch_wikitext(w["name"])
            parsed = parse_codm_attachments(wt)
            if len(parsed) >= 3:
                w["wikiAttachments"] = parsed
                w["attachmentsSource"] = "wiki"
                updated += 1
                print(f"  [ok] Found {sum(len(v) for v in parsed.values())} attachments across {len(parsed)} slots")
            else:
                w["attachmentsSource"] = "ecosystem_fallback"
                print(f"  [fallback] No CODM gunsmith section found; keeping ecosystem '{w.get('ecosystem', 'classic_codm')}'")
        except Exception as exc:
            w["attachmentsSource"] = "ecosystem_fallback"
            print(f"  [fallback] Wiki request skipped ({exc}); keeping ecosystem '{w.get('ecosystem', 'classic_codm')}'")

    if updated > 0:
        CATALOG_FILE.write_text(json.dumps(catalog, indent=2) + "\n", encoding="utf-8")
        print(f"Updated {updated} weapon(s) in {CATALOG_FILE.name}")


if __name__ == "__main__":
    main()
