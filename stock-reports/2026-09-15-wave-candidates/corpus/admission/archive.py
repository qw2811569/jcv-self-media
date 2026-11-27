#!/usr/bin/env python3
"""核對本案現行收錄（歷史清單＋固定版本的現行覆蓋清單），或從固定的遮罩備份恢復歷史快照到 .tmp。

預設：歷史 `source-files.json` 的 687 筆 keep，套用 `current-rs71-v1.json` 核准的 26 筆替換，
再驗凱基遮罩版、兩套帳本與本版回條。`--restore-to` 只用歷史清單與固定備份，不讀現行覆蓋清單。
"""
import argparse
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess

CASE_ROOT = Path(__file__).resolve().parents[2]
REPO = Path(__file__).resolve().parents[4]
MANIFEST = Path(__file__).with_name('source-files.json')
CORPORA = [CASE_ROOT / 'corpus', CASE_ROOT / 'corpus/evidence-closure']

# 現行覆蓋清單固定版本。改版須一併審查本程式、清單與新版回條。
OVERLAY = Path(__file__).with_name('current-rs71-v1.json')
OVERLAY_VERSION = 'rs71-v1'
OVERLAY_SHA256 = 'a8edad3b8d7fc7b7147e93b152d42d54eb0a05c27ebeea200d33e4a8358f7ae5'
BASE_MANIFEST_SHA256 = '73f7da89792e6b1c3f7ab3366385d4f729a276a95ecd1856c05c5214a041037a'
HISTORICAL_REDACTION_MARKERS = 40
# 現行回條沿用 verify_report.json 這個慣例路徑；2026-11-12 收錄時的舊回條逐位元組保存為下列檔名並釘指紋。
CURRENT_RECEIPT = 'verify_report.json'
HISTORICAL_RECEIPT = 'admission-verify-report-20261112.json'
HISTORICAL_RECEIPT_SHA256 = {
    'corpus': '98e5c0f33aa6fe136bafb4960a60ab9b2c2282b84f2df6c0e75297f54738d732',
    'corpus/evidence-closure': '8ab98ea5040208c7d91092ab61ca4cdbdae21632b6e19cbc7989ae307e8dc0b7',
}

SHA256_RE = re.compile(r'[0-9a-f]{64}')
OID_RE = re.compile(r'[0-9a-f]{40}')
OVERLAY_KEYS = {'schema_version', 'version', 'scope', 'base_manifest', 'base_manifest_sha256', 'pinned_commit',
                'historical_redaction_markers', 'replacements', 'additions'}
REPLACEMENT_KEYS = {'admitted_path', 'kind', 'historical_sha256', 'current_sha256', 'current_bytes', 'current_blob',
                    'basis_commits', 'basis'}
ADDITION_KEYS = {'admitted_path', 'sha256', 'bytes', 'blob', 'basis_commits', 'basis', 'gate'}
KINDS = {'restored_backup_bytes', 'reviewed_update'}
# 凱基遮罩版：現行清單只能以這兩個新增項納入，舊 backup 條目不得冒充。
KGI = {
    'masked': 'corpus/market-wide/raw-new/kgi-h1-results.html',
    'receipt': 'corpus/market-wide/pipeline/kgi-h1-resign/receipt.json',
    'verifier': 'corpus/market-wide/pipeline/kgi-h1-resign/verify.mjs',
    'mask': b'[MASKED-CSRF]',
}


@dataclass(frozen=True)
class Config:
    case_root: Path
    repo: Path
    manifest: Path
    overlay: Path
    overlay_sha256: str
    base_sha256: str
    corpora: tuple
    validator_file: Path
    historical_markers: int = HISTORICAL_REDACTION_MARKERS
    historical_receipts: tuple = tuple(HISTORICAL_RECEIPT_SHA256.items())
    require_kgi: bool = True
    run_ledgers: bool = True


DEFAULT = Config(CASE_ROOT, REPO, MANIFEST, OVERLAY, OVERLAY_SHA256, BASE_MANIFEST_SHA256, tuple(CORPORA),
                 Path(__file__).resolve())


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def blob_id(data):
    return hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()


def safe_relative(value):
    path = Path(value)
    if path.is_absolute() or '..' in path.parts or not path.parts:
        raise ValueError('清單含不安全的相對路徑')
    return path


def strict_loads(raw, label):
    def pairs(items):
        keys = [key for key, _ in items]
        if len(keys) != len(set(keys)):
            raise ValueError(f'{label} 含重複 JSON 鍵')
        return dict(items)
    try:
        return json.loads(raw, object_pairs_hook=pairs)
    except json.JSONDecodeError:
        raise ValueError(f'{label} 不是有效 JSON') from None


def path_key(value):
    """正規化後比對重複目的路徑（含大小寫不分的檔案系統）。"""
    return os.path.normpath(value).casefold()


def read_regular(case_root, relative):
    """只讀 case_root 內、不經 symlink 的一般檔案。"""
    path = case_root / safe_relative(relative)
    try:
        info = path.lstat()
    except FileNotFoundError:
        raise ValueError(f'收錄檔案缺失：{relative}') from None
    if not stat.S_ISREG(info.st_mode) or path.resolve() != path:
        raise ValueError(f'收錄檔案不是一般檔案或經過 symlink：{relative}')
    return path.read_bytes()


def _expect(condition, message):
    if not condition:
        raise ValueError(message)


def _sha(value):
    return isinstance(value, str) and SHA256_RE.fullmatch(value) is not None


def _oid(value):
    return isinstance(value, str) and OID_RE.fullmatch(value) is not None


def _basis(row, label):
    _expect(isinstance(row['basis'], str) and row['basis'].strip(), f'{label} 缺納入依據')
    commits = row['basis_commits']
    _expect(isinstance(commits, list) and commits and all(_oid(c) for c in commits)
            and len(commits) == len(set(commits)), f'{label} 的 basis_commits 無效')


def load_current(cfg):
    """先完整驗證歷史清單與覆蓋清單，再開任何收錄檔。"""
    _expect(cfg.overlay.is_file() and not cfg.overlay.is_symlink(), '現行覆蓋清單缺失')
    overlay_raw = cfg.overlay.read_bytes()
    _expect(hashlib.sha256(overlay_raw).hexdigest() == cfg.overlay_sha256, '現行覆蓋清單指紋不符（版本未核准）')
    manifest_raw = cfg.manifest.read_bytes()
    _expect(hashlib.sha256(manifest_raw).hexdigest() == cfg.base_sha256, '歷史收錄清單指紋不符')
    manifest = strict_loads(manifest_raw, '歷史收錄清單')
    overlay = strict_loads(overlay_raw, '現行覆蓋清單')

    _expect(isinstance(overlay, dict) and set(overlay) == OVERLAY_KEYS, '現行覆蓋清單欄位不符')
    _expect(overlay['schema_version'] == 1 and overlay['version'] == OVERLAY_VERSION, '現行覆蓋清單版本未知')
    _expect(overlay['base_manifest'] == cfg.manifest.name and overlay['base_manifest_sha256'] == cfg.base_sha256,
            '現行覆蓋清單未綁定歷史清單')
    _expect(_oid(overlay['pinned_commit']), 'pinned_commit 無效')
    _expect(overlay['historical_redaction_markers'] == cfg.historical_markers, '歷史遮罩總數不符')
    _expect(isinstance(overlay['replacements'], list) and isinstance(overlay['additions'], list), '替換或新增清單型別錯誤')

    rows = manifest.get('files')
    _expect(isinstance(rows, list) and rows, '歷史收錄清單為空')
    paths = [row['path'] for row in rows]
    _expect(len(paths) == len(set(paths)), '來源清單路徑重複')
    keep = {}
    for row in rows:
        safe_relative(row['path'])
        _expect(row['action'] in {'keep', 'backup'}, f"未知 action：{row['path']}")
        if row['action'] == 'keep':
            safe_relative(row['admitted_path'])
            key = path_key(row['admitted_path'])
            _expect(key not in keep, f"收錄目的路徑重複：{row['admitted_path']}")
            keep[key] = row

    seen = set()
    for row in overlay['replacements']:
        _expect(isinstance(row, dict) and set(row) == REPLACEMENT_KEYS, '替換項欄位不符')
        label = row['admitted_path']
        _expect(isinstance(label, str), '替換項路徑型別錯誤')
        safe_relative(label)
        key = path_key(label)
        _expect(key not in seen, f'替換項路徑重複：{label}')
        seen.add(key)
        base = keep.get(key)
        _expect(base is not None and base['admitted_path'] == label, f'替換項找不到歷史 keep：{label}')
        _expect(row['kind'] in KINDS, f'替換項 kind 未知：{label}')
        _expect(_sha(row['historical_sha256']) and _sha(row['current_sha256']) and _oid(row['current_blob'])
                and isinstance(row['current_bytes'], int) and not isinstance(row['current_bytes'], bool)
                and row['current_bytes'] >= 0, f'替換項指紋或大小型別錯誤：{label}')
        _expect(row['historical_sha256'] == base['admitted_sha256'], f'替換項舊 SHA 未對到歷史收錄：{label}')
        _expect(row['current_sha256'] != base['admitted_sha256'], f'替換項新舊 SHA 相同：{label}')
        _expect('redaction_markers' not in base, f'不得替換歷史遮罩檔：{label}')
        if row['kind'] == 'restored_backup_bytes':
            # 只能回到固定遮罩備份的原位元組，不得引入新內容。
            _expect(row['current_sha256'] == base['source_sha256'] and row['current_blob'] == base['source_blob']
                    and row['current_bytes'] == base['source_bytes'], f'替換項不是固定備份原位元組：{label}')
        _basis(row, label)

    backups = {path_key(row['path']): row for row in rows if row['action'] == 'backup'}
    for row in overlay['additions']:
        _expect(isinstance(row, dict) and set(row) == ADDITION_KEYS, '新增項欄位不符')
        label = row['admitted_path']
        _expect(isinstance(label, str), '新增項路徑型別錯誤')
        safe_relative(label)
        key = path_key(label)
        _expect(key not in seen and key not in keep, f'新增項路徑重複或與歷史 keep 衝突：{label}')
        seen.add(key)
        _expect(_sha(row['sha256']) and _oid(row['blob']) and isinstance(row['bytes'], int)
                and not isinstance(row['bytes'], bool) and row['bytes'] >= 0, f'新增項指紋或大小型別錯誤：{label}')
        _expect(row['gate'] == 'kgi-h1-resign', f'新增項 gate 未知：{label}')
        old = backups.get(key)
        _expect(old is None or old['source_sha256'] != row['sha256'], f'新增項冒充歷史 backup：{label}')
        _basis(row, label)
    if cfg.require_kgi:
        added = {row['admitted_path'] for row in overlay['additions']}
        _expect(added == {KGI['masked'], KGI['receipt']}, '凱基遮罩版或重簽收據未精確列入新增項')
        old = backups.get(path_key(KGI['masked']))
        _expect(old is not None and old['action'] == 'backup', '凱基歷史條目必須仍為 backup')
    return manifest, overlay


def check_provenance(cfg, overlay):
    """選用稽核（--audit-provenance）：新值須等於固定 commit 的指定 blob；依據 commit 須是其祖先。

    PR 依 MERGING.md squash 後，pinned_commit 與 basis_commits 可能不在 main 的歷史裡，
    所以預設驗證不呼叫本函式；預設改由清單釘定的 SHA-256／大小／blob 逐檔核對成品。
    """
    commit = overlay['pinned_commit']
    case = cfg.case_root.relative_to(cfg.case_root.parents[1]).as_posix()
    try:
        tree = subprocess.check_output(['git', '--no-lazy-fetch', 'ls-tree', '-rz', commit, '--', case],
                                       cwd=cfg.repo, stderr=subprocess.DEVNULL)
    except subprocess.CalledProcessError:
        raise ValueError('讀不到 pinned_commit 的 tree') from None
    blobs = {}
    for record in tree.split(b'\0'):
        if record:
            meta, name = record.split(b'\t', 1)
            blobs[name.decode()] = meta.split()[2].decode()
    for row in overlay['replacements'] + overlay['additions']:
        expected = row.get('current_blob', row.get('blob'))
        _expect(blobs.get(f"{case}/{row['admitted_path']}") == expected, f"pinned_commit 的 blob 不符：{row['admitted_path']}")
        for basis in row['basis_commits']:
            ok = subprocess.run(['git', '--no-lazy-fetch', 'merge-base', '--is-ancestor', basis, commit],
                                cwd=cfg.repo, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
            _expect(ok, f"basis commit 不是 pinned_commit 的祖先：{row['admitted_path']}")


def verify_files(cfg, manifest, overlay):
    replaced = {row['admitted_path']: row for row in overlay['replacements']}
    kept = markers = 0
    for row in manifest['files']:
        if row['action'] != 'keep':
            continue
        data = read_regular(cfg.case_root, row['admitted_path'])
        sha = hashlib.sha256(data).hexdigest()
        override = replaced.get(row['admitted_path'])
        if override:
            ok = (sha == override['current_sha256'] and len(data) == override['current_bytes']
                  and blob_id(data) == override['current_blob'])
        else:
            ok = sha == row['admitted_sha256']
        _expect(ok, f"收錄檔案不符：{row['admitted_path']}")
        if 'redaction_markers' in row:
            n = data.count(b'[REDACTED-')
            _expect(n == row['redaction_markers'], f"遮罩數量不符：{row['admitted_path']}")
            markers += n
        kept += 1
    _expect(markers == overlay['historical_redaction_markers'], '歷史遮罩總數不符')
    for row in overlay['additions']:
        data = read_regular(cfg.case_root, row['admitted_path'])
        _expect(hashlib.sha256(data).hexdigest() == row['sha256'] and len(data) == row['bytes']
                and blob_id(data) == row['blob'], f"現行新增檔案不符：{row['admitted_path']}")
    return kept, markers


def verify_kgi(cfg, manifest, overlay):
    """凱基遮罩版：指紋、收據綁定、遮罩數量，再交給既有 Node 重簽 gate。"""
    additions = {row['admitted_path']: row for row in overlay['additions']}
    masked = read_regular(cfg.case_root, KGI['masked'])
    _expect(masked.count(KGI['mask']) == 1, '凱基遮罩標記不是恰好一處')
    receipt_raw = read_regular(cfg.case_root, KGI['receipt'])
    receipt = strict_loads(receipt_raw, '凱基重簽收據')
    _expect(isinstance(receipt, dict), '凱基重簽收據格式錯誤')
    source = receipt.get('source')
    old = next(row for row in manifest['files'] if row['path'] == KGI['masked'])
    _expect(isinstance(source, dict) and source.get('masked_sha256') == additions[KGI['masked']]['sha256']
            and source.get('previous_sha256') == old['source_sha256'] and source.get('previous_blob') == old['source_blob']
            and source.get('previous_bytes') == old['source_bytes'], '凱基收據與現行清單或歷史 backup 綁定不符')
    # 收據本身由現行清單釘定；驗證器須先在 Python 對上收據的 verifier_sha256，才可交給 Node 匯入。
    _expect(hashlib.sha256(receipt_raw).hexdigest() == additions[KGI['receipt']]['sha256'], '凱基重簽收據與現行清單指紋不符')
    expected_verifier = receipt.get('verifier_sha256')
    _expect(_sha(expected_verifier), '凱基收據缺少有效的 verifier_sha256')
    verifier = cfg.case_root / safe_relative(KGI['verifier'])
    _expect(hashlib.sha256(read_regular(cfg.case_root, KGI['verifier'])).hexdigest() == expected_verifier,
            '凱基 verify.mjs 與收據 verifier_sha256 不符；未啟動 Node')
    script = 'const m = await import(process.argv[1]); m.verifyKgiH1Resign();'
    try:
        result = subprocess.run(['node', '--input-type=module', '-e', script, verifier.as_uri()],
                                cwd=cfg.repo, capture_output=True, text=True)
    except FileNotFoundError:
        raise ValueError('找不到 node，無法執行凱基重簽 gate') from None
    if result.returncode:
        reason = re.search(r'KGI H1 re-signoff failed: [^\n]+', result.stderr)
        raise ValueError(f"凱基重簽 gate 失敗：{reason.group(0) if reason else 'node exit ' + str(result.returncode)}")
    return masked.count(KGI['mask'])


def run_ledgers(cfg):
    validator = cfg.repo / 'research/scripts/research/validate_ledger.py'
    for corpus in cfg.corpora:
        for args in [[str(corpus)], ['--datalock', str(corpus / 'pipeline/data-lock.json')]]:
            subprocess.run(['python3', str(validator), *args], cwd=cfg.repo, check=True)


def _regular_input(path, root):
    _expect(path.is_file() and not path.is_symlink(), f'回條輸入缺失或不是一般檔案：{path.relative_to(root)}')
    return digest(path)


def prepare_receipts(cfg, overlay):
    """第一階段：驗完所有 corpus 的舊回條與輸入，在記憶體產生現行回條；不寫任何檔案。"""
    root = cfg.case_root.parents[1]
    masked_sha = next((row['sha256'] for row in overlay['additions'] if row['admitted_path'] == KGI['masked']), None)
    backup_commit = strict_loads(cfg.manifest.read_bytes(), '歷史收錄清單')['backup_commit']
    prepared = []
    for corpus in cfg.corpora:
        pipeline = corpus / 'pipeline'
        old = pipeline / HISTORICAL_RECEIPT
        expected_old = dict(cfg.historical_receipts).get(corpus.relative_to(cfg.case_root).as_posix())
        _expect(old.is_file() and not old.is_symlink() and digest(old) == expected_old,
                f'2026-11-12 收錄回條缺失或遭更改：{old.relative_to(root)}')
        inputs = [cfg.manifest, cfg.overlay, cfg.validator_file, pipeline / 'sources.jsonl', pipeline / 'sources.md',
                  pipeline / 'data-lock.json', pipeline / 'historical-verify-report.json', old]
        if cfg.require_kgi:
            inputs.insert(3, cfg.case_root / KGI['receipt'])
        report = {
            'status': 'PASS_ARCHIVE_CUSTODY_CURRENT',
            'scope': '本次只核對現行收錄檔案（歷史清單＋現行覆蓋清單）、遮罩與帳本格式；未重驗投資結論、模型或網站交付。',
            'overlay_version': overlay['version'],
            'pinned_commit': overlay['pinned_commit'],
            'backup_commit': backup_commit,
            'replacements': len(overlay['replacements']),
            'additions': len(overlay['additions']),
            'kgi_masked_sha256': masked_sha,
            'historical_receipt': HISTORICAL_RECEIPT,
            'historical_result': 'historical-verify-report.json',
            'historical_result_rerun': False,
            'provenance': {'validator_inputs': {
                p.relative_to(root).as_posix(): _regular_input(p, root) for p in inputs
            }},
        }
        target = pipeline / CURRENT_RECEIPT
        _expect(not target.is_symlink() and (not target.exists() or target.is_file()),
                f'現行收錄回條不是一般檔案：{target.relative_to(root)}')
        prepared.append((target, report))
    return prepared


def current_receipts(cfg, overlay, write):
    """第二階段：全部準備完成後才比對或寫出。預設唯讀。"""
    root = cfg.case_root.parents[1]
    prepared = prepare_receipts(cfg, overlay)
    if write:
        for target, report in prepared:
            target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
        return
    for target, report in prepared:
        _expect(target.is_file() and not target.is_symlink(), f'現行收錄回條缺失：{target.relative_to(root)}')
        _expect(strict_loads(target.read_bytes(), '現行收錄回條') == report,
                f'現行收錄回條不符：{target.relative_to(root)}')


def verify_current(cfg=DEFAULT, write_receipts=False, audit_provenance=False):
    manifest, overlay = load_current(cfg)
    if audit_provenance:
        check_provenance(cfg, overlay)
    kept, markers = verify_files(cfg, manifest, overlay)
    masks = verify_kgi(cfg, manifest, overlay) if cfg.require_kgi else 0
    if cfg.run_ledgers:
        run_ledgers(cfg)
    current_receipts(cfg, overlay, write_receipts)
    backup = sum(1 for row in manifest['files'] if row['action'] != 'keep')
    return (f"archive: PASS ({overlay['version']}; {kept} retained, {len(overlay['replacements'])} approved "
            f"replacements, {len(overlay['additions'])} current additions, {backup} in backup, "
            f"{markers} redaction markers, KGI masks {masks}; receipts "
            f"{'written' if write_receipts else 'match'}; provenance {'audited' if audit_provenance else 'not audited'})")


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
    parser.add_argument('--audit-provenance', action='store_true',
                        help='另查 pinned_commit 的 blob 與 basis commit 祖先關係；需要 PR 歷史物件')
    args = parser.parse_args()
    if args.restore_to:
        # 歷史 restore 重播固定備份當時的 bytes，不讀現行覆蓋清單。
        manifest = json.loads(MANIFEST.read_text())
        restore(manifest, args.restore_to)
    else:
        print(verify_current(DEFAULT, args.write_receipts, args.audit_provenance))
        print('admission receipts: PASS (custody only; historical results not rerun)')


if __name__ == '__main__':
    main()
