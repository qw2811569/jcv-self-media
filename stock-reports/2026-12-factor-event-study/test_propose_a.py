"""Regression tests for local scan replay and listing eligibility."""
import copy
import json
from pathlib import Path
import runpy
import unittest

API = runpy.run_path(str(Path(__file__).with_name('propose-a.py')))


def candidate(day='2026-06-02', symbol='1773'):
    return {'id': f'A-{symbol}-{day}', 'news_date': day, 'symbol': symbol,
            'criteria_met': {'財': ['F1', 'F2']},
            'eligibility': {'listing_date': '20260601', 'instrument': 'ordinary_share'}}


class ProposalTests(unittest.TestCase):
    def test_invalid_date_format_fails_before_sorting(self):
        for value in ('20260601', '2026-6-01', '2026-06-31', '2026-W23-1'):
            with self.subTest(value=value), self.assertRaises(ValueError):
                API['propose']([candidate(), candidate(value)], [], [])

    def test_rejects_late_listing_wrong_instrument_and_invalid_listing_date(self):
        for field, value in [('listing_date', '20260603'), ('listing_date', '20260230'),
                             ('listing_date', '2026-06-01'), ('instrument', 'ETF')]:
            row = candidate()
            row['eligibility'][field] = value
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                API['propose']([row], [], [])

    def test_same_day_listing_is_allowed_and_order_is_stable(self):
        rows = [candidate('2026-06-02', '3555'), candidate('2026-06-03'),
                candidate('2026-06-01'), candidate('2026-06-02', '2451')]
        result = API['propose'](rows, [], [])
        self.assertEqual([('1773', 1), ('2451', 2), ('3555', 3), ('1773', None)],
                         [(r['symbol'], r['eligible_rank']) for r in result])

    def test_scan_pool_replay_and_source_date_guard(self):
        log = API['load']('scan-log.jsonl')
        schedule = json.loads((Path(__file__).parent / 'candidates/raw/calendar-2026.json').read_text())
        holidays = {r[0] for r in schedule['data']}
        pool = API['build_pool'](log, {}, 'A', holidays)
        self.assertEqual(API['load']('a-pool.jsonl'), pool)
        self.assertEqual(API['load']('b-pool.jsonl'), API['build_pool'](log, {}, 'B', holidays))
        entry = next(r for r in log if r['kind'] == 'event' and r['symbol'] == '1773')
        refs = {r['announcement_id']: r for r in log if r['announcement_id'] in entry['evidence_ids']}
        cases = [entry, *refs.values()]
        for bad_date in ('2026-12-01', None):
            mutated = copy.deepcopy(cases)
            prior = next(row for row in mutated[1:] if row['date'] < entry['date'])
            prior.update(date=bad_date, published_at=None)
            with self.assertRaisesRegex(ValueError, 'later event source'):
                API['build_pool'](mutated, {})

    def test_old_baseline_rule_is_gone(self):
        # 2f52e251 的 provisional_baseline 把盤中與 13:30 都推回前一交易日；12/04 裁示後不再輸出。
        self.assertNotIn('provisional_baseline', API)
        for name in ('a-pool.jsonl', 'a-proposed.jsonl', 'b-pool.jsonl'):
            for row in API['load'](name):
                self.assertFalse({'provisional_start_date', 'baseline_note'} & set(row), row['id'])

    def test_time_checked_and_source_bound(self):
        proposal = {r['symbol']: r for r in API['load']('a-proposed.jsonl')}
        self.assertIsNone(proposal['2344']['info_available_at'])
        self.assertIsNone(proposal['2344']['baseline_calendar_trial'])
        self.assertFalse(proposal['2344']['selected'])
        b_pool = {r['id']: r for r in API['load']('b-pool.jsonl')}
        acq = b_pool['B-2344-20260916']
        # 擬收購沒有 T1–T3：必要事實不齊，時間與基準日留空。
        self.assertIsNone(acq['info_available_at'])
        self.assertIsNone(acq['baseline_calendar_trial'])
        self.assertEqual(['必要事實未列：T1', '必要事實未列：T2', '必要事實未列：T3'], acq['missing_facts'])
        self.assertNotIn('selected', acq)
        later = b_pool['B-2344-20261103']
        self.assertEqual('2026-11-03T15:13+08:00', later['info_available_at'])
        self.assertTrue(all(s['url'].startswith('https://') for f in later['info_basis'] for s in f['sources']))

    def test_half_year_disclosure_and_recovered_quarter_are_ranked(self):
        cases = {row['id']: row for row in API['load']('a-pool.jsonl')}
        proposal = {row['id']: row for row in API['load']('a-proposed.jsonl')}
        for key, previous, half, quarter, dates in (
            ('A-2459-20260715', 186277, 406714, 220437, {'2026-05-08', '2026-07-15'}),
            ('A-3264-20260723', 1096525, 2473880, 1377355, {'2026-04-30', '2026-07-23'}),
        ):
            with self.subTest(key=key):
                event = cases[key]
                self.assertEqual(['F1', 'F2'], event['criteria_met']['財'])
                self.assertEqual(
                    (previous, half, quarter),
                    tuple(event['financial'][field] for field in (
                        'q1_op_income', 'h1_op_income', 'q2_op_income')))
                self.assertEqual(dates, {source['document_date'] for source in event['sources']})
                self.assertFalse(proposal[key]['selected'])
                self.assertIsNotNone(proposal[key]['eligible_rank'])


def doc(key, day, stamp, symbol='9999'):
    """Synthetic notice that reuses one archived original so SHA checks still run."""
    raw = 'raw/r4-sii-4904-20260710-110128-1.html'
    sha = next(r['sha256'] for r in API['load']('scan-log.jsonl') if r.get('path') == raw)
    return {'announcement_id': key, 'kind': 'notice', 'date': day, 'company': 'X', 'symbol': symbol,
            'url': 'https://mopsov.twse.com.tw/mops/web/ajax_t05st01', 'retrieved_at': '2026-11-30T12:00:00+08:00',
            'path': raw, 'sha256': sha, 'verdict': '待查', 'reason': 'synthetic', 'source_type': '公告',
            'published_at': stamp, 'publication_basis': 'synthetic' if stamp else None}


def event(key, day, facts, evidence, group='A', symbol='9999'):
    row = {'announcement_id': key, 'kind': 'event', 'date': day, 'company': 'X', 'symbol': symbol,
           'url': 'https://mopsov.twse.com.tw/mops/web/ajax_t05st01', 'retrieved_at': '2026-11-30T12:00:00+08:00',
           'path': 'raw/r4-sii-4904-20260710-110128-1.html', 'sha256': doc('x', day, None)['sha256'],
           'verdict': '合格', 'reason': 'synthetic', 'market': 'TWSE', 'source_type': '公告',
           'criteria_met': {'財': ['F1', 'F2']}, 'evidence_ids': evidence, 'required_facts': facts,
           'eligibility': {'listing_date': '20000101', 'instrument': 'ordinary_share'},
           'timing_limit': '缺可核分鐘'}
    if group == 'B':
        row['group'] = 'B'
    return row


HOLIDAYS = set()


class RequiredFactTimingTests(unittest.TestCase):
    def build(self, rows, group='A'):
        return API['build_pool'](rows, {}, group, HOLIDAYS)

    def test_one_fact_many_sources_takes_earliest(self):
        rows = [doc('a', '2026-07-28', '2026-07-28T17:06+08:00'), doc('b', '2026-07-28', '2026-07-28T16:00+08:00'),
                event('A-9999-20260728', '2026-07-28', [{'fact': 'Q2', 'covers': ['本季實績', '前季同口徑基期'], 'alternatives': [['a'], ['b']]}], ['a', 'b'])]
        item = self.build(rows)[0]
        self.assertEqual('2026-07-28T16:00+08:00', item['info_available_at'])
        self.assertEqual('2026-07-28', item['baseline_calendar_trial'])

    def test_last_required_fact_sets_the_minute(self):
        rows = [doc('q2', '2026-07-28', '2026-07-28T13:00+08:00'), doc('q1', '2026-07-28', '2026-07-28T17:06+08:00'),
                event('A-9999-20260728', '2026-07-28', [{'fact': 'Q2', 'covers': ['本季實績'], 'alternatives': [['q2']]},
                                                        {'fact': 'Q1', 'covers': ['前季同口徑基期'], 'alternatives': [['q1']]}], ['q2', 'q1'])]
        item = self.build(rows)[0]
        self.assertEqual('2026-07-28T17:06+08:00', item['info_available_at'])
        self.assertEqual('2026-07-28', item['baseline_calendar_trial'])
        self.assertEqual(['Q2', 'Q1'], [f['fact'] for f in item['info_basis']])

    def test_conjoined_sources_wait_for_every_document(self):
        rows = [doc('h1', '2026-07-28', '2026-07-28T20:16+08:00'), doc('m9', '2026-07-28', '2026-07-28T09:00+08:00'),
                event('A-9999-20260728', '2026-07-28', [{'fact': 'Q3', 'covers': ['本季實績', '前季同口徑基期'], 'alternatives': [['m9', 'h1']]}], ['h1', 'm9'])]
        self.assertEqual('2026-07-28T20:16+08:00', self.build(rows)[0]['info_available_at'])

    def test_missing_or_update_only_minute_leaves_time_blank(self):
        rows = [doc('q2', '2026-07-28', '2026-07-28T13:00+08:00'), doc('upd', '2026-07-28', None),
                event('A-9999-20260728', '2026-07-28', [{'fact': 'Q2', 'covers': ['本季實績'], 'alternatives': [['q2']]},
                                                        {'fact': 'Q1', 'covers': ['前季同口徑基期'], 'alternatives': [['upd']]}], ['q2', 'upd'])]
        item = self.build(rows)[0]
        self.assertIsNone(item['info_available_at'])
        self.assertIsNone(item['baseline_calendar_trial'])
        self.assertEqual('缺可核分鐘', item['screening_blocker'])
        ranked = API['propose']([item], [], HOLIDAYS)[0]
        self.assertFalse(ranked['selected'])
        self.assertIsNone(ranked['eligible_rank'])

    def test_later_original_cannot_backfill_or_leave_evidence(self):
        late = [doc('late', '2026-07-29', '2026-07-29T09:00+08:00'),
                event('A-9999-20260728', '2026-07-28', [{'fact': 'Q2', 'covers': ['本季實績', '前季同口徑基期'], 'alternatives': [['late']]}], ['late'])]
        with self.assertRaisesRegex(ValueError, 'later event source'):
            self.build(late)
        outside = [doc('a', '2026-07-28', '2026-07-28T17:00+08:00'),
                   event('A-9999-20260728', '2026-07-28', [{'fact': 'Q2', 'covers': ['本季實績', '前季同口徑基期'], 'alternatives': [['zzz']]}], ['a'])]
        with self.assertRaisesRegex(ValueError, 'outside evidence'):
            self.build(outside)
        legacy = [doc('a', '2026-07-28', '2026-07-28T17:00+08:00'),
                  event('A-9999-20260728', '2026-07-28', [{'fact': 'Q2', 'covers': ['本季實績', '前季同口徑基期'], 'alternatives': [['a']]}], ['a'])]
        legacy[1]['time_evidence_ids'] = ['a']
        with self.assertRaisesRegex(ValueError, 'legacy timing'):
            self.build(legacy)

    def test_cross_day_boundary_groups_by_completion_day(self):
        early = doc('q1', '2026-09-11', '2026-09-11T15:00+08:00')
        late = doc('q2', '2026-09-12', '2026-09-12T10:00+08:00')
        facts = [{'fact': 'Q1', 'covers': ['前季同口徑基期'], 'alternatives': [['q1']]},
                 {'fact': 'Q2', 'covers': ['本季實績'], 'alternatives': [['q2']]}]
        wrong = [early, late, event('A-9999-20260911', '2026-09-11', facts, ['q1', 'q2'])]
        with self.assertRaises(ValueError):
            self.build(wrong)
        right = [early, late, event('B-9999-20260912', '2026-09-12', facts, ['q1', 'q2'], group='B')]
        item = self.build(right, 'B')[0]
        self.assertEqual('2026-09-12T10:00+08:00', item['info_available_at'])
        self.assertEqual('2026-09-11', item['baseline_calendar_trial'])
        self.assertEqual('休市期間公開：取休市前最後有效收盤', item['baseline_rule'])
        self.assertIsNone(item['baseline_close'])
        self.assertEqual('2026-12-12', item['nominal_end_date'])
        self.assertEqual('2026-12-11', item['end_calendar_trial'])
        self.assertFalse(item['in_complete_stats'])
        self.assertEqual([], self.build(right, 'A'))

    def test_whole_fact_unlisted_leaves_time_blank(self):
        rows = [doc('q2', '2026-07-28', '2026-07-28T13:00+08:00'),
                event('A-9999-20260728', '2026-07-28',
                      [{'fact': 'Q2', 'covers': ['本季實績'], 'alternatives': [['q2']]}], ['q2'])]
        item = self.build(rows)[0]
        self.assertIsNone(item['info_available_at'])
        self.assertIsNone(item['baseline_calendar_trial'])
        self.assertEqual(['必要事實未列：前季同口徑基期'], item['missing_facts'])
        ranked = API['propose']([item], [], HOLIDAYS)[0]
        self.assertFalse(ranked['selected'])
        self.assertIsNone(ranked['eligible_rank'])
        for covers in (None, ['T1'], ['基期']):
            bad = copy.deepcopy(rows)
            bad[1]['required_facts'][0]['covers'] = covers
            with self.subTest(covers=covers), self.assertRaisesRegex(ValueError, 'covers'):
                self.build(bad)

    def test_pending_event_must_list_missing_evidence(self):
        facts = [{'fact': 'Q2', 'covers': ['本季實績', '前季同口徑基期'], 'alternatives': [['q2']]}]
        rows = [doc('q2', '2026-07-28', '2026-07-28T13:00+08:00'),
                event('A-9999-20260728', '2026-07-28', facts, ['q2'])]
        rows[1].update(verdict='待查', criteria_met={'財': []})
        with self.assertRaisesRegex(ValueError, 'must list missing evidence'):
            self.build(rows)
        rows[1]['missing_evidence'] = ['前季同口徑基期：未核同口徑']
        item = self.build(rows)[0]
        self.assertIsNone(item['info_available_at'])
        self.assertEqual(['前季同口徑基期：未核同口徑'], item['missing_facts'])
        rows[1].update(verdict='合格', criteria_met={'財': ['F1', 'F2']})
        with self.assertRaisesRegex(ValueError, 'only pending'):
            self.build(rows)


def real_inputs():
    log = API['load']('scan-log.jsonl')
    schedule = json.loads((Path(__file__).parent / 'candidates/raw/calendar-2026.json').read_text())
    return log, {r[0] for r in schedule['data']}


class MissingEvidenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.log, cls.holidays = real_inputs()
        cls.legacy = API['load']('exclusions-929.jsonl')

    def rerun(self, log):
        pool = API['build_pool'](log, {}, 'A', self.holidays)
        return {r['id']: r for r in pool}, {r['id']: r for r in API['propose'](pool, self.legacy, self.holidays)}

    def test_removing_base_keeps_f1_f2_but_blocks_selection(self):
        key = 'A-2637-20260703'
        base = ['sii-2637-20260511-165101-1', 'sii-2637-20260407-163355-1']
        drop_fact, drop_docs, no_minute = (copy.deepcopy(self.log) for _ in range(3))
        for log in (drop_fact, drop_docs):
            row = next(r for r in log if r['announcement_id'] == key)
            row['required_facts'] = [f for f in row['required_facts'] if '前季同口徑基期' not in f['covers']]
            if log is drop_docs:
                row['evidence_ids'] = [k for k in row['evidence_ids'] if k not in base]
        for row in no_minute:
            if row['announcement_id'] in base:
                row['published_at'] = None
        for name, log in (('整項未列', drop_fact), ('連原件一起移除', drop_docs), ('基期無分鐘', no_minute)):
            with self.subTest(case=name):
                pool, proposal = self.rerun(log)
                self.assertEqual(['F1', 'F2'], pool[key]['criteria_met']['財'])
                self.assertIsNone(pool[key]['info_available_at'])
                self.assertIsNone(pool[key]['baseline_calendar_trial'])
                self.assertTrue(any('基期' in m for m in pool[key]['missing_facts']))
                self.assertFalse(proposal[key]['selected'])
                self.assertIsNone(proposal[key]['eligible_rank'])
                top = sorted((r for r in proposal.values() if r['selected'] and r['factor'] == '財'),
                             key=lambda r: r['eligible_rank'])
                self.assertEqual(['1909', '6581', '9910', '4105', '6164'], [r['symbol'] for r in top])

    def test_only_required_fact_removed_keeps_rebuild_running(self):
        key = 'A-2330-20260716'
        baseline_pool, baseline = self.rerun(self.log)
        for name in ('empty list', 'field missing'):
            log = copy.deepcopy(self.log)
            row = next(r for r in log if r['announcement_id'] == key)
            if name == 'empty list':
                row['required_facts'] = []
            else:
                row.pop('required_facts')
            with self.subTest(case=name):
                pool, proposal = self.rerun(log)
                self.assertEqual(['F1', 'F2'], pool[key]['criteria_met']['財'])
                self.assertCountEqual(['必要事實未列：本季實績', '必要事實未列：前季同口徑基期'], pool[key]['missing_facts'])
                self.assertIsNone(pool[key]['info_available_at'])
                self.assertIsNone(pool[key]['baseline_calendar_trial'])
                self.assertIn('缺必要事實', proposal[key]['reason'])
                self.assertNotIn('E18', proposal[key]['reason'])
                self.assertFalse(proposal[key]['selected'])
                self.assertIsNone(proposal[key]['eligible_rank'])
                others = lambda d: {k: v for k, v in d.items() if k != key}
                self.assertEqual(others(baseline), others(proposal))
                self.assertEqual(others(baseline_pool), others(pool))
        self.assertIn('E18', baseline[key]['reason'])
        for bad in ('x', None, {}):
            log = copy.deepcopy(self.log)
            next(r for r in log if r['announcement_id'] == key)['required_facts'] = bad
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                API['build_pool'](log, {}, 'A', self.holidays)

    def test_pending_rows_are_blank_and_list_missing_evidence(self):
        pool = {r['id']: r for r in API['load']('a-pool.jsonl')}
        proposal = {r['id']: r for r in API['load']('a-proposed.jsonl')}
        silicon = pool['A-3511-20260724']
        self.assertIsNone(silicon['info_available_at'])
        self.assertIsNone(silicon['baseline_calendar_trial'])
        self.assertEqual([], silicon['info_basis'])
        self.assertIn('otc-3511-20260424-150943-2', silicon['missing_facts'][0])
        self.assertIn('必要事實未列：前季同口徑基期', silicon['missing_facts'])
        pending = [r for r in pool.values() if r['factor'] == '財' and r['scan_verdict'] == '待查']
        self.assertEqual(32, len(pending))  # 第四輪 31 筆 + 第五輪長盛 3492
        for row in pending:
            with self.subTest(id=row['id']):
                self.assertIsNone(row['info_available_at'])
                self.assertIsNone(row['baseline_calendar_trial'])
                self.assertTrue(row['missing_facts'])
                self.assertFalse(proposal[row['id']]['selected'])
                self.assertIsNone(proposal[row['id']]['eligible_rank'])
        bad = copy.deepcopy(self.log)
        next(r for r in bad if r['announcement_id'] == 'A-3511-20260724').pop('missing_evidence')
        with self.assertRaisesRegex(ValueError, 'must list missing evidence'):
            API['build_pool'](bad, {}, 'A', self.holidays)

    def test_every_timed_event_has_all_required_roles(self):
        for name in ('a-pool.jsonl', 'b-pool.jsonl'):
            for row in API['load'](name):
                if row['info_available_at'] is None:
                    self.assertTrue(row.get('missing_facts') or row.get('timing_limit'), row['id'])
                else:
                    self.assertNotIn('missing_facts', row)
                    self.assertEqual(row['news_date'], row['info_available_at'][:10])


class FinancialReviewTests(unittest.TestCase):
    def test_round_four_top_five_and_insertions(self):
        proposal = [r for r in API['load']('a-proposed.jsonl') if r['factor'] == '財']
        ranked = sorted((r for r in proposal if r['eligible_rank']), key=lambda r: r['eligible_rank'])
        self.assertEqual(['2637', '1909', '6581', '9910', '4105'],
                         [r['symbol'] for r in ranked if r['selected']])
        self.assertEqual(('6164', 6), (ranked[5]['symbol'], ranked[5]['eligible_rank']))
        by_id = {r['id']: r for r in proposal}
        self.assertIn('E07', by_id['A-1301-20260709']['reason'])
        self.assertIn('E01', by_id['A-1303-20260709']['reason'])
        self.assertEqual('13:30 整分、收盤先後未證：基準留空', by_id['A-1303-20260709']['baseline_rule'])
        self.assertIsNone(by_id['A-1303-20260709']['baseline_calendar_trial'])
        self.assertEqual('2026-07-03', by_id['A-1909-20260706']['baseline_calendar_trial'])

    def test_named_missing_cases_have_round_four_review(self):
        log = {r['announcement_id']: r for r in API['load']('scan-log.jsonl')}
        terry = log['sii-3030-20260707-161925-1']
        self.assertEqual('未達', terry['verdict'])
        self.assertIn('沒有營業利益', terry['reason'])
        self.assertEqual('未達', terry['r4_financial_review']['previous_verdict'])
        self.assertTrue(terry['path'].startswith('raw/r4-'))
        airtac = {r['id']: r for r in API['load']('a-pool.jsonl')}['A-1590-20260728']
        self.assertEqual(['F1', 'F2'], airtac['criteria_met']['財'])
        self.assertEqual((3324875, 7589622, 4264747), tuple(
            airtac['financial'][k] for k in ('q1_op_income', 'h1_op_income', 'q2_op_income')))

    def test_screening_blocker_is_never_ranked_and_earlier_event_inserts(self):
        rows = [candidate('2026-07-09', '6164'), candidate('2026-07-03', '2637'),
                dict(candidate('2026-07-01', '1111'), screening_blocker='待查')]
        result = API['propose'](rows, [], [])
        self.assertEqual([('1111', None), ('2637', 1), ('6164', 2)],
                         [(r['symbol'], r['eligible_rank']) for r in result])

    def test_round_five_sweep_covers_same_class_notices(self):
        log = API['load']('scan-log.jsonl')
        matched, unreviewed = API['financial_sweep'](log)
        self.assertEqual([], unreviewed)
        r5 = {r['announcement_id']: r for r in log if 'r5_financial_review' in r}
        self.assertEqual(22, len(r5))
        self.assertTrue(set(r5) <= set(matched))
        for key, row in r5.items():
            with self.subTest(key=key):
                self.assertTrue(row['path'].startswith('raw/r5-'))
                self.assertRegex(row['r5_financial_review']['previous_reason'], '未開原件|須補原件')
        upchi = r5['otc-6123-20260721-145312-1']
        self.assertEqual('未達', upchi['r5_financial_review']['previous_verdict'])
        self.assertEqual('2026-07-21T14:53+08:00', upchi['published_at'])
        bad = copy.deepcopy(log)
        row = next(r for r in bad if r['announcement_id'] == 'otc-6123-20260721-145312-1')
        for k in ('path', 'r5_financial_review'):
            row.pop(k)
        self.assertEqual(['otc-6123-20260721-145312-1'], API['financial_sweep'](bad)[1])

    def test_sweep_coverage_is_reported_as_found(self):
        log = API['load']('scan-log.jsonl')
        matched, _ = API['financial_sweep'](log)
        self.assertEqual({'original': 172, 'pending_no_original': 46, 'subject_rejected': 9,
                          'earliest_pending': '2026-08-07'}, API['sweep_coverage'](log, matched))
        bad = copy.deepcopy(log)
        row = next(r for r in bad if r['announcement_id'] == 'sii-9941-20260807-162330-1')
        row['verdict'] = '合格'
        with self.assertRaises(ValueError):
            API['sweep_coverage'](bad, matched)

    def test_round_five_events_and_coverage_limit(self):
        pool = {r['id']: r for r in API['load']('a-pool.jsonl')}
        proposal = {r['id']: r for r in API['load']('a-proposed.jsonl')}
        upchi = pool['A-6123-20260721']
        self.assertEqual(['F1'], upchi['criteria_met']['財'])
        self.assertEqual((59321, 58938), (upchi['financial']['q1_op_income'], upchi['financial']['q2_op_income']))
        self.assertEqual('判準未齊：F2', proposal['A-6123-20260721']['reason'])
        array = proposal['A-3664-20260813']
        self.assertEqual((36, False), (array['eligible_rank'], array['selected']))
        self.assertEqual('2026-08-13T17:59+08:00', array['info_available_at'])
        self.assertEqual(11728, pool['A-3664-20260813']['financial']['q2_op_income'])
        self.assertIsNone(pool['A-3492-20260813']['info_available_at'])
        last_selected = max(r['news_date'] for r in proposal.values() if r['selected'])
        unopened = API['unopened_q2_reports'](API['load']('scan-log.jsonl'))
        self.assertEqual(140, len(unopened))
        self.assertGreater(unopened[0], last_selected)

    def test_b_group_rejudged_on_last_fact(self):
        pool = {r['id']: r for r in API['load']('b-pool.jsonl')}
        self.assertNotIn('B-3264-20261023', pool)
        ardentec, mxic = pool['B-3264-20261022'], pool['B-2337-20261027']
        self.assertEqual('2026-10-22T17:18+08:00', ardentec['info_available_at'])
        self.assertEqual({'2026-04-30', '2026-07-23', '2026-10-22'},
                         {s['document_date'] for s in ardentec['sources']})
        self.assertEqual((1377355, 1859700), (ardentec['financial']['q2_op_income'],
                                              ardentec['financial']['q3_op_income']))
        self.assertEqual('2026-10-27T17:16+08:00', mxic['info_available_at'])
        self.assertEqual('財', mxic['factor'])
        self.assertEqual((8967536, 12932421), (mxic['financial']['q2_op_income'],
                                               mxic['financial']['q3_op_income']))


def plan(stamp, holidays=(), market='TWSE', **evidence):
    """假日期、假狀態：只測日期規則，不含價格。"""
    flags = {k: evidence.pop(k) for k in ('order', 'window_verified', 'cutoff_passed') if k in evidence}
    proof = {'closures': set(), 'valid_closes': set(), 'halted': set()} | evidence
    return API['date_plan']('9999', market, stamp, set(holidays), proof, **flags)


class RulingDateTests(unittest.TestCase):
    """2026-12-04 裁示 3A–9A 的離線日期規則。"""

    def test_session_rules_3a_4a(self):
        # 2026-09-22 星期二；前一交易日 09-21。
        for stamp, rule, trial in (
            ('2026-09-22T08:59+08:00', '盤前公開：取前收', '2026-09-21'),
            ('2026-09-22T09:00+08:00', '盤中公開：取當日收', '2026-09-22'),
            ('2026-09-22T13:29+08:00', '盤中公開：取當日收', '2026-09-22'),
            ('2026-09-22T13:30+08:00', '13:30 整分、收盤先後未證：基準留空', None),
            ('2026-09-22T13:31+08:00', '盤後公開：取當日收', '2026-09-22'),
            ('2026-09-21T08:00+08:00', '盤前公開：取前收', '2026-09-18'),
        ):
            with self.subTest(stamp=stamp):
                got = plan(stamp)
                self.assertEqual((rule, trial), (got['baseline_rule'], got['baseline_calendar_trial']))
                self.assertIsNone(got['baseline_close'])
                self.assertFalse(got['in_complete_stats'])
        self.assertIn('基準：13:30 整分先後未證，不從秒數推定', plan('2026-09-22T13:30+08:00')['date_gaps'])
        # 只有原件證明先後時才套盤中或盤後；秒數格式一律拒收。
        self.assertEqual('2026-09-22', plan('2026-09-22T13:30+08:00', order='盤後')['baseline_calendar_trial'])
        self.assertEqual('盤中公開：取當日收', plan('2026-09-22T13:30+08:00', order='盤中')['baseline_rule'])
        for bad in ('2026-09-22T13:30:59+08:00', '2026-09-22T13:30Z', '2026-09-22'):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                plan(bad)

    def test_closed_market_5a(self):
        rule = '休市期間公開：取休市前最後有效收盤'
        weekend = plan('2026-09-19T10:00+08:00')
        self.assertEqual((rule, '2026-09-18'), (weekend['baseline_rule'], weekend['baseline_calendar_trial']))
        holiday = plan('2026-09-22T15:00+08:00', {'2026-09-22'})
        self.assertEqual((rule, '2026-09-21'), (holiday['baseline_rule'], holiday['baseline_calendar_trial']))
        self.assertIn('日曆試推只用 TWSE 一般日曆，未核臨時異動，暫定', holiday['date_gaps'])
        # 官方已證臨時休市：取休市前最後有效收盤，且要有有效收盤紀錄才算已證。
        verified = plan('2026-09-23T10:00+08:00', closures={'2026-09-23'},
                        valid_closes={('9999', '2026-09-22')})
        self.assertEqual((rule, '2026-09-22', '2026-09-22'), (
            verified['baseline_rule'], verified['baseline_calendar_trial'], verified['baseline_close']))
        # 未證的臨時休市：照一般日曆試推當日，實際基準留空，不自行往前挖。
        unproven = plan('2026-09-23T10:00+08:00', valid_closes={('9999', '2026-09-22')})
        self.assertEqual(('2026-09-23', None), (unproven['baseline_calendar_trial'], unproven['baseline_close']))
        self.assertIn('基準：2026-09-23 有效收盤未證', unproven['date_gaps'])

    def test_halt_or_missing_close_blanks_only_that_end_9a(self):
        halted = plan('2026-07-10T17:00+08:00', halted={('9999', '2026-07-10')},
                      valid_closes={('9999', '2026-07-09'), ('9999', '2026-07-13'), ('9999', '2026-10-09')})
        self.assertIsNone(halted['baseline_close'])
        self.assertEqual('2026-10-09', halted['end_close'])
        self.assertIn('基準：2026-07-10 個股停牌', halted['date_gaps'])
        self.assertFalse(halted['in_complete_stats'])
        no_end = plan('2026-07-10T17:00+08:00', valid_closes={('9999', '2026-07-10')},
                      window_verified=True, cutoff_passed=True)
        self.assertEqual(('2026-07-10', None), (no_end['baseline_close'], no_end['end_close']))
        self.assertIn('終點：2026-10-09 有效收盤未證', no_end['date_gaps'])
        self.assertFalse(no_end['in_complete_stats'])
        end_halt = plan('2026-07-10T17:00+08:00', valid_closes={('9999', '2026-07-10'), ('9999', '2026-10-08')},
                        halted={('9999', '2026-10-09')})
        self.assertIsNone(end_halt['end_close'])
        self.assertEqual('2026-07-10', end_halt['baseline_close'])

    def test_twse_calendar_does_not_prove_tpex_closure(self):
        # 只有 TWSE 一般日曆列 10/09 休市：TPEx 列可試推到 10/08，但不能據此核實 10/08 收盤。
        closes = {('9999', '2026-07-10'), ('9999', '2026-10-08')}
        tpex = plan('2026-07-10T17:00+08:00', {'2026-10-09'}, market='TPEx', valid_closes=closes,
                    window_verified=True, cutoff_passed=True)
        self.assertEqual(('2026-10-08', None), (tpex['end_calendar_trial'], tpex['end_close']))
        self.assertIn('終點：2026-10-09 有效收盤未證', tpex['date_gaps'])
        self.assertFalse(tpex['in_complete_stats'])
        twse = plan('2026-07-10T17:00+08:00', {'2026-10-09'}, valid_closes=closes)
        self.assertEqual('2026-10-08', twse['end_close'])
        # 該市場自己的已證臨時休市收據才可跨日。
        own = plan('2026-07-10T17:00+08:00', {'2026-10-09'}, market='TPEx', valid_closes=closes,
                   closures={'2026-10-09'}, window_verified=True, cutoff_passed=True)
        self.assertEqual('2026-10-08', own['end_close'])
        self.assertTrue(own['in_complete_stats'])

    def test_other_market_calendar_never_picks_the_actual_rule(self):
        # 複核 06efa57：只有 TWSE 在 7/07 休市時，TPEx 的實際規則與收盤不得跟著改。
        flags = {'window_verified': True, 'cutoff_passed': True}
        whole = plan('2026-07-07T13:30+08:00', {'2026-07-07'}, market='TPEx',
                     valid_closes={('9999', '2026-07-07'), ('9999', '2026-10-07')}, **flags)
        self.assertEqual(('13:30 整分、收盤先後未證：基準留空', None, '2026-10-07'),
                         (whole['baseline_rule'], whole['baseline_close'], whole['end_close']))
        self.assertEqual('2026-07-06', whole['baseline_calendar_trial'])
        self.assertTrue(any(g.startswith('基準試推依 TWSE 日曆套') for g in whole['date_gaps']))
        self.assertFalse(whole['in_complete_stats'])
        early = plan('2026-07-07T08:30+08:00', {'2026-07-07'}, market='TPEx',
                     valid_closes={('9999', '2026-07-06'), ('9999', '2026-07-07')})
        self.assertEqual(('盤前公開：取前收', '2026-07-06'), (early['baseline_rule'], early['baseline_close']))
        # 本市場真的休市（有收據）：才套 5A。
        own = plan('2026-07-07T13:30+08:00', set(), market='TPEx', closures={'2026-07-07'},
                   valid_closes={('9999', '2026-07-06')})
        self.assertEqual(('休市期間公開：取休市前最後有效收盤', '2026-07-06'), (own['baseline_rule'], own['baseline_close']))
        # 另市場休市且本市場無有效收盤：留空，不往前挖。
        none = plan('2026-07-07T17:00+08:00', {'2026-07-07'}, market='TPEx', valid_closes={('9999', '2026-07-06')})
        self.assertEqual(('盤後公開：取當日收', None), (none['baseline_rule'], none['baseline_close']))
        self.assertIn('基準：2026-07-07 有效收盤未證', none['date_gaps'])
        # 上市列照 TWSE 日曆走 5A。
        twse = plan('2026-07-07T13:30+08:00', {'2026-07-07'}, valid_closes={('9999', '2026-07-06')})
        self.assertEqual(('休市期間公開：取休市前最後有效收盤', '2026-07-06'), (twse['baseline_rule'], twse['baseline_close']))

    def test_actual_end_date_itself_must_be_within_cutoff(self):
        # TWSE 試推回 12/11，TPEx 本市場無休市證據：實際期末 12/14 在截止後，留空。
        late = plan('2026-09-14T17:00+08:00', {'2026-12-14'}, market='TPEx', valid_closes={('9999', '2026-09-14'), ('9999', '2026-12-14')})
        self.assertEqual(('2026-12-14', '2026-12-11', None), (late['nominal_end_date'], late['end_calendar_trial'], late['end_close']))
        self.assertIn('終點：本市場回推日 2026-12-14 晚於共同截止 2026-12-11，實際期末留空', late['date_gaps'])
        self.assertEqual('2026-09-14', late['baseline_close'])  # 不因期末缺而抹掉基準
        self.assertFalse(late['in_complete_stats'])
        # 本市場已證 12/14 休市、實際回推到 12/11：保留，仍觀察中。
        kept = plan('2026-09-14T17:00+08:00', set(), market='TPEx', closures={'2026-12-14'},
                    valid_closes={('9999', '2026-12-11')}, window_verified=True, cutoff_passed=True)
        self.assertEqual('2026-12-11', kept['end_close'])
        self.assertIn('終點：名義終點晚於共同截止 2026-12-11 收盤，觀察中', kept['date_gaps'])
        self.assertFalse(kept['in_complete_stats'])
        # 試推在截止後，但本市場實際可證在截止內的另一端不受影響。
        base = plan('2026-10-15T15:21+08:00', set(), valid_closes={('9999', '2026-10-15')})
        self.assertEqual(('2026-10-15', None, None), (base['baseline_close'], base['end_calendar_trial'], base['end_close']))

    def test_conflicting_halt_and_close_blank_that_end(self):
        both = {('9999', '2026-07-10'), ('9999', '2026-10-09')}
        got = plan('2026-07-10T17:00+08:00', valid_closes=both, halted={('9999', '2026-07-10')},
                   window_verified=True, cutoff_passed=True)
        self.assertEqual((None, '2026-10-09'), (got['baseline_close'], got['end_close']))
        self.assertIn('基準：2026-07-10 停牌與有效收盤紀錄衝突，待釐清', got['date_gaps'])
        self.assertFalse(got['in_complete_stats'])

    def test_calendar_gap_names_the_evidence_used(self):
        got = plan('2026-07-07T17:00+08:00', closures={'2026-10-07'})
        self.assertIn('日曆試推只用 TWSE 一般日曆與已入檔臨時休市收據，暫定', got['date_gaps'])
        self.assertNotIn('日曆試推只用 TWSE 一般日曆，未核臨時異動，暫定', got['date_gaps'])

    def test_nominal_end_6a_7a_8a(self):
        # 榜成型：盤前取前收 07-03，名義終點仍從消息日 07-06 算。
        early = plan('2026-07-06T08:30+08:00')
        self.assertEqual(('2026-07-03', '2026-10-06'), (early['baseline_calendar_trial'], early['nominal_end_date']))
        month_end = plan('2026-08-31T18:00+08:00')
        self.assertEqual(('2026-11-30', '2026-11-30'), (month_end['nominal_end_date'], month_end['end_calendar_trial']))
        self.assertEqual('2026-11-30', API['add_three'](API['iso_day']('2026-08-31')).isoformat())
        holiday = plan('2026-07-10T17:00+08:00', {'2026-10-09'}, valid_closes={('9999', '2026-10-08')})
        self.assertEqual(('2026-10-10', '2026-10-08', '2026-10-08'), (
            holiday['nominal_end_date'], holiday['end_calendar_trial'], holiday['end_close']))
        temp = plan('2026-07-07T17:00+08:00', closures={'2026-10-07'}, valid_closes={('9999', '2026-10-06')})
        self.assertEqual(('2026-10-07', '2026-10-06', '2026-10-06'), (
            temp['nominal_end_date'], temp['end_calendar_trial'], temp['end_close']))
        unproven = plan('2026-07-07T17:00+08:00', valid_closes={('9999', '2026-10-06')})
        self.assertEqual(('2026-10-07', None), (unproven['end_calendar_trial'], unproven['end_close']))

    def test_common_cutoff_and_completeness(self):
        last = plan('2026-09-11T17:00+08:00')
        self.assertEqual(('2026-12-11', '2026-12-11'), (last['nominal_end_date'], last['end_calendar_trial']))
        late = plan('2026-09-12T10:00+08:00')
        self.assertEqual(('2026-12-12', '2026-12-11', None), (late['nominal_end_date'], late['end_calendar_trial'], late['end_close']))
        self.assertIn('終點：名義終點晚於共同截止 2026-12-11 收盤，觀察中', late['date_gaps'])
        # 8A 先回推：截止日前可證的收盤要留下，但名義終點晚於截止仍不算滿期。
        kept = plan('2026-09-12T10:00+08:00', valid_closes={('9999', '2026-09-11'), ('9999', '2026-12-11')},
                    window_verified=True, cutoff_passed=True)
        self.assertEqual(('2026-09-11', '2026-12-11'), (kept['baseline_close'], kept['end_close']))
        self.assertFalse(kept['in_complete_stats'])
        self.assertIn('終點：回推後的收盤日 2026-12-11 落在截止內，另註，不算滿期', kept['date_gaps'])
        beyond = plan('2026-10-15T15:21+08:00', valid_closes={('9999', '2026-12-11')})
        self.assertEqual(('2027-01-15', None, None), (beyond['nominal_end_date'], beyond['end_calendar_trial'], beyond['end_close']))
        closes = {('9999', '2026-07-10'), ('9999', '2026-10-09')}
        for window, cutoff in ((False, True), (True, False), (False, False)):
            with self.subTest(window=window, cutoff=cutoff):
                got = plan('2026-07-10T17:00+08:00', valid_closes=closes, window_verified=window, cutoff_passed=cutoff)
                self.assertEqual(('2026-07-10', '2026-10-09'), (got['baseline_close'], got['end_close']))
                self.assertFalse(got['in_complete_stats'])
        done = plan('2026-07-10T17:00+08:00', valid_closes=closes, window_verified=True, cutoff_passed=True)
        self.assertTrue(done['in_complete_stats'])
        self.assertEqual([], done['date_gaps'])
        tpex = plan('2026-07-10T17:00+08:00', market='TPEx')
        self.assertIn('TPEx 開休市日曆未核', tpex['date_gaps'])
        blank = plan(None)
        self.assertEqual(['無齊備分鐘：基準與終點留空'], blank['date_gaps'])
        self.assertTrue(all(blank[k] is None for k in API['DATE_FIELDS'][:-2]))

    def test_committed_rows_are_trials_not_verified_dates(self):
        proposal = {r['id']: r for r in API['load']('a-proposed.jsonl')}
        self.assertEqual(['A-2637-20260703', 'A-1909-20260706', 'A-6581-20260706', 'A-9910-20260708', 'A-4105-20260709'],
                         [r['id'] for r in sorted(proposal.values(), key=lambda r: r['eligible_rank'] or 99) if r['selected']])
        rongcheng, toyo, nanya = proposal['A-1909-20260706'], proposal['A-4105-20260709'], proposal['A-1303-20260709']
        self.assertEqual(('2026-07-03', '2026-10-06'), (rongcheng['baseline_calendar_trial'], rongcheng['nominal_end_date']))
        self.assertIsNone(toyo['baseline_close'])
        self.assertIn('TPEx 開休市日曆未核', toyo['date_gaps'])
        self.assertEqual(('2026-10-09', '2026-10-08'), (toyo['nominal_end_date'], toyo['end_calendar_trial']))
        self.assertFalse(nanya['selected'])
        self.assertIsNone(nanya['baseline_calendar_trial'])
        self.assertEqual('2026-07-10', proposal['A-4904-20260710']['baseline_calendar_trial'])
        for name in ('a-pool.jsonl', 'b-pool.jsonl'):
            for row in API['load'](name):
                with self.subTest(id=row['id']):
                    self.assertIsNone(row['baseline_close'])
                    self.assertIsNone(row['end_close'])
                    self.assertFalse(row['in_complete_stats'])
                    self.assertTrue(row['date_gaps'])
                    if row['id'].startswith('B-'):
                        self.assertIsNone(row['end_calendar_trial'])


class ReconciliationTests(unittest.TestCase):
    def setUp(self):
        self.batches = API['load']('scan-v2-batches.jsonl')
        self.log = API['load']('scan-log.jsonl')
        self.recon = API['load']('scan-v2-ir-reconcile.jsonl')
        self.links = API['load']('scan-v2-media-links.jsonl')

    def test_real_files_reconcile(self):
        self.assertEqual((12, 12, 16), API['check_ir_reconciliation'](self.batches, self.log, self.recon, {}))
        self.assertTrue(all(r['original_batch_status'] == '原批次不可核對' for r in self.recon))
        variants = [e for r in self.recon for e in r['requery_explanations']
                    if e['status'] == 'same_batch_same_meeting']
        self.assertEqual(5, len(variants))
        self.assertEqual(4, sum(bool(e['differing_fields']) for e in variants))
        change = next(r for r in self.recon if r['batch'] == 'ir-sii-11')['requery']['scan_log_changed_in_requery']
        self.assertEqual([('3006', 272, '同場會議附件變動')],
                         [(c['symbol'], c['requery_row'], c['status']) for c in change])
        self.assertEqual(18, API['check_media_links'](self.batches, self.log, self.links))
        self.assertEqual(2707, sum(r['original_rows'] for r in self.recon))
        self.assertEqual(2691, sum(r['scan_log_rows'] for r in self.recon))

    def test_bad_ir_records_fail(self):
        target = next(i for i, r in enumerate(self.recon) if r['batch'] == 'ir-otc-08')
        sii11 = next(i for i, r in enumerate(self.recon) if r['batch'] == 'ir-sii-11')

        def mutate(fn, at=target):
            bad = copy.deepcopy(self.recon)
            fn(bad[at])
            return bad
        ex = lambda r, i: r['requery_explanations'][i]
        cases = {
            'unknown batch': mutate(lambda r: r.update(batch='ir-otc-99')),
            'row counted twice': mutate(lambda r: ex(r, 1).update(requery_row=ex(r, 0)['requery_row'])),
            'no evidence': mutate(lambda r: ex(r, 0).update(evidence='')),
            'wrong kept batch': mutate(lambda r: ex(r, 0).update(kept_batch='ir-otc-07')),
            'explanation removed': mutate(lambda r: r['requery_explanations'].pop()),
            'original batch claimed checkable': mutate(lambda r: r.pop('original_batch_status')),
            'row zero': mutate(lambda r: ex(r, 0).update(requery_row=0)),
            'row past end': mutate(lambda r: ex(r, 0).update(requery_row=999)),
            'row of another meeting': mutate(lambda r: ex(r, 0).update(requery_row=82)),
            'paired row of another meeting': mutate(lambda r: ex(r, 1).update(paired_row=1)),
            'paired row missing': mutate(lambda r: ex(r, 1).update(paired_row=999)),
            'differences hidden': mutate(lambda r: ex(r, 1).update(differing_fields=[])),
            'kept row of another meeting': mutate(lambda r: ex(r, 0).update(kept_row=1)),
            'kept row missing': mutate(lambda r: ex(r, 0).update(kept_row=999)),
            'absent row number invalid': mutate(lambda r: r['requery']['absent_from_scan_log'][0].update(
                requery_row=1), self.recon.index(next(r for r in self.recon if r['batch'] == 'ir-otc-06'))),
            'changed row of another meeting': mutate(
                lambda r: r['requery']['scan_log_changed_in_requery'][0].update(requery_row=271), sii11),
            'changed row missing': mutate(
                lambda r: r['requery']['scan_log_changed_in_requery'][0].update(requery_row=9999), sii11),
        }
        otc06 = self.recon.index(next(r for r in self.recon if r['batch'] == 'ir-otc-06'))
        # 第 5 輪複審抓到的兩種錯誤映射
        cases['kept scan id of another meeting in same batch'] = mutate(
            lambda r: ex(r, 0).update(kept_scan_id='d14-ir-otc-1259-20260921-5852a084bf06'))
        cases['absent row already in scan-log'] = mutate(
            lambda r: r['requery']['absent_from_scan_log'].append(
                {'requery_row': 1, 'symbol': '1785', 'meeting': '115/06/01', 'time': '13:00'}), otc06)
        dup = copy.deepcopy(self.recon); dup.append(copy.deepcopy(dup[target])); cases['batch repeated'] = dup
        for name, mutated in cases.items():
            with self.subTest(case=name), self.assertRaises(ValueError):
                API['check_ir_reconciliation'](self.batches, self.log, mutated, {})

    def test_bad_media_links_fail(self):
        mutations = []
        bad = copy.deepcopy(self.links); bad[0]['candidate_batches'] = ['search-9-A-轉']; mutations.append(bad)
        bad = copy.deepcopy(self.links); bad[0].update(batch='target-cna', status='連結'); mutations.append(bad)
        bad = copy.deepcopy(self.links); bad.append(copy.deepcopy(bad[0])); mutations.append(bad)
        bad = copy.deepcopy(self.links); bad[0]['reason'] = ''; mutations.append(bad)
        bad = copy.deepcopy(self.links)[1:]; mutations.append(bad)
        for i, mutated in enumerate(mutations):
            with self.subTest(case=i), self.assertRaises(ValueError):
                API['check_media_links'](self.batches, self.log, mutated)


if __name__ == '__main__':
    unittest.main()
