#!/usr/bin/env python3
"""
Fetch free downloadable PBR 3D weapon, archetype, and attachment models from Sketchfab API v3,
save them under ./assets/models/, update manifests, and generate ./CREDITS.md.
Reads token from ./Sketchfabapi.txt (never prints or logs the token).
"""

import io
import json
import sys
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOKEN_FILE = ROOT / "Sketchfabapi.txt"
ASSETS_DIR = ROOT / "assets" / "models"
ARCHETYPES_DIR = ASSETS_DIR / "archetypes"
ATTACHMENTS_DIR = ASSETS_DIR / "attachments"
WEAPONS_DATA_DIR = ROOT / "data" / "weapons"
ATTACHMENTS_MANIFEST = ROOT / "data" / "attachments_models.json"
ARCHETYPES_MANIFEST = ROOT / "data" / "archetypes_manifest.json"
CREDITS_FILE = ROOT / "CREDITS.md"

API_BASE = "https://api.sketchfab.com/v3"
MAX_DOWNLOAD_BYTES = 18 * 1024 * 1024  # 18 MB ceiling; prefer < 5 MB

BAD_TITLE_KEYWORDS = (
    "minecraft", "roblox", "voxel", "lego", "pixel", "cartoon", "chibi",
    "anime", "stylized", "lowpoly", "low-poly", "low poly", "pack", "bundle",
    "collection", "skin", "toy", "nerf", "water gun", "sketch", "character",
    "soldier", "hands", "fps arms", "rigged arms", "animated arms",
    "crate", "box", "case", "ammo", "bullet", "magazine only", "bipod only"
)

ARCHETYPE_TARGETS = [
    {
        "id": "ak",
        "label": "AK Platform (AK-47 / AK117 / KN-44)",
        "queries": ["AK-47 assault rifle", "AK47 rifle", "AK-74 tactical"],
        "prefer_keywords": ["ak-47", "ak47", "ak74", "ak-74", "kalashnikov", "rifle"]
    },
    {
        "id": "scar",
        "label": "SCAR Heavy AR (DR-H / Heavy Rifle)",
        "queries": ["FN SCAR rifle", "SCAR-H", "SCAR-L assault rifle"],
        "prefer_keywords": ["scar", "fn", "heavy", "rifle"]
    },
    {
        "id": "bullpup",
        "label": "Bullpup AR (BP50 / Type 25 / FFAR 1)",
        "queries": ["Steyr AUG rifle", "FAMAS rifle", "FN F2000 bullpup"],
        "prefer_keywords": ["aug", "famas", "f2000", "bullpup", "tavor", "rifle"]
    },
    {
        "id": "vector",
        "label": "Compact SMG (Fennec / Switchblade / MAC-10)",
        "queries": ["Kriss Vector SMG", "Kriss Vector", "MP7 submachine gun"],
        "prefer_keywords": ["vector", "kriss", "mp7", "smg", "submachine"]
    },
    {
        "id": "p90",
        "label": "P90 PDW (CBR4 / FSS Hurricane)",
        "queries": ["FN P90", "P90 SMG", "P90 submachine gun"],
        "prefer_keywords": ["p90", "fn", "pdw", "smg"]
    },
    {
        "id": "lmg",
        "label": "Light Machine Gun (MG42 / Holger 26 / PKM)",
        "queries": ["M249 SAW LMG", "MG42 machine gun", "PKM machine gun"],
        "prefer_keywords": ["m249", "mg42", "pkm", "lmg", "machine gun", "saw"]
    },
    {
        "id": "shotgun",
        "label": "Tactical Shotgun (BY15 / KRM-262 / R9-0)",
        "queries": ["Remington 870 shotgun", "Benelli M4 shotgun", "tactical pump shotgun"],
        "prefer_keywords": ["870", "benelli", "m4", "shotgun", "pump", "tactical"]
    },
    {
        "id": "marksman",
        "label": "Marksman DMR (SKS / Type 63 / SO-14)",
        "queries": ["M14 EBR rifle", "SKS rifle", "MK14 DMR"],
        "prefer_keywords": ["m14", "ebr", "sks", "dmr", "marksman", "rifle"]
    },
    {
        "id": "pistol",
        "label": "Sidearm Pistol (.50 GS / L-CAR 9 / MW11)",
        "queries": ["Desert Eagle pistol", "Glock 19 pistol", "M1911 tactical pistol"],
        "prefer_keywords": ["desert eagle", "deagle", "glock", "1911", "pistol", "handgun"]
    }
]


def load_token() -> str:
    if not TOKEN_FILE.exists():
        raise FileNotFoundError(f"Missing token file: {TOKEN_FILE}")
    raw = TOKEN_FILE.read_text(encoding="utf-8").strip()
    if "=" in raw:
        raw = raw.split("=", 1)[1].strip()
    raw = raw.strip('"').strip("'").strip()
    if not raw:
        raise ValueError("Empty token in Sketchfabapi.txt")
    return raw


def api_get_json(url: str, token: str) -> dict:
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Token {token}",
            "User-Agent": "CODM-Gunsmith-Sim/2.0",
            "Accept": "application/json"
        }
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "CODM-Gunsmith-Sim/2.0"})
    with urllib.request.urlopen(req, timeout=90) as resp:
        return resp.read()


def score_candidate(model: dict, prefer_keywords: list) -> float:
    if model.get("isDownloadable") is False:
        return -9999.0

    name = (model.get("name") or "").lower()
    desc = (model.get("description") or "").lower()
    text = f"{name} {desc}"

    score = 0.0
    for bad in BAD_TITLE_KEYWORDS:
        if bad in name:
            score -= 80.0

    for kw in prefer_keywords:
        if kw in name:
            score += 28.0
        elif kw in text:
            score += 8.0

    faces = model.get("faceCount") or 0
    if 3000 <= faces <= 65000:
        score += 40.0
    elif 1200 <= faces <= 120000:
        score += 18.0
    elif faces > 200000:
        score -= 50.0

    if "pbr" in text or "game ready" in text or "game-ready" in text:
        score += 15.0

    likes = min(model.get("likeCount") or 0, 200)
    score += likes * 0.12

    archives = model.get("archives") or {}
    glb_info = archives.get("glb") or archives.get("gltf") or {}
    size = glb_info.get("size") or 0
    if size > MAX_DOWNLOAD_BYTES:
        score -= 120.0
    elif 0 < size <= 5 * 1024 * 1024:
        score += 30.0
    elif 0 < size <= 10 * 1024 * 1024:
        score += 12.0

    return score


def search_candidates(queries: list, prefer_keywords: list, token: str) -> list:
    seen = {}
    for q in queries:
        params = urllib.parse.urlencode({
            "type": "models",
            "downloadable": "true",
            "archives_flavours": "false",
            "q": q,
            "count": 20
        })
        try:
            data = api_get_json(f"{API_BASE}/search?{params}", token)
        except Exception as exc:
            print(f"  [warn] Query '{q}' failed: {exc}", flush=True)
            continue

        for m in data.get("results", []):
            uid = m.get("uid")
            if not uid or uid in seen:
                continue
            sc = score_candidate(m, prefer_keywords)
            if sc > -60:
                seen[uid] = (sc, m)

    ranked = sorted(seen.values(), key=lambda x: x[0], reverse=True)
    return [m for _, m in ranked]


def fetch_and_save_model(model: dict, target_id: str, dest_dir: Path, rel_prefix: str, token: str):
    uid = model["uid"]
    dl_info = api_get_json(f"{API_BASE}/models/{uid}/download", token)
    glb = dl_info.get("glb")
    gltf = dl_info.get("gltf")
    dest_dir.mkdir(parents=True, exist_ok=True)

    # Prefer lightweight GLB
    if glb and glb.get("url") and (glb.get("size") or 0) <= MAX_DOWNLOAD_BYTES:
        size_mb = (glb.get("size") or 0) / (1024 * 1024)
        print(f"  Downloading GLB ({size_mb:.2f} MB)...", flush=True)
        raw = download_bytes(glb["url"])
        out_path = dest_dir / f"{target_id}.glb"
        out_path.write_bytes(raw)
        return f"{rel_prefix}/{target_id}.glb"

    if gltf and gltf.get("url") and (gltf.get("size") or 0) <= MAX_DOWNLOAD_BYTES:
        size_mb = (gltf.get("size") or 0) / (1024 * 1024)
        print(f"  Downloading glTF ZIP ({size_mb:.2f} MB)...", flush=True)
        raw = download_bytes(gltf["url"])
        extract_dir = dest_dir / target_id
        extract_dir.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            for member in zf.infolist():
                member_path = (extract_dir / member.filename).resolve()
                if not str(member_path).startswith(str(extract_dir.resolve())):
                    continue
                if member.is_dir():
                    member_path.mkdir(parents=True, exist_ok=True)
                else:
                    member_path.parent.mkdir(parents=True, exist_ok=True)
                    with zf.open(member) as src, open(member_path, "wb") as dst:
                        dst.write(src.read())
        gltf_files = list(extract_dir.rglob("scene.gltf")) or list(extract_dir.rglob("*.gltf"))
        if not gltf_files:
            raise RuntimeError("No .gltf found in zip")
        return f"./{gltf_files[0].relative_to(ROOT).as_posix()}"

    raise RuntimeError("Archive exceeds size cap or unavailable")


def extract_credit(model: dict) -> dict:
    user = model.get("user") or {}
    lic = model.get("license") or {}
    return {
        "title": model.get("name") or "Untitled Model",
        "author": user.get("displayName") or user.get("username") or "Unknown Artist",
        "url": model.get("viewerUrl") or f"https://sketchfab.com/3d-models/{model.get('uid')}",
        "license": lic.get("label") or lic.get("slug") or "CC-BY"
    }


def regenerate_credits(arch_manifest: dict):
    lines = [
        "# 3D Model Credits & Attributions",
        "",
        "All 3D weapon, class archetype, and attachment models below were sourced from [Sketchfab](https://sketchfab.com/) under Creative Commons licenses.",
        "",
        "## Dedicated Weapon Models",
        ""
    ]
    for wf in sorted(WEAPONS_DATA_DIR.glob("*.json")):
        if wf.name == "index.json":
            continue
        data = json.loads(wf.read_text(encoding="utf-8"))
        cr = data.get("modelCredit")
        if cr:
            lines.append(
                f"- **{data.get('name', wf.stem)}** (`{wf.stem}`): [{cr['title']}]({cr['url']}) by **{cr['author']}** — License: `{cr['license']}` (`{data.get('modelUrl', '')}`)"
            )

    lines.extend(["", "## Class Archetype Models", ""])
    for aid, entry in arch_manifest.get("archetypes", {}).items():
        cr = entry.get("credit")
        if cr:
            lines.append(
                f"- **{entry.get('label', aid)}** (`{aid}`): [{cr['title']}]({cr['url']}) by **{cr['author']}** — License: `{cr['license']}` (`{entry.get('modelUrl', '')}`)"
            )

    lines.extend(["", "## Attachment Models", ""])
    if ATTACHMENTS_MANIFEST.exists():
        att_data = json.loads(ATTACHMENTS_MANIFEST.read_text(encoding="utf-8"))
        seen = set()
        for entry in att_data.get("attachments", {}).values():
            aid = entry.get("id")
            if not aid or aid in seen:
                continue
            seen.add(aid)
            cr = entry.get("credit")
            if cr:
                lines.append(
                    f"- **{aid}**: [{cr['title']}]({cr['url']}) by **{cr['author']}** — License: `{cr['license']}` (`{entry.get('modelUrl', '')}`)"
                )

    lines.append("")
    CREDITS_FILE.write_text("\n".join(lines), encoding="utf-8")
    print(f"[ok] Updated {CREDITS_FILE.relative_to(ROOT)}", flush=True)


def main():
    token = load_token()
    ARCHETYPES_DIR.mkdir(parents=True, exist_ok=True)

    existing = {}
    if ARCHETYPES_MANIFEST.exists():
        try:
            existing = json.loads(ARCHETYPES_MANIFEST.read_text(encoding="utf-8")).get("archetypes", {})
        except Exception:
            existing = {}

    arch_manifest = {"archetypes": existing}

    print("=== Fetching 9 PBR Weapon Class Archetypes ===", flush=True)
    for target in ARCHETYPE_TARGETS:
        aid = target["id"]
        if aid in existing and (ROOT / existing[aid]["modelUrl"].lstrip("./")).exists():
            print(f"[{aid}] Already exists -> {existing[aid]['modelUrl']}", flush=True)
            continue

        print(f"\n[{aid}] Searching for {target['label']}...", flush=True)
        candidates = search_candidates(target["queries"], target["prefer_keywords"], token)
        if not candidates:
            print(f"  [warn] No candidates found for {aid}", flush=True)
            continue

        saved_url = None
        chosen = None
        for cand in candidates[:8]:
            title = cand.get("name", "Untitled")
            faces = cand.get("faceCount", 0)
            print(f"  Trying '{title}' (faces={faces})...", flush=True)
            try:
                saved_url = fetch_and_save_model(
                    cand, aid, ARCHETYPES_DIR, "./assets/models/archetypes", token
                )
                chosen = cand
                break
            except Exception as exc:
                print(f"  [skip] {exc}", flush=True)

        if saved_url and chosen:
            arch_manifest["archetypes"][aid] = {
                "id": aid,
                "label": target["label"],
                "modelUrl": saved_url,
                "modelTransform": {"rotationDeg": [0, 0, 0], "scale": 0.9, "offset": [-0.15, 0, 0]},
                "credit": extract_credit(chosen)
            }
            print(f"  [ok] Saved {aid} -> {saved_url}", flush=True)

    ARCHETYPES_MANIFEST.write_text(json.dumps(arch_manifest, indent=2) + "\n", encoding="utf-8")
    print(f"\n[ok] Wrote {ARCHETYPES_MANIFEST.relative_to(ROOT)}", flush=True)
    regenerate_credits(arch_manifest)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)
