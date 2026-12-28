#!/usr/bin/env python3
"""
Diagnostic audit across all 106 weapons (22 verified overrides + 84 catalog weapons).
Reports populated slots, total attachments, raw wiki artifacts, duplicates,
zero-stat non-optic attachments, and unmatched fallback weapons.
"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG_FILE = ROOT / "data" / "weapons_catalog.json"
POOLS_FILE = ROOT / "data" / "attachments_pool.json"
INDEX_FILE = ROOT / "data" / "weapons" / "index.json"

ARTIFACT_RX = re.compile(r"(\[\[|\]\]|\{\{|\}\}|<|>|\[\d+\]|only\)|\bedit\b)", re.I)


def run_diagnostic():
    pools = json.loads(POOLS_FILE.read_text(encoding="utf-8")).get("ecosystems", {})
    catalog = json.loads(CATALOG_FILE.read_text(encoding="utf-8")).get("weapons", [])
    index = json.loads(INDEX_FILE.read_text(encoding="utf-8")).get("weapons", [])

    overrides = {}
    for entry in index:
        rel = entry["file"].lstrip("./")
        overrides[entry["id"]] = json.loads((ROOT / rel).read_text(encoding="utf-8"))

    low_slots = 0
    low_atts = 0
    artifact_count = 0
    dup_count = 0
    zero_stat_count = 0
    total_slots_sum = 0
    total_atts_sum = 0
    wiki_matched = 0
    fallback_ids = []

    for cw in catalog:
        wid = cw["id"]
        if wid in overrides:
            w = overrides[wid]
            atts = w.get("attachments") or {}
            wiki_matched += 1
        else:
            w = cw
            if cw.get("attachmentsSource") == "cod_wiki":
                atts = cw["attachments"]
                wiki_matched += 1
            else:
                atts = cw.get("attachments") or pools.get(cw.get("ecosystem", "classic_codm"), pools.get("classic_codm", {})).get(cw.get("attachmentPool") or cw.get("archetype") or "AR", {})
                fallback_ids.append(f"{wid} ({cw['name']})")

        pop_slots = sum(1 for v in atts.values() if isinstance(v, list) and len(v) > 0)
        tot_atts = sum(len(v) for v in atts.values() if isinstance(v, list))
        total_slots_sum += pop_slots
        total_atts_sum += tot_atts

        if pop_slots < 6:
            low_slots += 1
        if tot_atts < 15:
            low_atts += 1

        for slot, items in atts.items():
            if not isinstance(items, list):
                continue
            seen = set()
            for a in items:
                name = a.get("name", "")
                if ARTIFACT_RX.search(name) or len(name) < 2 or len(name) > 54:
                    artifact_count += 1
                low = name.strip().lower()
                if low in seen:
                    dup_count += 1
                seen.add(low)

                mods = a.get("modifiers") or {}
                has_effect = any(
                    (isinstance(v, bool) and v)
                    or (isinstance(v, (int, float)) and not isinstance(v, bool) and v != 0)
                    or (isinstance(v, str) and bool(v))
                    for v in mods.values()
                )
                if slot != "optic" and not has_effect:
                    zero_stat_count += 1

    n = len(catalog)
    print("=== WEAPON ATTACHMENT DIAGNOSTIC ===")
    print(f"Total weapons:                     {n}")
    print(f"Verified + Wiki-synced coverage:   {wiki_matched}/{n} ({wiki_matched / n * 100:.1f}%)")
    print(f"Avg populated slots / weapon:      {total_slots_sum / n:.2f}")
    print(f"Avg total attachments / weapon:    {total_atts_sum / n:.2f}")
    print(f"Weapons with < 6 populated slots:  {low_slots}")
    print(f"Weapons with < 15 attachments:     {low_atts}")
    print(f"Raw wiki artifacts / weird names:  {artifact_count}")
    print(f"Duplicate names in same slot:      {dup_count}")
    print(f"Zero-stat non-optic attachments:   {zero_stat_count}")
    print(f"Unmatched fallback weapons ({len(fallback_ids)}):")
    for fid in fallback_ids:
        print(f"  - {fid}")


if __name__ == "__main__":
    run_diagnostic()
