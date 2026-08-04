#!/usr/bin/env python3
# YouTube channel inventory（flat 枚舉 + 可續跑 metadata enrich + event-cluster 初稿）
#
# 用法：
#   python3 scripts/research/yt/yt_inventory.py \
#     --config /absolute/path/to/channel.json --out-dir /path/to/output
#   python3 scripts/research/yt/yt_inventory.py \
#     --config /absolute/path/to/channel.json --out-dir /path/to/output \
#     --enrich [--cookies-from-browser chrome] [--diff /path/to/old.csv]
#
# 成功時不印 PASS；自檢違規一律印 FAIL 並 exit 1。enrich 中斷後重跑同一指令，
# 會讀 <out-dir>/enrich-state.json 跳過已完成 id。

import argparse
import csv
import difflib
import json
import os
import re
import shutil
import subprocess
import sys
import unicodedata
from collections import Counter
from datetime import datetime
from pathlib import Path


REQUIRED_TABS = ('videos', 'streams', 'shorts')
SHORT_VIDEO_MAX_SECONDS = 180
YT_DLP_FALLBACK = Path('/opt/homebrew/bin/yt-dlp')
CSV_FIELDS = [
    'id', 'tab', 'title', 'duration_s', 'url', 'upload_date', 'view_count',
    'subs_available', 'availability', 'derived_from', 'canonical_event_id',
]
EVENT_CLUSTER_FIELDS = ['video_id', 'canonical_event_id', 'method', 'score']
STATE_VERSION = 1
UNAVAILABLE_VALUES = {
    'private', 'premium_only', 'subscriber_only', 'needs_auth', 'unavailable',
    'explicitly-unavailable', 'explicitly_unavailable',
}
UNAVAILABLE_RE = re.compile(
    r'(members?-only|join this channel|private video|video unavailable|'
    r'not available|has been removed|deleted video|requires payment|'
    r'this video is private|此影片無法觀看|會員專屬|私人影片)',
    re.I,
)
_FALLBACK_WARNING_EMITTED = False


class InventoryError(Exception):
    pass


def normalize_upload_date(value):
    if value is None or value == '':
        return None
    text = str(value).strip()
    for fmt in ('%Y%m%d', '%Y-%m-%d'):
        try:
            return datetime.strptime(text[:10], fmt).date().isoformat()
        except ValueError:
            pass
    return text


def normalize_availability(value, title=''):
    raw = str(value).strip() if value is not None else ''
    lowered = raw.lower().replace('-', '_')
    if lowered in UNAVAILABLE_VALUES or UNAVAILABLE_RE.search(str(title or '')):
        return 'explicitly-unavailable'
    return raw or None


def canonical_video_url(video_id, tab, supplied_url=None):
    if supplied_url and str(supplied_url).startswith(('https://', 'http://')):
        return str(supplied_url)
    if tab == 'shorts':
        return f'https://www.youtube.com/shorts/{video_id}'
    return f'https://www.youtube.com/watch?v={video_id}'


def parse_flat_playlist(payload, tab):
    if not isinstance(payload, dict):
        raise InventoryError(f'{tab}: flat playlist root 需為 object')
    entries = payload.get('entries')
    if entries is None:
        entries = []
    if not isinstance(entries, list):
        raise InventoryError(f'{tab}: entries 需為 list')

    rows = []
    for index, entry in enumerate(entries, 1):
        if not isinstance(entry, dict):
            raise InventoryError(f'{tab}: entry {index} 需為 object')
        video_id = entry.get('id')
        if video_id is None or not str(video_id).strip():
            raise InventoryError(f'{tab}: entry {index} 缺 id')
        video_id = str(video_id).strip()
        duration = entry.get('duration')
        if isinstance(duration, float) and duration.is_integer():
            duration = int(duration)
        rows.append({
            'id': video_id,
            'tab': tab,
            'title': str(entry.get('title') or ''),
            'duration_s': duration,
            'url': canonical_video_url(video_id, tab, entry.get('url') or entry.get('webpage_url')),
            'upload_date': normalize_upload_date(entry.get('upload_date')),
            'view_count': entry.get('view_count'),
            'subs_available': None,
            'availability': normalize_availability(entry.get('availability'), entry.get('title')),
            'derived_from': 'original',
            'canonical_event_id': video_id,
        })
    return rows


def merge_flat_playlists(payloads):
    rows = []
    for tab in REQUIRED_TABS:
        rows.extend(parse_flat_playlist(payloads.get(tab, {'entries': []}), tab))
    return rows


def load_config(path):
    try:
        doc = json.loads(Path(path).read_text(encoding='utf-8'))
    except FileNotFoundError:
        raise InventoryError(f'config 不存在: {path}')
    except json.JSONDecodeError as exc:
        raise InventoryError(f'config JSON parse fail: {exc}')
    if not isinstance(doc, dict):
        raise InventoryError('config root 需為 object')
    channel_id = doc.get('channel_id')
    tabs = doc.get('tabs')
    if not isinstance(channel_id, str) or not channel_id.strip():
        raise InventoryError('config channel_id 需非空字串')
    if not isinstance(tabs, list) or any(not isinstance(tab, str) for tab in tabs):
        raise InventoryError('config tabs 需為 string list')
    if set(tabs) != set(REQUIRED_TABS) or len(tabs) != len(REQUIRED_TABS):
        raise InventoryError(f'config tabs 必須恰為 {list(REQUIRED_TABS)}')
    return doc


def find_yt_dlp():
    found = shutil.which('yt-dlp')
    if found:
        return found
    if YT_DLP_FALLBACK.is_file():
        return str(YT_DLP_FALLBACK)
    raise InventoryError('找不到 yt-dlp（PATH 與 /opt/homebrew/bin/yt-dlp 都沒有）')


def _run_command(command):
    return subprocess.run(command, capture_output=True, text=True)


def fetch_flat_playlist(channel_id, tab, cookies_from_browser=None, runner=None):
    runner = runner or _run_command
    command = [find_yt_dlp(), '--flat-playlist', '-J']
    if cookies_from_browser:
        command.extend(['--cookies-from-browser', cookies_from_browser, '--sleep-requests', '1.5'])
    command.append(f'https://www.youtube.com/channel/{channel_id}/{tab}')
    result = runner(command)
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or 'unknown yt-dlp error').strip().splitlines()[-1]
        raise InventoryError(f'{tab}: yt-dlp flat 枚舉失敗: {detail}')
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise InventoryError(f'{tab}: yt-dlp JSON parse fail: {exc}')


def enumerate_channel(config, out_dir, cookies_from_browser=None, fetcher=None):
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    fetcher = fetcher or fetch_flat_playlist
    payloads = {}
    for tab in config['tabs']:
        payload = fetcher(config['channel_id'], tab, cookies_from_browser)
        payloads[tab] = payload
        (out_dir / f'raw-{tab}.json').write_text(
            json.dumps(payload, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return merge_flat_playlists(payloads)


def _parse_dump_json(stdout):
    text = (stdout or '').strip()
    if not text:
        return None
    try:
        value = json.loads(text)
        return value if isinstance(value, dict) else None
    except json.JSONDecodeError:
        pass
    for line in reversed(text.splitlines()):
        try:
            value = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(value, dict):
            return value
    return None


def fetch_video_metadata(row, cookies_from_browser=None, runner=None):
    runner = runner or _run_command
    command = [
        find_yt_dlp(), '--dump-json', '--skip-download', '--sleep-requests', '1.5',
    ]
    if cookies_from_browser:
        command.extend(['--cookies-from-browser', cookies_from_browser])
    command.append(row['url'])
    result = runner(command)
    metadata = _parse_dump_json(result.stdout)
    if metadata is not None:
        return 'enriched', metadata, None
    detail = (result.stderr or result.stdout or 'yt-dlp 未回傳 metadata').strip()
    last_line = detail.splitlines()[-1] if detail else 'yt-dlp 未回傳 metadata'
    if UNAVAILABLE_RE.search(detail):
        return 'unavailable', None, last_line
    return 'error', None, last_line


def metadata_updates(metadata):
    subtitles_present = 'subtitles' in metadata or 'automatic_captions' in metadata
    subs_available = None
    if subtitles_present:
        subs_available = bool(metadata.get('subtitles') or metadata.get('automatic_captions'))
    duration = metadata.get('duration')
    if isinstance(duration, float) and duration.is_integer():
        duration = int(duration)
    updates = {}
    upload_date = normalize_upload_date(metadata.get('upload_date'))
    availability = normalize_availability(metadata.get('availability'), metadata.get('title'))
    if upload_date is not None:
        updates['upload_date'] = upload_date
    if metadata.get('view_count') is not None:
        updates['view_count'] = metadata.get('view_count')
    if subs_available is not None:
        updates['subs_available'] = subs_available
    if availability is not None:
        updates['availability'] = availability
    if duration is not None:
        updates['duration_s'] = duration
    chapters = metadata.get('chapters')
    if not isinstance(chapters, list):
        chapters = []
    return updates, chapters


def load_enrich_state(path):
    path = Path(path)
    if not path.exists():
        return {'version': STATE_VERSION, 'items': {}}
    try:
        state = json.loads(path.read_text(encoding='utf-8'))
    except json.JSONDecodeError as exc:
        raise InventoryError(f'enrich-state.json parse fail: {exc}')
    if not isinstance(state, dict) or not isinstance(state.get('items'), dict):
        raise InventoryError('enrich-state.json schema fail: items 需為 object')
    return state


def save_enrich_state(path, state):
    path = Path(path)
    temporary = path.with_name(path.name + '.tmp')
    temporary.write_text(json.dumps(state, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    os.replace(str(temporary), str(path))


def apply_enrich_state(rows, state):
    items = state.get('items', {})
    for row in rows:
        item = items.get(row['id'])
        if not isinstance(item, dict) or item.get('status') not in ('enriched', 'unavailable'):
            continue
        updates = item.get('metadata')
        if isinstance(updates, dict):
            for key in ('upload_date', 'view_count', 'subs_available', 'availability', 'duration_s'):
                if key in updates:
                    row[key] = updates[key]
        if item.get('status') == 'unavailable':
            row['availability'] = 'explicitly-unavailable'


def _write_chapters(out_dir, video_id, chapters):
    chapter_dir = Path(out_dir) / 'chapters'
    chapter_dir.mkdir(parents=True, exist_ok=True)
    payload = {'video_id': video_id, 'chapters': chapters}
    (chapter_dir / f'{video_id}.json').write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def enrich_inventory(rows, out_dir, cookies_from_browser=None, fetcher=None):
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    state_path = out_dir / 'enrich-state.json'
    state = load_enrich_state(state_path)
    apply_enrich_state(rows, state)
    fetcher = fetcher or fetch_video_metadata
    errors = []

    for row in rows:
        prior = state['items'].get(row['id'])
        if isinstance(prior, dict) and prior.get('status') in ('enriched', 'unavailable'):
            continue
        status, metadata, error = fetcher(row, cookies_from_browser)
        now = datetime.now().astimezone().isoformat(timespec='seconds')
        if status == 'enriched' and isinstance(metadata, dict):
            updates, chapters = metadata_updates(metadata)
            _write_chapters(out_dir, row['id'], chapters)
            row.update(updates)
            state['items'][row['id']] = {
                'status': 'enriched', 'metadata': updates, 'updated_at': now,
            }
        elif status == 'unavailable':
            row['availability'] = 'explicitly-unavailable'
            updates = {'availability': 'explicitly-unavailable'}
            state['items'][row['id']] = {
                'status': 'unavailable', 'metadata': updates, 'error': error, 'updated_at': now,
            }
        else:
            message = error or 'unknown yt-dlp error'
            state['items'][row['id']] = {
                'status': 'error', 'error': message, 'updated_at': now,
            }
            errors.append(f'{row["id"]}: {message}')
        save_enrich_state(state_path, state)
    return errors


def normalize_title(title):
    text = unicodedata.normalize('NFKC', str(title or '')).casefold()
    return re.sub(r'[\W_]+', '', text, flags=re.UNICODE)


def difflib_partial_ratio(left, right):
    left = str(left)
    right = str(right)
    if not left or not right:
        return 0.0
    shorter, longer = (left, right) if len(left) <= len(right) else (right, left)
    matcher = difflib.SequenceMatcher(None, shorter, longer)
    best = 0.0
    for block in matcher.get_matching_blocks():
        start = max(block[1] - block[0], 0)
        window = longer[start:start + len(shorter)]
        score = difflib.SequenceMatcher(None, shorter, window).ratio()
        best = max(best, score)
        if best > 0.995:
            break
    return best * 100.0


def get_partial_ratio_scorer():
    global _FALLBACK_WARNING_EMITTED
    try:
        from rapidfuzz import fuzz
        return fuzz.partial_ratio, 'rapidfuzz-partial_ratio'
    except ImportError:
        if not _FALLBACK_WARNING_EMITTED:
            print('WARN rapidfuzz 不可用；derived_from 改用 stdlib difflib fallback', file=sys.stderr)
            _FALLBACK_WARNING_EMITTED = True
        return difflib_partial_ratio, 'difflib-partial_ratio'


def _parse_row_date(value):
    normalized = normalize_upload_date(value)
    if not normalized:
        return None
    try:
        return datetime.strptime(normalized, '%Y-%m-%d').date()
    except ValueError:
        return None


def is_short_candidate(row):
    if row.get('tab') == 'shorts':
        return True
    duration = row.get('duration_s')
    return row.get('tab') == 'videos' and isinstance(duration, (int, float)) and duration <= SHORT_VIDEO_MAX_SECONDS


def classify_event_clusters(rows, threshold=70.0, max_days=7, scorer=None, method=None):
    if scorer is None:
        scorer, method = get_partial_ratio_scorer()
    method = method or 'partial-ratio'
    streams = []
    for index, row in enumerate(rows):
        if row.get('tab') != 'streams':
            continue
        uploaded = _parse_row_date(row.get('upload_date'))
        if uploaded:
            streams.append((index, row, uploaded, normalize_title(row.get('title'))))

    draft = []
    for row in rows:
        row['derived_from'] = 'original'
        row['canonical_event_id'] = row['id']
        match_method = 'self'
        match_score = None
        uploaded = _parse_row_date(row.get('upload_date'))
        title = normalize_title(row.get('title'))
        best = None
        if is_short_candidate(row) and uploaded and title:
            for index, stream, stream_date, stream_title in streams:
                day_delta = abs((uploaded - stream_date).days)
                if day_delta > max_days or not stream_title:
                    continue
                score = float(scorer(title, stream_title))
                rank = (score, -day_delta, -index)
                if best is None or rank > best[0]:
                    best = (rank, stream, score)
        if best is not None and best[2] >= threshold:
            row['derived_from'] = 'clip'
            row['canonical_event_id'] = best[1]['id']
            match_method = f'{method}+date-within-{max_days}d'
            match_score = round(best[2], 2)
        draft.append({
            'video_id': row['id'],
            'canonical_event_id': row['canonical_event_id'],
            'method': match_method,
            'score': match_score,
        })
    return draft


def _csv_value(value):
    if value is None:
        return ''
    if isinstance(value, bool):
        return 'true' if value else 'false'
    return value


def write_inventory(rows, out_dir):
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    jsonl_path = out_dir / 'inventory.jsonl'
    csv_path = out_dir / 'inventory.csv'
    with jsonl_path.open('w', encoding='utf-8') as handle:
        for row in rows:
            handle.write(json.dumps({key: row.get(key) for key in CSV_FIELDS}, ensure_ascii=False) + '\n')
    with csv_path.open('w', encoding='utf-8', newline='') as handle:
        writer = csv.DictWriter(handle, fieldnames=CSV_FIELDS)
        writer.writeheader()
        for row in rows:
            writer.writerow({key: _csv_value(row.get(key)) for key in CSV_FIELDS})
    return csv_path, jsonl_path


def write_event_cluster_draft(rows, out_dir):
    path = Path(out_dir) / 'event-cluster-draft.csv'
    with path.open('w', encoding='utf-8', newline='') as handle:
        writer = csv.DictWriter(handle, fieldnames=EVENT_CLUSTER_FIELDS)
        writer.writeheader()
        for row in rows:
            writer.writerow({key: _csv_value(row.get(key)) for key in EVENT_CLUSTER_FIELDS})
    return path


def read_csv_ids(path):
    try:
        handle = Path(path).open('r', encoding='utf-8-sig', newline='')
    except FileNotFoundError:
        raise InventoryError(f'--diff 舊 CSV 不存在: {path}')
    with handle:
        reader = csv.DictReader(handle)
        if not reader.fieldnames or 'id' not in reader.fieldnames:
            raise InventoryError(f'--diff 舊 CSV 缺 id 欄: {path}')
        return {str(row.get('id') or '').strip() for row in reader if str(row.get('id') or '').strip()}


def write_new_ids(rows, old_ids, out_dir):
    new_ids = [row['id'] for row in rows if row['id'] not in old_ids]
    text = ''.join(f'{video_id}\n' for video_id in new_ids)
    (Path(out_dir) / 'new-ids.txt').write_text(text, encoding='utf-8')
    return new_ids


def _count_csv_rows(path):
    with Path(path).open('r', encoding='utf-8-sig', newline='') as handle:
        return sum(1 for _ in csv.DictReader(handle))


def _count_jsonl_rows(path):
    count = 0
    with Path(path).open('r', encoding='utf-8') as handle:
        for line_number, line in enumerate(handle, 1):
            if not line.strip():
                continue
            try:
                json.loads(line)
            except json.JSONDecodeError as exc:
                raise InventoryError(f'inventory.jsonl line {line_number} parse fail: {exc}')
            count += 1
    return count


def validate_inventory(rows, csv_path, jsonl_path, enriched=False):
    errors = []
    tab_counts = Counter(row.get('tab') for row in rows)
    for tab in REQUIRED_TABS:
        if tab_counts[tab] == 0:
            errors.append(f'{tab} tab 零筆')

    id_counts = Counter(row.get('id') for row in rows)
    duplicates = sorted(str(video_id) for video_id, count in id_counts.items() if count > 1)
    if duplicates:
        errors.append(f'id 重複: {duplicates}')

    try:
        csv_count = _count_csv_rows(csv_path)
        jsonl_count = _count_jsonl_rows(jsonl_path)
        if csv_count != jsonl_count or csv_count != len(rows):
            errors.append(
                f'csv/jsonl 筆數不一致: csv={csv_count}, jsonl={jsonl_count}, memory={len(rows)}')
    except (OSError, InventoryError) as exc:
        errors.append(str(exc))

    if enriched and rows:
        missing = sum(1 for row in rows if not row.get('upload_date'))
        ratio = missing / len(rows)
        if ratio > 0.10:
            errors.append(f'enrich 後缺 upload_date {missing}/{len(rows)} ({ratio:.1%}) > 10%')
    return errors


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description='YouTube channel inventory + resumable enrichment')
    parser.add_argument('--config', required=True, help='channel.json（可在 embedded repo，以執行期路徑傳入）')
    parser.add_argument('--out-dir', required=True)
    parser.add_argument('--diff', metavar='OLD_CSV', help='另寫 <out-dir>/new-ids.txt')
    parser.add_argument('--enrich', action='store_true')
    parser.add_argument('--cookies-from-browser', metavar='BROWSER')
    return parser.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    try:
        config = load_config(args.config)
        old_ids = read_csv_ids(args.diff) if args.diff else None
        rows = enumerate_channel(config, args.out_dir, args.cookies_from_browser)
        enrich_errors = []
        if args.enrich:
            enrich_errors = enrich_inventory(rows, args.out_dir, args.cookies_from_browser)
        draft = classify_event_clusters(rows)
        csv_path, jsonl_path = write_inventory(rows, args.out_dir)
        write_event_cluster_draft(draft, args.out_dir)
        if old_ids is not None:
            write_new_ids(rows, old_ids, args.out_dir)
        errors = [f'enrich {message}' for message in enrich_errors]
        errors.extend(validate_inventory(rows, csv_path, jsonl_path, enriched=args.enrich))
        for error in errors:
            print('FAIL', error, file=sys.stderr)
        return 1 if errors else 0
    except KeyboardInterrupt:
        print('FAIL enrich 已中斷；重跑相同指令會由 enrich-state.json 續跑', file=sys.stderr)
        return 130
    except (InventoryError, OSError) as exc:
        print('FAIL', exc, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
