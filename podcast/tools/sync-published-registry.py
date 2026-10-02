#!/usr/bin/env python3
"""Mark only RSS-proven podcast episodes published before producer rollover.

The RSS item must carry its own exact title prefix, guid, pubDate and enclosure.
No item, an incomplete item, or a concurrent registry edit is never guessed away.

--proof ep<N>（R056）：只讀，印出該集 RSS 上架證明（PROVEN）；不看 registry status、不寫檔。

Exit codes: 0 = NOOP / WOULD_UPDATE / UPDATED / PROVEN; 2 = BLOCKED (RSS 內容與 registry 衝突，
例如日期早於 air_date、同前綴重複、缺音檔)；3 = UNAVAILABLE（抓不到或解析不了 RSS）。
2 與 3 都不寫 registry。post-close-trigger 對兩者只告警、不擋收料——上架狀態沒更新時，
check-friday-events 會在「最近的上一個 Friday 還不是 published」那一步點名擋下，不會退回舊集。
"""

import argparse
import hashlib
import json
import os
import sys
import tempfile
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo


RSS_URL = "https://open.firstory.me/rss/user/cmmlxzdca1gpj01y9fau407u4"
PODCAST_DIR = Path(__file__).resolve().parent.parent
TAIPEI = ZoneInfo("Asia/Taipei")


class Unavailable(Exception):
    pass


def digest(data):
    return hashlib.sha256(data).hexdigest()


def load_rss(rss_file):
    try:
        if rss_file:
            return Path(rss_file).read_bytes()
        request = urllib.request.Request(RSS_URL, headers={"User-Agent": "JiuCaiPodcastRegistrySync/1.0"})
        with urllib.request.urlopen(request, timeout=15) as response:
            return response.read()
    except Exception as error:  # 網路／HTTP／檔案任何失敗都只是「今天沒有證據」
        raise Unavailable(f"讀不到 Firstory RSS：{error}") from error


def parse_pub_date(text, episode):
    try:
        published_at = parsedate_to_datetime(text)
    except (TypeError, ValueError, IndexError):  # Python 3.9 對壞字串丟 TypeError
        published_at = None
    if published_at is None or published_at.tzinfo is None:
        raise ValueError(f"{episode} RSS pubDate 缺有效日期或時區：{text!r}")
    return published_at


def evidence_for(item, episode):
    title = (item.findtext("title") or "").strip()
    guid = (item.findtext("guid") or "").strip()
    pub_date = (item.findtext("pubDate") or "").strip()
    enclosure = item.find("enclosure")
    enclosure_url = (enclosure.get("url") or "").strip() if enclosure is not None else ""
    enclosure_parts = urlparse(enclosure_url)
    if not guid or not pub_date or enclosure_parts.scheme not in {"http", "https"} or not enclosure_parts.netloc:
        raise ValueError(f"{episode} RSS item 缺 guid／pubDate／音檔 enclosure")
    published_at = parse_pub_date(pub_date, episode)
    return published_at, {
        "episode": episode,
        "title": title,
        "guid_sha256": digest(guid.encode()),
        "pub_date_utc": published_at.astimezone(timezone.utc).isoformat(),
        "pub_date_taipei": published_at.astimezone(TAIPEI).strftime("%Y-%m-%d(%a) %H:%M"),
        "enclosure_url_sha256": digest(enclosure_url.encode()),
    }


def rss_items(rss_bytes):
    try:
        root = ET.fromstring(rss_bytes)
    except ET.ParseError as error:
        raise Unavailable(f"Firstory RSS 不是有效 XML：{error}") from error
    items = root.findall("./channel/item")
    if not items:
        raise Unavailable("Firstory RSS 沒有 channel/item，不能對帳")
    return items


def check_dates(published_at, proof, entry, episode, now):
    # 日期錯就不猜：早於播出日（台北）或晚於現在一天以上，都當成 RSS／registry 其中一邊寫錯。
    if published_at.astimezone(TAIPEI).date().isoformat() < entry["air_date"]:
        raise ValueError(f"{episode} RSS pubDate {proof['pub_date_taipei']} 早於 registry air_date {entry['air_date']}，不能對帳")
    if published_at > now + timedelta(days=1):
        raise ValueError(f"{episode} RSS pubDate {proof['pub_date_taipei']} 在未來，不能對帳")


def prove(podcast_dir, rss_bytes, episode, now=None):
    """R056：只讀，回傳指定集數的 RSS 上架證明；不看也不改 registry status。

    給 prepare-industry-map-week 在 finalize 當下重驗用——registry 的 published 是可手改的字串，
    不能單獨當證明。找不到、重複、缺欄位、日期不合都丟錯，不回傳半套證明。
    """
    now = now or datetime.now(timezone.utc)
    registry = json.loads((Path(podcast_dir) / "episode-registry.json").read_bytes())
    entry = registry["episodes"].get(episode)
    if entry is None:
        raise ValueError(f"{episode} 不在 episode-registry.json")
    items = rss_items(rss_bytes)
    prefix = f"EP.{entry['episode']}｜"
    matches = [item for item in items if (item.findtext("title") or "").strip().startswith(prefix)]
    if len(matches) != 1:
        raise ValueError(f"{episode} RSS 有 {len(matches)} 個 {prefix} item，不能證明已上架")
    published_at, proof = evidence_for(matches[0], episode)
    check_dates(published_at, proof, entry, episode, now)
    # reconcile 容許 pubDate 比現在晚一天內（沿用既有對帳語義）；證明「已播完」則不行：還沒到的時間不是上架證據。
    if published_at > now:
        raise ValueError(f"{episode} RSS pubDate {proof['pub_date_taipei']} 還沒到，不能證明已上架")
    return {"status": "PROVEN", "proof": proof, "rss_sha256": digest(rss_bytes)}


def reconcile(podcast_dir, rss_bytes, write, now=None):
    now = now or datetime.now(timezone.utc)
    registry_path = Path(podcast_dir) / "episode-registry.json"
    before = registry_path.read_bytes()
    registry = json.loads(before)
    items = rss_items(rss_bytes)
    marked = []
    for episode, entry in registry["episodes"].items():
        if entry["status"] != "in_production":
            continue
        prefix = f"EP.{entry['episode']}｜"
        matches = [item for item in items if (item.findtext("title") or "").strip().startswith(prefix)]
        if len(matches) > 1:
            raise ValueError(f"{episode} RSS 有 {len(matches)} 個同前綴 item，不能對帳")
        if not matches:
            continue
        published_at, proof = evidence_for(matches[0], episode)
        check_dates(published_at, proof, entry, episode, now)
        marked.append(proof)
    result = {
        "status": ("UPDATED" if write else "WOULD_UPDATE") if marked else "NOOP",
        "marked": marked,
        "rss_sha256": digest(rss_bytes),
        "registry_sha256_before": digest(before),
    }
    if not write or not marked:
        return result
    if registry_path.read_bytes() != before:
        raise ValueError("episode-registry.json 在 RSS 對帳期間變動，未寫入")
    # 只改 status；其他欄位（含建立時的 previous_published_episode 快照）原樣保留。
    for proof in marked:
        registry["episodes"][proof["episode"]]["status"] = "published"
    after = (json.dumps(registry, ensure_ascii=False, indent=2) + "\n").encode()
    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(dir=registry_path.parent, prefix=".registry-published-", delete=False) as temp:
            temp_path = Path(temp.name)
            temp.write(after)
        os.chmod(temp_path, registry_path.stat().st_mode & 0o777)
        if registry_path.read_bytes() != before:
            raise ValueError("episode-registry.json 寫入前再次變動，未取代")
        os.replace(temp_path, registry_path)
    finally:
        if temp_path is not None and temp_path.exists():
            temp_path.unlink()
    result["registry_sha256_after"] = digest(after)
    return result


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--podcast-dir", type=Path, default=PODCAST_DIR)
    parser.add_argument("--rss-file", type=Path)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--check", action="store_true")
    action.add_argument("--write", action="store_true")
    action.add_argument("--proof", metavar="EPISODE")
    args = parser.parse_args(argv)
    try:
        if args.proof:
            result = prove(args.podcast_dir, load_rss(args.rss_file), args.proof)
        else:
            result = reconcile(args.podcast_dir, load_rss(args.rss_file), args.write)
    except Unavailable as error:
        print(f"PUBLISHED_REGISTRY_SYNC_UNAVAILABLE {error}", file=sys.stderr)
        return 3
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"PUBLISHED_REGISTRY_SYNC_BLOCKED {error}", file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
