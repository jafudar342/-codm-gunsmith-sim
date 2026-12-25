#!/usr/bin/env python3
"""
Validate index.html relative asset paths, ES module imports, and DOM ID integrity.
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> int:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    ids = set(re.findall(r'id="([^"]+)"', html))
    rel_paths = re.findall(r'(?:href|src)="(\./[^"]+)"', html)

    for rp in rel_paths:
        if not (ROOT / rp[2:]).exists():
            print(f"ERROR: Missing index.html relative path: {rp}", file=sys.stderr)
            return 1

    js_files = [
        "js/ballistics.js",
        "js/optimizer.js",
        "js/viewer3d.js",
        "js/simulator2d.js",
        "js/audioEngine.js",
        "js/liveRange.js",
        "js/app.js"
    ]

    for fname in js_files:
        p = ROOT / fname
        if not p.exists():
            print(f"ERROR: Missing JS module: {fname}", file=sys.stderr)
            return 1
        txt = p.read_text(encoding="utf-8")
        imports = re.findall(r"from\s+'(\./[^']+)'", txt)
        for imp in imports:
            target = (p.parent / imp).resolve()
            if not target.exists():
                print(f"ERROR: Missing import {imp} in {fname}", file=sys.stderr)
                return 1
        if fname == "js/app.js":
            refs = re.findall(r"getElementById\('([^']+)'\)", txt)
            missing = [r for r in refs if r not in ids]
            if missing:
                print(f"ERROR: Missing DOM IDs in index.html: {missing}", file=sys.stderr)
                return 1
            print(f"[ok] app.js DOM IDs verified: {len(refs)}/{len(refs)}")

    print(f"[ok] index.html relative paths verified: {rel_paths}")
    print(f"[ok] All {len(js_files)} JS modules & imports verified")
    print("JS CHECK: PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
