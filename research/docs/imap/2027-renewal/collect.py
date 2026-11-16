#!/usr/bin/env python3
"""由 Assistant t2d 代跑公開資料；只用 Moli，原檔一律寫本任務 .tmp。"""
import argparse
from collections import Counter
import datetime
import hashlib
import json
from pathlib import Path
import subprocess
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from zoneinfo import ZoneInfo


def schedule_seed(seed, year, month):
    if seed['group'] != 'schedule':
        return seed
    url = urlsplit(seed['url'])
    query = dict(parse_qsl(url.query))
    query.update(year=str(year), month=month)
    return {**seed, 'url': urlunsplit(url._replace(query=urlencode(query)))}


def fetch_command(seed, wait=None):
    mode = seed.get('dump', 'markdown')
    if mode not in ['markdown', 'json']:
        raise ValueError('unsupported output format')
    command = ['/home/chenkuichen/.local/bin/moli', 'fetch', '--dump', mode, '--fail-with-body']
    if wait:
        command += ['--wait', wait]
    return command + [seed['url']]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--group', choices=['legal', 'legal-primary', 'capital', 'schedule', 'companies', 'all'], required=True)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--plan', action='store_true', help='只核對種子並列數量，不上網、不寫檔')
    parser.add_argument('--year', type=int, help='MOPS查詢民國年，例如115；預設台北執行年')
    parser.add_argument('--month', choices=[f'{m:02d}' for m in range(1, 13)], help='MOPS查詢月份，預設台北執行月')
    args = parser.parse_args()
    today = datetime.datetime.now(ZoneInfo('Asia/Taipei'))
    year = args.year if args.year is not None else today.year - 1911
    month = args.month if args.month is not None else f'{today.month:02d}'
    if not 1 <= year <= 999:
        parser.error('--year must be a ROC year from 1 to 999, for example 115')
    here = Path(__file__).resolve().parent
    root = here.parents[3]
    seeds = json.loads((here / 'collection-seeds.json').read_text())
    if len({s['id'] for s in seeds}) != len(seeds):
        raise ValueError('duplicate seed id')
    for seed in seeds:
        url = urlsplit(seed['url'])
        if url.scheme != 'https' or not url.hostname or url.username or url.password:
            raise ValueError('public HTTPS without credentials required')
        if '/' in seed['id'] or seed['id'] in ['.', '..']:
            raise ValueError('unsafe output name')
        fetch_command(seed)
    chosen = [schedule_seed(s, year, month) for s in seeds if args.group == 'all' or s['group'] == args.group]
    if args.plan:
        print(json.dumps({'selected': len(chosen), 'groups': dict(Counter(s['group'] for s in chosen)),
                          'outputFormats': dict(Counter(s.get('dump', 'markdown') for s in chosen)),
                          'scheduleWindow': {'rocYear': year, 'month': month} if any(s['group'] == 'schedule' for s in chosen) else None,
                          'networkExecuted': False, 'writes': False}, ensure_ascii=False))
        return
    if args.output is None:
        parser.error('--output is required except with --plan')
    output = args.output.resolve()
    if not output.is_relative_to(root / '.tmp'):
        raise ValueError('output must stay in this repository .tmp')
    output.mkdir(parents=True, exist_ok=False)
    records = []
    for seed in chosen:
        for attempt, wait in enumerate((None, 'domcontentloaded'), 1):
            mode = seed.get('dump', 'markdown')
            command = fetch_command(seed, wait)
            started = datetime.datetime.now(datetime.timezone.utc).isoformat()
            try:
                result = subprocess.run(command, capture_output=True, timeout=90, check=False)
                body, error, rc = result.stdout, result.stderr, result.returncode
            except subprocess.TimeoutExpired as exc:
                body, error, rc = exc.stdout or b'', exc.stderr or b'', 124
            name = seed['id'] + '-' + str(attempt)
            body_path = name + ('.json' if mode == 'json' else '.md')
            (output / body_path).write_bytes(body)
            (output / (name + '.stderr')).write_bytes(error)
            records.append({**seed, 'command': command, 'startedAt': started,
                            'finishedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
                            'exitCode': rc, 'bodyPath': body_path, 'bytes': len(body), 'outputFormat': mode,
                            'outputSha256': hashlib.sha256(body).hexdigest(),
                            **({'renderedMarkdownSha256': hashlib.sha256(body).hexdigest()} if mode == 'markdown' else {}),
                            'meaning': 'unreviewed Moli JSON wrapper' if mode == 'json' else 'unreviewed rendering; not raw HTTP bytes or a verified date'})
            (output / 'receipt.json').write_text(json.dumps(records, ensure_ascii=False, indent=2) + '\n')
            print(seed['id'], attempt, rc, len(body), flush=True)
            timed_out = rc == 124 or b'timeout' in error.lower() or b'timed out' in error.lower()
            if not timed_out:
                break
    print('COMPLETE', len(chosen), 'seeds; facts require human review')


if __name__ == '__main__':
    main()
