#!/usr/bin/env python3
"""t2d 的公開原件收集器：只用 Moli；只寫本工作樹 .tmp/rs32 的全新目錄。"""
import argparse
import base64
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
MOLI = '/home/chenkuichen/.local/bin/moli'
ALLOWED_HOSTS = {'mopsov.twse.com.tw', 'mops.twse.com.tw', 'wwwc.twse.com.tw',
                 'investor.tsmc.com', 'www.alchip.com', 'www.advancedenergysolution.com.tw',
                 'www.kinik.com.tw', 'www.fortune.com.tw', 'www.uisco.com.tw',
                 'kgi.irpro.co', 'www.npc.com.tw'}


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def validate_seed(seed):
    parsed = urlsplit(seed['url'])
    if (parsed.scheme != 'https' or parsed.hostname not in ALLOWED_HOSTS or parsed.username
            or parsed.password or parsed.port not in (None, 443) or parsed.fragment):
        raise ValueError('only listed public HTTPS sources without credentials allowed')
    if re.search(r'(?i)(token|password|cookie|api[_-]?key|authorization)', parsed.query):
        raise ValueError('credential-like query forbidden')
    if not re.fullmatch(r'[A-Za-z0-9-]+', seed['id']) or seed.get('dump') != 'json':
        raise ValueError('safe id and Moli JSON metadata required')


def fetch_command(seed, retry=False):
    validate_seed(seed)
    command = [MOLI, 'fetch', '--dump', 'json', '--fail-with-body']
    if retry:
        command += ['--wait', 'domcontentloaded']
    return command + [seed['url']]


def timed_out(rc, stderr):
    return rc == 124 or b'timeout' in stderr.lower() or b'timed out' in stderr.lower()


def transport_status(rc, stdout):
    try:
        value = json.loads(stdout)
        status = value.get('status')
        status = status if isinstance(status, int) else None
        if rc != 0:
            return 'fetch-failed', status
        content = value.get('body_base64') or value.get('html')
        if not isinstance(status, int) or not 200 <= status < 300 or not content:
            return 'empty-or-http-error', status
        if not isinstance(content, str):
            return 'invalid-moli-json', status
        if value.get('body_base64'):
            base64.b64decode(value['body_base64'], validate=True)
        return 'transport-ok-unreviewed', status
    except (ValueError, AttributeError):
        return ('fetch-failed' if rc != 0 else 'invalid-moli-json'), None


def collect(seeds, output, runner=subprocess.run):
    output = output.resolve()
    if not output.is_relative_to(ROOT / '.tmp' / 'rs32') or output == ROOT / '.tmp' / 'rs32':
        raise ValueError('output must be a new child of this worktree .tmp/rs32')
    for seed in seeds:
        validate_seed(seed)
    if len({s['id'] for s in seeds}) != len(seeds) or not seeds:
        raise ValueError('empty or duplicate seed list')
    output.mkdir(parents=True, exist_ok=False)
    receipt = dict(schema='rs32-public-collection/v1', status='unreviewed-not-research-evidence',
                   writes='new .tmp/rs32 child only; no candidate, P4, services or approvals',
                   entries=[])
    failed = 0
    for seed in seeds:
        retry_uses_domcontentloaded = False
        for attempt in (1, 2):
            command = fetch_command(seed, retry=retry_uses_domcontentloaded)
            start = datetime.now(timezone.utc).isoformat()
            try:
                result = runner(command, capture_output=True, check=False, timeout=90)
                stdout, stderr, rc = result.stdout, result.stderr, result.returncode
            except subprocess.TimeoutExpired as exc:
                stdout, stderr, rc = exc.stdout or b'', exc.stderr or b'', 124
            status, http = transport_status(rc, stdout)
            # Moli 可能 rc=0 仍輸出 readiness timeout 警告；也保留第一次，不覆寫。
            timeout = timed_out(rc, stderr)
            retry_reason = 'timeout' if timeout else f'http-{http}' if http in (502, 503, 504) else None
            prefix = f'{seed["id"]}-{attempt}'
            (output / (prefix + '.json')).write_bytes(stdout)
            (output / (prefix + '.stderr')).write_bytes(stderr)
            entry = dict(id=seed['id'], code=seed['code'], group=seed['group'], url=seed['url'],
                         period=seed.get('period'), command=command, attempt=attempt,
                         startedAt=start, capturedAt=datetime.now(timezone.utc).isoformat(),
                         exitCode=rc, httpStatus=http, timedOut=timeout,
                         retryReason=retry_reason,
                         status='readiness-timeout-unreviewed' if timeout else status,
                         bodyPath=prefix + '.json', bytes=len(stdout), wrapperSha256=digest(stdout),
                         stderrPath=prefix + '.stderr', stderrSha256=digest(stderr),
                         observedAt=None, validUntil=None,
                         note='wrapper SHA 不是 HTTP body SHA；取得時間不是資料日。須回讀原件。')
            if status == 'transport-ok-unreviewed':
                wrapper = json.loads(stdout)
                if wrapper.get('body_base64'):
                    raw = base64.b64decode(wrapper['body_base64'], validate=True)
                    path = prefix + '.body'
                    entry.update(rawBodyPath=path, rawBodySha256=digest(raw))
                else:
                    raw = wrapper['html'].encode('utf-8')
                    path = prefix + '.html'
                    entry.update(renderedHtmlPath=path, renderedHtmlSha256=digest(raw))
                (output / path).write_bytes(raw)
            receipt['entries'].append(entry)
            (output / 'receipt.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
            print(seed['id'], attempt, rc, len(stdout), entry['status'], flush=True)
            if retry_reason is None or attempt == 2:
                failed += int(status != 'transport-ok-unreviewed' or timeout)
                break
            retry_uses_domcontentloaded = timeout
    print(json.dumps(dict(selected=len(seeds), failed=failed, factsVerified=False,
                          receipt=str((output / 'receipt.json').relative_to(ROOT))), ensure_ascii=False))
    return 2 if failed else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--seeds', type=Path, default=HERE / 'bytes/2026-11-16-initial/collection-seeds.json')
    parser.add_argument('--group', choices=['financial', 'company', 'calendar', 'ir'], required=True)
    parser.add_argument('--codes', nargs='+', help='限制公司代碼，不指定則同群全部')
    parser.add_argument('--periods', nargs='+', choices=['2026Q1', '2026Q2', '2026Q3'])
    parser.add_argument('--output', type=Path)
    parser.add_argument('--plan', action='store_true', help='只列選取數量與指令；不上網、不寫檔')
    args = parser.parse_args()
    seed_path = args.seeds.resolve()
    if not seed_path.is_relative_to(HERE / 'bytes'):
        parser.error('seeds must be committed candidate inputs under rs32/bytes')
    seeds = json.loads(seed_path.read_text(encoding='utf-8'))
    for seed in seeds:
        validate_seed(seed)
    chosen = [s for s in seeds if s['group'] == args.group
              and (not args.codes or s['code'] in args.codes)
              and (not args.periods or s.get('period') in args.periods)]
    if not chosen:
        parser.error('selection is empty')
    if args.periods and args.group != 'financial':
        parser.error('--periods only applies to financial')
    if args.codes and set(args.codes) - {s['code'] for s in chosen}:
        parser.error('at least one requested code has no seed in this selection')
    if args.plan:
        print(json.dumps(dict(selected=len(chosen), group=args.group, networkExecuted=False, writes=False,
                              commands=[fetch_command(s) for s in chosen]), ensure_ascii=False, indent=2))
        return 0
    if args.output is None:
        parser.error('--output required without --plan')
    return collect(chosen, args.output)


if __name__ == '__main__':
    raise SystemExit(main())
