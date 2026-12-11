#!/usr/bin/env python3
"""Put every public GitHub repo tagged with the topic `proof-of-work` into world/builds.json,
so new builds appear in the Projects galaxy without editing content.json.
Run daily by .github/workflows/builds.yml.

To add a build: on its GitHub page, click the gear next to "About", add the topic
proof-of-work, and set the Website field to the live link (optional). Start the
description with "Name: " (e.g. "Little Scribe: a tracing app...") to set the card's
title; otherwise the repo name is used.

Only public repos are listed (the search API never returns private ones to this token,
and the query asks for public ones anyway). If the search fails, the existing
builds.json is left as it is and the script exits 0 so the daily run does not fail.

Usage: python3 tools/fetch_builds.py [out.json]
Set GITHUB_TOKEN (Actions does this) to avoid the low anonymous rate limit.
"""
import json
import os
import sys
import urllib.parse
import urllib.request

OUT = sys.argv[1] if len(sys.argv) > 1 else "world/builds.json"
TOPIC = "proof-of-work"
OWNERS = ["user:NicholasKGarvin", "org:littlescribe"]  # add more owners or orgs here
SKIP = {"NicholasKGarvin/Web3Edu"}  # the universe itself


def search():
    q = f"topic:{TOPIC} is:public " + " ".join(OWNERS)
    url = "https://api.github.com/search/repositories?" + urllib.parse.urlencode({"q": q, "per_page": 100})
    req = urllib.request.Request(url, headers={"Accept": "application/vnd.github+json", "User-Agent": "proof-of-work-builds/1.0"})
    tok = os.environ.get("GITHUB_TOKEN")
    if tok:
        req.add_header("Authorization", f"Bearer {tok}")
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r).get("items", [])


def nice_name(name):
    # littlescribe.github.io -> Little Scribe, wonder-walks -> Wonder Walks
    base = name.removesuffix(".github.io")
    if "-" in base or "_" in base:
        return " ".join(w.capitalize() for w in base.replace("_", "-").split("-") if w)
    return base[:1].upper() + base[1:]


def item(repo):
    created = (repo.get("created_at") or "")[:10]
    homepage = (repo.get("homepage") or "").strip()
    desc = (repo.get("description") or "").strip()
    # a description like "Little Scribe: a tracing app..." gives the card its title
    head, sep, rest = desc.partition(": ")
    title = head.strip() if sep and 0 < len(head) <= 60 else nice_name(repo["name"])
    body = rest.strip() if sep and title == head.strip() else desc
    return {
        "zone": "builds",
        "title": title,
        "date": created,
        "url": homepage or repo["html_url"],
        "sub": f"Build · {created}",
        "body": body[:1].upper() + body[1:],
        "repo": repo["full_name"],
    }


def main():
    try:
        repos = search()
    except Exception as e:  # network or rate limit: keep what we have
        print(f"warning: GitHub search failed, keeping {OUT} as it is: {e}")
        return
    items = [item(r) for r in repos if r["full_name"] not in SKIP and not r.get("private") and not r.get("fork")]
    items.sort(key=lambda i: (i["date"], i["title"]), reverse=True)
    data = {"zone": "builds", "source": f"GitHub repos tagged {TOPIC}", "items": items}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"{len(items)} tagged build(s) written to {OUT}")
    for i in items:
        print(f"  {i['date']}  {i['title']}  {i['url']}")


if __name__ == "__main__":
    main()
