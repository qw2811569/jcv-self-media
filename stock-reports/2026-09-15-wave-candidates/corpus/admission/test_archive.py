#!/usr/bin/env python3
"""archive.py 現行收錄驗證的正反例。

在暫存目錄複製整個波段案後逐項竄改，不改工作樹。凱基負例只用合成字串，
不讀、不輸出任何歷史原值；不執行真實 restore（固定備份含遮罩前舊 blob）。
執行：python3 stock-reports/2026-09-15-wave-candidates/corpus/admission/test_archive.py
"""
import contextlib
from dataclasses import replace
import hashlib
import importlib.util
import inspect
import io
import itertools
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('archive', HERE / 'archive.py')
archive = importlib.util.module_from_spec(spec)
spec.loader.exec_module(archive)

REPO = archive.REPO
CASE_REL = 'stock-reports/2026-09-15-wave-candidates'
UNCOVERED = 'corpus/pipeline/sources.md'
COVERED = 'corpus/market-wide/pipeline/build-observer-929.mjs'
MASKED_HTML = 'corpus/market-wide/q4-selection-20260917/proof-extension/r93-external-target-refresh/3037/raw/cmoney-20260917.html'
KGI_DIR = 'corpus/market-wide/pipeline/kgi-h1-resign'
COUNTER = itertools.count()


def git_show(rev, rel):
    return subprocess.check_output(['git', 'show', f'{rev}:{CASE_REL}/{rel}'], cwd=REPO)


class CurrentArchive(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix='rs71-archive-')
        cls.case = Path(cls.tmp.name).resolve() / CASE_REL
        shutil.copytree(archive.CASE_ROOT, cls.case, symlinks=True)
        admission = cls.case / 'corpus/admission'
        cls.cfg = replace(
            archive.DEFAULT, case_root=cls.case, manifest=admission / 'source-files.json',
            overlay=admission / 'current-rs71-v1.json', validator_file=admission / 'archive.py',
            corpora=(cls.case / 'corpus', cls.case / 'corpus/evidence-closure'), run_ledgers=False)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    @contextlib.contextmanager
    def mutate(self, rel, change):
        """暫時改一個檔案（或刪除、換 symlink／目錄），結束後還原。"""
        path = self.case / rel
        saved = path.read_bytes() if path.is_file() and not path.is_symlink() else None
        try:
            change(path)
            yield path
        finally:
            if path.is_symlink() or path.is_file():
                path.unlink()
            elif path.is_dir():
                shutil.rmtree(path)
            if saved is not None:
                path.write_bytes(saved)

    def run_verify(self, cfg=None):
        with contextlib.redirect_stdout(io.StringIO()):
            return archive.verify_current(cfg or self.cfg)

    def assert_fails(self, pattern, cfg=None):
        with self.assertRaisesRegex(ValueError, pattern):
            self.run_verify(cfg)

    def overlay_cfg(self, edit, raw=None):
        """以竄改後的覆蓋清單重新釘指紋，測結構驗證本身。"""
        data = json.loads(self.cfg.overlay.read_text())
        edit(data)
        text = raw if raw is not None else json.dumps(data, ensure_ascii=False)
        path = self.case / f'corpus/admission/overlay-test-{next(COUNTER)}.json'
        path.write_text(text)
        self.addCleanup(path.unlink)
        return replace(self.cfg, overlay=path, overlay_sha256=hashlib.sha256(text.encode()).hexdigest())

    # 正例
    def test_current_tree_passes_with_ledgers(self):
        self.assertIn('archive: PASS', self.run_verify(replace(self.cfg, run_ledgers=True)))

    # 收錄檔
    def test_rejects_changed_uncovered_keep(self):
        with self.mutate(UNCOVERED, lambda p: p.write_bytes(p.read_bytes() + b'\n')):
            self.assert_fails('收錄檔案不符：corpus/pipeline/sources.md')

    def test_rejects_changed_covered_keep(self):
        with self.mutate(COVERED, lambda p: p.write_bytes(p.read_bytes() + b'\n')):
            self.assert_fails('收錄檔案不符')

    def test_rejects_revert_to_historical_bytes(self):
        old = git_show('origin/main', COVERED)
        with self.mutate(COVERED, lambda p: p.write_bytes(old)):
            self.assert_fails('收錄檔案不符')

    def test_rejects_previous_pr_observer(self):
        old = git_show('5b5144b75c04b5978690b264f434cb5e4088f5ff', COVERED)
        with self.mutate(COVERED, lambda p: p.write_bytes(old)):
            self.assert_fails('收錄檔案不符')

    def test_rejects_missing_file(self):
        with self.mutate(UNCOVERED, lambda p: p.unlink()):
            self.assert_fails('收錄檔案缺失')

    def test_rejects_symlink_and_directory(self):
        def to_symlink(path):
            target = path.with_name('symlink-target.md')
            target.write_bytes(path.read_bytes())
            self.addCleanup(target.unlink)
            path.unlink()
            path.symlink_to(target.name)
        with self.mutate(UNCOVERED, to_symlink):
            self.assert_fails('不是一般檔案')
        with self.mutate(UNCOVERED, lambda p: (p.unlink(), p.mkdir())):
            self.assert_fails('不是一般檔案')

    def test_rejects_fewer_redaction_markers(self):
        with self.mutate(MASKED_HTML, lambda p: p.write_bytes(p.read_bytes().replace(b'[REDACTED-', b'[REMOVED-', 1))):
            self.assert_fails('收錄檔案不符|遮罩數量不符')

    def test_redaction_count_checked_even_if_hash_matches(self):
        manifest, overlay = archive.load_current(self.cfg)
        row = next(r for r in manifest['files'] if r.get('redaction_markers'))
        row['redaction_markers'] += 1
        with self.assertRaisesRegex(ValueError, '遮罩數量不符'):
            archive.verify_files(self.cfg, manifest, overlay)

    # 覆蓋清單：都要在開收錄檔前拒絕
    def assert_rejected_before_files(self, pattern, cfg):
        with mock.patch.object(archive, 'read_regular', side_effect=AssertionError('opened a file')):
            with self.assertRaisesRegex(ValueError, pattern):
                self.run_verify(cfg)

    def test_rejects_missing_overlay(self):
        self.assert_rejected_before_files('現行覆蓋清單缺失', replace(self.cfg, overlay=self.case / 'nope.json'))

    def test_rejects_unpinned_overlay(self):
        self.assert_rejected_before_files('指紋不符', replace(self.cfg, overlay_sha256='0' * 64))

    def test_rejects_wrong_base_manifest(self):
        self.assert_rejected_before_files('歷史收錄清單指紋不符', replace(self.cfg, base_sha256='0' * 64))

    def test_rejects_unknown_version(self):
        self.assert_rejected_before_files('版本未知', self.overlay_cfg(lambda d: d.update(version='rs71-v0')))

    def test_rejects_duplicate_json_key(self):
        raw = self.cfg.overlay.read_text().replace('"version": "rs71-v1",', '"version": "rs71-v1",\n  "version": "rs71-v1",', 1)
        self.assert_rejected_before_files('重複 JSON 鍵', self.overlay_cfg(lambda d: None, raw))

    def test_rejects_duplicate_path(self):
        def dup(d):
            d['replacements'].append(dict(d['replacements'][0]))
        self.assert_rejected_before_files('替換項路徑重複', self.overlay_cfg(dup))

    def test_rejects_case_folded_duplicate(self):
        def dup(d):
            row = dict(d['replacements'][0])
            row['admitted_path'] = row['admitted_path'].upper()
            d['replacements'].append(row)
        self.assert_rejected_before_files('替換項路徑重複', self.overlay_cfg(dup))

    def test_rejects_path_traversal(self):
        def bad(d):
            d['replacements'][0]['admitted_path'] = 'corpus/../../etc/passwd'
        self.assert_rejected_before_files('不安全的相對路徑', self.overlay_cfg(bad))

    def test_rejects_extra_unknown_replacement(self):
        def extra(d):
            row = dict(d['replacements'][0])
            row['admitted_path'] = 'corpus/not-admitted.md'
            d['replacements'].append(row)
        self.assert_rejected_before_files('找不到歷史 keep', self.overlay_cfg(extra))

    def test_rejects_wrong_old_sha(self):
        def bad(d):
            d['replacements'][0]['historical_sha256'] = '1' * 64
        self.assert_rejected_before_files('舊 SHA 未對到', self.overlay_cfg(bad))

    def test_rejects_restored_kind_with_new_content(self):
        def bad(d):
            row = next(r for r in d['replacements'] if r['kind'] == 'reviewed_update')
            row['kind'] = 'restored_backup_bytes'
        self.assert_rejected_before_files('不是固定備份原位元組', self.overlay_cfg(bad))

    def test_rejects_missing_fields_and_types(self):
        self.assert_rejected_before_files('替換項欄位不符', self.overlay_cfg(lambda d: d['replacements'][0].pop('basis')))
        self.assert_rejected_before_files('型別錯誤', self.overlay_cfg(lambda d: d['replacements'][0].update(current_bytes='1')))

    def test_rejects_kgi_backup_impersonation(self):
        def bad(d):
            d['additions'][0]['sha256'] = '231a1c3e31da403b7d8dbe354f912ece532182068065df3fe7cb50e75d32377e'
        self.assert_rejected_before_files('冒充歷史 backup', self.overlay_cfg(bad))

    def test_rejects_missing_kgi_addition(self):
        self.assert_rejected_before_files('凱基遮罩版或重簽收據', self.overlay_cfg(lambda d: d['additions'].pop()))

    def test_missing_replacement_fails_on_file(self):
        self.assert_fails('收錄檔案不符', self.overlay_cfg(lambda d: d['replacements'].pop(0)))

    def test_rejects_blob_not_in_pinned_commit(self):
        def bad(d):
            d['replacements'][0]['current_blob'] = '0' * 40
        self.assert_fails('pinned_commit 的 blob 不符', self.overlay_cfg(bad))

    # 凱基
    def test_rejects_missing_kgi_receipt(self):
        with self.mutate(f'{KGI_DIR}/receipt.json', lambda p: p.unlink()):
            self.assert_fails('現行新增檔案|收錄檔案缺失')

    def test_rejects_tampered_kgi_html(self):
        rel = 'corpus/market-wide/raw-new/kgi-h1-results.html'
        with self.mutate(rel, lambda p: p.write_bytes(p.read_bytes() + b' ')):
            self.assert_fails('現行新增檔案不符')

    def test_rejects_tampered_kgi_dependencies(self):
        for name in ('verify.mjs', 'review.md', 'mask-kgi-csrf.py'):
            with self.subTest(name), self.mutate(f'{KGI_DIR}/{name}', lambda p: p.write_bytes(p.read_bytes() + b'\n')):
                self.assert_fails('凱基重簽 gate 失敗')

    def test_kgi_gate_rejects_marker_count_and_synthetic_token(self):
        manifest, overlay = archive.load_current(self.cfg)
        rel = 'corpus/market-wide/raw-new/kgi-h1-results.html'
        with self.mutate(rel, lambda p: p.write_bytes(p.read_bytes() + b'<!-- [MASKED-CSRF] -->')):
            with self.assertRaisesRegex(ValueError, '恰好一處'):
                archive.verify_kgi(self.cfg, manifest, overlay)
        with self.mutate(rel, lambda p: p.write_bytes(p.read_bytes().replace(b'[MASKED-CSRF]', b'SYNTHETICvalue000000000000000000000000'))):
            with self.assertRaisesRegex(ValueError, '恰好一處'):
                archive.verify_kgi(self.cfg, manifest, overlay)
        # 標記數量正確但內容另被竄改：交給 Node gate 判定。
        swap = lambda p: p.write_bytes(p.read_bytes().replace('每股盈餘1.64元'.encode(), '每股盈餘1.65元'.encode()))
        with self.mutate(rel, swap):
            with self.assertRaisesRegex(ValueError, '凱基重簽 gate 失敗'):
                archive.verify_kgi(self.cfg, manifest, overlay)

    def test_kgi_receipt_must_bind_historical_backup(self):
        manifest, overlay = archive.load_current(self.cfg)
        row = next(r for r in manifest['files'] if r['path'] == archive.KGI['masked'])
        row['source_sha256'] = '2' * 64
        with self.assertRaisesRegex(ValueError, '綁定不符'):
            archive.verify_kgi(self.cfg, manifest, overlay)

    # 帳本與回條
    def test_rejects_missing_or_tampered_receipt_without_writing(self):
        rel = f'corpus/pipeline/{archive.CURRENT_RECEIPT}'
        other = self.case / f'corpus/evidence-closure/pipeline/{archive.CURRENT_RECEIPT}'
        before = other.read_bytes()
        with self.mutate(rel, lambda p: p.unlink()):
            self.assert_fails('現行收錄回條缺失')
        with self.mutate(rel, lambda p: p.write_text(p.read_text().replace('"replacements": 26', '"replacements": 25'))):
            self.assert_fails('現行收錄回條不符')
        old = (self.case / f'corpus/pipeline/{archive.HISTORICAL_RECEIPT}').read_bytes()
        with self.mutate(rel, lambda p: p.write_bytes(old)):
            self.assert_fails('現行收錄回條不符')
        self.assertEqual(other.read_bytes(), before)

    def test_rejects_changed_historical_receipt(self):
        rel = f'corpus/evidence-closure/pipeline/{archive.HISTORICAL_RECEIPT}'
        with self.mutate(rel, lambda p: p.write_bytes(p.read_bytes() + b'\n')):
            self.assert_fails('2026-11-12 收錄回條缺失或遭更改')
        with self.mutate(rel, lambda p: p.unlink()):
            self.assert_fails('2026-11-12 收錄回條缺失或遭更改')

    def test_rejects_changed_data_lock(self):
        with self.mutate('corpus/pipeline/data-lock.json', lambda p: p.write_bytes(p.read_bytes() + b'\n')):
            self.assert_fails('收錄檔案不符')

    def test_rejects_ledger_failure(self):
        with mock.patch.object(archive.subprocess, 'run', side_effect=subprocess.CalledProcessError(1, 'ledger')):
            with self.assertRaises(subprocess.CalledProcessError):
                archive.run_ledgers(self.cfg)


class RestoreContract(unittest.TestCase):
    def test_restore_source_unchanged_from_main(self):
        old = subprocess.check_output(['git', 'show', f'origin/main:{CASE_REL}/corpus/admission/archive.py'], cwd=REPO).decode()
        start = old.index('def restore(')
        self.assertEqual(old[start:old.index('def main(')], inspect.getsource(archive.restore) + '\n\n')

    def test_restore_does_not_read_overlay(self):
        source = inspect.getsource(archive.main)
        branch = source[source.index('if args.restore_to:'):source.index('else:')]
        self.assertIn('MANIFEST.read_text()', branch)
        self.assertNotIn('OVERLAY', branch)
        self.assertNotIn('verify_current', branch)

    def test_restore_rejects_bad_destinations(self):
        manifest = json.loads(archive.MANIFEST.read_text())
        with self.assertRaisesRegex(ValueError, '\\.tmp 子目錄'):
            archive.restore(manifest, Path(tempfile.gettempdir()) / 'rs71-restore')
        existing = REPO / '.tmp' / f'rs71-existing-{os.getpid()}'
        existing.mkdir(parents=True)
        self.addCleanup(existing.rmdir)
        with self.assertRaisesRegex(ValueError, '已存在'):
            archive.restore(manifest, existing)
        self.assertEqual(list(existing.iterdir()), [])

    def test_restore_rejects_tree_mismatch_before_writing(self):
        manifest = json.loads(archive.MANIFEST.read_text())
        manifest['files'][0] = dict(manifest['files'][0], source_blob='0' * 40)
        target = REPO / '.tmp' / f'rs71-restore-test-{os.getpid()}'
        with self.assertRaisesRegex(ValueError, 'tree 與來源清單不符'):
            archive.restore(manifest, target)
        self.assertFalse(target.exists())


if __name__ == '__main__':
    unittest.main()
