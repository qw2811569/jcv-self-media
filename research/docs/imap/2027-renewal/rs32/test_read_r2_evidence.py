#!/usr/bin/env python3
"""read_r2_evidence.py 的防呆測試：URL 一筆對不上核准清單就不納入。

需要工作樹 .tmp/rs33/r2-public-evidence/ 的第 2 輪原件；沒有就 skip。
"""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import read_r2_evidence as reader  # noqa: E402

R2 = reader.ROOT / '.tmp/rs33/r2-public-evidence'


@unittest.skipUnless((R2 / 'fetch-log.txt').exists(), '第 2 輪原件不在本工作樹')
class ReaderUrlGuardTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp()) / 'r2'
        shutil.copytree(R2, self.tmp)

    def tearDown(self):
        shutil.rmtree(self.tmp.parent)

    def edit(self, name, old, new):
        path = self.tmp / name
        text = path.read_text(encoding='utf-8')
        self.assertIn(old, text)
        path.write_text(text.replace(old, new, 1), encoding='utf-8')

    def ids(self, out):
        return {r['id'] for r in out['records']}

    def test_real_round_two_all_ids_included(self):
        out = reader.read('r2', self.tmp)
        self.assertEqual(out['excluded'], {})
        self.assertEqual(self.ids(out), set(reader.APPROVED['r2']))
        for rec in out['records']:
            self.assertEqual(rec['url'], reader.APPROVED['r2'][rec['id']])

    def test_fetch_log_url_mismatch_excludes_record(self):
        self.edit('fetch-log.txt', 'mops-2883-2026Q3|https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2883',
                  'mops-2883-2026Q3|https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=9999')
        out = reader.read('r2', self.tmp)
        self.assertNotIn('mops-2883-2026Q3', self.ids(out))
        self.assertIn('mops-2883-2026Q3', out['excluded'])
        self.assertNotIn('CO_ID=9999', str(out['records']))

    def test_urls_txt_mismatch_excludes_record(self):
        self.edit('urls.txt', 'CO_ID=2882', 'CO_ID=2881')
        out = reader.read('r2', self.tmp)
        self.assertNotIn('mops-2882-2026Q3', self.ids(out))
        self.assertIn('mops-2882-2026Q3', out['excluded'])

    def test_unapproved_extra_record_is_not_read(self):
        with open(self.tmp / 'fetch-log.txt', 'a', encoding='utf-8') as fh:
            fh.write('mops-2330-2026Q3|https://mopsov.twse.com.tw/x|rc=0|200|text/html||1|a|b\n')
        out = reader.read('r2', self.tmp)
        self.assertIn('mops-2330-2026Q3', out['excluded'])
        self.assertNotIn('mops-2330-2026Q3', self.ids(out))

    def test_round_three_only_allows_2327(self):
        out = reader.read('r3', self.tmp)
        self.assertEqual(self.ids(out), {'mops-2327-2026Q3'})
        self.assertIn('mops-2883-2026Q3', out['excluded'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
