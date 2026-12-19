"""12/19 課堂版判斷包的測試。全部離線；不需要 jcv-courses 或收據，底稿由提案的 from 值還原後核 SHA。"""
import copy
from decimal import Decimal
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_bundle as bb
import eps_model as em
import read_originals as ro

OUT = bb.HERE / 'bytes'
ID = '2026-12-12-a'
CODES = {'3231', '3017', '6213'}
EPS = {'3231': ('17.94062071108976', '18.602106575438977', '16.15'), '3017': ('135.71640842342066', '137.2236278158229', '90.78'),
       '6213': ('27.566918902287536', '30.35001448746883', '13.98')}  # 10/9、換 Q3 後、作廢的過去四季版
HEADLINES = {'3231': 'AI占前三季營收80%，獲利尚未拆分；基準估值空間{upsidePct}。',
             '3017': '2026Q2營益率升到27.44%；11月法說簡報未列液冷量產與占比。',
             '6213': '2026Q2營業利益增到18.48億元；11月法說簡報未提調價，高階材料占比未拆分。'}
BEFORE_HEADLINES = '13770de867414d12c4c670c47c04f0b4cc419a7f55253c300ae3baf9d5ba7b3f'  # da1a7a4：只差三個標題的上一版
CLAIMS = {'轉': '整櫃|ASIC|水冷|液冷|量產|放量|出貨|高階材料', '缺': '供不應求|缺貨|吃緊|滿載|訂單|交期|需求', '漲': '調價|漲價|報價|加價|售價|議價'}
ALLOWED = re.compile(r'directions\[code=(3231|3017|6213)\]\.(headlineTemplate|factors\.[轉缺漲財]\.(level|gapStatus|reason|sources|observedAt|validUntil)'
                     r'|valuation\.(quality|sources|validUntil|eps\.(value|note|periodEnd)|multiple\.sourceTier))')


def read(name):
    return json.loads((OUT / name).read_text('utf-8'))


def unsupported(headline, factors):
    """標題逐句看：「未知」因子的事只能寫成「未列…」「未提…」「…未拆分」。先拿掉這三種寫法，剩下還講到就是違規。回傳（因子, 句子）。"""
    unknown = [key for key in CLAIMS if factors[key]['level'] == 0 and factors[key].get('gapStatus') == 'pending']
    parts = [(part, re.sub('(未列|未提(?![高升前])).*|.*未拆分$', '', part)) for part in re.split('[，；。]', headline)]
    return [(key, part) for part, rest in parts for key in unknown if re.search(CLAIMS[key], rest)]


def rebuild_base():
    """把每個提案的 from 寫回去，就應該逐 byte 還原 10/9-c。"""
    base = read(f'judgment/{ID}.json')
    base['bundleId'] = '2026-10-09-c'
    base['basedOn'] = {'kind': 'judgment-v2', 'path': bb.RESEARCH + 'judgment/2026-10-09-b.json',
                       'sha256': '149df2172374c78361d32e574218a2eb4851a3d5a8e9dbd2c930c2d72bfe36c7'}
    for change in read(f'proposals/{ID}.open.json')['changes']:
        code, path = re.fullmatch(r'directions\[code=(\d+)\]\.(.+)', change['field']).groups()
        node = next(r for r in base['directions'] if r['representative']['code'] == code)
        *parents, leaf = path.split('.')
        for key in parents:
            node = node[key]
        if change['from'] is None:
            node.pop(leaf)
        else:
            node[leaf] = change['from']
    # 新增又刪除的鍵不影響順序；10/9-c 的 財 沒有 gapStatus，其餘鍵序固定。
    for row in base['directions']:
        for factor in row['factors'].values():
            ordered = {k: factor[k] for k in ('level', 'gapStatus', 'reason', 'sources', 'observedAt', 'validUntil') if k in factor}
            factor.clear()
            factor.update(ordered)
    return bb.dump(base)


class Bundle(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.base = rebuild_base()
        cls.new_raw = (OUT / f'judgment/{ID}.json').read_bytes()
        cls.new = json.loads(cls.new_raw)
        cls.rows = {r['representative']['code']: r for r in cls.new['directions']}

    def test_base_restores_byte_for_byte(self):
        self.assertEqual(bb.sha(self.base), bb.BASE_SHA)

    def test_two_independent_rebuilds_match_committed_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp) / 'base.json'
            base.write_bytes(self.base)
            for seed in ('1', '2'):
                out = Path(tmp) / seed
                subprocess.run([sys.executable, str(bb.HERE / 'build_bundle.py'), 'build', '--base', str(base), '--output', str(out)],
                               check=True, capture_output=True, env={'PYTHONHASHSEED': seed, 'PYTHONDONTWRITEBYTECODE': '1'})
                names = sorted(str(p.relative_to(out)) for p in out.rglob('*') if p.is_file())
                self.assertEqual(names, sorted(str(p.relative_to(OUT)) for p in OUT.rglob('*') if p.is_file()))
                for name in names:
                    self.assertEqual((out / name).read_bytes(), (OUT / name).read_bytes(), name)

    def test_wrong_base_is_refused(self):
        with self.assertRaisesRegex(ValueError, 'base is not'):
            bb.build_all(self.base + b' ')

    def test_other_17_directions_keep_their_bytes(self):
        def chunks(raw):
            return {re.search(r'"code": "(\w+)"', part)[1]: part for part in raw.decode().split('\n    {\n')[1:]}
        old, new = chunks(self.base), chunks(self.new_raw)
        self.assertEqual(len(old), 20)
        self.assertEqual({code for code in old if old[code] != new[code]}, CODES)

    def test_headlines_claim_nothing_that_is_unknown(self):
        old = {r['representative']['code']: r for r in json.loads(self.base)['directions']}
        for code in CODES:
            self.assertEqual(self.rows[code]['headlineTemplate'], HEADLINES[code])
            self.assertEqual(unsupported(HEADLINES[code], self.rows[code]['factors']), [])
        # 有「未」字不等於否定：這些都是肯定句，要擋。
        for code, key, text in (('6213', '漲', '未來調價可期'), ('6213', '漲', '調價尚未反映'), ('6213', '漲', '調價未提高毛利'), ('6213', '漲', '沒有停止漲價'),
                                ('6213', '缺', '訂單未減'), ('3017', '轉', '液冷未來放量'), ('3017', '轉', '水冷未受影響')):
            self.assertIn(key, [k for k, _ in unsupported(text + '。', self.rows[code]['factors'])], text)
        # 也要抓得到 10/9 的聯茂、奇鋐舊標題。緯創「轉」是 0.5、不是未知，舊標題不歸這條管，靠上面的逐字鎖定。
        self.assertEqual([k for k, _ in unsupported(old['6213']['headlineTemplate'], self.rows['6213']['factors'])], ['缺', '漲'])
        self.assertEqual([k for k, _ in unsupported(old['3017']['headlineTemplate'], self.rows['3017']['factors'])], ['轉'])

    def test_headline_numbers_come_from_the_evidence(self):
        facts = {r['id']: r for r in bb.load('evidence/financial-facts.json')['originals']}
        decks = {d['code']: d for d in bb.load('evidence/deck-readings.json')['decks']}
        quarters = (('2026Q1', '2026-01-01', '2026-03-31'), ('2026Q2', '2026-04-01', '2026-06-30'))
        pick = lambda code, metric: [bb.fact(facts, f'{code}-{q}', metric, start, end) for q, start, end in quarters]
        profit, revenue = pick('3017', 'operatingProfit'), pick('3017', 'revenue')
        self.assertGreater(profit[1] / revenue[1], profit[0] / revenue[0])
        self.assertIn(f'營益率升到{bb.percent(profit[1], revenue[1])}%', HEADLINES['3017'])
        profit = pick('6213', 'operatingProfit')
        self.assertGreater(profit[1], profit[0])
        self.assertIn(f'營業利益增到{bb.hundred_million(profit[1])}億元', HEADLINES['6213'])
        self.assertTrue(any(q['page'] == 5 and '80% 標在「1-3Q26 AI Revenue Contribution」' in q.get('visual', '') for q in decks['3231']['quotes']))
        for deck in decks.values():  # 「未列／未提／未拆分」是整份看完才能寫的話
            self.assertEqual(deck['pagesViewedAsImages'], f"1-{deck['pages']}")

    def test_only_headlines_differ_from_the_previous_version(self):
        bundle = json.loads(self.new_raw)
        old = {r['representative']['code']: r for r in json.loads(self.base)['directions']}
        for row in bundle['directions']:
            row['headlineTemplate'] = old[row['representative']['code']]['headlineTemplate']
        self.assertEqual(bb.sha(bb.dump(bundle)), BEFORE_HEADLINES)

    def test_only_the_five_items_and_headlines_changed(self):
        fields = [c['field'] for c in read(f'proposals/{ID}.open.json')['changes']]
        for field in fields:
            self.assertRegex(field, ALLOWED)
            self.assertIsNotNone(ALLOWED.fullmatch(field), field)
        old = {r['representative']['code']: r for r in json.loads(self.base)['directions']}
        for code in CODES:
            for key in ('id', 'direction', 'representative', 'members', 'status', 'catalyst', 'legacy'):
                self.assertEqual(old[code][key], self.rows[code][key])
            self.assertEqual(old[code]['valuation']['legacyBasis'], self.rows[code]['valuation']['legacyBasis'])
            self.assertEqual(Decimal(old[code]['valuation']['multiple']['value']), Decimal(self.rows[code]['valuation']['multiple']['value']))

    def test_dates(self):
        for code in CODES:
            row = self.rows[code]
            for factor in row['factors'].values():
                self.assertEqual((factor['observedAt'], factor['validUntil']), ('2026-12-10', '2027-03-31'))
            self.assertEqual(row['valuation']['validUntil'], '2027-03-31')
            self.assertEqual(row['valuation']['eps']['periodEnd'], '2026-09-30')
            self.assertGreaterEqual(row['catalyst']['validUntil'], '2026-12-31')

    def test_levels_never_rise(self):
        old = {r['representative']['code']: r for r in json.loads(self.base)['directions']}
        levels = {code: {k: f['level'] for k, f in self.rows[code]['factors'].items()} for code in CODES}
        self.assertEqual(levels, {'3231': {'漲': 0, '缺': 0, '財': 1, '轉': 0.5}, '3017': {'漲': 0, '缺': 0, '財': 1, '轉': 0}, '6213': {'漲': 0, '缺': 0, '財': 1, '轉': 0.5}})
        for code in CODES:
            for key, factor in old[code]['factors'].items():
                self.assertLessEqual(levels[code][key], factor['level'])

    def test_eps_reproduces_october_then_swaps_only_q3(self):
        old = {r['representative']['code']: r for r in json.loads(self.base)['directions']}
        models = em.build()
        self.assertEqual(models, bb.load('evidence/eps-model.json'))
        for code, (october, swapped, trailing) in EPS.items():
            model, eps = models['companies'][code], self.rows[code]['valuation']['eps']
            self.assertEqual((old[code]['valuation']['eps']['value'], model['reproducedEps']), (october, october))
            self.assertEqual((eps['value'], model['eps'], model['supersededTrailingEps']), (swapped, swapped, trailing))
            self.assertEqual(eps['window'], old[code]['valuation']['eps']['window'])
            # 換 Q3 的差額，必須剛好等於 Q3 實績減 Q3 預估；後三季一分都沒動。
            moved = model['q3Actual']['epsOnModelShares'] - model['frozenQuarters'][0]['eps']
            self.assertAlmostEqual(float(swapped) - float(october), moved, places=10)
        self.assertEqual({self.rows[c]['valuation']['quality'] for c in CODES}, {'research'})

    def test_eps_refuses_a_model_that_does_not_reproduce(self):
        facts = {r['id']: r for r in bb.load('evidence/financial-facts.json')['originals']}
        real = em.load_model
        for code, path in (('3231', ('assumptions', 'base', 'q4_over_q3')), ('3017', ('assumptions', 'base', 'tax_rate')), ('6213', ('base_assumptions', 'tax'))):
            def altered(wanted):
                model = real(wanted)
                node = model
                for key in path[:-1]:
                    node = node[key]
                node[path[-1]] *= 1.0001
                return model
            em.load_model = altered
            try:
                with self.assertRaisesRegex(ValueError, 'does not reproduce'):
                    em.forward_eps(code, facts)
            finally:
                em.load_model = real

    def test_financial_factor_follows_the_facts(self):
        facts = {r['id']: copy.deepcopy(r) for r in bb.load('evidence/financial-facts.json')['originals']}
        self.assertEqual(bb.financial_factor('6213', facts)['level'], 1)
        facts['6213-2026Q2']['facts']['operatingProfit/2026-04-01..2026-06-30'] = '424199000'
        flat = bb.financial_factor('6213', facts)
        self.assertEqual((flat['level'], flat['gapStatus']), (0, 'opposing'))

    def test_sources_are_mops_and_the_frozen_model_stays_cited(self):
        old = {r['representative']['code']: r for r in json.loads(self.base)['directions']}
        for code in CODES:
            row = self.rows[code]
            *kept, added = row['valuation']['sources']
            self.assertEqual(kept, old[code]['valuation']['sources'])
            for source in [s for f in row['factors'].values() for s in f['sources']] + [added]:
                self.assertTrue(source['url'].startswith('https://mopsov.twse.com.tw/'), source)

    def test_draft_is_not_an_approval(self):
        draft = read(f'approvals/{ID}.PENDING.json')
        proposals = read(f'proposals/{ID}.open.json')
        self.assertEqual((draft['status'], draft['reviews']), ('open', []))
        self.assertEqual({c['status'] for c in proposals['changes']}, {'open'})
        self.assertEqual(draft['bundleSha256'], bb.sha(self.new_raw))
        self.assertEqual(draft['scope'], [c['field'] for c in proposals['changes']])
        self.assertEqual(len(set(draft['proposalIds'])), len(draft['proposalIds']))

    def test_adopt_needs_both_pass_reviews_and_keeps_the_bundle(self):
        good = ('docs/a.md', '- 結論：PASS\n'.encode())
        for bad in ('- 結論：FAIL\n', '還沒審\n', '- 結論：PASS\n- 結論：FAIL\n'):
            with self.assertRaisesRegex(ValueError, 'review not PASS'):
                bb.adopt(OUT, good, ('docs/b.md', bad.encode()), '2026-12-12', 'IMAP-R032')
        files = bb.adopt(OUT, good, ('docs/b.md', good[1]), '2026-12-12', 'IMAP-R032')
        self.assertEqual(files[f'judgment/{ID}.json'], self.new_raw)
        approval = json.loads(files[f'approvals/{ID}.json'])
        self.assertEqual(approval['status'], 'adopted')
        self.assertEqual(approval['proposals'][0]['sha256'], bb.sha(files[f'proposals/{ID}.json']))

    def test_adopt_refuses_bad_days_and_outside_paths(self):
        good = ('docs/a.md', '- 結論：PASS\n'.encode())
        for day in ('2026-12-99', '2026-12-09', '2027-01-01'):
            with self.assertRaises(ValueError):
                bb.adopt(OUT, good, good, day, 'IMAP-R032')
        for path in ('/docs/b.md', '../b.md', 'docs/../../b.md'):
            with self.assertRaisesRegex(ValueError, 'inside the repo'):
                bb.adopt(OUT, good, (path, good[1]), '2026-12-12', 'IMAP-R032')

    def test_every_deck_reason_names_its_page(self):
        for code in CODES:
            for key in ('轉', '缺', '漲'):
                self.assertRegex(self.rows[code]['factors'][key]['reason'], r'p\.\d+|全\d+頁')

    def test_documents_quote_the_simulated_numbers(self):
        result = json.loads((bb.HERE / 'evidence/simulation-20261209.json').read_text('utf-8'))
        self.assertEqual(result['bundleSha256'], bb.sha(self.new_raw))
        self.assertTrue(result['beforeMatchesProduction'] and result['other17Unchanged'])
        for outcome in result['fullAssemble'].values():
            self.assertRegex(outcome, r'^PASS .*sameAsCalculate=true .*reasonsOnPage=true$')
        sheet = (bb.HERE / f'OWNER-SIGN-{ID}.md').read_text('utf-8')
        lines = sheet.splitlines()
        sign = lambda value: value.replace('-', '−') + '%'
        two = lambda value: str(Decimal(value).quantize(Decimal('0.01')))
        seats = {'priority': '優先', 'watch': '觀察', 'none': '暫不列入'}
        names = {'3231': '緯創', '3017': '奇鋐', '6213': '聯茂'}
        for code in CODES:
            row, versions = result['directions'][code], result['epsVersions'][code]
            line = next(l for l in lines if l.startswith('| ') and code in l)
            for cell in (f"{row['before']['total']} 分，{seats[row['before']['seat']]}", f"{row['after']['total']} 分，{seats[row['after']['seat']]}",
                         sign(row['before']['upsidePct']), sign(row['after']['upsidePct']), f'{two(EPS[code][0])} → {two(EPS[code][1])}'):
                self.assertIn(cell, line)
            line = next(l for l in lines if l.startswith(f'| {names[code]} | EPS '))
            for version, eps in (('supersededTrailing', EPS[code][2]), ('adopted', EPS[code][1]), ('rebasedOnQ3', versions['rebasedOnQ3']['eps'])):
                got = versions[version]
                self.assertIn(f"EPS {two(eps)}，{sign(got['upsidePct'])}，{got['total']} 分，{seats[got['seat']]}", line)
        self.assertIn(bb.sha(self.new_raw), sheet)
        old = {r['representative']['code']: r for r in json.loads(self.base)['directions']}
        for code in CODES:
            page = result['headlinesOnPage'][code]
            self.assertEqual(page, {'text': HEADLINES[code].replace('{upsidePct}', result['directions'][code]['after']['upsidePct'] + '%'), 'shown': True, 'oldShown': False})
            line = next(l for l in lines if l.startswith(f'| {names[code]} | 「'))
            for text in (old[code]['headlineTemplate'], HEADLINES[code]):
                self.assertIn(f'「{text}」', line)
        self.assertIn(f"{len(read(f'proposals/{ID}.open.json')['changes'])} 個欄位", (bb.HERE / 'README.md').read_text('utf-8'))

    def test_quotes_stay_short(self):
        for deck in bb.load('evidence/deck-readings.json')['decks']:
            for quote in deck['quotes']:
                self.assertLessEqual(len(quote['text']), 40)


class Originals(unittest.TestCase):
    def test_extract_rejects_wrong_company_and_ambiguity(self):
        page = ('<title> 6213 2026Q1 Financial report</title>2026Q1 Consolidated Financial Report'
                '<xbrli:context id="A"><xbrli:identifier scheme="x">6213</xbrli:identifier><xbrli:startDate>2026-01-01</xbrli:startDate><xbrli:endDate>2026-03-31</xbrli:endDate></xbrli:context>'
                '<ix:nonFraction name="ifrs-full:BasicEarningsLossPerShare" contextRef="A" format="ixt:numdotdecimal" scale="0" unitRef="EarningsPerShare"{}>{}</ix:nonFraction>')
        self.assertEqual(ro.extract(page.format('', '0.87'), '6213', 2026, 1), {'basicEps/2026-01-01..2026-03-31': '0.87'})
        self.assertEqual(ro.extract(page.format(' sign="-"', '0.87'), '6213', 2026, 1), {'basicEps/2026-01-01..2026-03-31': '-0.87'})
        with self.assertRaisesRegex(ValueError, 'wrong report'):
            ro.extract(page.format('', '0.87'), '3017', 2026, 1)
        fact = page[page.index('<ix:'):]
        with self.assertRaisesRegex(ValueError, 'ambiguous'):
            ro.extract(page.format('', '0.87') + fact.format('', '0.88'), '6213', 2026, 1)

    def test_extract_applies_scale_and_skips_segment_facts(self):
        context = ('<xbrli:context id="{}"><xbrli:identifier scheme="x">6213</xbrli:identifier>{}<xbrli:startDate>2026-01-01</xbrli:startDate>'
                   '<xbrli:endDate>2026-03-31</xbrli:endDate></xbrli:context>')
        fact = '<ix:nonFraction name="ifrs-full:ProfitLossFromOperatingActivities" contextRef="{}" format="ixt:numdotdecimal" scale="3" unitRef="TWD">{}</ix:nonFraction>'
        page = ('<title> 6213 2026Q1 Financial report</title>2026Q1 Consolidated Financial Report' + context.format('A', '')
                + context.format('B', '<xbrli:segment>x</xbrli:segment>') + fact.format('A', '424,199') + fact.format('B', '999'))
        self.assertEqual(ro.extract(page, '6213', 2026, 1), {'operatingProfit/2026-01-01..2026-03-31': '424199000'})

    def test_quote_must_be_on_its_page(self):
        deck = dict(code='1', pages=2, quotes=[dict(page=2, text='毛 利 率 30%')])
        ro.check_decks([deck], {'1': '--- 第 1 頁 ---\n甲\n--- 第 2 頁 ---\n毛利率 30%\n'})
        with self.assertRaisesRegex(ValueError, 'quote not on page'):
            ro.check_decks([deck], {'1': '--- 第 1 頁 ---\n毛利率 30%\n--- 第 2 頁 ---\n乙\n'})


class Online(unittest.TestCase):
    def test_request_record_stays_inside_the_budget(self):
        record = bb.load('evidence/mops-online-readings.json')
        ids = [r['id'] for r in record['readings']]
        self.assertEqual((record['host'], record['limit'], record['used']), ('mopsov.twse.com.tw', 10, len(set(ids))))
        self.assertLessEqual(record['used'], record['limit'])
        for prefix, limit in (('B-3017', 2), ('C-3017', 4), ('E-3017', 2), ('E-6213', 2)):
            self.assertLessEqual(sum(i.startswith(prefix) for i in ids), limit)

    def test_no_network_code_in_this_folder(self):
        for path in [*bb.HERE.glob('*.py'), *bb.HERE.glob('*.mjs')]:
            if path.name != Path(__file__).name:
                self.assertNotRegex(path.read_text('utf-8'), r'\b(curl|urllib|requests|http\.client|fetch\()')


if __name__ == '__main__':
    unittest.main()
