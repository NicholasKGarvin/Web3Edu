#!/usr/bin/env python3
"""Build world/content.json from the virtual-brain catalog CSV.

Usage: python3 tools/build_content.py path/to/catalog.csv [path/to/private-blocklist.txt]

If card-notes.csv sits next to the catalog, its rows add the back-of-card story
(about), a video or audio link to play inside the card (media), a photo, or
hide=yes to leave a piece out. Rows match a catalog row by link, else by exact title.

The CSV has columns: type,area,title,date,link,status,notes.
Because this repository and its GitHub Pages site are public, only links to
public sites are kept (Google Drive and Gmail links are dropped) and the
notes column is never copied.
"""
import csv, hashlib, json, os, re, sys
from urllib.parse import urlparse

PRIVATE_HOSTS = {"drive.google.com", "docs.google.com", "mail.google.com"}

# Job roles and coaching/workshop entries are never shown. Any row whose title or area
# contains a word from the private blocklist (one per line, kept outside this public
# repo and passed as the second argument) is skipped too.
EXCLUDED_TYPES = {"role", "coaching / workshop", "newsletter draft", "draft manuscript", "promo material"}
# Nick (2026-12-02): leave out newsletter drafts and anything unfinished
UNFINISHED = ("draft", "unfinished", "planned", "outline", "notes")

# zone id -> (name, colour, style, which catalog types go in it, blurb)
ZONES = [
    ("web3weekly", "Web3Weekly", "#4f9dff", "hall", {"newsletter issue", "newsletter draft", "compilation"}),
    ("podcasts", "Podcasts", "#ff4d6d", "gallery", {"podcast"}),
    ("speaking", "Talks & Workshops", "#2fd38a", "plaza", {"speaking"}),  # Nick (2026-12-02): speaking + workshops in one galaxy
    # Nick (2026-12-02): articles, the Conscious Classroom blog and the travel blog are one galaxy,
    # "Writing & Reflections", with one cluster each (ARMS below)
    ("writing", "Writing & Reflections", "#b57bff", "hall", {"article", "blog post", "travel"}),
    # Nick (2026-12-02): his one book, Designing for AGENCY, is the centrepiece of Published & Featured
    ("featured", "Published & Featured", "#ffb86b", "gallery", {"book", "publication", "feature"}),
    ("web3art", "Web3 Builds & Art", "#ff6fd8", "gallery", {"nft art", "metaverse world"}),
    # Nick (2026-12-03): Courses merged into Projects, with courses kept as their own cluster (ARMS below)
    ("builds", "Projects", "#3ed6e0", "hall", {"build / project", "course"}),
]

# One line about each galaxy, shown on the back of a card
BLURBS = {
    "web3weekly": "This is one issue of Web3Weekly, the newsletter I've written since 2022 on Web3, AI and building with agency. Each one is me thinking out loud about what's changing and what it means for people who learn and build.",
    "podcasts": "From the live shows and podcasts I've hosted, and the times other people kindly had me on theirs. I love a real conversation more than a polished script.",
    "speaking": "From the talks, panels and workshops I've led or moderated, in person and online. My favourite part is always the room: the questions people bring.",
    "writing": "My writing and reflections: articles, including my Qualoo Connects newsletter on LinkedIn, my Conscious Classroom blog (2016 to 2024), and The Art of Assimilating, the travel blog I kept while living and moving around Asia (2015 to 2018).",
    "featured": "Work published by others, and pieces other people wrote about me. Designing for AGENCY, my book, sits at the centre.",
    "web3art": "Art and worlds I made: NFT collections, drops and metaverse spaces. This is the playful side of my Web3 work.",
    "builds": "Things I've built and courses I've designed, often with AI as my pair. I make things to learn how they work, then share them, and teach them, so others can too.",
}

# Zones that keep each catalog type as its own cluster: type -> arm number
ARMS = {"writing": {"article": 0, "blog post": 1, "travel": 2}, "builds": {"build / project": 0, "course": 1}}

# Pins on the travel globe: places named as "Place: City, Country" in a row's notes.
PLACES = {
    "mui ne": (10.93, 108.29), "istanbul": (41.01, 28.98), "bagan": (21.17, 94.86),
    "yangon": (16.84, 96.17), "udon thani": (17.41, 102.79), "dubai": (25.20, 55.27),
    "vientiane": (17.97, 102.63), "bangkok": (13.76, 100.50), "seoul": (37.57, 126.98),
}

# Totals Nick gave (2026-12-02) where the catalog does not hold every piece yet.
# Web3Weekly: 88 issues; the ones not in the catalog are on his LinkedIn.
KNOWN_TOTALS = {"web3weekly": 88}

# Talk slides shown in the card (cleaned: no school names or student photos).
# Nick (2026-12-02): KORCOS, EARCOS and the Bangkok Web3 workshop slides can be public.
# EARCOS used the same deck as KORCOS. AIFE: 14 of 19 slides (title names a school, blanks, and the closing slide left out).
SLIDES = {"KORCOS 2026": "korcos-2026", "EARCOS 2026": "korcos-2026", "Embracing Web3, Disruption": "embracing-web3",
          "AIFE Yokohama 2026": "aife-2026"}

# Very large zones show their newest items plus one panel linking to the full archive.
MAX_ITEMS = 40

LABEL = {"travel": "Travel post", "publication": "Publication", "blog post": "Blog post",
    "newsletter issue": "Newsletter", "newsletter draft": "Newsletter draft",
    "coaching / workshop": "Workshop", "role": "Role", "build / project": "Build",
    "article": "Article", "blog": "Blog", "podcast": "Podcast", "speaking": "Talk",
    "book": "Book", "course": "Course",
}


def status_label(s):
    s = (s or "").lower()
    if any(w in s for w in ("draft", "outline", "notes", "unfinished")):
        return "Draft"
    if "planned" in s:
        return "Planned"
    return ""


def main(path, blockfile=None):
    blocked = [w.strip().lower() for w in open(blockfile, encoding="utf-8")] if blockfile else []
    blocked = [w for w in blocked if w]
    rows = list(csv.DictReader(open(path, newline="", encoding="utf-8")))
    notes = {}
    npath = os.path.join(os.path.dirname(path), "card-notes.csv")
    if os.path.exists(npath):
        for n in csv.DictReader(open(npath, newline="", encoding="utf-8")):
            key = (n.get("link") or "").strip() or (n.get("title") or "").strip().lower()
            if key:
                notes[key] = n
    hidden = {k for k, n in notes.items() if (n.get("hide") or "").strip().lower() in ("yes", "y", "true", "1")}
    total = len(rows)
    rows = [r for r in rows if r["type"] not in EXCLUDED_TYPES
            and not any(w in (r.get("status") or "").lower() for w in UNFINISHED)
            and "private" not in (r.get("visibility") or "").lower()
            and not any(w in (r["title"] + " " + r["area"]).lower() for w in blocked)
            and r["link"].strip() not in hidden and r["title"].strip().lower() not in hidden]
    print(f"left out {total - len(rows)} rows (work history / blocklist)")
    zones = []
    used = 0
    for zid, name, color, style, types in ZONES:
        items = []
        for r in rows:
            if r["type"] not in types:
                continue
            link = r["link"].strip()
            if urlparse(link).netloc in PRIVATE_HOSTS:
                link = ""
            sub = " · ".join(x for x in (LABEL.get(r["type"], r["type"].title()), r["date"].strip(), status_label(r["status"])) if x)
            item = {"title": r["title"].strip(), "sub": sub, "area": r["area"].strip(), "date": r["date"].strip(), "url": link}
            place = re.search(r"Place:\s*([^;]+)", r.get("notes") or "")
            if place:
                item["sub"] += " · " + place.group(1).strip()
                key = place.group(1).split(",")[0].strip().lower()
                if key in PLACES:
                    item["lat"], item["lon"] = PLACES[key]
            note = notes.get(r["link"].strip()) or notes.get(r["title"].strip().lower())
            if note:
                for k, v in (("body", "about"), ("media", "media"), ("photo", "photo")):
                    if (note.get(v) or "").strip():
                        item[k] = note[v].strip()
            for start, folder in SLIDES.items():
                if r["title"].strip().startswith(start):
                    item["slides"] = sorted(f"assets/{folder}/{f}" for f in os.listdir(f"assets/{folder}") if f.endswith(".jpg"))
            item["_type"] = r["type"]
            if r["type"] == "book":
                item["star"] = True  # drawn as the brightest star of its galaxy
            items.append(item)
        items.sort(key=lambda i: i["date"], reverse=True)
        groups = {}
        for i in items:
            groups.setdefault(i.pop("_type"), []).append(i)
        items = []
        for typ, group in groups.items():
            arm = ARMS.get(zid, {}).get(typ)
            if len(group) > MAX_ITEMS:
                more = len(group) - (MAX_ITEMS - 1)
                home = next((i["url"] for i in group if i["url"]), "")
                home = "/".join(home.split("/")[:3]) if home else ""
                group = group[:MAX_ITEMS - 1] + [{"title": f"+{more} more posts", "sub": "Full archive", "area": group[0]["area"], "date": "", "url": home}]
            if arm is not None:
                for i in group:
                    i["arm"] = arm
            items += group
        total = max(len([i for i in items if not i["title"].startswith("+")]) + sum(int(re.match(r"\+(\d+)", i["title"]).group(1)) for i in items if i["title"].startswith("+")), KNOWN_TOTALS.get(zid, 0))
        missing = total - len(items) + sum(1 for i in items if i["title"].startswith("+")) - sum(int(re.match(r"\+(\d+)", i["title"]).group(1)) for i in items if i["title"].startswith("+"))
        if missing > 0 and zid in KNOWN_TOTALS:
            items.append({"title": f"+{missing} more issues on LinkedIn", "sub": "Not mapped yet", "area": items[0]["area"], "date": "", "url": ""})
        used += len(items)
        if items:
            zones.append({"id": zid, "name": name, "color": color, "style": style, "blurb": BLURBS.get(zid, ""), "total": total, "items": items})
    taken = set().union(*(z[4] for z in ZONES))
    skipped = sum(1 for r in rows if r["type"] not in taken)
    if skipped:
        print(f"warning: {skipped} rows had a type no zone takes", file=sys.stderr)
    # Proof of Work: chain every dated item in date order. Each block's hash covers the previous
    # block's hash plus its own date, title and link, like a real blockchain.
    chain = sorted((i for z in zones for i in z["items"] if i.get("date") and not i["title"].startswith("+")),
                   key=lambda i: (i["date"], i["title"]))
    prev = "0" * 64
    for n, it in enumerate(chain):
        h = hashlib.sha256(f"{prev}|{it['date']}|{it['title']}|{it['url']}".encode()).hexdigest()
        # full SHA-256 hashes, so anyone can re-check a block in the browser (card back: Verify)
        it["block"], it["hash"], it["prev"] = n, h, prev
        prev = h
    print(f"chain: {len(chain)} blocks from {chain[0]['date']} to {chain[-1]['date']}")

    # Two portals behind the spawn point, for the origin story.
    portals = [
        {"title": "Embracing Web3", "sub": "My first metaverse world · 21st Century Learning workshop",
         "body": "Built on oncyber.io for a 21st Century Learning workshop in Bangkok: where this virtual world began.",
         "url": "https://oncyber.io/21clbkk", "color": "#8f7bff",
         "slides": [f"assets/embracing-web3/s-{i:02d}.jpg" for i in range(1, 21)]},
        {"title": "The After Party", "sub": "Embracing Web3, part 2",
         "body": "The world workshop participants unlocked after completing the tasks in Embracing Web3.",
         "url": "https://oncyber.io/nicksmetaverse", "color": "#ff5fcf"},
    ]
    out = {"portals": portals, "_readme": "Generated by tools/build_content.py from the virtual-brain catalog. Edit the catalog and re-run rather than editing by hand. style is hall, gallery or plaza.", "zones": zones}
    json.dump(out, open("world/content.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"{used} items in {len(zones)} zones")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
