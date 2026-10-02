#!/usr/bin/env python3
"""Read public Podcast/IG continuity before drafting; never infer unpublished work.

This is editorial context, not a source for market prices, positions or calls.
An unavailable public site is reported as a gap and never blocks the script.
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import html
from http.client import HTTPException
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo


PODCAST_DIR = Path(__file__).resolve().parent.parent
RSS_URL = "https://open.firstory.me/rss/user/cmmlxzdca1gpj01y9fau407u4"
IG_PROFILE = "https://www.instagram.com/jiucaivoice/"
TAIPEI = ZoneInfo("Asia/Taipei")
EPISODE_TITLE = re.compile(r"^EP\.?\s*(\d+)\s*[｜|:：–-]", re.I)
IG_POST_PATH = re.compile(r"^/p/([A-Za-z0-9_-]+)/?$")
OG_URL = re.compile(r'<meta\s+property="og:url"\s+content="([^"]+)"', re.I)
OG_TITLE = re.compile(r'<meta\s+property="og:title"\s+content="([^"]+)"', re.I)
OG_DESCRIPTION = re.compile(r'<meta\s+property="og:description"\s+content="([^"]+)"', re.I)
IG_PUBLIC_DATE = re.compile(r"\bon ([A-Za-z]+ \d{1,2}, \d{4}):")
TAG = re.compile(r"<[^>]+>")


def fetch(url):
    request = urllib.request.Request(url, headers={"User-Agent": "JiuCaiPodcastPublicContext/1.0"})
    with urllib.request.urlopen(request, timeout=4) as response:
        return response.read()


def clean(text, limit=650):
    plain = html.unescape(TAG.sub(" ", text or ""))
    plain = " ".join(plain.split())
    advertising = re.search(r"以上為[^—]{0,200}廣告\s*——", plain)
    if advertising:
        plain = plain[advertising.end():].strip()
    return plain[:limit]


def podcast_items(rss_bytes, before_date):
    root = ET.fromstring(rss_bytes)
    if root.tag != "rss" or not root.findall("./channel/item"):
        raise ValueError("Firstory RSS 缺 channel/item，無法確認公開集數")
    found = []
    skipped = []
    for item in root.findall("./channel/item"):
        title = (item.findtext("title") or "").strip()
        match = EPISODE_TITLE.match(title)
        enclosure = item.find("enclosure")
        try:
            published = parsedate_to_datetime(item.findtext("pubDate") or "")
            if published.tzinfo is None:
                skipped.append({"title": title, "published_at_taipei": None,
                                "reason": "RSS pubDate 無可驗證時區；不能判定是否為最近一集"})
                continue
            if published.astimezone(TAIPEI).date().isoformat() >= before_date:
                continue
        except (TypeError, ValueError, IndexError):
            skipped.append({"title": title, "published_at_taipei": None,
                            "reason": "RSS pubDate 缺失或格式無法解析；不能判定是否為最近一集"})
            continue
        published_at = published.astimezone(TAIPEI).strftime("%Y-%m-%d(%a) %H:%M")
        if not match or not item.findtext("guid") or enclosure is None or not enclosure.get("url"):
            skipped.append({"title": title, "published_at_taipei": published_at,
                            "reason": "集號格式或 RSS 音檔／guid 缺件；不能當已核對單集"})
            continue
        found.append({
            "episode": f"ep{match.group(1)}", "title": title,
            "published_at_taipei": published_at,
            "url": (item.findtext("link") or "").strip(),
            "description_excerpt": clean(item.findtext("description") or ""),
            "public_audio_enclosure": True,
            "public_audio_url": enclosure.get("url"),
            "audio_transcribed_this_run": False,
        })
    return (sorted(found, key=lambda item: item["published_at_taipei"], reverse=True)[:3],
            sorted(skipped, key=lambda item: item["published_at_taipei"] or "9999", reverse=True)[:3])


def episode_key(value):
    match = re.fullmatch(r"(?i)ep\s*0*([1-9]\d*)", str(value or ""))
    return f"ep{match.group(1)}" if match else str(value or "").casefold()


def confirmation_time(value):
    if not isinstance(value, str):
        return None
    try:
        instant = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if instant.tzinfo is None:
            return None
        return instant.astimezone(timezone.utc).isoformat()
    except (ValueError, OverflowError):
        return None


def local_copy_check(podcast_dir, row):
    claimed = row.get("published_version_verified") is True
    evidence = row.get("verification") if isinstance(row.get("verification"), dict) else {}
    refs = evidence.get("local_images")
    if not claimed:
        return False, "not_claimed", []
    if not isinstance(refs, list) or not refs:
        return False, "image_sha_missing", []
    checked = []
    base = podcast_dir.resolve()
    for ref in refs:
        if not isinstance(ref, dict):
            return False, "image_ref_invalid", []
        relative, expected = ref.get("path"), ref.get("sha256")
        if not isinstance(relative, str) or not re.fullmatch(r"[0-9a-f]{64}", str(expected)):
            return False, "image_ref_invalid", []
        candidate = base / relative
        file = candidate.resolve()
        if candidate.is_symlink() or not file.is_relative_to(base) or not file.is_file():
            return False, "image_missing_or_unsafe", []
        if hashlib.sha256(file.read_bytes()).hexdigest() != expected:
            return False, "image_sha_drift", []
        checked.append({"path": relative, "sha256": expected})
    return True, "sha_verified", checked


def ig_published_date(page):
    meta = OG_DESCRIPTION.search(page)
    match = IG_PUBLIC_DATE.search(html.unescape(meta.group(1))) if meta else None
    if not match:
        return None
    try:
        return datetime.strptime(match.group(1), "%B %d, %Y").date().isoformat()
    except ValueError:
        return None


def confirmed_ig_urls(podcast_dir, before_date):
    events = []
    gaps = []
    ambiguous_urls = set()
    ambiguous_episodes = set()
    ambiguous_directories = set()
    directory_episodes = {}
    for file in podcast_dir.glob("ep*/publication-confirmations/*.json"):
        relative = str(file.relative_to(podcast_dir))
        directory = file.parent
        try:
            row = json.loads(file.read_text())
        except (OSError, ValueError):
            gaps.append({"episode": None, "confirmation_path": relative,
                         "reason": "發布回執無法讀取或不是有效 JSON"})
            ambiguous_directories.add(directory)
            continue
        if not isinstance(row, dict):
            gaps.append({"episode": None, "confirmation_path": relative,
                         "reason": "發布回執不是 JSON object，忽略該筆不拖累 RSS"})
            ambiguous_directories.add(directory)
            continue
        ep_key = episode_key(row.get("episode"))
        if ep_key:
            directory_episodes.setdefault(directory, set()).add(ep_key)
        if "published" in row and type(row["published"]) is not bool:
            gaps.append({"episode": row.get("episode"), "confirmation_path": relative,
                         "reason": "published 不是 JSON boolean；不能判定是否為撤回"})
            if ep_key:
                ambiguous_episodes.add(ep_key)
            else:
                ambiguous_directories.add(directory)
            continue
        if "published" not in row:
            gaps.append({"episode": row.get("episode"), "confirmation_path": relative,
                         "reason": "發布回執缺 published；不能判定是否為撤回"})
            if ep_key:
                ambiguous_episodes.add(ep_key)
            else:
                ambiguous_directories.add(directory)
            continue
        if not ep_key:
            gaps.append({"episode": None, "confirmation_path": relative,
                         "reason": "發布回執缺 episode；同目錄公開狀態無法確認"})
            ambiguous_directories.add(directory)
            continue
        confirmed_at = confirmation_time(row.get("recorded_at"))
        publication_date = row.get("publication_date") if isinstance(row.get("publication_date"), str) else None
        if publication_date:
            try:
                if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", publication_date):
                    raise ValueError("publication_date 非 YYYY-MM-DD")
                date.fromisoformat(publication_date)
            except ValueError:
                gaps.append({"episode": row.get("episode"), "confirmation_path": relative,
                             "reason": "publication_date 格式無效，不能用來判斷貼文先後"})
                publication_date = None
        if publication_date and publication_date >= before_date:
            continue
        urls = ([row["published_url"]] if isinstance(row.get("published_url"), str) else [])
        multiples = row.get("published_urls")
        urls += [url for url in multiples if isinstance(url, str)] if isinstance(multiples, list) else []
        parsed_urls = []
        for url in urls:
            try:
                parsed = urlparse(url)
            except ValueError:
                parsed = None
            if parsed is None or parsed.scheme != "https" or parsed.netloc not in {"instagram.com", "www.instagram.com"} or not IG_POST_PATH.match(parsed.path):
                gaps.append({"episode": row.get("episode"), "confirmation_path": relative,
                             "reason": "貼文網址不是可核對的 Instagram /p/ URL"})
                if row["published"] is False:
                    ambiguous_episodes.add(ep_key)
                continue
            parsed_urls.append(f"https://www.instagram.com{parsed.path}")
        if not confirmed_at:
            gaps.append({"episode": row.get("episode"), "confirmation_path": relative,
                         "reason": "recorded_at 缺失或非含時區 ISO 時間；不能決定新舊回執"})
            if parsed_urls:
                ambiguous_urls.update(parsed_urls)
            else:
                ambiguous_episodes.add(ep_key)
            continue
        if not urls:
            if row["published"] is True:
                gaps.append({"episode": row.get("episode"), "confirmation_path": relative,
                             "reason": "本人確認已發布，但確認檔沒有可核對的 IG 貼文網址"})
            else:
                events.append({"episode": row.get("episode"), "episode_key": ep_key,
                               "published": False, "url": None, "confirmed_at": confirmed_at,
                               "confirmation_path": relative})
        for url in parsed_urls:
            verified, copy_status, images = local_copy_check(podcast_dir, row)
            events.append({"url": url, "episode": row.get("episode"), "episode_key": ep_key,
                           "published": row["published"],
                           "publication_date": publication_date,
                           "confirmed_at": confirmed_at,
                           "confirmed_local_date": datetime.fromisoformat(confirmed_at).astimezone(TAIPEI).date().isoformat(),
                           "confirmation_path": relative,
                           "published_version_verified_claimed": row.get("published_version_verified") is True,
                           "published_version_verified": verified,
                           "local_copy_status": copy_status,
                           "verified_local_images": images})
    for directory in ambiguous_directories:
        ambiguous_episodes.update(directory_episodes.get(directory, set()))
    # Revisions are ordered by confirmation time, never by the post's publication
    # date. A later published:false (with or without a URL) revokes older claims.
    events.sort(key=lambda row: (row["confirmed_at"], row["confirmation_path"]), reverse=True)
    withdrawn_episodes = {}
    seen_urls = set()
    found = []
    for row in events:
        if row["url"] is None:
            withdrawn_episodes.setdefault(row["episode_key"], row["confirmed_at"])
            continue
        if row["url"] in seen_urls:
            continue
        seen_urls.add(row["url"])
        if row["url"] in ambiguous_urls or row["episode_key"] in ambiguous_episodes:
            gaps.append({"episode": row["episode"], "confirmation_path": row["confirmation_path"],
                         "reason": "另有缺時間或格式不明的同篇／同集回執，不能判定當前發布狀態"})
            continue
        if row["published"] is False or (row["episode_key"] in withdrawn_episodes
                                           and withdrawn_episodes[row["episode_key"]] >= row["confirmed_at"]):
            gaps.append({"episode": row["episode"], "confirmation_path": row["confirmation_path"],
                         "reason": "較新的確認已撤回這篇公開貼文"})
            continue
        if row["published_version_verified_claimed"] and not row["published_version_verified"]:
            gaps.append({"episode": row["episode"], "confirmation_path": row["confirmation_path"],
                         "reason": f"舊同版簽認缺逐張 SHA 或本機圖已變：{row['local_copy_status']}；只讀公開文字"})
        row.pop("published")
        row.pop("episode_key")
        found.append(row)
    # A later confirmation does not prove its post was already public by this
    # episode. Prefer candidates with a known prior date before the 3-post cap.
    found.sort(key=lambda row: (row["publication_date"] is not None and row["publication_date"] < before_date
                                or row["confirmed_local_date"] < before_date, row["confirmed_at"]), reverse=True)
    return found[:3], gaps


def build_context(podcast_dir, episode, rss_bytes=None, profile_bytes=None, fetcher=fetch):
    registry = json.loads((podcast_dir / "episode-registry.json").read_text())
    entry = registry["episodes"][episode]
    result = {"episode": episode, "air_date": entry["air_date"],
              "purpose": "已公開內容延續；不得當行情、持倉或未發布主張的證據",
              "podcast": {"source": RSS_URL},
              "instagram": {"profile": IG_PROFILE, "discovery_limited": True,
                            "note": "公開個人頁未必列出最近貼文；只核對已找到的公開網址，不把本機卡當已發布。"}}
    known, gaps = confirmed_ig_urls(podcast_dir, entry["air_date"])
    result["instagram"]["local_confirmation_gaps"] = gaps
    posts = []
    # Parallel fetches reduce normal latency. The parent author job still has
    # a 12-second hard timeout; an unusually slow response may lose this readback.
    with ThreadPoolExecutor(max_workers=5) as pool:
        rss_future = pool.submit(lambda: rss_bytes if rss_bytes is not None else fetcher(RSS_URL))
        profile_future = pool.submit(lambda: profile_bytes if profile_bytes is not None else fetcher(IG_PROFILE))
        post_futures = [(row, pool.submit(fetcher, row["url"])) for row in known]
        try:
            items, skipped = podcast_items(rss_future.result(), entry["air_date"])
            latest_skipped = bool(skipped) and (not items or skipped[0]["published_at_taipei"] is None
                                             or skipped[0]["published_at_taipei"] >= items[0]["published_at_taipei"])
            result["podcast"].update(status="partial" if latest_skipped else "read",
                                      recent_items=items, skipped_items=skipped,
                                      note="RSS 說明是上架文字，不是已聽校口播；音檔網址不代表本輪已轉錄。")
        except (OSError, ValueError, ET.ParseError, HTTPException) as error:
            result["podcast"].update(status="unavailable", error=str(error))
        try:
            page = profile_future.result().decode("utf-8", "replace")
            match = OG_URL.search(page)
            if not match or html.unescape(match.group(1)).rstrip("/") != IG_PROFILE.rstrip("/"):
                raise ValueError("公開 IG profile 無法確認是 @jiucaivoice")
            result["instagram"]["status"] = "profile_read"
        except (OSError, ValueError, HTTPException) as error:
            result["instagram"].update(status="unavailable", error=str(error))
        for row, future in post_futures:
            post = dict(row)
            post["content_checked_this_run"] = False
            post["caption_checked_this_run"] = False
            post["caption_status"] = "unavailable"
            try:
                page = future.result().decode("utf-8", "replace")
                match = OG_URL.search(page)
                canonical = html.unescape(match.group(1)).rstrip("/") if match else ""
                expected = f"https://www.instagram.com/jiucaivoice{urlparse(row['url']).path}".rstrip("/")
                if canonical != expected:
                    raise ValueError("貼文 og:url 與要核對的 @jiucaivoice shortcode 不一致")
                post["status"] = "public_url_owner_verified"
                post["canonical_url"] = canonical + "/"
                public_date = ig_published_date(page)
                post["public_publication_date"] = public_date
                if public_date and public_date >= entry["air_date"]:
                    post["status"] = "not_prior_to_episode"
                    posts.append(post)
                    continue
                proven_prior = ((row["publication_date"] is not None and row["publication_date"] < entry["air_date"])
                                or row["confirmed_local_date"] < entry["air_date"])
                if not public_date and not proven_prior:
                    post["status"] = "prior_date_unverified"
                    posts.append(post)
                    continue
                title = OG_TITLE.search(page)
                if title:
                    public_title = html.unescape(title.group(1))
                    # Instagram exposes the public caption in og:title. This
                    # does not prove any carousel image or slide was read.
                    caption = public_title.split(" on Instagram: ", 1)
                    if len(caption) == 2 and caption[1].strip().strip('"'):
                        post["caption_excerpt"] = clean(caption[1].strip().strip('"'), limit=900)
                        post["caption_checked_this_run"] = True
                        post["caption_status"] = "read"
                    else:
                        post["caption_status"] = "empty_or_unrecognized"
                else:
                    post["caption_status"] = "og_title_absent"
            except (OSError, ValueError, HTTPException) as error:
                post.update(status="unavailable", error=str(error))
            posts.append(post)
    result["instagram"]["known_posts"] = posts
    return result


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--podcast-dir", type=Path, default=PODCAST_DIR)
    parser.add_argument("--episode", required=True)
    args = parser.parse_args(argv)
    if not re.fullmatch(r"ep[1-9]\d*", args.episode):
        parser.error("--episode 必須是 ep<N>")
    try:
        print(json.dumps(build_context(args.podcast_dir, args.episode), ensure_ascii=False))
        return 0
    except (OSError, KeyError, ValueError) as error:
        print(f"PUBLIC_RELEASE_CONTEXT_BLOCKED {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
