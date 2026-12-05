#!/usr/bin/env python3
"""Pull Nick's newest Substack issues into world/feed.json so the universe stays current
without regenerating content.json. Run daily by .github/workflows/feed.yml.

GitHub-hosted runners are often refused by Substack with HTTP 403. Try the feed
directly (the original client, then a browser-like client, then curl), then the
publication archive API, then two free readers that need no API key (Jina, rss2json).
If every route fails, leave the existing feed.json in place and exit 0 so the
scheduled run does not send a failure email.

Usage: python3 tools/fetch_feed.py [feed-url-or-file] [out.json]
"""
import html
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date
from email.utils import parsedate_to_datetime

FEED = sys.argv[1] if len(sys.argv) > 1 else "https://consciousconcepts.substack.com/feed"
OUT = sys.argv[2] if len(sys.argv) > 2 else "world/feed.json"

UA_SCRIPT = "proof-of-work-feed/1.0"
UA_BROWSER = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
ACCEPT_FEED = "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.7"
TRANSIENT_HTTP = {429, 500, 502, 503, 504}


class FetchError(Exception):
    pass


def annotate(level, message):
    text = " ".join(str(message).split()).replace("%", "%25")
    if os.environ.get("GITHUB_ACTIONS"):
        print(f"::{level}::{text}", flush=True)
    else:
        print(f"{level}: {text}", flush=True)


def to_date(value):
    if not value:
        return None
    text = str(value).strip()
    parsed = None
    try:
        parsed = parsedate_to_datetime(text)
    except (TypeError, ValueError, IndexError, OverflowError):
        parsed = None
    if parsed is not None:
        return parsed.date().isoformat()
    day = text[:10]
    if len(day) == 10 and day[4] == "-" and day[7] == "-":
        try:
            date.fromisoformat(day)
        except ValueError:
            return None
        return day
    return None


def make_item(title, link, day):
    title = html.unescape((title or "").strip())
    link = (link or "").strip().split("?")[0]
    if not title or not link.startswith("https://") or not day:
        return None
    return {"title": title, "date": day, "url": link, "sub": f"Newsletter · {day}"}


def finalize(items):
    kept = [item for item in items if item]
    kept.sort(key=lambda item: item["date"])
    return kept[-30:]


def http_get(url, headers, timeout=30):
    last = None
    for attempt in (1, 2):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=timeout) as response:
                return response.read()
        except urllib.error.HTTPError as err:
            last = describe_http(err)
            if err.code not in TRANSIENT_HTTP or attempt == 2:
                raise last
        except TimeoutError as err:
            last = FetchError(f"timed out: {err}")
            if attempt == 2:
                raise last
        except urllib.error.URLError as err:
            last = FetchError(f"network error: {err.reason}")
            if attempt == 2:
                raise last
        time.sleep(2)
    raise last


def describe_http(err):
    bits = [f"HTTP {err.code}"]
    if err.reason:
        bits.append(str(err.reason))
    for key in ("server", "cf-ray", "cf-mitigated"):
        value = err.headers.get(key) if err.headers else None
        if value:
            bits.append(f"{key}={value}")
    try:
        raw = err.read(200)
    except Exception:
        raw = b""
    if raw:
        bits.append(raw.decode("utf-8", "replace").replace("\n", " ")[:160])
    return FetchError(" ".join(bits))


def curl_get(url, headers, timeout=30):
    cmd = ["curl", "-sS", "-L", "--max-time", str(timeout)]
    user_agent = headers.get("User-Agent")
    if user_agent:
        cmd.extend(["-A", user_agent])
    for key, value in headers.items():
        if key.lower() == "user-agent":
            continue
        cmd.extend(["-H", f"{key}: {value}"])
    cmd.extend(["-w", "\n%{http_code}", url])
    try:
        proc = subprocess.run(cmd, capture_output=True, timeout=timeout + 5)
    except FileNotFoundError:
        raise FetchError("curl is not installed")
    except subprocess.TimeoutExpired:
        raise FetchError("curl timed out")
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", "replace").strip().replace("\n", " ")[:180]
        raise FetchError(f"curl exit {proc.returncode}: {detail}")
    body, _, code = proc.stdout.rpartition(b"\n")
    try:
        status = int(code.strip() or b"0")
    except ValueError:
        raise FetchError("curl returned no status code")
    if status >= 400:
        snippet = body[:180].decode("utf-8", "replace").replace("\n", " ")
        raise FetchError(f"HTTP {status} {snippet}".strip())
    return body


def items_from_rss(body):
    if not body:
        raise FetchError("empty response")
    idx = body.find(b"<?xml")
    if idx < 0 or idx > 512:
        idx = body.find(b"<rss")
    if idx < 0 or idx > 512:
        snippet = body[:120].decode("utf-8", "replace").replace("\n", " ")
        raise FetchError(f"response is not a feed: {snippet}")
    try:
        root = ET.fromstring(body[idx:])
    except ET.ParseError as err:
        raise FetchError(f"invalid XML: {err}") from None
    items = []
    for node in root.iter("item"):
        items.append(make_item(node.findtext("title"), node.findtext("link"), to_date(node.findtext("pubDate"))))
    return finalize(items)


def items_from_archive(body):
    try:
        data = json.loads(body)
    except json.JSONDecodeError as err:
        raise FetchError(f"invalid JSON: {err}") from None
    posts = data.get("posts") if isinstance(data, dict) else None
    if not isinstance(posts, list):
        raise FetchError("archive response has no posts")
    items = []
    for post in posts:
        if not isinstance(post, dict):
            continue
        items.append(make_item(post.get("title"), post.get("canonical_url"), to_date(post.get("post_date"))))
    return finalize(items)


def items_from_rss2json(body):
    try:
        data = json.loads(body)
    except json.JSONDecodeError as err:
        raise FetchError(f"invalid JSON: {err}") from None
    if not isinstance(data, dict) or data.get("status") != "ok":
        message = data.get("message") if isinstance(data, dict) else None
        raise FetchError(message or "rss2json status is not ok")
    items = []
    for node in data.get("items") or []:
        if not isinstance(node, dict):
            continue
        items.append(make_item(node.get("title"), node.get("link"), to_date(node.get("pubDate"))))
    return finalize(items)


def browser_headers():
    return {
        "User-Agent": UA_BROWSER,
        "Accept": ACCEPT_FEED,
        "Accept-Language": "en-US,en;q=0.9",
    }


def substack_origin(feed_url):
    parts = urllib.parse.urlparse(feed_url)
    host = (parts.hostname or "").lower()
    path = parts.path.rstrip("/")
    if parts.scheme not in ("http", "https") or not host.endswith(".substack.com"):
        return None
    if path not in ("/feed", "/feed.xml", "/feed.rss"):
        return None
    return f"{parts.scheme}://{parts.netloc}"


def fetch_archive(origin):
    headers = {"User-Agent": UA_BROWSER, "Accept": "application/json"}
    last = None
    for limit in (25, 20):
        try:
            body = http_get(f"{origin}/api/v1/archive?sort=new&limit={limit}", headers)
            return items_from_archive(body)
        except FetchError as err:
            last = err
            if "HTTP 400" not in str(err):
                raise
    raise last


def fetch_jina(feed_url):
    body = http_get(
        "https://r.jina.ai/" + feed_url,
        {"User-Agent": UA_SCRIPT, "Accept": "text/plain", "X-Return-Format": "text"},
        timeout=40,
    )
    return items_from_rss(body)


def fetch_rss2json(feed_url):
    api = "https://api.rss2json.com/v1/api.json?count=30&rss_url=" + urllib.parse.quote(feed_url, safe="")
    body = http_get(api, {"User-Agent": UA_SCRIPT, "Accept": "application/json"})
    return items_from_rss2json(body)


def routes(feed_url):
    found = [
        ("direct", lambda: items_from_rss(http_get(feed_url, {"User-Agent": UA_SCRIPT}))),
        ("browser", lambda: items_from_rss(http_get(feed_url, browser_headers()))),
        ("curl", lambda: items_from_rss(curl_get(feed_url, browser_headers()))),
    ]
    origin = substack_origin(feed_url)
    if origin:
        found.append(("archive", lambda: fetch_archive(origin)))
    found.append(("jina", lambda: fetch_jina(feed_url)))
    found.append(("rss2json", lambda: fetch_rss2json(feed_url)))
    return found


def public_ip():
    try:
        body = http_get("https://api.ipify.org", {"User-Agent": UA_SCRIPT}, timeout=10)
    except FetchError:
        return "unknown"
    text = body.decode("utf-8", "replace").strip()
    return text[:64] if text else "unknown"


def fetch_remote(feed_url):
    blocked = False
    for name, fetch in routes(feed_url):
        try:
            items = fetch()
        except FetchError as err:
            print(f"fetch {name} failed: {err}", flush=True)
            if "HTTP 403" in str(err):
                blocked = True
            continue
        if not items:
            print(f"fetch {name} failed: no items", flush=True)
            continue
        print(f"fetch {name} ok: {len(items)} items", flush=True)
        if name != "direct":
            annotate("notice", f"Newsletter feed refreshed via {name} ({len(items)} items).")
        return items
    if blocked:
        annotate(
            "warning",
            "Substack refused this runner (HTTP 403"
            f", ip {public_ip()}). Free fallbacks also failed. Kept the existing feed.json.",
        )
    else:
        annotate("warning", "Newsletter feed refresh failed. Kept the existing feed.json.")
    return None


def write_feed(items):
    data = {"zone": "web3weekly", "source": FEED, "items": items}
    try:
        with open(OUT, encoding="utf-8") as handle:
            old = json.load(handle)
    except Exception:
        old = None
    if old == data:
        print("feed unchanged")
        return
    tmp = OUT + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump(data, handle, ensure_ascii=False, indent=1)
        os.replace(tmp, OUT)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
    print(f"wrote {len(items)} items to {OUT}")


def main():
    if FEED.startswith("http://") or FEED.startswith("https://"):
        items = fetch_remote(FEED)
        if items is None:
            return
    else:
        with open(FEED, "rb") as handle:
            items = items_from_rss(handle.read())
        if not items:
            print("feed file contained no items", file=sys.stderr)
            sys.exit(1)
    write_feed(items)


if __name__ == "__main__":
    main()
