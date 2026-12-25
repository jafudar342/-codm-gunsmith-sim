#!/usr/bin/env python3
"""
Pre-commit & repository security/confidentiality audit script.
Loads ./Sketchfabapi.txt in memory ONLY (never prints or logs it) and scans
tracked files + git history for forbidden files, exact token matches, secrets,
personal emails, and hardcoded local Windows user paths.
"""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOKEN_FILE = ROOT / "Sketchfabapi.txt"

TEXT_EXTS = {".html", ".css", ".js", ".json", ".md", ".py", ".yml", ".yaml", ".txt", ""}

PATTERNS = {
    "windows_path": re.compile(r"[A-Za-z]:\\Users\\[^\s`\"'<>]+", re.IGNORECASE),
    "email": re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"),
    "api_token_header": re.compile(
        r"(Bearer\s+[A-Za-z0-9._-]{16,}|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|Token\s+[a-f0-9]{20,})"
    ),
}


def load_local_token() -> str:
    if not TOKEN_FILE.exists():
        return ""
    raw = TOKEN_FILE.read_text(encoding="utf-8", errors="ignore").strip()
    if "=" in raw:
        raw = raw.split("=", 1)[1].strip()
    return raw.strip('"').strip("'").strip()


def main() -> int:
    token = load_local_token()
    tracked = subprocess.check_output(["git", "ls-files"], cwd=ROOT, text=True).splitlines()

    forbidden = [
        f for f in tracked
        if any(bad in f.lower() for bad in ("sketchfabapi", ".env", ".pem", ".key"))
    ]

    findings = []
    for rel in tracked:
        p = ROOT / rel
        if not p.is_file():
            continue
        if p.suffix.lower() not in TEXT_EXTS and p.name != ".gitignore":
            continue
        content = p.read_text(encoding="utf-8", errors="ignore")

        if token and len(token) >= 12 and token in content:
            findings.append((rel, "EXACT_SKETCHFAB_TOKEN_MATCH", "<redacted>"))

        for pname, rx in PATTERNS.items():
            for m in rx.finditer(content):
                val = m.group(0)
                if pname == "email" and val.endswith("@users.noreply.github.com"):
                    continue
                if pname == "windows_path" and val.lower() in ("c:\\users\\...", "c:\\users\\"):
                    continue
                findings.append((rel, pname, val[:48]))

    git_log_stat = subprocess.check_output(["git", "log", "--all", "--stat"], cwd=ROOT, text=True, errors="ignore")
    hist_bad = [
        ln.strip() for ln in git_log_stat.splitlines()
        if "sketchfabapi" in ln.lower() or ".env" in ln.lower()
    ]

    token_in_hist = False
    if token and len(token) >= 12:
        git_log_p = subprocess.check_output(["git", "log", "--all", "-p"], cwd=ROOT, text=True, errors="ignore")
        token_in_hist = token in git_log_p

    print(f"Tracked files scanned: {len(tracked)}")
    print(f"Forbidden tracked files: {forbidden}")
    print(f"Tracked content findings: {len(findings)}")
    for item in findings:
        print("  FINDING:", item)
    print(f"History forbidden files: {hist_bad}")
    print(f"Exact token in git history: {token_in_hist}")

    if forbidden or findings or hist_bad or token_in_hist:
        print("SECURITY AUDIT: FAILED")
        return 1

    print("SECURITY AUDIT: PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
