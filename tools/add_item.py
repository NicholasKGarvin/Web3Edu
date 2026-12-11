#!/usr/bin/env python3
"""Add one piece of work from an "Add to Proof of Work" issue to world/additions.json.
Run by .github/workflows/add-item.yml, which passes the issue body in ISSUE_BODY.

Writes a one-line summary (or the reason it was refused) to RESULT_FILE, or prints it,
for the workflow to post as a comment. Exits 1 if the issue cannot be added.

Usage (local test): ISSUE_BODY="$(cat body.md)" python3 tools/add_item.py [additions.json]
"""
import json
import os
import re
import sys
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlparse

OUT = sys.argv[1] if len(sys.argv) > 1 else "world/additions.json"

# form Type -> (zone id, label shown on the card)
TYPES = {
    "newsletter": ("web3weekly", "Newsletter"),
    "article": ("writing", "Article"),
    "book": ("featured", "Book"),
    "feature/press": ("featured", "Feature"),
    "build/project": ("builds", "Build"),
    "talk/workshop": ("speaking", "Talk"),
    "podcast": ("podcasts", "Podcast"),
    "web3 art": ("web3art", "Web3 art"),
}
# this repo and its site are public: never publish private document or mail links
PRIVATE_HOSTS = {"drive.google.com", "docs.google.com", "mail.google.com"}


def fields(body):
    """Issue forms render as '### Label' followed by the answer."""
    out, label = {}, None
    for line in body.replace("\r\n", "\n").split("\n"):
        m = re.match(r"^###\s+(.+?)\s*$", line)
        if m:
            label = m.group(1).strip().lower()
            out[label] = []
        elif label is not None:
            out[label].append(line)
    clean = {}
    for k, v in out.items():
        text = "\n".join(v).strip()
        clean[k] = "" if text == "_No response_" else text
    return clean


def fail(msg):
    report(f"Not added: {msg}")
    sys.exit(1)


def report(msg):
    print(msg)
    path = os.environ.get("RESULT_FILE")
    if path:
        with open(path, "w", encoding="utf-8") as f:
            f.write(msg)


def main():
    f = fields(os.environ.get("ISSUE_BODY", ""))
    kind = f.get("type", "").strip().lower()
    if kind not in TYPES:
        fail(f"unknown type {f.get('type')!r}.")
    zone, label = TYPES[kind]

    title = " ".join(f.get("title", "").split())[:200]
    if not title:
        fail("the title is empty.")

    url = f.get("link", "").strip()
    if url:
        p = urlparse(url)
        if p.scheme not in ("http", "https") or not p.netloc:
            fail(f"the link {url!r} is not a web address starting with https://.")
        if p.netloc.lower() in PRIVATE_HOSTS:
            fail("Google Drive, Docs and Gmail links are private and can't go on the public site. Use a public link or leave it empty.")

    raw = f.get("date", "").strip()
    if not raw:
        d = datetime.now(timezone(timedelta(hours=9))).date().isoformat()  # today in Seoul
    elif re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw):
        try:
            d = date.fromisoformat(raw).isoformat()
        except ValueError:
            fail(f"{raw!r} is not a real date.")
    elif re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", raw):
        d = raw
    else:
        fail(f"the date {raw!r} should look like 2026-12-11 or 2026-12.")

    body = " ".join(f.get("short description", "").split())[:600]

    try:
        with open(OUT, encoding="utf-8") as fh:
            data = json.load(fh)
    except FileNotFoundError:
        data = {"source": "Add to Proof of Work issue form", "items": []}

    key = (url.split("?")[0] if url else "") or title.lower()
    for it in data["items"]:
        if ((it.get("url") or "").split("?")[0] or it["title"].lower()) == key or it["title"].lower() == title.lower():
            fail(f"\"{it['title']}\" is already in the universe.")

    item = {"zone": zone, "title": title, "date": d, "url": url, "sub": f"{label} · {d}"}
    if body:
        item["body"] = body
    data["items"].insert(0, item)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    report(f"Added **{title}** ({label}, {d}) to the universe. It will show on the site within a few minutes.")


if __name__ == "__main__":
    main()
