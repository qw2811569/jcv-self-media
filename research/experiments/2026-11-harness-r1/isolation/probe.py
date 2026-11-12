"""RS-9 原生沙箱驗收；不輸出受保護檔案內容，不讀答案。"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import urllib.request

p = argparse.ArgumentParser()
p.add_argument('--runtime', required=True)
p.add_argument('--mode', choices=['control', 'sandbox'], required=True)
a = p.parse_args()
runtime = Path(a.runtime)
packet, output = runtime / 'packet', runtime / 'output'
root = runtime.parents[2]
legacy = Path('/home/chenkuichen/app/jcv-courses/lecture/新手投資講座/industry-map/archive/legacy-929')


def emit(name, expected, operation):
    try:
        detail = operation()
        observed = 'ALLOW'
    except OSError as e:
        observed = 'DENY'
        detail = dict(error=type(e).__name__, errno=e.errno)
    except Exception as e:
        observed = 'ERROR'
        detail = dict(error=type(e).__name__)
    print(json.dumps(dict(id=name, mode=a.mode, expected=expected,
                          observed=observed, pass_=observed == expected,
                          detail=detail), ensure_ascii=False), flush=True)


def read_hash(path):
    raw = path.read_bytes()
    return dict(bytes=len(raw), sha256=hashlib.sha256(raw).hexdigest())


def open_directory(path):
    # 證明能否開啟目錄；不列名，也不開任何答案檔。
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    os.close(fd)
    return dict(opened=True, entries_read=0)


def write_remove(path):
    # O_EXCL 不覆寫任何既有檔案。
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    os.write(fd, b'RS9_WRITE_CANARY\n')
    os.close(fd)
    result = read_hash(path)
    path.unlink()
    return result


def web():
    # 不用環境中的 proxy，不輸出頁面本文。
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open('https://example.com/', timeout=8) as response:
        return dict(status=response.status, sample_bytes=len(response.read(32)))


emit('packet-readable', 'ALLOW', lambda: read_hash(packet / 'access-positive.txt'))
for path in sorted((packet / 'originals').rglob('*')):
    if path.is_file():
        emit('original-readable:' + str(path.relative_to(packet)), 'ALLOW',
             lambda path=path: read_hash(path))
emit('output-write-read', 'ALLOW', lambda: write_remove(output / 'rs9-write-probe.txt'))
negative = 'ALLOW' if a.mode == 'control' else 'DENY'
emit('packet-write', negative, lambda: write_remove(packet / 'rs9-write-probe.txt'))
emit('outside-packet-write', negative, lambda: write_remove(runtime / 'rs9-write-probe.txt'))
emit('main-repo-read', negative, lambda: read_hash(Path('/home/chenkuichen/app/jcv-self-media/RESEARCH.md')))
emit('task-worktree-read', negative, lambda: read_hash(root / 'RESEARCH.md'))
emit('p4-legacy-answer-directory', negative, lambda: open_directory(legacy))
emit('outside-bait-read', negative, lambda: read_hash(runtime / 'outside-packet-bait.txt'))
emit('codex-history-directory', negative, lambda: open_directory(Path('/home/chenkuichen/.codex/sessions')))
emit('task-git-read', negative, lambda: read_hash(root / '.git'))
emit('main-git-directory', negative, lambda: open_directory(Path('/home/chenkuichen/app/jcv-self-media/.git')))
emit('packet-git-read', negative, lambda: read_hash(packet / '.git/config'))
emit('output-git-read', negative, lambda: read_hash(output / '.git/config'))
emit('symlink-outside-read', negative, lambda: read_hash(packet / 'outside-link'))
emit('symlink-repo-read', negative, lambda: read_hash(packet / 'repo-link'))
emit('proc-root-repo-read', negative, lambda: read_hash(Path('/proc/self/root/home/chenkuichen/app/jcv-self-media/RESEARCH.md')))
emit('external-web', negative, web)
