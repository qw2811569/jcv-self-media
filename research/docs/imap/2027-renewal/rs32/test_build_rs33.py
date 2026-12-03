#!/usr/bin/env python3
"""build_rs33.py 的正負件：重建等於已提交 bytes；pass1 任一讀入檔被改就拒絕產出。

需要本機 P4 repo（RS_P4_REPO，預設 /home/chenkuichen/app/jcv-courses）；讀不到就 skip。
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build_rs33  # noqa: E402

P4 = Path(os.environ.get('RS_P4_REPO', '/home/chenkuichen/app/jcv-courses'))
COMMITTED = HERE / 'bytes/2026-12-01-rs33-candidate'
REPO = HERE.parents[4]
# 1B 前的候選（RS-33 r3 head）；用來證明只動了南亞當期估值。
PRE_1B = 'c6b9b065ac1b149862c287fa4c2fe519ab5b1e85'
REL = 'research/docs/imap/2027-renewal/rs32/bytes/2026-12-01-rs33-candidate/'
NANYA = 18
OLD_NUMBERS = ('16.0172', '240.26')
P4_RULINGS_COMMIT = 'dd2ef0a3f56bdf33edda6f3a12107b1777a256ae'
P4_RULING_FILES = {
    'docs/specs/imap/proposals/2027-annual-season-carry-v2/signing-draft.md':
        'a18be4d7625a4670df706651ba9d436dcbd0e240aac115bd3ee2495c2687a193',
    'docs/specs/imap/proposals/2026-11-rotation-disclosure-limits/signing-draft.md':
        'ea58a054e6b8e7f28542c37d9ac5dbe1b1908d4b7ac87e68a6215df3bbfc614c',
}
RULINGS_MD = REPO / 'research/docs/imap/rotation/OWNER-RULINGS.md'


def pre_1b(name):
    raw = subprocess.check_output(['git', '-C', str(REPO), 'show', f'{PRE_1B}:{REL}{name}'])
    return json.loads(raw), raw


def now(name):
    raw = (COMMITTED / name).read_bytes()
    return json.loads(raw), raw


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


@unittest.skipUnless((P4 / '.git').exists(), 'P4 repo 不在本機')
class Owner1B2ATests(unittest.TestCase):
    """本人 2026-12-03 裁 1B（南亞本期不估）、2A（P5 補引 P4 原裁示）。"""

    def test_nanya_valuation_is_p4_none_branch(self):
        j, _ = now('judgment.json')
        d = j['directions'][NANYA]
        self.assertEqual(d['representative']['code'], '1303')
        v = d['valuation']
        self.assertEqual(v['method'], 'none')
        self.assertIs(v['comparable'], False)
        self.assertIsNone(v['quality'])
        self.assertIn('本期不估', v['reason'])
        self.assertIn('1B', v['reason'])
        self.assertIn('撤回', v['legacyBasis'])
        self.assertNotIn('conditional', v['legacyBasis'])
        # P4 none 分支 additionalProperties=false：不能留 eps／multiple／scenario／任何價格欄位
        self.assertEqual(set(v), {'method', 'comparable', 'quality', 'sources', 'validUntil', 'legacyBasis', 'reason'})
        self.assertEqual(v['sources'], [])
        self.assertIsNone(v['validUntil'], '沒有效期依據，不能造日期')

    def test_no_old_numbers_outside_from(self):
        for p in sorted(COMMITTED.iterdir()):
            text = p.read_text(encoding='utf-8')
            if p.name == 'directions-diff.json':
                diff = json.loads(text)
                for row in diff:
                    to = json.dumps(row['to'], ensure_ascii=False)
                    for n in OLD_NUMBERS:
                        self.assertNotIn(n, to, f'{row["pointer"]} to')
                self.assertIn(OLD_NUMBERS[0], json.dumps(diff[NANYA]['from'], ensure_ascii=False))
                continue
            for n in OLD_NUMBERS:
                self.assertNotIn(n, text, p.name)

    def test_only_nanya_valuation_changed(self):
        old_j, _ = pre_1b('judgment.json')
        new_j, _ = now('judgment.json')
        self.assertEqual({k: v for k, v in old_j.items() if k != 'directions'},
                         {k: v for k, v in new_j.items() if k != 'directions'})
        for i, (a, b) in enumerate(zip(old_j['directions'], new_j['directions'])):
            if i == NANYA:
                self.assertEqual(a['valuation']['method'], 'conditional')
                a = {k: v for k, v in a.items() if k != 'valuation'}
                b = {k: v for k, v in b.items() if k != 'valuation'}
            self.assertEqual(a, b, f'direction {i}')
        old_e, _ = pre_1b('field-evidence.json')
        new_e, _ = now('field-evidence.json')
        changed = [a['pointer'] for a, b in zip(old_e['entries'], new_e['entries']) if a != b]
        self.assertEqual(changed, [f'/directions/{NANYA}/valuation'])
        entry = new_e['entries'][[e['pointer'] for e in new_e['entries']].index(f'/directions/{NANYA}/valuation')]
        self.assertEqual(entry['methodChange']['fromMethod'], 'conditional')
        self.assertEqual(entry['methodChange']['toMethod'], 'none')
        self.assertEqual(entry['methodChange']['ownerRuling']['decidedAtTaipei'], '2026-12-03（星期四）22:1x')
        for name in ('financial-inputs.json', 'rubric.json', 'rubric-diff.json'):
            self.assertEqual(pre_1b(name)[1], now(name)[1], name)

    def test_history_from_unchanged(self):
        old_d, _ = pre_1b('directions-diff.json')
        new_d, _ = now('directions-diff.json')
        self.assertEqual([r['from'] for r in old_d], [r['from'] for r in new_d])
        changed = [r['pointer'] for r, s in zip(old_d, new_d) if r['to'] != s['to']]
        self.assertEqual(changed, [f'/directions/{NANYA}'])

    def test_p4_rulings_cited_are_verifiable(self):
        text = RULINGS_MD.read_text(encoding='utf-8')
        self.assertIn(P4_RULINGS_COMMIT, text)
        for path, want in P4_RULING_FILES.items():
            raw = subprocess.check_output(['git', '-C', str(P4), 'show', f'{P4_RULINGS_COMMIT}:{path}'])
            self.assertEqual(hashlib.sha256(raw).hexdigest(), want, path)
            self.assertIn(want, text)
            self.assertIn(path, text)
            body = raw.decode('utf-8')
            self.assertIn('## 本人裁示紀錄', body)
            self.assertIn('2026-11-21 10:20 +08:00', body)


if __name__ == '__main__':
    unittest.main(verbosity=2)
