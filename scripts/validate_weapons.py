#!/usr/bin/env python3
"""
Strict automated validator for all 106 CODM Gunsmith weapons (verified overrides + catalog).
Hard assertions (exits non-zero if ANY fail):
1) Every AR/SMG/LMG/Marksman >= 7 slots & >= 18 attachments; Sniper/Shotgun >= 6 slots & >= 18; Pistol >= 5 slots & >= 12.
2) 0 raw wiki artifacts ([[, ]], {{, }}, <, >, [1], only), edit) and 0 duplicate names in same slot.
3) 0 do-nothing attachments: every non-optic has >= 1 non-zero modifier or gameplay effect; every optic has sightType.
4) 0 invalid mag sizes: every Ammunition attachment produces a finite positive magSize.
5) 0 ecosystem leaks: zero OWC/RTC/MIP/YKM prefixes on BOCW, Vanguard, or MWII/MWIII weapons.
6) 100% valid perfectBuild references and 0 conflict violations.
"""

import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG_FILE = ROOT / "data" / "weapons_catalog.json"
POOLS_FILE = ROOT / "data" / "attachments_pool.json"
INDEX_FILE = ROOT / "data" / "weapons" / "index.json"

VALID_SLOTS = {
    "muzzle", "barrel", "optic", "stock", "perk",
    "laser", "underbarrel", "ammunition", "rear_grip"
}
NON_CLASSIC_ECOSYSTEMS = {"bocw", "vanguard", "mw2_mw3"}
FORBIDDEN_PREFIX_RX = re.compile(r"\b(RTC|OWC|MIP|YKM)\b", re.IGNORECASE)
ARTIFACT_RX = re.compile(r"(\[\[|\]\]|\{\{|\}\}|<|>|\[\d+\]|only\)|\bedit\b)", re.I)

MIN_SLOTS_BY_CLASS = {
    "AR": 7, "SMG": 7, "LMG": 7, "MARKSMAN": 7,
    "SNIPER": 6, "SHOTGUN": 6, "PISTOL": 5
}
MIN_ATTS_BY_CLASS = {
    "AR": 18, "SMG": 18, "LMG": 18, "MARKSMAN": 18,
    "SNIPER": 18, "SHOTGUN": 18, "PISTOL": 12
}


def is_valid_num(val) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val)


def validate_weapon(w: dict, source_label: str, errors: list):
    wid = w.get("id", "?")
    eco = w.get("ecosystem", "classic_codm")
    arch = w.get("archetype", "AR")
    bs = w.get("baseStats") or {}

    for key in ("magSize", "rpm", "adsTimeMs", "sprintToFireMs", "reloadTimeMs", "bulletSpeedMs"):
        if not is_valid_num(bs.get(key)) or bs[key] <= 0:
            errors.append(f"[{source_label}:{wid}] Invalid baseStats.{key}: {bs.get(key)}")

    base_mag = bs.get("magSize", 30)
    dr = w.get("damageRanges") or []
    if not isinstance(dr, list) or len(dr) == 0:
        errors.append(f"[{source_label}:{wid}] Empty damageRanges")
    else:
        for seg in dr:
            if not is_valid_num(seg.get("damage")) or seg["damage"] <= 0:
                errors.append(f"[{source_label}:{wid}] Invalid damageRanges segment: {seg}")

    attachments = w.get("attachments") or {}
    att_by_slot = {}
    populated_slots = 0
    total_atts = 0

    for slot, pool in attachments.items():
        if slot not in VALID_SLOTS:
            errors.append(f"[{source_label}:{wid}] Invalid attachment slot: {slot}")
            continue
        if not isinstance(pool, list):
            errors.append(f"[{source_label}:{wid}] Slot {slot} is not a list")
            continue

        if len(pool) > 0:
            populated_slots += 1
        total_atts += len(pool)
        att_by_slot[slot] = {}
        seen_names = set()

        for att in pool:
            aid = att.get("id")
            name = att.get("name") or ""
            if not aid or not name:
                errors.append(f"[{source_label}:{wid}:{slot}] Attachment missing id or name")
                continue

            if ARTIFACT_RX.search(name):
                errors.append(f"[{source_label}:{wid}:{slot}] Raw wiki artifact in name: '{name}'")

            low_name = name.strip().lower()
            if low_name in seen_names:
                errors.append(f"[{source_label}:{wid}:{slot}] Duplicate attachment name: '{name}'")
            seen_names.add(low_name)

            if eco in NON_CLASSIC_ECOSYSTEMS and FORBIDDEN_PREFIX_RX.search(name):
                errors.append(
                    f"[{source_label}:{wid}] Forbidden classic prefix in {eco} weapon attachment: '{name}'"
                )

            mods = att.get("modifiers") or {}
            for mk, mv in mods.items():
                if mk in ("silenced", "perkEffect"):
                    continue
                if not is_valid_num(mv):
                    errors.append(f"[{source_label}:{wid}:{aid}] Non-numeric modifier {mk}={mv}")

            if slot == "optic":
                if att.get("sightType") not in ("reddot", "holo", "sniper"):
                    errors.append(f"[{source_label}:{wid}:{aid}] Optic missing valid sightType")
            else:
                has_eff = any(
                    (isinstance(v, bool) and v)
                    or (isinstance(v, (int, float)) and not isinstance(v, bool) and v != 0)
                    or (isinstance(v, str) and bool(v))
                    for v in mods.values()
                )
                if not has_eff:
                    errors.append(f"[{source_label}:{wid}:{aid}] Do-nothing attachment (0 stat modifiers)")

            if slot == "ammunition":
                mag_set = mods.get("magSizeSet")
                mag_delta = mods.get("magSizeDelta", mods.get("magSizeAdd", 0))
                final_mag = mag_set if is_valid_num(mag_set) else (base_mag + mag_delta)
                if not is_valid_num(final_mag) or final_mag <= 0:
                    errors.append(f"[{source_label}:{wid}:{aid}] Invalid resulting magSize={final_mag}")

            att_by_slot[slot][aid] = att

    min_slots = MIN_SLOTS_BY_CLASS.get(arch, 6)
    min_atts = MIN_ATTS_BY_CLASS.get(arch, 18)
    if populated_slots < min_slots:
        errors.append(f"[{source_label}:{wid}] Only {populated_slots} populated slots (min {min_slots} for {arch})")
    if total_atts < min_atts:
        errors.append(f"[{source_label}:{wid}] Only {total_atts} total attachments (min {min_atts} for {arch})")

    # Validate perfectBuilds
    pbuilds = w.get("perfectBuilds") or {}
    for mode_id, pb in pbuilds.items():
        eq = pb.get("equipped") or {}
        if len(eq) > 5:
            errors.append(f"[{source_label}:{wid}] perfectBuilds.{mode_id} has >5 attachments ({len(eq)})")
        for slot, aid in eq.items():
            if slot not in att_by_slot or aid not in att_by_slot[slot]:
                errors.append(f"[{source_label}:{wid}] perfectBuilds.{mode_id} references unknown {slot}:{aid}")
                continue
            att = att_by_slot[slot][aid]
            for c_slot in att.get("conflictsWith") or []:
                if c_slot in eq:
                    errors.append(
                        f"[{source_label}:{wid}] perfectBuilds.{mode_id} conflict violation: {slot}({aid}) conflicts with {c_slot}"
                    )


def main() -> int:
    errors = []

    pools = json.loads(POOLS_FILE.read_text(encoding="utf-8")).get("ecosystems", {})
    catalog = json.loads(CATALOG_FILE.read_text(encoding="utf-8")).get("weapons", [])
    index = json.loads(INDEX_FILE.read_text(encoding="utf-8")).get("weapons", [])

    override_map = {}
    for entry in index:
        rel = entry["file"].lstrip("./")
        data = json.loads((ROOT / rel).read_text(encoding="utf-8"))
        override_map[entry["id"]] = data
        validate_weapon(data, "override", errors)

    wiki_count = 0
    fallback_count = 0
    for cw in catalog:
        if cw["id"] in override_map:
            continue
        resolved = dict(cw)
        if cw.get("attachments"):
            if cw.get("attachmentsSource") == "cod_wiki":
                wiki_count += 1
            else:
                fallback_count += 1
        else:
            eco = cw.get("ecosystem", "classic_codm")
            ckey = cw.get("attachmentPool") or cw.get("archetype") or "AR"
            resolved["attachments"] = pools.get(eco, pools.get("classic_codm", {})).get(ckey, {})
            fallback_count += 1
        validate_weapon(resolved, "catalog", errors)

    print(
        f"Validated {len(override_map)} verified overrides + {wiki_count} wiki-synced + {fallback_count} ecosystem fallback = {len(catalog)} total."
    )
    if errors:
        print(f"VALIDATION ERRORS ({len(errors)}):", file=sys.stderr)
        for e in errors[:40]:
            print("  -", e, file=sys.stderr)
        return 1

    print("WEAPON VALIDATION: PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
