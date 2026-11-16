#!/usr/bin/env python3
"""由 Assistant t2d 代跑公開資料；只用 Moli，原檔一律寫本任務 .tmp。"""
import argparse
from collections import Counter
import datetime
import hashlib
import json
from pathlib import Path
import subprocess
from urllib.parse import urlsplit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--group', choices=['legal', 'legal-primary', 'capital', 'schedule', 'companies', 'all'], required=True)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--plan', action='store_true', help='只核對種子並列數量，不上網、不寫檔')
    args = parser.parse_args()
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
    chosen = [s for s in seeds if args.group == 'all' or s['group'] == args.group]
    if args.plan:
        print(json.dumps({'selected': len(chosen), 'groups': dict(Counter(s['group'] for s in chosen)),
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
            command = ['/home/chenkuichen/.local/bin/moli', 'fetch', '--dump', 'markdown', '--fail-with-body']
            if wait:
                command += ['--wait', wait]
            command += [seed['url']]
            started = datetime.datetime.now(datetime.timezone.utc).isoformat()
            try:
                result = subprocess.run(command, capture_output=True, timeout=90, check=False)
                body, error, rc = result.stdout, result.stderr, result.returncode
            except subprocess.TimeoutExpired as exc:
                body, error, rc = exc.stdout or b'', exc.stderr or b'', 124
            name = seed['id'] + '-' + str(attempt)
            (output / (name + '.md')).write_bytes(body)
            (output / (name + '.stderr')).write_bytes(error)
            records.append({**seed, 'command': command, 'startedAt': started,
                            'finishedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
                            'exitCode': rc, 'bodyPath': name + '.md', 'bytes': len(body),
                            'renderedMarkdownSha256': hashlib.sha256(body).hexdigest(),
                            'meaning': 'unreviewed rendering; not raw HTTP bytes or a verified date'})
            (output / 'receipt.json').write_text(json.dumps(records, ensure_ascii=False, indent=2) + '\n')
            print(seed['id'], attempt, rc, len(body), flush=True)
            timed_out = rc == 124 or b'timeout' in error.lower() or b'timed out' in error.lower()
            if not timed_out:
                break
    print('COMPLETE', len(chosen), 'seeds; facts require human review')


if __name__ == '__main__':
    main()
