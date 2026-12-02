#!/usr/bin/env python3
"""Pull Nick's newest Substack issues into world/feed.json so the universe stays current
without regenerating content.json. Run daily by .github/workflows/feed.yml.

Usage: python3 tools/fetch_feed.py [feed-url-or-file] [out.json]
"""
import json, sys, urllib.request, xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

FEED = sys.argv[1] if len(sys.argv) > 1 else "https://consciousconcepts.substack.com/feed"
OUT = sys.argv[2] if len(sys.argv) > 2 else "world/feed.json"

def read(src):
    if src.startswith("http"):
        req = urllib.request.Request(src, headers={"User-Agent": "proof-of-work-feed/1.0"})
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.read()
    return open(src, "rb").read()

def main():
    root = ET.fromstring(read(FEED))
    items = []
    for it in root.iter("item"):
        title = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        pub = it.findtext("pubDate")
        if not title or not link.startswith("https://") or not pub:
            continue
        date = parsedate_to_datetime(pub).date().isoformat()
        items.append({"title": title, "date": date, "url": link.split("?")[0], "sub": f"Newsletter · {date}"})
    items.sort(key=lambda x: x["date"])
    old = None
    try:
        old = json.load(open(OUT))
    except Exception:
        pass
    data = {"zone": "web3weekly", "source": FEED, "items": items[-30:]}
    if old == data:
        print("feed unchanged")
        return
    json.dump(data, open(OUT, "w"), ensure_ascii=False, indent=1)
    print(f"wrote {len(data['items'])} items to {OUT}")

if __name__ == "__main__":
    main()
