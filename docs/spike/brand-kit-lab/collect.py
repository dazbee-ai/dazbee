"""Collects a brand's raw material: site scrape, Instagram picture posts (cover + up to 3 more carousel slides),
all active Meta image ads (with format and days running) and, for B2B, LinkedIn ads. Writes data/<slug>/collected.json and the pictures.

Step 0 of the final pipeline (README.md). Run from the lab's root.

usage: python final/collect.py [slug ...]            (everything)
       python final/collect.py --meta-only [slug ...]  (refetch only the Meta ads into an existing collected.json)
"""
import datetime
import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from brands import BRANDS  # noqa: E402
import os  # noqa: E402

ENV = os.environ

SC = "https://api.scrapecreators.com"
H = {"x-api-key": ENV["SCRAPECREATORS_API_KEY"]}
IG_PAGES = 20
SLIDES = 4
META_PAGES = 10
credits = {"scrapecreators": 0, "firecrawl": 0}


def sc(path, **params):
    for attempt in range(3):
        r = httpx.get(SC + path, params=params, headers=H, timeout=120)
        if r.status_code == 200:
            credits["scrapecreators"] += 1
            return r.json()
        print("  SC", path, r.status_code, r.text[:200], flush=True)
        time.sleep(3)
    return None


def fetch(url, dest):
    if dest.exists():
        return True
    try:
        r = httpx.get(url, timeout=60, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0"})
        if r.status_code == 200 and len(r.content) > 2000:
            dest.write_bytes(r.content)
            return True
    except Exception as e:
        print("  download failed", e)
    return False


def best_url(media):
    cands = (media.get("image_versions2") or {}).get("candidates") or []
    return cands[0]["url"] if cands else media.get("display_uri")


def site(b, out):
    if (out / "site.json").exists():
        return json.load(open(out / "site.json", encoding="utf-8"))
    r = httpx.post(
        "https://api.firecrawl.dev/v2/scrape",
        timeout=180,
        headers={"Authorization": f"Bearer {ENV['FIRECRAWL_API_KEY']}"},
        json={"url": b["url"], "formats": ["markdown", "links", "branding", {"type": "screenshot", "fullPage": False}], "onlyMainContent": False},
    )
    data = r.json().get("data", {})
    credits["firecrawl"] += data.get("metadata", {}).get("creditsUsed", 1)
    json.dump(data, open(out / "site.json", "w", encoding="utf-8"), indent=1)
    if data.get("screenshot"):
        fetch(data["screenshot"], out / "site.png")
    return data


def instagram(b, out):
    items, cursor = [], None
    for _ in range(IG_PAGES):
        got = sc("/v2/instagram/user/posts", handle=b["ig"], **({"next_max_id": cursor} if cursor else {})) or {}
        items += got.get("items") or []
        cursor = got.get("next_max_id")
        if not got.get("more_available") or not cursor:
            break
    (out / "ig").mkdir(exist_ok=True)
    posts, jobs = [], []
    seen = set()
    for it in items:
        code = it.get("code")
        if not code or code in seen or it.get("media_type") == 2:
            continue
        seen.add(code)
        slides = it.get("carousel_media") or [it]
        files = []
        for n, m in enumerate([s for s in slides if s.get("media_type") != 2][:SLIDES]):
            url = best_url(m)
            if url:
                dest = out / "ig" / f"{code}_{n}.jpg"
                files.append(str(dest.relative_to(out)))
                jobs.append((url, dest))
        if not files:
            continue
        posts.append({
            "id": code,
            "source": "instagram",
            "caption": ((it.get("caption") or {}).get("text") or "")[:800],
            "likes": it.get("like_count"),
            "comments": it.get("comment_count"),
            "taken_at": it.get("taken_at"),
            "carousel": len(it.get("carousel_media") or []),
            "paid_partnership": it.get("is_paid_partnership"),
            "coauthors": [c.get("username") for c in it.get("coauthor_producers") or []],
            "files": files,
        })
    with ThreadPoolExecutor(12) as ex:
        list(ex.map(lambda j: fetch(*j), jobs))
    return [p for p in posts if (out / p["files"][0]).exists()], len(items)


def page_id(b):
    if b.get("page"):
        return b["page"]
    found = sc("/v1/facebook/adLibrary/search/companies", query=b["query"]) or {}
    for p in found.get("searchResults") or []:
        if (p.get("ig_username") or "").lower() == b["ig"].lower():
            return p.get("page_id")
    return None


def meta(b, out, pid=None):
    """Every active image ad of the brand's page (all pages of the library's answer, up to META_PAGES), deduped by
    collation. Catalogue ads (DPA) are left out: Meta builds them from a product feed. Each ad keeps its format and
    how many days it has run, the one sign of how well it does that the library gives."""
    pid = pid or page_id(b)
    if not pid:
        return [], None
    raw, cursor = [], None
    for _ in range(META_PAGES):
        got = sc("/v1/facebook/adLibrary/company/ads", pageId=pid, status="ACTIVE", media_type="IMAGE_AND_MEME", country="ALL",
                 **({"cursor": cursor} if cursor else {})) or {}
        raw += got.get("results") or []
        cursor = got.get("cursor")
        if not cursor or not got.get("results"):
            break
    json.dump(raw, open(out / "meta_raw.json", "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    (out / "ads").mkdir(exist_ok=True)
    today = datetime.date.today()
    ads, seen, jobs = [], set(), []
    for a in raw:
        key = a.get("collation_id") or a.get("ad_archive_id")
        s = a.get("snapshot") or {}
        if key in seen or s.get("display_format") == "DPA":
            continue
        seen.add(key)
        imgs = [i.get("original_image_url") or i.get("resized_image_url") for i in s.get("images") or []]
        imgs += [c.get("original_image_url") or c.get("resized_image_url") for c in s.get("cards") or []]
        imgs = [i for i in imgs if i][:SLIDES]
        if not imgs:
            continue
        body = (s.get("body") or {}).get("text") if isinstance(s.get("body"), dict) else s.get("body")
        started = (a.get("start_date_string") or "")[:10]
        files = []
        for n, url in enumerate(imgs):
            dest = out / "ads" / f"{a.get('ad_archive_id')}_{n}.jpg"
            files.append(str(dest.relative_to(out)))
            jobs.append((url, dest))
        ads.append({"id": str(a.get("ad_archive_id")), "source": "meta", "caption": (body or "")[:800], "title": s.get("title"),
                    "cta": s.get("cta_text"), "link": s.get("link_url"), "format": s.get("display_format"), "started": started,
                    "days_running": (today - datetime.date.fromisoformat(started)).days if started else None,
                    "copies": a.get("collation_count"), "carousel": len(s.get("cards") or []) if s.get("display_format") == "CAROUSEL" else 0,
                    "files": files})
    with ThreadPoolExecutor(12) as ex:
        list(ex.map(lambda j: fetch(*j), jobs))
    return [a for a in ads if (out / a["files"][0]).exists()], pid


def linkedin(b, out):
    if not b.get("linkedin"):
        return []
    got = sc("/v1/linkedin/ads/search", company=b["linkedin"]) or {}
    (out / "li").mkdir(exist_ok=True)
    ads = []
    for a in (got.get("ads") or [])[:30]:
        url = a.get("image") or (a.get("images") or [None])[0]
        if not url:
            continue
        dest = out / "li" / f"{a.get('id')}_0.jpg"
        if fetch(url, dest):
            ads.append({"id": str(a.get("id")), "source": "linkedin", "caption": (a.get("description") or a.get("commentary") or "")[:800],
                        "title": a.get("headline"), "files": [str(dest.relative_to(out))]})
    return ads


def run(b):
    out = Path("data") / b["slug"]
    out.mkdir(parents=True, exist_ok=True)
    t = time.time()
    s = site(b, out)
    posts, read = instagram(b, out)
    ads, pid = meta(b, out)
    li = linkedin(b, out)
    rec = {"brand": b, "page_id": pid, "ig_items_read": read, "items": posts + ads + li}
    json.dump(rec, open(out / "collected.json", "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print(f"{b['slug']}: site {'ok' if s else 'none'}, ig {len(posts)} picture posts of {read}, meta {len(ads)}, linkedin {len(li)}, {time.time()-t:.0f}s", flush=True)


def refresh_meta(b):
    """Replaces only the Meta ads in an existing collected.json (Instagram and LinkedIn stay as collected)."""
    out = Path("data") / b["slug"]
    rec = json.load(open(out / "collected.json", encoding="utf-8"))
    ads, pid = meta(b, out, rec.get("page_id"))
    rec["items"] = [it for it in rec["items"] if it["source"] != "meta"] + ads
    rec["page_id"] = pid
    json.dump(rec, open(out / "collected.json", "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print(f"{b['slug']}: meta {len(ads)} (formats {sorted(set(a['format'] for a in ads))})", flush=True)


if __name__ == "__main__":
    args = sys.argv[1:]
    meta_only = "--meta-only" in args
    only = [a for a in args if not a.startswith("--")]
    for b in BRANDS:
        if not only or b["slug"] in only:
            (refresh_meta if meta_only else run)(b)
    print("credits", credits)
