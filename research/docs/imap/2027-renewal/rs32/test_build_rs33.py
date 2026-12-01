#!/usr/bin/env python3
"""build_rs33.py 的正負件：重建等於已提交 bytes；pass1 任一讀入檔被改就拒絕產出。

需要本機 P4 repo（RS_P4_REPO，預設 /home/chenkuichen/app/jcv-courses）；讀不到就 skip。
"""
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build_rs33  # noqa: E402

P4 = Path(os.environ.get('RS_P4_REPO', '/home/chenkuichen/app/jcv-courses'))
COMMITTED = HERE / 'bytes/2026-12-01-rs33-candidate'


@unittest.skipUnless((P4 / '.git').exists(), 'P4 repo 不在本機')
class BuildRs33Tests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def test_rebuild_matches_committed_bytes(self):
        out = self.tmp / 'out'
        build_rs33.build(P4, out)
        names = sorted(p.name for p in COMMITTED.iterdir())
        self.assertEqual(names, sorted(p.name for p in out.iterdir()))
        for name in names:
            self.assertEqual((COMMITTED / name).read_bytes(), (out / name).read_bytes(), name)

    def test_each_pass1_file_read_once_and_later_reads_cannot_leak(self):
        """第二次讀取若被換掉內容，產出也不能變：證明寫出的內容只來自通過檢查的那份緩衝區。"""
        real = Path.read_bytes
        counts = {}
        pass1 = build_rs33.PASS1.resolve()

        def spy(path):
            raw = real(path)
            p = Path(path).resolve()
            if p.parent == pass1:
                counts[p.name] = counts.get(p.name, 0) + 1
                if counts[p.name] > 1:
                    return raw.replace(b'"provisional"', b'"provisionaX"', 1)
            return raw

        out = self.tmp / 'out'
        with mock.patch.object(Path, 'read_bytes', spy):
            build_rs33.build(P4, out)
        for name in build_rs33.PASS1_READ + ('manifest.json',):
            self.assertEqual(counts.get(name), 1, name)
        for name in sorted(p.name for p in COMMITTED.iterdir()):
            self.assertEqual((COMMITTED / name).read_bytes(), (out / name).read_bytes(), name)

    def tamper(self, name, mutate):
        pass1 = self.tmp / 'pass1'
        shutil.copytree(build_rs33.PASS1, pass1)
        path = pass1 / name
        path.write_bytes(mutate(path.read_bytes()))
        with self.assertRaises(SystemExit) as caught:
            build_rs33.build(P4, self.tmp / 'out', pass1=pass1)
        self.assertIn('pass1 drift', str(caught.exception))
        self.assertFalse((self.tmp / 'out').exists())

    def test_same_length_field_edit_is_rejected(self):
        self.tamper('judgment-skeleton.json', lambda raw: raw.replace(b'"provisional"', b'"provisionaX"', 1))

    def test_appended_byte_is_rejected(self):
        self.tamper('financial-inputs.json', lambda raw: raw + b' ')

    def test_rubric_edit_is_rejected(self):
        self.tamper('rubric.json', lambda raw: raw.replace(b'2027Q1', b'2027Q2', 1))


if __name__ == '__main__':
    unittest.main(verbosity=2)
