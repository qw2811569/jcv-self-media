#!/usr/bin/env python3
# yt_inventory.py 離線自測（純 Python、只讀 tests/fixtures、不打網路）。
# 跑法：python3 scripts/research/yt/test_yt_inventory.py
import csv
import json
import tempfile
from pathlib import Path
from types import SimpleNamespace

import yt_inventory as inv


HERE = Path(__file__).parent
FIXTURES = HERE / 'tests' / 'fixtures'
FAILURES = []
EXECUTED = [0]


def check(name, condition, detail=''):
    EXECUTED[0] += 1
    print(('PASS' if condition else 'FAIL'), name, detail if not condition else '')
    if not condition:
        FAILURES.append(name)


def raises(error_type, func, *args, **kwargs):
    try:
        func(*args, **kwargs)
    except error_type as exc:
        return True, str(exc)
    return False, ''


def fixture(tab):
    return json.loads((FIXTURES / f'raw-{tab}.json').read_text(encoding='utf-8'))


def row(video_id, tab, title='title', upload_date='2026-07-20', duration_s=60, **updates):
    result = {
        'id': video_id,
        'tab': tab,
        'title': title,
        'duration_s': duration_s,
        'url': inv.canonical_video_url(video_id, tab),
        'upload_date': upload_date,
        'view_count': 10,
        'subs_available': True,
        'availability': 'public',
        'derived_from': 'original',
        'canonical_event_id': video_id,
    }
    result.update(updates)
    return result


def minimal_valid_rows():
    return [row('v1', 'videos'), row('l1', 'streams'), row('s1', 'shorts')]


def write_then_validate(rows, directory, enriched=False):
    csv_path, jsonl_path = inv.write_inventory(rows, directory)
    return inv.validate_inventory(rows, csv_path, jsonl_path, enriched=enriched), csv_path, jsonl_path


payloads = {tab: fixture(tab) for tab in inv.REQUIRED_TABS}

# --- real flat-playlist fixtures: parse + merge ---
videos = inv.parse_flat_playlist(payloads['videos'], 'videos')
check('fixture videos: 61 筆', len(videos) == 61)
check('fixture videos: 欄位正規化', videos[0]['id'] == 'zrpLdp-BUW8'
      and videos[0]['duration_s'] == 5812 and videos[0]['upload_date'] is None)

streams = inv.parse_flat_playlist(payloads['streams'], 'streams')
check('fixture streams: 101 筆', len(streams) == 101)
check('fixture streams: tab/url', streams[0]['tab'] == 'streams'
      and streams[0]['url'].startswith('https://www.youtube.com/watch?v='))

shorts = inv.parse_flat_playlist(payloads['shorts'], 'shorts')
check('fixture shorts: 164 筆', len(shorts) == 164)
check('fixture shorts: flat 無 duration 但有 views', shorts[0]['duration_s'] is None
      and shorts[0]['view_count'] == 24000 and '/shorts/' in shorts[0]['url'])

merged = inv.merge_flat_playlists(payloads)
check('merge: 三 tab 共 326 筆', len(merged) == 326)
check('merge: fixture id 無重複', len({item['id'] for item in merged}) == 326)

with tempfile.TemporaryDirectory() as tmp:
    errors, csv_path, jsonl_path = write_then_validate(merged, tmp)
    draft_path = inv.write_event_cluster_draft(inv.classify_event_clusters(merged), tmp)
    with draft_path.open('r', encoding='utf-8', newline='') as handle:
        draft_count = sum(1 for _ in csv.DictReader(handle))
    with csv_path.open('r', encoding='utf-8', newline='') as handle:
        csv_count = sum(1 for _ in csv.DictReader(handle))
    check('fixture 全量產檔: csv/jsonl 自檢通過', not errors
          and csv_count == 326
          and len(jsonl_path.read_text(encoding='utf-8').splitlines()) == 326, errors)
    check('fixture 全量產檔: event draft 326 筆', draft_count == 326, draft_count)

bad, detail = raises(inv.InventoryError, inv.parse_flat_playlist, {'entries': [{'title': 'x'}]}, 'videos')
check('parse FAIL: entry 缺 id', bad and '缺 id' in detail, detail)

# --- config gate ---
with tempfile.TemporaryDirectory() as tmp:
    config_path = Path(tmp) / 'channel.json'
    config_path.write_text(json.dumps({'channel_id': 'UC1', 'tabs': ['videos', 'streams']}), encoding='utf-8')
    bad, detail = raises(inv.InventoryError, inv.load_config, config_path)
    check('config FAIL: 缺 shorts tab', bad and 'tabs 必須恰為' in detail, detail)

    config_path.write_text(json.dumps({
        'channel_id': 'UC1', 'handle': '@handle', 'tabs': ['shorts', 'videos', 'streams'],
    }), encoding='utf-8')
    loaded = inv.load_config(config_path)
    check('config: tab 順序可不同', loaded['channel_id'] == 'UC1')

# --- yt-dlp command shape（runner stub，不打網路、不依賴安裝位置）---
commands = []


def command_runner(command):
    commands.append(command)
    return SimpleNamespace(returncode=0, stdout=json.dumps(payloads['videos']), stderr='')


original_find_yt_dlp = inv.find_yt_dlp
inv.find_yt_dlp = lambda: '/fixture/yt-dlp'
try:
    fetched = inv.fetch_flat_playlist('UCfixture', 'videos', 'chrome', runner=command_runner)
finally:
    inv.find_yt_dlp = original_find_yt_dlp
check('flat command: -J/cookies/sleep/channel tab 齊', len(fetched['entries']) == 61
      and commands[0][:3] == ['/fixture/yt-dlp', '--flat-playlist', '-J']
      and commands[0][-1] == 'https://www.youtube.com/channel/UCfixture/videos'
      and '--cookies-from-browser' in commands[0] and '--sleep-requests' in commands[0])

commands = []


def unavailable_runner(command):
    commands.append(command)
    return SimpleNamespace(returncode=1, stdout='', stderr='ERROR: This video is members-only')


original_find_yt_dlp = inv.find_yt_dlp
inv.find_yt_dlp = lambda: '/fixture/yt-dlp'
try:
    status, _, _ = inv.fetch_video_metadata(row('member-cmd', 'streams'), 'chrome', runner=unavailable_runner)
finally:
    inv.find_yt_dlp = original_find_yt_dlp
check('enrich command: dump-json/skip/sleep/cookies 且 member 不炸', status == 'unavailable'
      and '--dump-json' in commands[0] and '--skip-download' in commands[0]
      and commands[0][commands[0].index('--sleep-requests') + 1] == '1.5'
      and commands[0][commands[0].index('--cookies-from-browser') + 1] == 'chrome')

# --- FAIL-only self-check cases ---
with tempfile.TemporaryDirectory() as tmp:
    base = Path(tmp)

    rows = minimal_valid_rows() + [row('s1', 'shorts')]
    errors, _, _ = write_then_validate(rows, base / 'duplicate')
    check('self-check FAIL: id 重複', any('id 重複' in error for error in errors), errors)

    rows = [row('v1', 'videos'), row('l1', 'streams')]
    errors, _, _ = write_then_validate(rows, base / 'zero-tab')
    check('self-check FAIL: shorts 零筆', any('shorts tab 零筆' in error for error in errors), errors)

    rows = minimal_valid_rows()
    errors, csv_path, jsonl_path = write_then_validate(rows, base / 'count-mismatch')
    lines = jsonl_path.read_text(encoding='utf-8').splitlines()
    jsonl_path.write_text('\n'.join(lines[:-1]) + '\n', encoding='utf-8')
    errors = inv.validate_inventory(rows, csv_path, jsonl_path)
    check('self-check FAIL: csv/jsonl 筆數不一致', any('筆數不一致' in error for error in errors), errors)

    rows = minimal_valid_rows() + [row('s2', 'shorts', upload_date=None)]
    errors, _, _ = write_then_validate(rows, base / 'missing-date', enriched=True)
    check('self-check FAIL: enrich 後缺日期 >10%', any('> 10%' in error for error in errors), errors)

    rows = [row(f'v{i}', 'videos' if i < 4 else ('streams' if i < 7 else 'shorts')) for i in range(10)]
    rows[0]['upload_date'] = None
    errors, _, _ = write_then_validate(rows, base / 'exact-ten', enriched=True)
    check('self-check: 缺日期恰 10% 可過', not errors, errors)

# --- derived_from event clustering ---
fixture_live = dict(next(item for item in streams if item['id'] == 'jiQMPggVS30'), upload_date='2026-07-07')
fixture_clip = dict(next(item for item in shorts if item['id'] == '7twEeB2YfAo'), upload_date='2026-07-07')
inv.classify_event_clusters(
    [fixture_live, fixture_clip], scorer=inv.difflib_partial_ratio, method='difflib-fixture')
check('derived_from fixture: 補上 enrich 日期後可歸 event', fixture_clip['derived_from'] == 'clip'
      and fixture_clip['canonical_event_id'] == 'jiQMPggVS30')

live = row('live1', 'streams', title='台股重挫後怎麼看 AI 油價 資金面三大關鍵', upload_date='2026-07-20', duration_s=7200)
clip = row('clip1', 'shorts', title='AI 油價 資金面三大關鍵', upload_date='2026-07-21', duration_s=165)
draft = inv.classify_event_clusters([live, clip], scorer=lambda a, b: 88, method='fixture-score')
check('derived_from: shorts 高分且 7 日內 → clip', clip['derived_from'] == 'clip'
      and clip['canonical_event_id'] == 'live1')
check('event draft: method/score 可人工校正', draft[1]['method'] == 'fixture-score+date-within-7d'
      and draft[1]['score'] == 88.0)

live = row('live2', 'streams', upload_date='2026-07-01', duration_s=7200)
clip = row('clip2', 'shorts', upload_date='2026-07-09', duration_s=165)
inv.classify_event_clusters([live, clip], scorer=lambda a, b: 100, method='fixture-score')
check('derived_from: 日期差 8 天仍 original', clip['derived_from'] == 'original'
      and clip['canonical_event_id'] == 'clip2')

live = row('live3', 'streams', upload_date='2026-07-20', duration_s=7200)
clip = row('clip3', 'shorts', upload_date='2026-07-20', duration_s=165)
inv.classify_event_clusters([live, clip], scorer=lambda a, b: 69.9, method='fixture-score')
check('derived_from: score <70 仍 original', clip['derived_from'] == 'original')

live = row('live4', 'streams', upload_date='2026-07-20', duration_s=7200)
long_video = row('video-long', 'videos', upload_date='2026-07-20', duration_s=181)
inv.classify_event_clusters([live, long_video], scorer=lambda a, b: 100, method='fixture-score')
check('derived_from: videos >180s 不當短片', long_video['derived_from'] == 'original')

short_video = row('video-short', 'videos', upload_date='2026-07-20', duration_s=180)
inv.classify_event_clusters([live, short_video], scorer=lambda a, b: 100, method='fixture-score')
check('derived_from: videos ≤180s 可歸直播 clip', short_video['canonical_event_id'] == 'live4')

normalized_score = inv.difflib_partial_ratio(
    inv.normalize_title('AI、油價與資金面'), inv.normalize_title('直播：拆解 AI 油價與資金面三大關鍵'))
check('difflib fallback: partial match 有效', normalized_score >= 70, normalized_score)

# --- diff ---
with tempfile.TemporaryDirectory() as tmp:
    base = Path(tmp)
    old = base / 'old.csv'
    with old.open('w', encoding='utf-8', newline='') as handle:
        writer = csv.DictWriter(handle, fieldnames=['id', 'title'])
        writer.writeheader()
        writer.writerow({'id': 'v1', 'title': 'old'})
    old_ids = inv.read_csv_ids(old)
    new_ids = inv.write_new_ids([row('v1', 'videos'), row('v2', 'videos')], old_ids, base)
    check('diff: 只輸出新增 id', new_ids == ['v2']
          and (base / 'new-ids.txt').read_text(encoding='utf-8') == 'v2\n')

    bad_csv = base / 'bad.csv'
    bad_csv.write_text('title\nno id\n', encoding='utf-8')
    bad, detail = raises(inv.InventoryError, inv.read_csv_ids, bad_csv)
    check('diff FAIL: old.csv 缺 id 欄', bad and '缺 id 欄' in detail, detail)

# --- enrich normalization, unavailable handling, state/resume, chapters ---
metadata = {
    'upload_date': '20260720', 'view_count': 1234, 'duration': 165.0,
    'subtitles': {}, 'automatic_captions': {'zh-TW': [{'url': 'https://example.test/sub'}]},
    'availability': 'public', 'chapters': [{'start_time': 0, 'title': '開場'}],
}
updates, chapters = inv.metadata_updates(metadata)
check('enrich parse: 日期/字幕/duration 正規化', updates['upload_date'] == '2026-07-20'
      and updates['subs_available'] is True and updates['duration_s'] == 165)
check('enrich parse: chapters 保留', chapters == [{'start_time': 0, 'title': '開場'}])

preserve_updates, _ = inv.metadata_updates({'chapters': []})
check('enrich parse: 缺 views/date 不覆寫 flat 值', 'view_count' not in preserve_updates
      and 'upload_date' not in preserve_updates)

with tempfile.TemporaryDirectory() as tmp:
    base = Path(tmp)
    rows = [row('resume1', 'shorts', upload_date=None, view_count=None, subs_available=None)]
    calls = []

    def successful_fetch(item, cookies):
        calls.append((item['id'], cookies))
        return 'enriched', metadata, None

    errors = inv.enrich_inventory(rows, base, 'chrome', fetcher=successful_fetch)
    chapter_doc = json.loads((base / 'chapters' / 'resume1.json').read_text(encoding='utf-8'))
    check('enrich: metadata/state/chapters 寫入', not errors and rows[0]['view_count'] == 1234
          and chapter_doc['video_id'] == 'resume1' and len(chapter_doc['chapters']) == 1)

    fresh_rows = [row('resume1', 'shorts', upload_date=None, view_count=None, subs_available=None)]

    def must_not_fetch(item, cookies):
        raise AssertionError('resume 不應重抓已 enriched id')

    errors = inv.enrich_inventory(fresh_rows, base, fetcher=must_not_fetch)
    check('enrich resume: 已完成 id 跳過並套 state', not errors and fresh_rows[0]['upload_date'] == '2026-07-20'
          and len(calls) == 1)

with tempfile.TemporaryDirectory() as tmp:
    rows = [row('member1', 'streams', upload_date=None, view_count=None)]

    def unavailable_fetch(item, cookies):
        return 'unavailable', None, 'This video is members-only'

    errors = inv.enrich_inventory(rows, tmp, fetcher=unavailable_fetch)
    state = inv.load_enrich_state(Path(tmp) / 'enrich-state.json')
    check('enrich unavailable: 不炸批次且明確標記', not errors
          and rows[0]['availability'] == 'explicitly-unavailable'
          and state['items']['member1']['status'] == 'unavailable')

with tempfile.TemporaryDirectory() as tmp:
    rows = [row('retry1', 'videos', upload_date=None, view_count=None)]

    def error_fetch(item, cookies):
        return 'error', None, 'temporary network error'

    errors = inv.enrich_inventory(rows, tmp, fetcher=error_fetch)
    state = inv.load_enrich_state(Path(tmp) / 'enrich-state.json')
    check('enrich transient error: 回報 FAIL 且 state 可重試', len(errors) == 1
          and state['items']['retry1']['status'] == 'error')

print(f'\n{"ALL PASS" if not FAILURES else f"FAILURES: {FAILURES}"} '
      f'({EXECUTED[0] - len(FAILURES)}/{EXECUTED[0]} executed)')
raise SystemExit(0 if not FAILURES else 1)
