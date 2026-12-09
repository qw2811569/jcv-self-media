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


# 本人 12/06 Accept 的 JSM-9 head。1B 與 12/06 的回歸核這一版；12/09 離線盤點的差異另由 OfflineFill1209Tests 核。
SNAPSHOT_1206 = 'ba2f4e6e69c4a8e5ccfe5ecb449033adaf69dee6'


def snap_1206(name):
    raw = subprocess.check_output(['git', '-C', str(REPO), 'show', f'{SNAPSHOT_1206}:{REL}{name}'])
    return json.loads(raw), raw


POINTERS_1206 = {'/directions/0/factors/轉'} | {f'/directions/{i}/factors/財' for i in range(20)}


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
    """12/09 離線盤點：只把 52 個空白轉／缺／漲改成 P4 未知寫法，另把 3491 none 的 comparable 改成 P4 固定值。"""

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
        old, new = dict(leaves(snap_1206('judgment.json')[0])), dict(leaves(now('judgment.json')[0]))
        changed = {p for p in set(old) | set(new) if old.get(p, '<absent>') != new.get(p, '<absent>')}
        want = {f'{p}/{k}' for p in self.sent for k in ('level', 'reason')} | {'/directions/19/valuation/comparable'}
        self.assertEqual(changed, want)
        self.assertEqual(len(changed), 105)
        old_e, new_e = snap_1206('field-evidence.json')[0], now('field-evidence.json')[0]
        moved = {a['pointer'] for a, b in zip(old_e['entries'], new_e['entries']) if a != b}
        self.assertEqual(moved, self.sent | {'/directions/19/valuation'})
        for name in ('financial-inputs.json', 'rubric.json', 'rubric-diff.json'):
            self.assertEqual(snap_1206(name)[1], now(name)[1], name)
        self.assertEqual([r['from'] for r in snap_1206('directions-diff.json')[0]],
                         [r['from'] for r in now('directions-diff.json')[0]])

    def test_unknown_cells_use_p4_sentinel_and_keep_dates_empty(self):
        j, _ = now('judgment.json')
        fe = {e['pointer']: e for e in now('field-evidence.json')[0]['entries']}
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
        new = now('judgment.json')[0]['directions'][19]['valuation']
        self.assertEqual(old['method'], 'none')
        self.assertIsNone(old['comparable'])
        self.assertEqual({k: v for k, v in old.items() if k != 'comparable'}, {k: v for k, v in new.items() if k != 'comparable'})
        self.assertIs(new['comparable'], False)
        e = next(x for x in now('field-evidence.json')[0]['entries'] if x['pointer'] == '/directions/19/valuation')
        self.assertEqual((e['comparableFix']['fromValue'], e['comparableFix']['toValue']), (None, False))

    def test_valuation_methods_catalysts_headlines_untouched(self):
        old, new = snap_1206('judgment.json')[0], now('judgment.json')[0]
        for a, b in zip(old['directions'], new['directions']):
            self.assertEqual(a['valuation']['method'], b['valuation']['method'])
            self.assertEqual(a['catalyst'], b['catalyst'])
            self.assertEqual(a['headlineTemplate'], b['headlineTemplate'])
            for k in ('ownerRuling', 'decidedAt', 'adopted'):
                self.assertEqual(a.get(k), b.get(k))
        for k in ('ownerRuling', 'decidedAt', 'adopted'):
            self.assertEqual(old.get(k), new.get(k))

    def run_with_inventory(self, mutate):
        inv = json.loads(build_rs33.OFFLINE_INV.read_bytes())
        mutate(inv)
        tmp = Path(tempfile.mkdtemp())
        try:
            path = tmp / build_rs33.OFFLINE_INV.name
            path.write_bytes(json.dumps(inv, ensure_ascii=False).encode('utf-8'))
            with mock.patch.object(build_rs33, 'OFFLINE_INV', path), mock.patch.object(build_rs33, 'ref', lambda p: dict(path=p.name)):
                build_rs33.build(P4, tmp / 'out')
        finally:
            shutil.rmtree(tmp)

    @unittest.skipUnless((P4 / '.git').exists(), 'P4 repo 不在本機')
    def test_inventory_for_another_base_is_rejected(self):
        with self.assertRaises(SystemExit):
            self.run_with_inventory(lambda inv: inv['base'].update(commit='0' * 40))

    @unittest.skipUnless((P4 / '.git').exists(), 'P4 repo 不在本機')
    def test_valued_cell_listed_as_unknown_is_rejected(self):
        def add(inv):
            inv['sentinelPointers'].append('/directions/3/factors/轉')
        with self.assertRaises(SystemExit):
            self.run_with_inventory(add)

    @unittest.skipUnless((P4 / '.git').exists(), 'P4 repo 不在本機')
    def test_blank_cell_missing_from_inventory_is_rejected(self):
        with self.assertRaises(SystemExit):
            self.run_with_inventory(lambda inv: inv['sentinelPointers'].remove('/directions/0/factors/缺'))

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


if __name__ == '__main__':
    unittest.main(verbosity=2)
