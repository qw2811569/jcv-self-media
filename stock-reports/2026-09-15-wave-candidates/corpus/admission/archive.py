#!/usr/bin/env python3
"""核對本案收錄清單，或從固定的遮罩備份恢復歷史快照到 .tmp。"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

CASE_ROOT = Path(__file__).resolve().parents[2]
REPO = Path(__file__).resolve().parents[4]
MANIFEST = Path(__file__).with_name('source-files.json')
CORPORA = [CASE_ROOT / 'corpus', CASE_ROOT / 'corpus/evidence-closure']


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def safe_relative(value):
    path = Path(value)
    if path.is_absolute() or '..' in path.parts or not path.parts:
        raise ValueError('清單含不安全的相對路徑')
    return path


def verify(manifest):
    paths = [row['path'] for row in manifest['files']]
    if len(paths) != len(set(paths)):
        raise ValueError('來源清單路徑重複')
    kept = []
    markers = 0
    for row in manifest['files']:
        safe_relative(row['path'])
        if row['action'] != 'keep':
            continue
        path = CASE_ROOT / safe_relative(row['admitted_path'])
        if path.is_symlink() or path.resolve() != path or digest(path) != row['admitted_sha256']:
            raise ValueError(f"收錄檔案不符：{row['admitted_path']}")
        if 'redaction_markers' in row:
            n = path.read_bytes().count(b'[REDACTED-')
            if n != row['redaction_markers']:
                raise ValueError(f"遮罩數量不符：{row['admitted_path']}")
            markers += n
        kept.append(row)
    for corpus in CORPORA:
        validator = REPO / 'research/scripts/research/validate_ledger.py'
        for args in [[str(corpus)], ['--datalock', str(corpus / 'pipeline/data-lock.json')]]:
            subprocess.run(['python3', str(validator), *args], cwd=REPO, check=True)
    print(f'archive: PASS ({len(kept)} retained, {len(paths) - len(kept)} in backup, '
          f'{markers} redaction markers)')


def receipts(manifest, write):
    for corpus in CORPORA:
        pipeline = corpus / 'pipeline'
        inputs = [MANIFEST, Path(__file__).resolve(), pipeline / 'sources.jsonl',
                  pipeline / 'sources.md', pipeline / 'data-lock.json',
                  pipeline / 'historical-verify-report.json']
        report = {
            'status': 'PASS_ARCHIVE_CUSTODY',
            'scope': '本次只核對歷史收錄檔案、遮罩與帳本格式；未重驗投資結論、模型或網站交付。',
            'backup_commit': manifest['backup_commit'],
            'historical_result': 'historical-verify-report.json',
            'historical_result_rerun': False,
            'provenance': {'validator_inputs': {
                str(p.relative_to(REPO)): digest(p) for p in inputs
            }},
        }
        target = pipeline / 'verify_report.json'
        if write:
            target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
        elif json.loads(target.read_text()) != report:
            raise ValueError(f'收錄回條不符：{target.relative_to(REPO)}')
    print('admission receipts: PASS (custody only; historical results not rerun)')


def restore(manifest, destination):
    destination = destination.resolve()
    scratch = (REPO / '.tmp').resolve()
    if scratch not in destination.parents or '.retired' in destination.parts:
        raise ValueError('恢復目的地必須是本 repo 的 .tmp 子目錄')
    if destination.exists():
        raise ValueError('恢復目的地已存在；請指定新的目錄，不覆寫檔案')
    case = safe_relative(manifest['case'])
    # 固定 commit 的 tree 先核對來源身份；不接觸退役工作樹。
    tree = subprocess.check_output(['git', 'ls-tree', '-rz', manifest['backup_commit'], str(case)], cwd=REPO)
    actual = {}
    for record in tree.split(b'\0'):
        if record:
            meta, name = record.split(b'\t')
            actual[name.decode()] = meta.split()[2].decode()
    expected = {str(case / safe_relative(r['path'])): r['source_blob'] for r in manifest['files']}
    if actual != expected:
        raise ValueError('固定備份的 tree 與來源清單不符')
    destination.mkdir(parents=True)
    process = subprocess.Popen(['git', 'cat-file', '--batch'], cwd=REPO,
                               stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    total = 0
    try:
        for row in manifest['files']:
            process.stdin.write((row['source_blob'] + '\n').encode())
            process.stdin.flush()
            header = process.stdout.readline().split()
            if len(header) != 3 or header[1] != b'blob':
                raise ValueError('讀不到備份 blob；請先依 INDEX 下載來源')
            data = process.stdout.read(int(header[2]))
            if process.stdout.read(1) != b'\n' or len(data) != row['source_bytes']:
                raise ValueError('備份長度不符')
            oid = hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()
            if oid != row['source_blob'] or hashlib.sha256(data).hexdigest() != row['source_sha256']:
                raise ValueError('備份雜湊不符')
            path = destination / case / safe_relative(row['path'])
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open('xb') as stream:
                stream.write(data)
            total += len(data)
    finally:
        process.stdin.close()
        process.stdout.close()
        process.wait()
    if process.returncode:
        raise ValueError('git cat-file 失敗')
    print(f'restore: PASS ({len(manifest["files"])} files, {total} bytes, blob + SHA-256 verified)')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write-receipts', action='store_true')
    parser.add_argument('--restore-to', type=Path)
    args = parser.parse_args()
    manifest = json.loads(MANIFEST.read_text())
    if args.restore_to:
        restore(manifest, args.restore_to)
    else:
        verify(manifest)
        receipts(manifest, args.write_receipts)


if __name__ == '__main__':
    main()
