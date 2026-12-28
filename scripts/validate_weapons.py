#!/usr/bin/env python3
"""
Strict automated validator for all CODM Gunsmith weapons (catalog + verified overrides).
Asserts:
1) Valid numeric baseStats (magSize > 0, rpm > 0, adsTimeMs > 0, damageRanges non-empty).
2) Valid attachment schema (valid slot, non-empty id & name, finite numeric modifiers).
3) ZERO Cold War / Vanguard / MWII-MWIII weapons contain forbidden RTC/OWC/MIP/YKM prefixes.
4) Every perfectBuild has <= 5 attachments, 100% valid IDs on that weapon, and ZERO conflict violations.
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


def is_valid_num(val) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val)


def validate_weapon(w: dict, source_label: str, errors: list):
    wid = w.get("id", "?")
    eco = w.get("ecosystem", "classic_codm")
    bs = w.get("baseStats") or {}

    for key in ("magSize", "rpm", "adsTimeMs", "sprintToFireMs", "reloadTimeMs", "bulletSpeedMs"):
        if not is_valid_num(bs.get(key)) or bs[key] <= 0:
            errors.append(f"[{source_label}:{wid}] Invalid baseStats.{key}: {bs.get(key)}")

    dr = w.get("damageRanges") or []
    if not isinstance(dr, list) or len(dr) == 0:
        errors.append(f"[{source_label}:{wid}] Empty damageRanges")
    else:
        for seg in dr:
            if not is_valid_num(seg.get("damage")) or seg["damage"] <= 0:
                errors.append(f"[{source_label}:{wid}] Invalid damageRanges segment: {seg}")

    attachments = w.get("attachments") or {}
    att_by_slot = {}

    for slot, pool in attachments.items():
        if slot not in VALID_SLOTS:
            errors.append(f"[{source_label}:{wid}] Invalid attachment slot: {slot}")
            continue
        if not isinstance(pool, list):
            errors.append(f"[{source_label}:{wid}] Slot {slot} is not a list")
            continue

        att_by_slot[slot] = {}
        for att in pool:
            aid = att.get("id")
            name = att.get("name")
            if not aid or not name:
                errors.append(f"[{source_label}:{wid}:{slot}] Attachment missing id or name")
                continue

            if eco in NON_CLASSIC_ECOSYSTEMS and FORBIDDEN_PREFIX_RX.search(name):
                errors.append(
                    f"[{source_label}:{wid}] Forbidden classic prefix in {eco} weapon attachment: '{name}'"
                )

            mods = att.get("modifiers") or {}
            for mk, mv in mods.items():
                if mk == "silenced":
                    continue
                if not is_valid_num(mv):
                    errors.append(f"[{source_label}:{wid}:{aid}] Non-numeric modifier {mk}={mv}")

            att_by_slot[slot][aid] = att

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
            wiki_count += 1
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
        for e in errors[:30]:
            print("  -", e, file=sys.stderr)
        return 1

    print("WEAPON VALIDATION: PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
