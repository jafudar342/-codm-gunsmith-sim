#!/usr/bin/env python3
"""
Sync Season Meta & Community Intel feed into ./data/meta_feed.json using Python stdlib only.
Fetches fresh posts from Reddit public JSON endpoints & YouTube RSS feeds configured in
./data/meta_sources.json, preserving curated Season 11 meta snapshot and balance notes.
"""

import json
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCES_FILE = ROOT / "data" / "meta_sources.json"
FEED_FILE = ROOT / "data" / "meta_feed.json"

SEED_META = {
    "season": "Season 11 (Dec 2026)",
    "summary": "Verified Season 11 S-Tier roster: Lachmann-556, ISO Hemlock, RAM-7, BP50, Type 19, BAL-27 (ARs); USS 9, Static HV, VMP, FSS Hurricane (SMGs); Type 63 (Marksman); and 3-Line Rifle / LW3-Tundra (Snipers).",
    "balanceHighlights": [
        { "weaponId": "lachmann556", "weaponName": "Lachmann-556", "change": "S-Tier", "note": "Polarfire-S + Lachmann Nova zero-recoil laser dominating Ranked MP & BR." },
        { "weaponId": "isohemlock", "weaponName": "ISO Hemlock", "change": "S-Tier", "note": "Consistent 3/4-tap beam with Fielder-T50 & ISO Stockless MOD mobility." },
        { "weaponId": "statichv", "weaponName": "Static HV", "change": "S-Tier", "note": "50-round high-velocity SMG tearing through close-mid MP lobbies." },
        { "weaponId": "uss9", "weaponName": "USS 9", "change": "Dominant", "note": ".41 AE 32-Round 3-tap consistency with AR-like effective range in MP." },
        { "weaponId": "vmp", "weaponName": "VMP", "change": "S-Tier", "note": "Rapid Fire + 52-rd Fast Extended Mag shreds CQC engagements." },
        { "weaponId": "3linerifle", "weaponName": "3-Line Rifle", "change": "S-Tier", "note": "Fastest lethal Vanguard sniper in MP and 20-round .30-06 beast in BR." }
    ],
    "mpMetaTop": ["lachmann556", "isohemlock", "uss9", "statichv", "vmp", "ram7", "type63", "3linerifle", "bal27", "fsshurricane", "bp50", "lw3tundra"],
    "brMetaTop": ["lachmann556", "isohemlock", "ram7", "ak117", "m13", "bp50", "type19", "mg42", "fsshurricane", "3linerifle", "dlq33", "lw3tundra"]
}


def fetch_url(url: str, timeout: int = 15) -> bytes:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "CODM-Gunsmith-MetaSync/1.0 (static GitHub Pages sync)",
            "Accept": "application/json, application/xml, text/xml"
        }
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def fetch_reddit(subreddits: list, keywords: list) -> list:
    items = []
    for sub in subreddits:
        url = f"https://www.reddit.com/r/{sub}/hot.json?limit=20"
        try:
            raw = fetch_url(url)
            data = json.loads(raw.decode("utf-8"))
            for child in data.get("data", {}).get("children", []):
                p = child.get("data", {})
                title = (p.get("title") or "").strip()
                if not title or p.get("stickied"):
                    continue
                low = title.lower()
                if sub == "CODMobile_Loadouts" or any(kw in low for kw in keywords):
                    created = p.get("created_utc")
                    ts = (
                        datetime.fromtimestamp(created, tz=timezone.utc).strftime("%Y-%m-%d")
                        if created
                        else ""
                    )
                    permalink = p.get("permalink") or ""
                    items.append({
                        "title": title,
                        "source": "Reddit",
                        "channel": f"r/{sub}",
                        "url": f"https://www.reddit.com{permalink}" if permalink.startswith("/") else p.get("url", ""),
                        "publishedAt": ts,
                        "tag": p.get("link_flair_text") or "Community",
                        "score": p.get("ups", 0)
                    })
        except Exception as exc:
            print(f"[warn] Reddit r/{sub} fetch skipped: {exc}")
    return items[:12]


def fetch_youtube_rss(channels: list) -> list:
    items = []
    ns = {"atom": "http://www.w3.org/2005/Atom"}
    for ch in channels:
        cid = ch.get("channelId")
        if not cid:
            continue
        url = f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}"
        try:
            raw = fetch_url(url)
            root = ET.fromstring(raw)
            for entry in root.findall("atom:entry", ns)[:4]:
                title = (entry.findtext("atom:title", "", ns) or "").strip()
                link_el = entry.find("atom:link", ns)
                link = link_el.attrib.get("href", ch.get("url", "")) if link_el is not None else ch.get("url", "")
                pub = (entry.findtext("atom:published", "", ns) or "")[:10]
                if title:
                    items.append({
                        "title": title,
                        "source": "YouTube",
                        "channel": ch.get("name", "Creator"),
                        "url": link,
                        "publishedAt": pub,
                        "tag": "Video Analysis"
                    })
        except Exception as exc:
            print(f"[warn] YouTube RSS {ch.get('name')} skipped: {exc}")
    return items


def main():
    sources = json.loads(SOURCES_FILE.read_text(encoding="utf-8")) if SOURCES_FILE.exists() else {}
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    reddit_posts = fetch_reddit(
        sources.get("redditSubreddits", ["CallOfDutyMobile", "CODMobile_Loadouts"]),
        sources.get("redditKeywords", ["gunsmith", "meta", "loadout", "patch", "buff", "nerf"])
    )
    yt_posts = fetch_youtube_rss(sources.get("youtubeChannels", []))

    curated = []
    for cl in sources.get("curatedLinks", []):
        curated.append({
            "title": cl["title"],
            "source": cl.get("source", "Forum"),
            "channel": cl.get("source", "Hub"),
            "url": cl["url"],
            "publishedAt": now_iso[:10],
            "tag": cl.get("tag", "Resource")
        })

    feed_items = reddit_posts + yt_posts + curated
    payload = {
        "updatedAt": now_iso,
        "season": sources.get("season", SEED_META["season"]),
        "summary": SEED_META["summary"],
        "mpMetaTop": SEED_META["mpMetaTop"],
        "brMetaTop": SEED_META["brMetaTop"],
        "balanceHighlights": SEED_META["balanceHighlights"],
        "verifiedBuildSource": {
            "label": "Season 11 Meta",
            "url": "https://www.reddit.com/r/CODMobile_Loadouts/"
        },
        "feed": feed_items
    }

    FEED_FILE.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"[ok] Updated {FEED_FILE.relative_to(ROOT)} ({len(feed_items)} feed items)")


if __name__ == "__main__":
    try:
        main()
    except Exception as err:
        print(f"ERROR: {err}", file=sys.stderr)
        sys.exit(1)
