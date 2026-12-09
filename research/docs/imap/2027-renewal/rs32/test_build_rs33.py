#!/usr/bin/env python3
"""build_rs33.py 的正負件：重建等於已提交 bytes；pass1 任一讀入檔被改就拒絕產出。

需要本機 P4 repo（RS_P4_REPO，預設 /home/chenkuichen/app/jcv-courses）；讀不到就 skip。
"""
import collections
import hashlib
import json
import os
from pathlib import Path
import re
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


# 本人 12/06 Accept 的 JSM-9 head。1B 與 12/06 的回歸核這一版；12/09 離線盤點的差異另由 OfflineFill1209Tests 核。
SNAPSHOT_1206 = 'ba2f4e6e69c4a8e5ccfe5ecb449033adaf69dee6'


def snap_1206(name):
    raw = subprocess.check_output(['git', '-C', str(REPO), 'show', f'{SNAPSHOT_1206}:{REL}{name}'])
    return json.loads(raw), raw


POINTERS_1206 = {'/directions/0/factors/轉'} | {f'/directions/{i}/factors/財' for i in range(20)}

# 12/09 離線盤點那一版（JSM-12 head）。本人 12/09 D1、D2、D3a 的差異由 Owner1209Tests 對這一版核。
SNAPSHOT_1209 = '0f6b837765a8d1938b2910aeceb6bcbe47904843'


def snap_1209(name):
    raw = subprocess.check_output(['git', '-C', str(REPO), 'show', f'{SNAPSHOT_1209}:{REL}{name}'])
    return json.loads(raw), raw


def owner_1209():
    return json.loads(build_rs33.OWNER_1209.read_bytes())


# 本人 12/09 D1、D2、D3a 套完那一版（JSM-13 head）。12/09 方向 D3b、D5、D6 格式佔位的差異由 OwnerDirection1209Tests 對這一版核。
SNAPSHOT_D123 = 'cfa669bfb839d6841252d786836d76df4026eec7'


def snap_d123(name):
    raw = subprocess.check_output(['git', '-C', str(REPO), 'show', f'{SNAPSHOT_D123}:{REL}{name}'])
    return json.loads(raw), raw


def owner_dir_1209():
    return json.loads(build_rs33.OWNER_DIR_1209.read_bytes())


FIN_TAIL_1206 = '會計政策、重編與合併範圍變動及獨立研究審查尚未完成；來源效期：'


def strip_1206(direction):
    """剝掉 12/06 F-A 授權改的財效期、財理由與財來源效期，回到 12/03 的形狀供 1B 回歸比較。"""
    d = json.loads(json.dumps(direction))
    fin = d['factors']['財']
    fin['validUntil'] = None
    cut = fin['reason'].find(FIN_TAIL_1206)
    if cut >= 0:
        fin['reason'] = fin['reason'][:cut] + build_rs33.FIN_TAIL
    for src in fin['sources']:
        src.pop('validUntil', None)
    return d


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
        before = snap_1209('judgment.json')[0]['directions'][NANYA]['valuation']
        self.assertIsNone(before['validUntil'], '1B 本身沒給效期：12/09 裁示前是 null')
        self.assertEqual(v['validUntil'], owner_1209()['earliestRecheck'], '效期只來自本人 12/09 D3a')
        self.assertIn('D3a', v['reason'])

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
        """1B 只動南亞估值；12/06 F-A／W-A 授權的財效期與 3231 轉證據另由 OwnerValidity1206Tests 核，這裡先剝掉。"""
        old_j, _ = pre_1b('judgment.json')
        new_j, _ = snap_1206('judgment.json')
        self.assertEqual({k: v for k, v in old_j.items() if k != 'directions'},
                         {k: v for k, v in new_j.items() if k != 'directions'})
        for i, (a, b) in enumerate(zip(old_j['directions'], new_j['directions'])):
            b = strip_1206(b)
            if i == NANYA:
                self.assertEqual(a['valuation']['method'], 'conditional')
                a = {k: v for k, v in a.items() if k != 'valuation'}
                b = {k: v for k, v in b.items() if k != 'valuation'}
            self.assertEqual(a, b, f'direction {i}')
        old_e, _ = pre_1b('field-evidence.json')
        new_e, _ = snap_1206('field-evidence.json')
        changed = [a['pointer'] for a, b in zip(old_e['entries'], new_e['entries']) if a != b]
        self.assertIn(f'/directions/{NANYA}/valuation', changed)
        self.assertEqual(set(changed) - POINTERS_1206, {f'/directions/{NANYA}/valuation'})
        entry = new_e['entries'][[e['pointer'] for e in new_e['entries']].index(f'/directions/{NANYA}/valuation')]
        self.assertEqual(entry['methodChange']['fromMethod'], 'conditional')
        self.assertEqual(entry['methodChange']['toMethod'], 'none')
        self.assertEqual(entry['methodChange']['ownerRuling']['decidedAtTaipei'], '2026-12-03（星期四）22:1x')
        for name in ('financial-inputs.json', 'rubric.json', 'rubric-diff.json'):
            self.assertEqual(pre_1b(name)[1], snap_1206(name)[1], name)

    def test_history_from_unchanged(self):
        old_d, _ = pre_1b('directions-diff.json')
        new_d, _ = snap_1206('directions-diff.json')
        self.assertEqual([r['from'] for r in old_d], [r['from'] for r in new_d])
        changed = [r['pointer'] for r, s in zip(old_d, new_d) if r['to'] != strip_1206(s['to'])]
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


BASE_1206 = '0894509ece4b842727ebadc99c68da4c34a545bb'


def base_1206(name):
    raw = subprocess.check_output(['git', '-C', str(REPO), 'show', f'{BASE_1206}:{REL}{name}'])
    return json.loads(raw), raw


def fixture(code):
    """從已提交候選取該股財因子 field-evidence 與讀回紀錄，清掉已套的效期，當單元測試輸入。"""
    fe, _ = now('field-evidence.json')
    i = [d['representative']['code'] for d in now('judgment.json')[0]['directions']].index(code)
    entry = json.loads(json.dumps(next(e for e in fe['entries'] if e['pointer'] == f'/directions/{i}/factors/財')))
    for src in entry['sources']:
        src['validUntil'] = None
    readback = json.loads(build_rs33.FIN_READBACK.read_bytes())
    return entry, readback


class OwnerValidity1206Tests(unittest.TestCase):
    """本人 2026-12-06：W-A（3231 轉）、F-A R=2027-03-31（原 20 方向財）、無期限例外。不需 P4 repo 的單元測試。"""

    R = build_rs33.OWNER_R

    def test_no_term_sources_take_r(self):
        entry, rb = fixture('2345')
        until, docs, der = build_rs33.fin_validity('2345', entry, rb)
        self.assertEqual(until, self.R)
        self.assertEqual(docs, {'2026Q2': self.R, '2026Q3': self.R})
        self.assertEqual(der['problems'], [])
        self.assertEqual(len(der['requiredFacts']), 2)

    def test_missing_source_disables(self):
        entry, rb = fixture('2345')
        entry['sources'] = [s for s in entry['sources'] if 'SSEASON=3' not in s['url']]
        until, _, der = build_rs33.fin_validity('2345', entry, rb)
        self.assertIsNone(until)
        self.assertIn('2026Q3 沒有來源', der['problems'])

    def test_unverified_or_mismatched_original_disables(self):
        entry, rb = fixture('2345')
        for r in rb['facts']:
            if r['code'] == '2345' and r['period'] == '2026Q2':
                r['verified'] = False
        self.assertIsNone(build_rs33.fin_validity('2345', entry, rb)[0])
        entry, rb = fixture('2345')
        for r in rb['facts']:
            if r['code'] == '2345' and r['period'] == '2026Q3':
                r['readSha256'] = '0' * 64
        until, _, der = build_rs33.fin_validity('2345', entry, rb)
        self.assertIsNone(until)
        self.assertTrue(any('指紋不同' in p for p in der['problems']))

    def test_earlier_stated_expiry_wins(self):
        entry, rb = fixture('2345')
        entry['sources'][0]['validUntil'] = '2027-02-15'
        until, docs, _ = build_rs33.fin_validity('2345', entry, rb)
        self.assertEqual(until, '2027-02-15')
        self.assertEqual(docs['2026Q2'], '2027-02-15')
        self.assertEqual(docs['2026Q3'], self.R)

    def test_later_stated_expiry_is_capped_by_r(self):
        entry, rb = fixture('2345')
        entry['sources'][1]['validUntil'] = '2027-06-30'
        self.assertEqual(build_rs33.fin_validity('2345', entry, rb)[0], self.R)

    def test_financial_basis_needs_four_facts_and_shares_documents(self):
        entry, rb = fixture('2883')
        until, docs, der = build_rs33.fin_validity('2883', entry, rb)
        self.assertEqual(until, self.R)
        self.assertEqual(sorted((f['metric'], f['period']) for f in der['requiredFacts']),
                         [('netProfit', '2026Q2'), ('netProfit', '2026Q3'), ('netRevenue', '2026Q2'), ('netRevenue', '2026Q3')])
        self.assertEqual(len(docs), 2, '同季兩項共用一份原件，只算一份到期日')
        rb['facts'] = [r for r in rb['facts'] if not (r['code'] == '2883' and r['metric'] == 'netProfit' and r['period'] == '2026Q3')]
        self.assertIsNone(build_rs33.fin_validity('2883', entry, rb)[0])

    def test_general_basis_uses_operating_profit_only(self):
        entry, rb = fixture('2345')
        rb['facts'] = [r for r in rb['facts'] if not (r['code'] == '2345' and r['metric'] == 'operatingProfit' and r['period'] == '2026Q2')]
        self.assertIsNone(build_rs33.fin_validity('2345', entry, rb)[0])

    def test_known_correction_disables(self):
        entry, rb = fixture('2327')
        until, _, der = build_rs33.fin_validity('2327', entry, rb, known={('2327', '2026Q3'): '測試用'})
        self.assertIsNone(until)
        self.assertTrue(any('已知未解更正' in p for p in der['problems']))

    def test_no_backfill_before_observed(self):
        entry, rb = fixture('2883')
        until, _, der = build_rs33.fin_validity('2883', entry, rb, recheck='2026-11-30')
        self.assertIsNone(until, '2883 Q3 觀測日 2026-12-01，R 早於它不能倒填')
        self.assertTrue(any('不倒填' in p for p in der['problems']))

    def test_committed_financial_validity(self):
        j, _ = now('judgment.json')
        fe, _ = now('field-evidence.json')
        entries = {e['pointer']: e for e in fe['entries']}
        for i, d in enumerate(j['directions']):
            fin = d['factors']['財']
            e = entries[f'/directions/{i}/factors/財']
            self.assertEqual(fin['validUntil'], self.R, d['representative']['code'])
            self.assertEqual(e['validUntil'], self.R)
            self.assertTrue(all(s['validUntil'] == self.R for s in fin['sources'] + e['sources']))
            self.assertGreaterEqual(self.R, fin['observedAt'])
            self.assertEqual(e['validityDerivation']['problems'], [])

    def test_wistron_turn_stays_disabled(self):
        j, _ = now('judgment.json')
        base, _ = base_1206('judgment.json')
        self.assertEqual(j['directions'][0]['factors']['轉'], base['directions'][0]['factors']['轉'])
        turn = j['directions'][0]['factors']['轉']
        self.assertEqual(turn['level'], 0.5)
        self.assertIsNone(turn['validUntil'])
        fe, _ = now('field-evidence.json')
        e = next(x for x in fe['entries'] if x['pointer'] == '/directions/0/factors/轉')
        self.assertIsNone(e['validUntil'])
        rs = {s['id']: s for s in e['ownerRuling']['requiredSources']}
        self.assertTrue(rs['S1']['present'])
        self.assertEqual(rs['S1']['sha256'], build_rs33.S1_3231_SHA)
        self.assertFalse(rs['S2']['present'])
        self.assertFalse(rs['S3']['present'])
        self.assertEqual(e['ownerRuling']['result'], 'disabled')

    def test_only_authorized_paths_changed_since_base(self):
        import re

        def walk(x, p=''):
            if isinstance(x, dict):
                for k, v in x.items():
                    yield from walk(v, f'{p}/{k}')
            elif isinstance(x, list):
                for k, v in enumerate(x):
                    yield from walk(v, f'{p}/{k}')
            else:
                yield p, x
        old, new = dict(walk(base_1206('judgment.json')[0])), dict(walk(snap_1206('judgment.json')[0]))
        changed = [p for p in set(old) | set(new) if old.get(p, '<absent>') != new.get(p, '<absent>')]
        allow = re.compile(r'^/directions/\d+/factors/財/(validUntil|reason|sources/\d+/validUntil)$')
        self.assertEqual([p for p in changed if not allow.match(p)], [])
        self.assertEqual(len(changed), 80, '葉節點：20 欄 × validUntil、reason、兩份來源效期')
        old_e, new_e = base_1206('field-evidence.json')[0], snap_1206('field-evidence.json')[0]
        moved = {a['pointer'] for a, b in zip(old_e['entries'], new_e['entries']) if a != b}
        self.assertEqual(moved, POINTERS_1206)
        for name in ('financial-inputs.json', 'rubric.json', 'rubric-diff.json'):
            self.assertEqual(base_1206(name)[1], snap_1206(name)[1], name)
        self.assertEqual([r['from'] for r in base_1206('directions-diff.json')[0]],
                         [r['from'] for r in snap_1206('directions-diff.json')[0]])

    def test_readback_matches_candidate_fingerprints(self):
        rb = json.loads(build_rs33.FIN_READBACK.read_bytes())
        self.assertEqual((rb['factCount'], rb['verifiedFacts'], rb['distinctDocuments']), (42, 42, 40))
        fin, _ = now('financial-inputs.json')
        led = {(c['code'], f['metric'], f['period']): f for c in fin['companies'] for f in c['fields']}
        for r in rb['facts']:
            src = led[(r['code'], r['metric'], r['period'])]['sources'][0]
            self.assertEqual(r['readSha256'], src.get('renderedHtmlSha256') or src.get('sha256'))
            self.assertEqual(r['extractedValue'], led[(r['code'], r['metric'], r['period'])]['value'])
            self.assertIsNone(r['statedValidUntil'])

    @unittest.skipUnless((REPO / '.tmp/rs32/financial-first').is_dir(), '本機沒有 RS-32 原件存量')
    def test_readback_reproduces_from_local_originals(self):
        import read_fin_originals
        out = read_fin_originals.read(REPO)
        self.assertEqual((json.dumps(out, ensure_ascii=False, indent=2) + '\n').encode('utf-8'), build_rs33.FIN_READBACK.read_bytes())

    def test_owner_records_regenerate(self):
        import make_owner_validity_records as m
        for name, raw in m.build().items():
            self.assertEqual((HERE / 'decisions' / name).read_bytes(), raw, name)
        recs = [json.loads(x) for x in (HERE / 'decisions/2026-12-06-owner-rulings.jsonl').read_text(encoding='utf-8').splitlines()]
        self.assertEqual([r['id'] for r in recs], ['RS33-OR-20261206-1', 'RS33-OR-20261206-2', 'RS33-OR-20261206-3'])
        for r in recs:
            self.assertIs(r['owner_words_verbatim'], False)
            self.assertIs(r['p4Registered'], False)
            self.assertEqual(r['schema_version'], 'owner-ruling/1')
            for k in ('owner_words', 'evidence', 'status', 'supersedes', 'superseded_by', 'recorded_by', 'operationalized'):
                self.assertIn(k, r)
        req = json.loads((HERE / 'decisions/2026-12-06-review-request.json').read_bytes())
        self.assertIs(req['signed'], False)
        self.assertEqual(req['bundle']['judgmentSha256'], hashlib.sha256(snap_1206('judgment.json')[1]).hexdigest())
        self.assertNotEqual(req['bundle']['judgmentSha256'], hashlib.sha256((COMMITTED / 'judgment.json').read_bytes()).hexdigest(),
                            '12/09 候選已改；12/06 審查請求仍綁 12/06 那一版，不跟著改')


P4_DIFF_COMMIT = 'f942faaa18e82f0306faf62e304ac0c044192e74'
P4_LIB = 'lecture/新手投資講座/industry-map/lib/'
NODE = shutil.which('node') or '/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin/node'


def p4_direction_changes(tmp, old_raw, new_raw):
    """用 P4 固定版原檔（git show 匯出到暫存）以 node 實跑 directionChanges。"""
    for name in ('adoption-diff.mjs', 'core-data.mjs', 'packet-projector.mjs'):
        (tmp / name).write_bytes(subprocess.check_output(['git', '-C', str(P4), 'show', f'{P4_DIFF_COMMIT}:{P4_LIB}{name}']))
    (tmp / 'old.json').write_bytes(old_raw)
    (tmp / 'new.json').write_bytes(new_raw)
    (tmp / 'run.mjs').write_text("import fs from 'node:fs';import {directionChanges,ownerField} from './adoption-diff.mjs';"
                                 "const o=JSON.parse(fs.readFileSync(process.argv[2]));const n=JSON.parse(fs.readFileSync(process.argv[3]));"
                                 "console.log(JSON.stringify(directionChanges(o,n).map(c=>({...c,role:ownerField(c.field)?'owner':'claude'}))));",
                                 encoding='utf-8')
    out = subprocess.check_output([NODE, str(tmp / 'run.mjs'), str(tmp / 'old.json'), str(tmp / 'new.json')])
    return json.loads(out)


def canon(v):
    return json.dumps(v, ensure_ascii=False, sort_keys=True)


def readback_copy():
    return json.loads(build_rs33.FIN_READBACK.read_bytes())


class MajorFixes7429284cTests(unittest.TestCase):
    """Codex 審 7429284c 的三項 major：P4 真 diff 配對、期限三態與理由同源、缺件不留 R。"""

    R = build_rs33.OWNER_R

    @unittest.skipUnless((P4 / '.git').exists() and Path(NODE).exists(), '需要本機 P4 repo 與 node')
    def test_proposals_pair_exactly_with_real_p4_direction_changes(self):
        tmp = Path(tempfile.mkdtemp())
        try:
            changes = p4_direction_changes(tmp, base_1206('judgment.json')[1], snap_1206('judgment.json')[1])
        finally:
            shutil.rmtree(tmp)
        proposal = json.loads((HERE / 'decisions/2026-12-06-proposals.json').read_bytes())
        fields = [p['field'] for p in proposal['changes']]
        self.assertEqual(len(fields), len(set(fields)), '提案欄位重複')
        self.assertEqual(len(proposal['changes']), len(changes))
        matched = 0
        for c in changes:
            hit = [p for p in proposal['changes'] if p['field'] == c['field'] and canon(p['from']) == canon(c['from'])
                   and canon(p['to']) == canon(c['to'])]
            self.assertEqual(len(hit), 1, c['field'])
            self.assertEqual(hit[0]['requiredRole'], c['role'])
            matched += 1
        self.assertEqual(matched, len(proposal['changes']))
        self.assertTrue(any(c['field'].endswith('.財.sources') and isinstance(c['to'], list) for c in changes),
                        'sources 要整個陣列配對')

    def test_python_port_matches_p4_semantics_on_arrays_and_falsy(self):
        import make_owner_validity_records as m
        self.assertEqual(m.changed_fields({'a': [1, 2]}, {'a': [1, 3]}, 'x'), [{'field': 'x.a', 'from': [1, 2], 'to': [1, 3]}])
        self.assertEqual(m.changed_fields({'a': {}}, {'a': {'b': 1}}, 'x'), [{'field': 'x.a.b', 'from': None, 'to': 1}])
        self.assertEqual(m.changed_fields({'a': 0}, {'a': 1}, 'x'), [{'field': 'x.a', 'from': 0, 'to': 1}])

    def scan(self, text, sha='known', attested=None):
        import read_fin_originals
        attested = {'known': {'basis': '測試用已核對'}} if attested is None else attested
        return read_fin_originals.validity_scan('<html><body>' + text + '</body></html>', sha, attested)

    def test_scan_three_states(self):
        st = lambda t, **k: (self.scan(t, **k)['validityStatus'], self.scan(t, **k)['statedValidUntil'])
        self.assertEqual(st('本財務報告有效至 2027-02-15。'), ('stated', '2027-02-15'))
        self.assertEqual(st('本報告有效至116年2月15日止。'), ('stated', '2027-02-15'))
        # 父端 904af81 反例②：明載上限、日期中有空白，要讀成明載而不是未載
        self.assertEqual(st('本財務報告僅適用至 2027 年 2 月 15 日止。'), ('stated', '2027-02-15'))
        # 父端 904af81 反例①：期限句另有主詞（租約），不認作本報告期限
        self.assertEqual(st('本財務報告揭露之租約有效至 2027-02-15。'), ('unconfirmed', None))
        self.assertEqual(st('本報告效期另行公告'), ('unconfirmed', None))
        self.assertEqual(st('本報告有效至2027-02-15，本報告有效至2027-03-01'), ('unconfirmed', None))
        # 固定句型（發布日、董事會通過）與其他主詞的有效期間，在已核對原件上是未載
        self.assertEqual(st('營運總部證明文件，有效期間自113年5月15日至116年5月14日止'), ('confirmed-absent', None))
        self.assertEqual(st('截至通過本合併財務報表 之日止，鑑價程序仍在進行中。本合併財務報告於115年8月6日經董事會通過。'),
                         ('confirmed-absent', None))
        # 未知原件：沒命中關鍵字也不默認未載
        self.assertEqual(st('一般內容，沒有任何期限字樣', sha='unknown'), ('unconfirmed', None))
        self.assertEqual(st('一般內容', sha='known', attested={}), ('unconfirmed', None))

    def test_committed_readback_has_three_state_evidence(self):
        rb = readback_copy()
        import read_fin_originals
        att = read_fin_originals.attested_shas()
        self.assertEqual(len(att), 40)
        for r in rb['facts']:
            self.assertEqual(r['validityStatus'], 'confirmed-absent', (r['code'], r['period']))
            self.assertEqual(r['termClauses'], [])
            self.assertEqual(r['attestation']['sha256'], r['readSha256'])
            self.assertIn(r['readSha256'], att)
        hit = [o['text'] for r in rb['facts'] if r['code'] == '2327' for o in r['otherTermPhrases']]
        self.assertTrue(hit and all('證明文件' in t for t in hit), '2327 證明文件有效期間不能當財報期限')

    def inject(self, sentence):
        """離線副本：2345 Q2 原件加一句，同步候選指紋，從 bytes 讀回並套到欄位。回 (讀回列, node, entry, 成功與否)。"""
        import read_fin_originals
        tmp = Path(tempfile.mkdtemp())
        try:
            root, cand = tmp / 'root', tmp / 'cand'
            shutil.copytree(REPO / '.tmp/rs32/financial-first', root / '.tmp/rs32/financial-first')
            shutil.copytree(REPO / '.tmp/rs33/r2-public-evidence', root / '.tmp/rs33/r2-public-evidence')
            shutil.copytree(COMMITTED, cand)
            doc = root / '.tmp/rs32/financial-first/financial-2345-2026Q2-1.html'
            raw = doc.read_bytes().replace(b'</body>', f'<p>{sentence}</p></body>'.encode('utf-8'), 1)
            doc.write_bytes(raw)
            new_sha = hashlib.sha256(raw).hexdigest()
            fin = json.loads((cand / 'financial-inputs.json').read_bytes())
            for c in fin['companies']:
                for f in c['fields']:
                    if c['code'] == '2345' and f['period'] == '2026Q2':
                        f['sources'][0]['renderedHtmlSha256'] = new_sha
            (cand / 'financial-inputs.json').write_text(json.dumps(fin, ensure_ascii=False), encoding='utf-8')
            rb = read_fin_originals.read(root, cand)
        finally:
            shutil.rmtree(tmp)
        row = next(r for r in rb['facts'] if r['code'] == '2345' and r['period'] == '2026Q2')
        entry, _ = fixture('2345')
        node = {'sources': [dict(label=s['label'], url=s['url']) for s in entry['sources']],
                'reason': 'x' + build_rs33.FIN_TAIL, 'validUntil': None}
        for s in entry['sources']:
            if 'SSEASON=2' in s['url']:
                s['renderedHtmlSha256'] = new_sha
        ok = build_rs33.apply_fin_validity(node, entry, '2345', rb)
        return row, node, entry, ok

    @unittest.skipUnless((REPO / '.tmp/rs32/financial-first').is_dir(), '本機沒有 RS-32 原件存量')
    def test_other_subject_term_disables_from_bytes(self):
        """反例①：租約的有效日不是財報期限，不能取用，也不能因此默認未載；該季停用、欄位停用。"""
        row, node, entry, ok = self.inject('本財務報告揭露之租約有效至 2027-02-15。')
        self.assertTrue(row['verified'])
        self.assertEqual((row['validityStatus'], row['statedValidUntil']), ('unconfirmed', None))
        self.assertFalse(ok)
        self.assertIsNone(node['validUntil'])
        self.assertTrue(all('validUntil' not in s for s in node['sources']))
        der = entry['validityDerivation']['documentUntil']
        self.assertIsNone(der['2026Q2']['validUntil'])
        self.assertIn('期限無法確認', entry['validUntilReason'])
        self.assertNotIn('2027-02-15', json.dumps(der, ensure_ascii=False))

    @unittest.skipUnless((REPO / '.tmp/rs32/financial-first').is_dir(), '本機沒有 RS-32 原件存量')
    def test_explicit_cap_takes_earlier_from_bytes(self):
        """反例②：「僅適用至 2027 年 2 月 15 日止」是明載較早期限，必須取早，不能當未載展延到 R。"""
        row, node, entry, ok = self.inject('本財務報告僅適用至 2027 年 2 月 15 日止。')
        self.assertEqual((row['validityStatus'], row['statedValidUntil']), ('stated', '2027-02-15'))
        self.assertTrue(ok)
        self.assertEqual(node['validUntil'], '2027-02-15')
        der = entry['validityDerivation']['documentUntil']
        self.assertEqual((der['2026Q2']['validUntil'], der['2026Q2']['basis']), ('2027-02-15', 'stated'))
        for words in (node['reason'], entry['validUntilReason']):
            self.assertIn('2026Q2 原件明載期限 2027-02-15', words)
            self.assertIn('早於 R', words)

    @unittest.skipUnless((REPO / '.tmp/rs32/financial-first').is_dir(), '本機沒有 RS-32 原件存量')
    def test_stated_expiry_flows_from_original_bytes_to_field_and_reason(self):
        """離線副本：2345 Q2 原件加一句明載期限，從 bytes 讀回到效期、理由與逐季推導都要用它。"""
        row, node, entry, ok = self.inject('本財務報告有效至 2027-02-15。')
        self.assertTrue(row['verified'])
        self.assertEqual((row['validityStatus'], row['statedValidUntil']), ('stated', '2027-02-15'))
        self.assertTrue(ok)
        self.assertEqual(node['validUntil'], '2027-02-15')
        der = entry['validityDerivation']['documentUntil']
        self.assertEqual((der['2026Q2']['validUntil'], der['2026Q2']['basis']), ('2027-02-15', 'stated'))
        self.assertEqual((der['2026Q3']['validUntil'], der['2026Q3']['basis'][:16]), (self.R, 'confirmed-absent'))
        for words in (node['reason'], entry['validUntilReason']):
            self.assertIn('2026Q2 原件明載期限 2027-02-15', words)
            self.assertIn('早於 R', words)
            self.assertNotIn('兩期原件都沒寫期限', words)
        self.assertEqual([s['validUntil'] for s in node['sources']], ['2027-02-15', self.R])

    def test_unconfirmed_or_contradictory_expiry_disables_that_quarter(self):
        entry, rb = fixture('2345')
        for r in rb['facts']:
            if r['code'] == '2345' and r['period'] == '2026Q2':
                r['validityStatus'] = 'unconfirmed'
        until, _, der = build_rs33.fin_validity('2345', entry, rb)
        self.assertIsNone(until)
        self.assertIsNone(der['documentUntil']['2026Q2']['validUntil'])
        self.assertEqual(der['documentUntil']['2026Q3']['validUntil'], self.R)
        entry, rb = fixture('2345')
        entry['sources'][0]['validUntil'] = '2027-01-31'
        for r in rb['facts']:
            if r['code'] == '2345' and r['period'] == '2026Q2':
                r.update(validityStatus='stated', statedValidUntil='2027-02-15', statedValidUntilLocator=dict(text='本報告有效至2027-02-15'))
        until, _, der = build_rs33.fin_validity('2345', entry, rb)
        self.assertIsNone(until)
        self.assertTrue(any('互相矛盾' in p for p in der['problems']))

    def test_missing_readback_leaves_no_r_for_that_quarter(self):
        entry, rb = fixture('2345')
        rb['facts'] = [r for r in rb['facts'] if not (r['code'] == '2345' and r['period'] == '2026Q2')]
        node = {'sources': [dict(label=s['label'], url=s['url']) for s in entry['sources']],
                'reason': 'x' + build_rs33.FIN_TAIL, 'validUntil': None}
        self.assertFalse(build_rs33.apply_fin_validity(node, entry, '2345', rb))
        der = entry['validityDerivation']['documentUntil']
        self.assertIsNone(der['2026Q2']['validUntil'])
        self.assertIn('原件讀回缺或未通過', ''.join(der['2026Q2']['problems']))
        self.assertEqual(der['2026Q3']['validUntil'], self.R, '另一季有證的紀錄保留')
        self.assertIsNone(node['validUntil'])
        self.assertTrue(all('validUntil' not in s for s in node['sources']))
        self.assertTrue(all(s.get('validUntil') is None for s in entry['sources']))

    def test_mismatched_readback_leaves_no_r(self):
        entry, rb = fixture('2345')
        for r in rb['facts']:
            if r['code'] == '2345' and r['period'] == '2026Q2':
                r['readSha256'] = '1' * 64
        until, _, der = build_rs33.fin_validity('2345', entry, rb)
        self.assertIsNone(until)
        self.assertIsNone(der['documentUntil']['2026Q2']['validUntil'])

    def test_financial_one_of_two_missing_disables_only_that_quarter(self):
        entry, rb = fixture('2883')
        rb['facts'] = [r for r in rb['facts'] if not (r['code'] == '2883' and r['metric'] == 'netRevenue' and r['period'] == '2026Q3')]
        until, _, der = build_rs33.fin_validity('2883', entry, rb)
        self.assertIsNone(until)
        self.assertIsNone(der['documentUntil']['2026Q3']['validUntil'])
        self.assertEqual(der['documentUntil']['2026Q2']['validUntil'], self.R)
        self.assertNotIn('2026Q2', ''.join(der['problems']))


def leaves(x, p=''):
    if isinstance(x, dict):
        for k, v in x.items():
            yield from leaves(v, f'{p}/{k}')
    elif isinstance(x, list):
        for k, v in enumerate(x):
            yield from leaves(v, f'{p}/{k}')
    else:
        yield p, x


class OfflineFill1209Tests(unittest.TestCase):
    """12/09 離線盤點：只把 52 個空白轉／缺／漲改成 P4 未知寫法，另把 3491 none 的 comparable 改成 P4 固定值。

    比對的是離線盤點那一版（SNAPSHOT_1209）；之後本人 12/09 D1、D2、D3a 的改動由 Owner1209Tests 核。
    """

    def setUp(self):
        self.inv = json.loads(build_rs33.OFFLINE_INV.read_bytes())
        self.sent = set(self.inv['sentinelPointers'])

    def test_inventory_is_for_the_1206_snapshot_and_counts_add_up(self):
        self.assertEqual(self.inv['base']['commit'], SNAPSHOT_1206)
        self.assertEqual(len(self.inv['cells']), 120)
        self.assertEqual(sum(sum(c.values()) for c in self.inv['counts'].values()), 120)
        self.assertEqual(len(self.sent), 52)
        split = self.inv['blockedSplit']
        self.assertEqual((split['a']['count'], split['b']['count']), (0, 40))
        blocked = [c['cell'] for c in self.inv['cells'] if c['conclusion'] == 'LOCAL_CANDIDATE_BLOCKED']
        self.assertEqual(sorted(blocked), sorted(x for v in split['b']['byField'].values() for x in v))
        old, _ = snap_1206('judgment.json')
        for p in self.sent:
            i, f = int(p.split('/')[2]), p.split('/')[-1]
            node = old['directions'][i]['factors'][f]
            self.assertIsNone(node['level'], p)
            self.assertEqual(node['sources'], [], p)

    def test_only_authorized_leaves_changed_since_1206(self):
        old, new = dict(leaves(snap_1206('judgment.json')[0])), dict(leaves(snap_1209('judgment.json')[0]))
        changed = {p for p in set(old) | set(new) if old.get(p, '<absent>') != new.get(p, '<absent>')}
        want = {f'{p}/{k}' for p in self.sent for k in ('level', 'reason')} | {'/directions/19/valuation/comparable'}
        self.assertEqual(changed, want)
        self.assertEqual(len(changed), 105)
        old_e, new_e = snap_1206('field-evidence.json')[0], snap_1209('field-evidence.json')[0]
        moved = {a['pointer'] for a, b in zip(old_e['entries'], new_e['entries']) if a != b}
        self.assertEqual(moved, self.sent | {'/directions/19/valuation'})
        for name in ('financial-inputs.json', 'rubric.json', 'rubric-diff.json'):
            self.assertEqual(snap_1206(name)[1], snap_1209(name)[1], name)
        self.assertEqual([r['from'] for r in snap_1206('directions-diff.json')[0]],
                         [r['from'] for r in snap_1209('directions-diff.json')[0]])

    def test_unknown_cells_use_p4_sentinel_and_keep_dates_empty(self):
        j, _ = snap_1209('judgment.json')
        fe = {e['pointer']: e for e in snap_1209('field-evidence.json')[0]['entries']}
        cells = {c['pointer']: c for c in self.inv['cells']}
        for p in self.sent:
            i, f = int(p.split('/')[2]), p.split('/')[-1]
            node = j['directions'][i]['factors'][f]
            self.assertIs(type(node['level']), int, p)
            self.assertEqual((node['level'], node['gapStatus'], node['sources']), (0, 'pending', []), p)
            self.assertIsNone(node['observedAt'], p)
            self.assertIsNone(node['validUntil'], p)
            e = fe[p]
            self.assertEqual(e['status'], build_rs33.OFFLINE_STATUS[cells[p]['conclusion']], p)
            self.assertEqual(e['offlineInventory']['cell'], cells[p]['cell'], p)
            self.assertEqual(e['offlineInventory']['file']['sha256'],
                             hashlib.sha256(build_rs33.OFFLINE_INV.read_bytes()).hexdigest())
            self.assertIsNone(e['observedAt'], p)
            self.assertIsNone(e['validUntil'], p)
            self.assertIn(cells[p]['cell'], node['reason'])
            self.assertNotIn(build_rs33.OWNER_R, node['reason'] + json.dumps(e, ensure_ascii=False), p)

    def test_no_dangling_marker_in_new_text(self):
        sys.path.insert(0, str(REPO / 'research/scripts/research'))
        import check_p4_handoff as gate
        j, _ = now('judgment.json')
        fe = {e['pointer']: e for e in now('field-evidence.json')[0]['entries']}
        for p in self.sent:
            i, f = int(p.split('/')[2]), p.split('/')[-1]
            texts = [j['directions'][i]['factors'][f]['reason']] + [v for k, v in leaves(fe[p]) if isinstance(v, str)]
            for text in texts:
                self.assertIsNone(gate.MARKER.search(text), (p, text[:60]))

    def test_3491_comparable_is_p4_constant_and_method_unchanged(self):
        old = snap_1206('judgment.json')[0]['directions'][19]['valuation']
        new = snap_1209('judgment.json')[0]['directions'][19]['valuation']
        self.assertEqual(old['method'], 'none')
        self.assertIsNone(old['comparable'])
        self.assertEqual({k: v for k, v in old.items() if k != 'comparable'}, {k: v for k, v in new.items() if k != 'comparable'})
        self.assertIs(new['comparable'], False)
        self.assertIs(now('judgment.json')[0]['directions'][19]['valuation']['comparable'], False)
        e = next(x for x in now('field-evidence.json')[0]['entries'] if x['pointer'] == '/directions/19/valuation')
        self.assertEqual((e['comparableFix']['fromValue'], e['comparableFix']['toValue']), (None, False))

    def test_valuation_methods_catalysts_headlines_untouched(self):
        old, new = snap_1206('judgment.json')[0], snap_1209('judgment.json')[0]
        for a, b in zip(old['directions'], new['directions']):
            self.assertEqual(a['valuation']['method'], b['valuation']['method'])
            self.assertEqual(a['catalyst'], b['catalyst'])
            self.assertEqual(a['headlineTemplate'], b['headlineTemplate'])
            for k in ('ownerRuling', 'decidedAt', 'adopted'):
                self.assertEqual(a.get(k), b.get(k))
        for k in ('ownerRuling', 'decidedAt', 'adopted'):
            self.assertEqual(old.get(k), new.get(k))

    def run_with_inventory(self, mutate, expect):
        """改過的盤點配一份跟它對得上的 12/09 裁示紀錄，確認擋下的是盤點檢查本身，不是 D2 的 SHA 比對。"""
        inv = json.loads(build_rs33.OFFLINE_INV.read_bytes())
        mutate(inv)
        tmp = Path(tempfile.mkdtemp())
        try:
            path = tmp / build_rs33.OFFLINE_INV.name
            raw = json.dumps(inv, ensure_ascii=False).encode('utf-8')
            path.write_bytes(raw)
            rec = owner_1209()
            d2 = next(r for r in rec['rulings'] if r['id'].endswith('-D2'))
            d2['scope'].update(inventorySha256=hashlib.sha256(raw).hexdigest(), count=len(inv['sentinelPointers']))
            owner = tmp / build_rs33.OWNER_1209.name
            owner.write_bytes(json.dumps(rec, ensure_ascii=False).encode('utf-8'))
            with mock.patch.object(build_rs33, 'OFFLINE_INV', path), mock.patch.object(build_rs33, 'OWNER_1209', owner), \
                    mock.patch.object(build_rs33, 'ref', lambda p: dict(path=p.name)):
                with self.assertRaises(SystemExit) as caught:
                    build_rs33.build(P4, tmp / 'out')
            self.assertIn(expect, str(caught.exception))
        finally:
            shutil.rmtree(tmp)

    @unittest.skipUnless((P4 / '.git').exists(), 'P4 repo 不在本機')
    def test_inventory_for_another_base_is_rejected(self):
        self.run_with_inventory(lambda inv: inv['base'].update(commit='0' * 40), '離線盤點不是對固定候選做的')

    @unittest.skipUnless((P4 / '.git').exists(), 'P4 repo 不在本機')
    def test_valued_cell_listed_as_unknown_is_rejected(self):
        def add(inv):
            inv['sentinelPointers'].append('/directions/3/factors/轉')
        self.run_with_inventory(add, '離線盤點列了未知格')

    @unittest.skipUnless((P4 / '.git').exists(), 'P4 repo 不在本機')
    def test_blank_cell_missing_from_inventory_is_rejected(self):
        self.run_with_inventory(lambda inv: inv['sentinelPointers'].remove('/directions/0/factors/缺'), '不在離線盤點的未知格名單')

    def test_inventory_repo_originals_match_recorded_sha(self):
        checked = 0
        for c in self.inv['cells']:
            for x in c.get('candidates', []):
                path = x.get('path') or ''
                if path.startswith('research/') and x.get('sha256'):
                    raw = (REPO / x['path']).read_bytes()
                    self.assertEqual(hashlib.sha256(raw).hexdigest(), x['sha256'], x['path'])
                    checked += 1
        self.assertGreater(checked, 120)

    @unittest.skipUnless((REPO / '.tmp/rs33/r2-public-evidence').is_dir(), '本機沒有 RS-33 r2 原件存量')
    def test_inventory_and_online_request_regenerate(self):
        import make_offline_inventory as mi
        import make_online_request as mo
        inv = mi.build()
        self.assertEqual(mi.dump(inv), build_rs33.OFFLINE_INV.read_bytes())
        self.assertEqual(mi.render_md(inv), mi.MD.read_bytes())
        req = mo.build()
        self.assertEqual(mo.dump(req), mo.OUT.read_bytes())
        self.assertEqual(mo.render_md(req), mo.MD.read_bytes())
        self.assertFalse(req['executed'])

    def test_online_request_entries_are_official_https_hosts(self):
        req = json.loads((HERE / 'evidence/2026-12-09-rs33-online-request.json').read_bytes())
        hosts = set()
        for it in req['items']:
            for u in it['entry'] or []:
                self.assertTrue(u.startswith('https://'), u)
                hosts.add(u.split('/')[2])
        self.assertEqual(hosts, {'mopsov.twse.com.tw', 'www.twse.com.tw'})
        self.assertEqual(req['totalGets'], sum(it['gets'] for it in req['items']))



D1_CELLS = {'/directions/3/factors/轉': '2344', '/directions/6/factors/轉': '3661', '/directions/14/factors/轉': '6446'}
D3A_CELLS = {'/directions/18/valuation': '1303', '/directions/19/valuation': '3491'}
# 本人 12/09 沒裁的 D7 過期組（2344 缺、漲，1560 轉，1303 轉）；1303 催化另核。
EXPIRED_1209 = ('/directions/3/factors/缺', '/directions/3/factors/漲', '/directions/8/factors/轉', '/directions/18/factors/轉')


def cell(j, pointer):
    parts = pointer.split('/')
    d = j['directions'][int(parts[2])]
    return d['factors'][parts[4]] if parts[3] == 'factors' else d[parts[3]]


def rulings_of(rec):
    return {r['id'].rsplit('-', 1)[1]: r for r in rec['rulings']}


class Owner1209Tests(unittest.TestCase):
    """本人 2026-12-09 D1、D2、D3a（HA hc 轉 t9）：SNAPSHOT_D123 對 SNAPSHOT_1209 只動這三題的格；當時 D3b–D8、R1–R3 不套。

    之後同日方向的 D3b、D5、D6 格式佔位由 OwnerDirection1209Tests 對 SNAPSHOT_D123 核；重建類測試仍跑目前的生成器。
    """

    def setUp(self):
        self.rec = owner_1209()
        self.R, self.CHECK = self.rec['earliestRecheck'], self.rec['checkDate']
        self.sent = set(json.loads(build_rs33.OFFLINE_INV.read_bytes())['sentinelPointers'])
        self.j = snap_d123('judgment.json')[0]
        self.fe = {e['pointer']: e for e in snap_d123('field-evidence.json')[0]['entries']}
        self.old = snap_1209('judgment.json')[0]
        self.old_fe = {e['pointer']: e for e in snap_1209('field-evidence.json')[0]['entries']}

    def test_record_shape(self):
        rec = self.rec
        self.assertEqual((rec['checkDate'], rec['earliestRecheck']), ('2026-12-09', '2027-03-31'))
        self.assertEqual(list(rulings_of(rec)), ['D1', 'D2', 'D3a'])
        self.assertTrue(all(r['choice'] == 'B' for r in rec['rulings']))
        self.assertEqual([x['item'] for x in rec['notRuled']['items']], ['D3b', 'D4', 'D5', 'D6', 'D7', 'D8', 'R1', 'R2', 'R3'])
        self.assertEqual(rec['notRuled']['ownerWords'], '不然就留給正式環境去補齊資料')
        self.assertIs(rec['ownerWordsVerbatim'], False)
        self.assertIs(rec['p4Registered'], False)
        self.assertIn('HA', rec['channel'])
        self.assertIn('hc', rec['channel'])
        r = rulings_of(rec)
        self.assertEqual({c['pointer']: c['code'] for c in r['D1']['scope']['cells']}, D1_CELLS)
        self.assertEqual([c['pointer'] for c in r['D1']['scope']['excluded']], ['/directions/0/factors/轉'])
        self.assertEqual(r['D2']['scope']['inventorySha256'], hashlib.sha256(build_rs33.OFFLINE_INV.read_bytes()).hexdigest())
        self.assertEqual(r['D2']['scope']['count'], len(self.sent))
        self.assertEqual({c['pointer']: c['code'] for c in r['D3a']['scope']['cells']}, D3A_CELLS)

    def test_only_authorized_leaves_changed_since_1209(self):
        import re
        old, new = dict(leaves(self.old)), dict(leaves(self.j))
        changed = {p for p in set(old) | set(new) if old.get(p, '<absent>') != new.get(p, '<absent>')}
        d1 = set()
        for p in D1_CELLS:
            d1 |= {f'{p}/validUntil', f'{p}/reason'} | {f'{p}/sources/{k}/validUntil' for k in range(len(cell(self.j, p)['sources']))}
        d2 = {f'{p}/{k}' for p in self.sent for k in ('observedAt', 'validUntil', 'reason')}
        d3a = {f'{p}/{k}' for p in D3A_CELLS for k in ('validUntil', 'reason')}
        self.assertEqual(changed, d1 | d2 | d3a)
        self.assertEqual((len(d1), len(d2), len(d3a)), (10, 156, 4))
        moved = {p for p in self.fe if self.fe[p] != self.old_fe[p]}
        self.assertEqual(moved, set(D1_CELLS) | self.sent | set(D3A_CELLS))
        allow_d1 = re.compile(r'^/(status|validUntil|validUntilReason|sources/\d+/validUntil|ownerRuling/.+)$')
        allow = re.compile(r'^/(status|observedAt|validUntil|validUntilReason|ownerRuling/.+)$')
        for p in moved:
            a, b = dict(leaves(self.old_fe[p])), dict(leaves(self.fe[p]))
            keys = {k for k in set(a) | set(b) if a.get(k, '<absent>') != b.get(k, '<absent>')}
            if p == '/directions/18/valuation':
                keys.discard('/methodChange/note')
            rule = allow_d1 if p in D1_CELLS else allow
            self.assertEqual({k for k in keys if not rule.match(k)}, set(), p)
        for name in ('financial-inputs.json', 'rubric.json', 'rubric-diff.json'):
            self.assertEqual(snap_1209(name)[1], snap_d123(name)[1], name)
        self.assertEqual([r['from'] for r in snap_1209('directions-diff.json')[0]],
                         [r['from'] for r in snap_d123('directions-diff.json')[0]])

    def test_d1_cells_take_r_and_wistron_stays_disabled(self):
        for p, code in D1_CELLS.items():
            node, e, old = cell(self.j, p), self.fe[p], cell(self.old, p)
            self.assertEqual(e['code'], code)
            self.assertTrue(e['sources'], '只及已取得原件')
            self.assertTrue(all(s.get('validUntil') is None for s in old['sources'] + self.old_fe[p]['sources']), '原件未載期限')
            self.assertEqual((node['validUntil'], e['validUntil']), (self.R, self.R), p)
            self.assertEqual((node['observedAt'], e['observedAt']), (old['observedAt'], self.old_fe[p]['observedAt']), 'D1 不改觀測日')
            self.assertEqual([s['observedAt'] for s in e['sources']], [s['observedAt'] for s in self.old_fe[p]['sources']])
            self.assertTrue(all(s['validUntil'] == self.R for s in node['sources'] + e['sources']), p)
            self.assertTrue(all(s['observedAt'] <= self.R for s in e['sources']) and node['observedAt'] <= self.R, '不倒填')
            self.assertTrue(node['reason'].startswith(old['reason']), '原理由不改寫，只補效期句')
            self.assertIn('D1 裁示', node['reason'])
            self.assertIn('RS33-OR-20261209-D1', e['validUntilReason'])
            self.assertEqual(e['ownerRuling']['id'], 'RS33-OR-20261209-D1')
        w = '/directions/0/factors/轉'
        self.assertEqual(cell(self.j, w), cell(self.old, w), '3231 轉 W-A 停用，R1 未裁')
        self.assertEqual(self.fe[w], self.old_fe[w])
        self.assertIsNone(self.fe[w]['validUntil'])

    def test_d2_cells_get_check_date_and_recheck(self):
        for p in self.sent:
            node, e = cell(self.j, p), self.fe[p]
            self.assertEqual((node['level'], node['gapStatus'], node['sources'], e['sources']), (0, 'pending', [], []), p)
            self.assertEqual((node['observedAt'], node['validUntil'], e['observedAt'], e['validUntil']),
                             (self.CHECK, self.R, self.CHECK, self.R), p)
            self.assertIn(f'D2 裁示：觀測日 {self.CHECK} 是查無原件的查核日，效期 {self.R} 是重查點，不是原件效期', node['reason'])
            self.assertIn(e['offlineInventory']['cell'], node['reason'])
            self.assertTrue(e['status'].startswith(self.old_fe[p]['status']))
            self.assertIn('不是原件效期', e['validUntilReason'])
            self.assertEqual(e['ownerRuling']['id'], 'RS33-OR-20261209-D2')

    def test_d3a_only_the_two_none_valuations(self):
        nones = {f'/directions/{i}/valuation' for i, d in enumerate(self.j['directions']) if d['valuation']['method'] == 'none'}
        self.assertEqual(nones, set(D3A_CELLS))
        for p in D3A_CELLS:
            v, e, old = cell(self.j, p), self.fe[p], cell(self.old, p)
            self.assertEqual(v['validUntil'], self.R)
            self.assertEqual((e['observedAt'], e['validUntil']), (self.CHECK, self.R))
            self.assertEqual({k: x for k, x in v.items() if k not in ('validUntil', 'reason')},
                             {k: x for k, x in old.items() if k not in ('validUntil', 'reason')}, '方法、comparable、quality、sources 不動')
            self.assertTrue(v['reason'].startswith(old['reason']))
            self.assertIn('D3a', v['reason'])
            self.assertIn('1B', v['reason'])
            self.assertEqual(e['ownerRuling']['id'], 'RS33-OR-20261209-D3a')
        self.assertNotIn('validUntil 維持 null', self.fe['/directions/18/valuation']['methodChange']['note'])
        others = [d['valuation'] for d in self.j['directions'] if d['valuation']['method'] != 'none']
        self.assertEqual(len(others), 18)
        self.assertTrue(all(v['validUntil'] is None for v in others), 'D3b 未裁：其他 18 欄估值效期不動')

    def test_not_ruled_items_untouched(self):
        for a, b in zip(self.old['directions'], self.j['directions']):
            self.assertEqual(a['catalyst'], b['catalyst'])                  # D4、D7 的 1303 催化
            self.assertEqual(a['headlineTemplate'], b['headlineTemplate'])  # D5
            self.assertEqual(a['valuation']['method'], b['valuation']['method'])  # D3b
        self.assertEqual(snap_1209('financial-inputs.json')[1], snap_d123('financial-inputs.json')[1])  # D6、R3
        self.assertIn('待核', cell(self.j, '/directions/3/factors/轉')['reason'], 'R2 未裁：RS-54 原文不改寫')
        for p in EXPIRED_1209:  # D7
            self.assertEqual(cell(self.j, p), cell(self.old, p), p)
            self.assertEqual(self.fe[p], self.old_fe[p], p)
            self.assertLess(cell(self.j, p)['validUntil'], '2027-01-04', p)
        self.assertEqual(cell(self.j, '/directions/18/catalyst')['validUntil'], '2026-12-31')

    def test_no_dangling_marker_in_new_text(self):
        sys.path.insert(0, str(REPO / 'research/scripts/research'))
        import check_p4_handoff as gate
        for p in set(D1_CELLS) | self.sent | set(D3A_CELLS):
            old_reason = '' if p in self.sent else cell(self.old, p)['reason']
            texts = [cell(self.j, p)['reason'][len(old_reason):]]
            a = dict(leaves(self.old_fe[p]))
            texts += [v for k, v in leaves(self.fe[p]) if isinstance(v, str) and a.get(k) != v]
            for text in texts:
                self.assertIsNone(gate.MARKER.search(text), (p, text[:60]))

    def test_d1_refuses_stated_term_missing_source_or_backfill(self):
        p = '/directions/3/factors/轉'
        rec, d1 = self.rec, rulings_of(self.rec)['D1']

        def attempt(node_fix=None, entry_fix=None, bounds=(), until=None):
            node, entry = json.loads(json.dumps(cell(self.old, p))), json.loads(json.dumps(self.old_fe[p]))
            (node_fix or (lambda n: None))(node)
            (entry_fix or (lambda e: None))(entry)
            ruling = dict(d1, validUntil=until or d1['validUntil'])
            with self.assertRaises(SystemExit) as caught:
                build_rs33.apply_d1(node, entry, dict(validityBounds=list(bounds)), rec, ruling)
            return str(caught.exception)
        self.assertIn('原件未載期限', attempt(entry_fix=lambda e: e['sources'][0].update(validUntil='2027-01-31')))
        self.assertIn('原件未載期限', attempt(bounds=[dict(basis='測試')]))
        self.assertIn('原件未載期限', attempt(entry_fix=lambda e: e.update(sources=[])))
        self.assertIn('不倒填', attempt(until='2026-11-01'))

    def run_with_owner(self, mutate):
        rec = owner_1209()
        mutate(rec)
        tmp = Path(tempfile.mkdtemp())
        try:
            path = tmp / build_rs33.OWNER_1209.name
            path.write_bytes(json.dumps(rec, ensure_ascii=False).encode('utf-8'))
            with mock.patch.object(build_rs33, 'OWNER_1209', path), mock.patch.object(build_rs33, 'ref', lambda p: dict(path=p.name)):
                build_rs33.build(P4, tmp / 'out')
            fe = json.loads((tmp / 'out/field-evidence.json').read_bytes())
            return json.loads((tmp / 'out/judgment.json').read_bytes()), {e['pointer']: e for e in fe['entries']}
        finally:
            shutil.rmtree(tmp)

    @unittest.skipUnless((P4 / '.git').exists(), 'P4 repo 不在本機')
    def test_dates_come_from_record_not_code(self):
        """查核日與重查點都換掉：兩份輸出的觀測日、效期、來源效期與理由文字都要跟著變，程式裡沒有寫死。"""
        check, recheck = '2026-12-08', '2027-03-30'

        def shift(rec):
            rec.update(checkDate=check, earliestRecheck=recheck)
            for r in rec['rulings']:
                r['validUntil'] = recheck
                if 'observedAt' in r:
                    r['observedAt'] = check
        j, fe = self.run_with_owner(shift)
        for p in list(D1_CELLS) + sorted(self.sent) + list(D3A_CELLS):
            node, e = cell(j, p), fe[p]
            self.assertEqual((node['validUntil'], e['validUntil']), (recheck, recheck), p)
            self.assertNotIn(self.R, json.dumps([node, e], ensure_ascii=False), p)
            self.assertIn(recheck, e['validUntilReason'], p)
            self.assertIn(recheck, node['reason'], p)
        for p in D1_CELLS:
            self.assertTrue(all(s['validUntil'] == recheck for s in cell(j, p)['sources'] + fe[p]['sources']), p)
            self.assertEqual(fe[p]['observedAt'], self.old_fe[p]['observedAt'], 'D1 觀測日沿用原件')
        for p in self.sent:
            self.assertEqual((cell(j, p)['observedAt'], fe[p]['observedAt']), (check, check), p)
            self.assertIn(f'觀測日 {check}', cell(j, p)['reason'])
            self.assertIn(f'觀測日 {check}', fe[p]['validUntilReason'])
        for p in D3A_CELLS:
            self.assertEqual(fe[p]['observedAt'], check, p)
            self.assertIn(f'觀測日 {check}', fe[p]['validUntilReason'])
        self.assertTrue(all(d['factors']['財']['validUntil'] == build_rs33.OWNER_R for d in j['directions']),
                        '12/06 F-A 的 R 不跟著 12/09 紀錄變')

    @unittest.skipUnless((P4 / '.git').exists(), 'P4 repo 不在本機')
    def test_scope_violations_are_rejected(self):
        cases = [
            (lambda rec: rulings_of(rec)['D1']['scope']['cells'].append(dict(pointer='/directions/0/factors/轉', code='3231')), 'W-A'),
            (lambda rec: rulings_of(rec)['D1']['scope']['cells'][0].update(code='9999'), 'D1 紀錄寫 9999'),
            (lambda rec: rulings_of(rec)['D1']['scope']['cells'].append(dict(pointer='/directions/3/factors/缺', code='2344')),
             '實際套用的格不一致'),
            (lambda rec: rulings_of(rec)['D3a']['scope']['cells'].append(dict(pointer='/directions/0/valuation', code='3231', basis='測試')),
             'method 不是 none'),
            (lambda rec: rulings_of(rec)['D3a']['scope']['cells'].pop(), 'method 不是 none'),
            (lambda rec: rulings_of(rec)['D2'].update(choice='A'), '都選 B'),
            (lambda rec: rulings_of(rec)['D2']['scope'].update(inventorySha256='0' * 64), '離線盤點的未知格名單'),
            (lambda rec: rulings_of(rec)['D2'].update(observedAt='2026-12-10'), '日期跟紀錄'),
            (lambda rec: rulings_of(rec)['D2'].pop('observedAt'), '日期跟紀錄'),
            (lambda rec: rulings_of(rec)['D1'].update(observedAt=rec['checkDate']), '日期跟紀錄'),
            (lambda rec: rec['rulings'].append(dict(rulings_of(rec)['D2'], id='RS33-OR-20261209-D3b')), '各一筆'),
            (lambda rec: rec['rulings'].append(dict(rulings_of(rec)['D1'], choice='A')), '各一筆'),
            (lambda rec: [rec.update(checkDate='2027-04-01')] + [r.update(observedAt='2027-04-01') for r in rec['rulings'] if 'observedAt' in r],
             '重查點早於查核日'),
            # D7 過期組（1560 轉）帶 RS-54 自訂效期，不是「原件未載期限」，D1 擋下。
            (lambda rec: rulings_of(rec)['D1']['scope']['cells'].append(dict(pointer='/directions/8/factors/轉', code='1560')),
             '原件未載期限'),
        ]
        for mutate, expect in cases:
            with self.subTest(expect=expect):
                with self.assertRaises(SystemExit) as caught:
                    self.run_with_owner(mutate)
                self.assertIn(expect, str(caught.exception))


D3B_REASON = '格式佔位：本人 2026-12-09 方向，本期不估；同窗 EPS 與可比倍數未重建，真資料補到即以新判斷包覆蓋。'
D6_STATUS = {'EXTRACTED_PENDING_VALIDITY_AND_REVIEW': 136, 'EXTRACTED_PENDING_POST1130_RECHECK': 22}
# 本人 12/09 方向沒碰的項：D4 催化、D7 過期組（照 A）、R1 3231 轉、R2 2344 轉原文、R3 2882／2883 BVPS 口徑。
UNTOUCHED_FACTORS = ('/directions/0/factors/轉', '/directions/3/factors/轉') + EXPIRED_1209


def fin_rows(fin):
    return {(c['code'], f['metric'], f['period']): f for c in fin['companies'] for f in c['fields']}


class OwnerDirection1209Tests(unittest.TestCase):
    """本人 2026-12-09 方向（HA 轉，12/11 12:00 前沒改方向才生效）：對 SNAPSHOT_D123 只動 D3b、D5、D6，且只當格式佔位。"""

    def setUp(self):
        self.rec = owner_dir_1209()
        self.dirs = {r['id'].rsplit('-', 1)[1]: r for r in self.rec['directions']}
        self.R, self.CHECK = self.rec['earliestRecheck'], self.rec['checkDate']
        self.j, self.old = now('judgment.json')[0], snap_d123('judgment.json')[0]
        self.fe = {e['pointer']: e for e in now('field-evidence.json')[0]['entries']}
        self.old_fe = {e['pointer']: e for e in snap_d123('field-evidence.json')[0]['entries']}
        self.d3b = {c['pointer']: c for c in self.dirs['D3b']['scope']['cells']}

    def test_record_shape(self):
        rec, d = self.rec, self.dirs
        self.assertEqual(list(d), ['D3b', 'D5', 'D6'])
        self.assertTrue(all(r['choice'] == 'B' for r in rec['directions']))
        self.assertEqual(rec['condition']['deadlineTaipei'], '2026-12-11T12:00:00+08:00')
        self.assertIn('沒改方向才生效', rec['condition']['text'])
        self.assertIn('格式佔位', rec['role'])
        self.assertIn('真資料補到即以新判斷包覆蓋', rec['role'])
        self.assertEqual((rec['date'], rec['checkDate'], rec['earliestRecheck']), ('2026-12-09', '2026-12-09', '2027-03-31'))
        self.assertIs(rec['ownerWordsVerbatim'], False)
        self.assertIs(rec['p4Registered'], False)
        self.assertIn('HA', rec['channel'])
        na = {x['item']: x for x in rec['notApplied']}
        self.assertEqual(sorted(na), ['D4', 'D7', 'D8', 'R1', 'R2', 'R3'])
        self.assertEqual(na['D7']['choice'], 'A')
        self.assertEqual(sorted(set(d) | set(na)), sorted(x['item'] for x in owner_1209()['notRuled']['items']),
                         '方向與不套清單合起來剛好是 12/09 裁示紀錄的未裁題')
        self.assertEqual(d['D3b']['reason'], D3B_REASON)
        olds = {f'/directions/{i}/valuation': x['valuation']['method'] for i, x in enumerate(self.old['directions'])
                if x['valuation']['method'] != 'none'}
        self.assertEqual({p: c['fromMethod'] for p, c in self.d3b.items()}, olds)
        self.assertEqual(d['D3b']['scope']['byMethod'], {'conditional': 1, 'pb': 1, 'pe': 16})
        self.assertEqual((d['D5']['count'], d['D6']['count']), (20, 158))
        self.assertIsNone(d['D6']['validUntil'])

    def test_only_authorized_leaves_changed_since_d123(self):
        old, new = dict(leaves(self.old)), dict(leaves(self.j))
        changed = {p for p in set(old) | set(new) if old.get(p, '<absent>') != new.get(p, '<absent>')}
        heads = {f'/directions/{i}/headlineTemplate' for i in range(20)}
        self.assertEqual(changed & heads, heads)
        rest = changed - heads
        self.assertTrue(rest and all(any(p.startswith(c + '/') for c in self.d3b) for p in rest), sorted(rest)[:5])
        self.assertEqual({'/'.join(p.split('/')[:4]) for p in rest}, set(self.d3b))
        self.assertEqual(list(self.fe), list(self.old_fe), 'field-evidence pointer 不增不減、順序不變')
        moved = {p for p in self.fe if self.fe[p] != self.old_fe[p]}
        self.assertEqual(moved, set(self.d3b))
        allow = re.compile(r'^/(status|observedAt|validUntil|validUntilReason|methodChange/.+|ownerDirection/.+)$')
        for p in moved:
            a, b = dict(leaves(self.old_fe[p])), dict(leaves(self.fe[p]))
            keys = {k for k in set(a) | set(b) if a.get(k, '<absent>') != b.get(k, '<absent>')}
            self.assertEqual({k for k in keys if not allow.match(k)}, set(), p)
        fo, fn = fin_rows(snap_d123('financial-inputs.json')[0]), fin_rows(now('financial-inputs.json')[0])
        self.assertEqual(list(fo), list(fn))
        touched = [k for k in fo if fo[k] != fn[k]]
        self.assertEqual(len(touched), 158)
        for k in touched:
            a, b = fo[k], fn[k]
            self.assertEqual({x for x in set(a) | set(b) if a.get(x) != b.get(x)}, {'status', 'validUntilReason'}, k)
        self.assertEqual(snap_d123('financial-inputs.json')[0]['status'], now('financial-inputs.json')[0]['status'])
        for name in ('rubric.json', 'rubric-diff.json'):
            self.assertEqual(snap_d123(name)[1], now(name)[1], name)
        self.assertEqual([r['from'] for r in snap_d123('directions-diff.json')[0]], [r['from'] for r in now('directions-diff.json')[0]])

    def test_d3b_is_p4_none_branch_placeholder(self):
        for p, c in self.d3b.items():
            v, e, i = cell(self.j, p), self.fe[p], int(p.split('/')[2])
            self.assertEqual(self.j['directions'][i]['representative']['code'], c['code'])
            self.assertEqual(v, dict(method='none', comparable=False, quality=None, sources=[], validUntil=self.R, reason=D3B_REASON), p)
            self.assertEqual(list(v), ['method', 'comparable', 'quality', 'sources', 'validUntil', 'reason'], 'P4 none 分支，不帶 legacyBasis')
            self.assertEqual((e['observedAt'], e['validUntil'], e['sources']), (self.CHECK, self.R, []), p)
            self.assertTrue(e['status'].startswith(self.old_fe[p]['status']))
            self.assertTrue(e['status'].endswith('_D3B_NONE_FORMAT_ONLY'))
            self.assertEqual((e['methodChange']['fromMethod'], e['methodChange']['toMethod']), (c['fromMethod'], 'none'))
            self.assertEqual(e['ownerDirection']['id'], 'RS33-OD-20261209-D3b')
            self.assertEqual(e['ownerDirection']['condition'], self.rec['condition']['text'])
            for words in ('格式佔位', '不是研究結論', '不是估值主張', '真資料補到即以新判斷包覆蓋', self.rec['condition']['text']):
                self.assertIn(words, e['validUntilReason'], p)
        self.assertEqual({f'/directions/{i}/valuation' for i, d in enumerate(self.j['directions'])
                          if d['valuation']['method'] != 'none'}, set(), '20 欄估值都是 none')
        for p in D3A_CELLS:
            self.assertEqual(cell(self.j, p), cell(self.old, p), 'D3a 兩欄不動')
            self.assertEqual(self.fe[p], self.old_fe[p])

    def test_old_valuation_numbers_only_in_from(self):
        texts = {p.name: p.read_text(encoding='utf-8') for p in COMMITTED.iterdir() if p.name != 'directions-diff.json'}
        diff = now('directions-diff.json')[0]
        for p in self.d3b:
            i = int(p.split('/')[2])
            basis = cell(self.old, p)['legacyBasis']
            self.assertTrue(re.search(r'\d+\.\d+', basis), p)
            for name, text in texts.items():
                self.assertNotIn(basis, text, (p, name))
            self.assertNotIn(basis, json.dumps(diff[i]['to'], ensure_ascii=False), p)
            self.assertIn(basis, json.dumps(diff[i]['from'], ensure_ascii=False), p)
            # 舊 EPS、倍數、BVPS、合理價的個別數字也不能出現在這一欄的新估值、新證據、merge-log 與 manifest。
            near = json.dumps([cell(self.j, p), self.fe[p]], ensure_ascii=False) + texts['rs33-merge-log.json'] + texts['manifest.json']
            for n in re.findall(r'\d+\.\d+', basis):
                self.assertNotIn(n, near, (p, n))

    def test_manifest_and_merge_log_describe_direction(self):
        m = now('manifest.json')[0]
        last = m['notProven'][-1]
        self.assertEqual(last.count('本人 2026-12-03'), 1, '整段只出現一次，沒有被 join 重複拼接')
        self.assertIn('、'.join(x['item'] for x in self.rec['notApplied']) + ' 本包沒套', last)
        self.assertIn(self.rec['condition']['text'], last)
        self.assertNotRegex(last, r'D4本人|R\d本人|D\d本人')
        text = '\n'.join(m['notProven'])
        for words in (f"依本人 {self.rec['date']} 方向 D3b 改成 none 的格式佔位", f"依本人 {self.rec['date']} 方向 D5",
                      f"158 欄的狀態與效期理由依本人 {self.rec['date']} 方向 D6"):
            self.assertIn(words, text)
        self.assertEqual(m['rs33Inputs']['ownerDirection1209']['sha256'], hashlib.sha256(build_rs33.OWNER_DIR_1209.read_bytes()).hexdigest())
        log = now('rs33-merge-log.json')[0]
        od = log['ownerDirection1209']
        self.assertEqual(od['condition'], self.rec['condition'])
        self.assertEqual([a['id'] for a in od['applied']], [r['id'] for r in self.rec['directions']])
        self.assertEqual(sorted(od['applied'][0]['pointers']), sorted(self.d3b))
        self.assertEqual(len(od['applied'][1]['pointers']), 20)
        self.assertEqual((od['applied'][2]['fields'], od['applied'][2]['validUntil']), (158, None))
        self.assertEqual(od['notApplied'], self.rec['notApplied'])
        self.assertEqual(log['ownerNotRuled1209']['items'], ['D4', 'D7', 'D8', 'R1', 'R2', 'R3'])

    def test_d5_only_removes_the_marker(self):
        remove = self.dirs['D5']['remove']
        for a, b in zip(self.old['directions'], self.j['directions']):
            self.assertEqual(a['headlineTemplate'].count(remove), 1)
            self.assertEqual(b['headlineTemplate'], a['headlineTemplate'].replace(remove, ''))
            self.assertEqual(b['headlineTemplate'], '收盤{close}，合理價{fairValue}，空間{upsidePct}')

    def test_d6_rewrites_only_status_and_reason(self):
        sys.path.insert(0, str(REPO / 'research/scripts/research'))
        import check_p4_handoff as gate
        fo, fn = fin_rows(snap_d123('financial-inputs.json')[0]), fin_rows(now('financial-inputs.json')[0])
        groups = collections.Counter()
        for k, a in fo.items():
            b = fn[k]
            if 'PENDING' not in a['status']:
                self.assertEqual(a, b, k)
                continue
            groups[a['status']] += 1
            self.assertIn('待核', a['validUntilReason'])
            self.assertIsNone(b['validUntil'], '數值與效期不動')
            for text in (b['status'], b['validUntilReason']):
                self.assertIsNone(gate.MARKER.search(text), (k, text[:60]))
            self.assertTrue(b['status'].startswith(f"EXTRACTED_{a['observedAt']}_"), k)
            self.assertTrue(b['status'].endswith(f"_RECHECK_{self.R}_{self.dirs['D6']['statusTag']}"), k)
            for words in (f"讀到 {a['sources'][0]['label']}", f"值 {a['value']}", f'最早重驗點 {self.R}', '獨立審查未做',
                          '格式佔位', '真資料補到即覆蓋', self.rec['condition']['text'], 'RS33-OD-20261209-D6'):
                self.assertIn(words, b['validUntilReason'], k)
        self.assertEqual(dict(groups), D6_STATUS)
        for code in ('2882', '2883'):  # R3：BVPS 口徑不動
            b = fn[(code, 'bvps', '2026Q3')]
            self.assertEqual(b, fo[(code, 'bvps', '2026Q3')])
            self.assertIn('待補', b['denominator'] + b['methodology'])

    def test_d6_refetch_words_follow_post1130_records(self):
        fn = fin_rows(now('financial-inputs.json')[0])
        want = {('6781', 'operatingProfit', '2026Q3'): ('POST1130_REFETCH_SAME', '抽數相同'),
                ('6781', 'operatingMargin', '2026Q3'): ('POST1130_REFETCH_NOT_COMPARED', '沒有逐值比對'),
                ('2327', 'eps', '2026Q3'): ('POST1130_REFETCH_INCOMPLETE', '都未收全'),
                ('6781', 'eps', '2026Q2'): ('POST1130_REFETCH_NOT_DONE', '尚未重抓'),
                ('2883', 'netProfit', '2026Q2'): ('POST1130_REFETCH_NOT_DONE', '尚未重抓'),
                ('3231', 'eps', '2026Q2'): ('_SINGLE_QUARTER_CHECKED_', '')}
        for k, (tag, words) in want.items():
            self.assertIn(tag, fn[k]['status'], k)
            self.assertIn(words, fn[k]['validUntilReason'], k)
        self.assertNotIn('11/30', fn[('3231', 'eps', '2026Q2')]['validUntilReason'])

    def test_items_not_in_direction_untouched(self):
        for a, b in zip(self.old['directions'], self.j['directions']):
            self.assertEqual(a['catalyst'], b['catalyst'])  # D4、D7 的 1303 催化
            self.assertEqual(a['factors'], b['factors'])
        for p in UNTOUCHED_FACTORS:
            self.assertEqual(self.fe[p], self.old_fe[p], p)
        self.assertIsNone(cell(self.j, '/directions/0/factors/轉')['validUntil'], 'R1 沒裁')
        self.assertIn('待核', cell(self.j, '/directions/3/factors/轉')['reason'], 'R2 沒裁')
        for p in EXPIRED_1209:
            self.assertLess(cell(self.j, p)['validUntil'], '2027-01-04', 'D7 照 A 不動')
        self.assertEqual(cell(self.j, '/directions/18/catalyst')['validUntil'], '2026-12-31')
        self.assertTrue(all(d['catalyst']['event'] is None for d in self.j['directions'] if d['representative']['code'] != '1303'),
                        'D4 沒判 false')

    def test_no_dangling_marker_in_new_text(self):
        sys.path.insert(0, str(REPO / 'research/scripts/research'))
        import check_p4_handoff as gate
        texts = [d['headlineTemplate'] for d in self.j['directions']] + [cell(self.j, p)['reason'] for p in self.d3b]
        for p in self.d3b:
            a = dict(leaves(self.old_fe[p]))
            texts += [v for k, v in leaves(self.fe[p]) if isinstance(v, str) and a.get(k) != v]
        for text in texts:
            self.assertIsNone(gate.MARKER.search(text), text[:60])

    def run_with_direction(self, mutate):
        rec = owner_dir_1209()
        mutate(rec)
        tmp = Path(tempfile.mkdtemp())
        try:
            path = tmp / 'owner-direction-under-test.json'  # 檔名不帶日期，才能核輸出裡沒有殘留舊日期
            path.write_bytes(json.dumps(rec, ensure_ascii=False).encode('utf-8'))
            with mock.patch.object(build_rs33, 'OWNER_DIR_1209', path), mock.patch.object(build_rs33, 'ref', lambda p: dict(path=p.name)):
                build_rs33.build(P4, tmp / 'out')
            out = {n: json.loads((tmp / 'out' / n).read_bytes())
                   for n in ('judgment.json', 'field-evidence.json', 'financial-inputs.json', 'manifest.json', 'rs33-merge-log.json')}
            out['field-evidence.json'] = {e['pointer']: e for e in out['field-evidence.json']['entries']}
            return out
        finally:
            shutil.rmtree(tmp)

    @unittest.skipUnless((P4 / '.git').exists(), 'P4 repo 不在本機')
    def test_dates_and_words_come_from_record_not_code(self):
        """日期、條件、理由、狀態標記都換掉：輸出要全跟著變，程式裡沒有寫死。"""
        check, recheck, day = '2026-12-08', '2027-03-30', '2026-12-07'
        old_marks = (self.R, self.CHECK, self.rec['date'], self.rec['date'].replace('-', ''))

        def shift(rec):
            rec.update(date=day, checkDate=check, earliestRecheck=recheck, relayedAtTaipei='測試轉述時間',
                       role='測試角色：佔位，不是結論')
            rec['condition'].update(text='測試條件：某日前沒改方向才生效')
            for r in rec['directions']:
                r['id'] = r['id'].replace('20261209', '20261207')
            d = {r['id'].rsplit('-', 1)[1]: r for r in rec['directions']}
            d['D3b'].update(observedAt=check, validUntil=recheck, reason=f'格式佔位：測試 {day} 方向。', keep='測試保留句')
            d['D6'].update(recheck=recheck, statusTag='OWNER_DIRECTION_20261207_D6_TEST', placeholderWords='測試佔位句。',
                           notDone='測試未做清單')
        out = self.run_with_direction(shift)
        j, fe, fin = out['judgment.json'], out['field-evidence.json'], fin_rows(out['financial-inputs.json'])
        for p in self.d3b:
            self.assertEqual((cell(j, p)['validUntil'], cell(j, p)['reason']), (recheck, f'格式佔位：測試 {day} 方向。'))
            self.assertEqual((fe[p]['observedAt'], fe[p]['validUntil']), (check, recheck))
            self.assertTrue(fe[p]['status'].endswith('_OWNER_DIRECTION_20261207_D3B_NONE_FORMAT_ONLY'), fe[p]['status'])
            for words in ('測試條件', '測試角色', f'本人 {day} 方向 D3b', 'RS33-OD-20261207-D3b'):
                self.assertIn(words, fe[p]['validUntilReason'])
            self.assertEqual(fe[p]['methodChange']['note'], '測試保留句')
            self.assertEqual(fe[p]['ownerDirection']['relayedAtTaipei'], '測試轉述時間')
            blob = json.dumps([cell(j, p), fe[p]], ensure_ascii=False)
            for mark in old_marks:
                self.assertNotIn(mark, blob, (p, mark))
        rewritten = [f for f in fin.values() if f['status'].endswith('_D6_TEST')]
        self.assertEqual(len(rewritten), 158)
        for f in rewritten:
            self.assertIn(f'RECHECK_{recheck}', f['status'])
            for words in (f'最早重驗點 {recheck}', '測試條件', '測試未做清單', f'本人 {day} 方向 D6', 'RS33-OD-20261207-D6'):
                self.assertIn(words, f['validUntilReason'])
            self.assertTrue(f['validUntilReason'].endswith('測試佔位句。'))
            for mark in old_marks:
                self.assertNotIn(mark, f['status'] + f['validUntilReason'], mark)
        text = '\n'.join(out['manifest.json']['notProven'])
        for words in (f'依本人 {day} 方向 D3b', f'依本人 {day} 方向 D5', f'依本人 {day} 方向 D6', '測試條件'):
            self.assertIn(words, text)
        self.assertNotRegex(text, r'2026-12-09 方向|本人 2026-12-11')
        od = out['rs33-merge-log.json']['ownerDirection1209']
        self.assertEqual((od['condition']['text'], od['relayedAtTaipei'], od['role']), ('測試條件：某日前沒改方向才生效', '測試轉述時間', '測試角色：佔位，不是結論'))
        self.assertEqual(od['applied'][2]['recheck'], recheck)

    @unittest.skipUnless((P4 / '.git').exists(), 'P4 repo 不在本機')
    def test_direction_scope_violations_are_rejected(self):
        def d(rec):
            return {r['id'].rsplit('-', 1)[1]: r for r in rec['directions']}

        def resync(rec):
            """改格清單後把筆數與方法分布調成一致，讓負件打到套用時的檢查，而不是紀錄一致性檢查。"""
            sc = d(rec)['D3b']['scope']
            sc.update(count=len(sc['cells']), byMethod=dict(sorted(collections.Counter(c['fromMethod'] for c in sc['cells']).items())))
        cases = [
            (lambda rec: rec['directions'].append(dict(d(rec)['D5'], id='RS33-OD-20261209-D4')), '各一筆'),
            (lambda rec: d(rec)['D5'].update(choice='A'), '都選 B'),
            (lambda rec: rec['notApplied'].pop(), '不套清單'),
            (lambda rec: rec.pop('condition'), '生效條件'),
            (lambda rec: rec['condition'].update(deadlineTaipei='2026-12-11T12:00:00Z'), '生效條件'),
            (lambda rec: rec.update(checkDate='2027-04-01'), '重查點早於查核日'),
            (lambda rec: d(rec)['D3b'].update(validUntil='2027-03-30'), '日期跟紀錄'),
            (lambda rec: d(rec)['D6'].update(recheck='2027-03-30'), '日期跟紀錄'),
            (lambda rec: d(rec)['D3b'].update(reason='本期不估。'), '格式佔位'),
            (lambda rec: d(rec)['D6'].update(statusTag='D6_FORMAT_ONLY'), '方向日期'),
            (lambda rec: d(rec)['D3b']['scope']['cells'][0].update(code='9999'), '代表股'),
            (lambda rec: (d(rec)['D3b']['scope']['cells'][0].update(fromMethod='pb'), resync(rec)), '代表股'),
            (lambda rec: (d(rec)['D3b']['scope']['cells'].pop(), resync(rec)), '不在 D3b 範圍'),
            (lambda rec: (d(rec)['D3b']['scope']['cells'].append(dict(pointer='/directions/19/valuation', code='3491', fromMethod='none')),
                          resync(rec)), '實際套用的格不一致'),
            (lambda rec: d(rec)['D5'].update(count=19), '實際套用的格不一致'),
            (lambda rec: d(rec)['D5'].update(remove='待補研究：'), '不是剛好一處'),
            (lambda rec: d(rec)['D6'].update(count=157), 'D6 改寫 158 欄'),
            (lambda rec: d(rec)['D6'].update(validUntil='2027-03-31'), 'validUntil 必須是 null'),
            (lambda rec: d(rec)['D6'].pop('validUntil'), 'validUntil 必須是 null'),
            (lambda rec: d(rec)['D3b']['scope'].update(count=17), '筆數或方法分布'),
            (lambda rec: d(rec)['D3b']['scope']['byMethod'].update(pe=15), '筆數或方法分布'),
        ]
        for mutate, expect in cases:
            with self.subTest(expect=expect):
                with self.assertRaises(SystemExit) as caught:
                    self.run_with_direction(mutate)
                self.assertIn(expect, str(caught.exception))

    def test_d6_refuses_half_match_and_unknown_shapes(self):
        rec, d6 = self.rec, self.dirs['D6']

        def attempt(fix):
            fin = snap_d123('financial-inputs.json')[0]
            fix(fin['companies'][0]['fields'][0])
            with self.assertRaises(SystemExit) as caught:
                build_rs33.apply_d6(fin, rec, d6)
            return str(caught.exception)
        self.assertIn('只中一半', attempt(lambda f: f.update(validUntilReason='其他理由')))
        self.assertIn('只中一半', attempt(lambda f: f.update(status='EXTRACTED_PENDING_SOMETHING_ELSE')))
        self.assertIn('不是 D6 的形狀', attempt(lambda f: f.update(validUntil='2027-03-31')))
        self.assertIn('沒有對應陳述', attempt(lambda f: f['sources'][0].update(readingStatus='unknown')))
        self.assertIn('狀態卻不是 11/30 後重查', attempt(lambda f: f.update(post1130Recheck=[dict(round='r2')])))


if __name__ == '__main__':
    unittest.main(verbosity=2)
