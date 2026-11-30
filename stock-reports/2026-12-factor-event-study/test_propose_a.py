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

    def test_publication_minute_and_previous_completed_close(self):
        baseline = API['provisional_baseline']
        holidays = {'2026-09-25', '2026-09-28'}
        for value, expected in (
            ('2026-09-24T13:29+08:00', ('2026-09-23', None)),
            ('2026-09-24T13:30+08:00', ('2026-09-23', '13:30 整分：12/02 待定')),
            ('2026-09-24T13:31+08:00', ('2026-09-24', None)),
            ('2026-09-26T08:00+08:00', ('2026-09-24', '非交易日發布：12/02 待定')),
            ('2026-09-28T15:00+08:00', ('2026-09-24', '非交易日發布：12/02 待定')),
            ('2026-09-29T08:00+08:00', ('2026-09-24', None)),
        ):
            with self.subTest(stamp=value):
                self.assertEqual(expected, baseline(value, holidays))
        for value in ('2026-09-24T13:30Z', '2026-09-24T13:30:00+08:00', '2026-09-24'):
            with self.assertRaises(ValueError):
                baseline(value, ())

    def test_time_checked_and_source_bound(self):
        proposal = {r['symbol']: r for r in API['load']('a-proposed.jsonl')}
        self.assertIsNone(proposal['2344']['info_available_at'])
        self.assertIsNone(proposal['2344']['provisional_start_date'])
        self.assertFalse(proposal['2344']['selected'])
        acq = next(r for r in API['load']('b-pool.jsonl') if r['id'] == 'B-2344-20260916')
        self.assertEqual('2026-09-16T21:05+08:00', acq['info_available_at'])
        self.assertEqual('2026-09-16', acq['provisional_start_date'])
        self.assertEqual(['公告'], [s['source_type'] for f in acq['info_basis'] for s in f['sources']])
        self.assertNotIn('selected', acq)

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
                event('A-9999-20260728', '2026-07-28', [{'fact': 'Q2', 'alternatives': [['a'], ['b']]}], ['a', 'b'])]
        item = self.build(rows)[0]
        self.assertEqual('2026-07-28T16:00+08:00', item['info_available_at'])
        self.assertEqual('2026-07-28', item['provisional_start_date'])

    def test_last_required_fact_sets_the_minute(self):
        rows = [doc('q2', '2026-07-28', '2026-07-28T13:00+08:00'), doc('q1', '2026-07-28', '2026-07-28T17:06+08:00'),
                event('A-9999-20260728', '2026-07-28', [{'fact': 'Q2', 'alternatives': [['q2']]},
                                                        {'fact': 'Q1', 'alternatives': [['q1']]}], ['q2', 'q1'])]
        item = self.build(rows)[0]
        self.assertEqual('2026-07-28T17:06+08:00', item['info_available_at'])
        self.assertEqual('2026-07-28', item['provisional_start_date'])
        self.assertEqual(['Q2', 'Q1'], [f['fact'] for f in item['info_basis']])

    def test_conjoined_sources_wait_for_every_document(self):
        rows = [doc('h1', '2026-07-28', '2026-07-28T20:16+08:00'), doc('m9', '2026-07-28', '2026-07-28T09:00+08:00'),
                event('A-9999-20260728', '2026-07-28', [{'fact': 'Q3', 'alternatives': [['m9', 'h1']]}], ['h1', 'm9'])]
        self.assertEqual('2026-07-28T20:16+08:00', self.build(rows)[0]['info_available_at'])

    def test_missing_or_update_only_minute_leaves_time_blank(self):
        rows = [doc('q2', '2026-07-28', '2026-07-28T13:00+08:00'), doc('upd', '2026-07-28', None),
                event('A-9999-20260728', '2026-07-28', [{'fact': 'Q2', 'alternatives': [['q2']]},
                                                        {'fact': 'Q1', 'alternatives': [['upd']]}], ['q2', 'upd'])]
        item = self.build(rows)[0]
        self.assertIsNone(item['info_available_at'])
        self.assertIsNone(item['provisional_start_date'])
        self.assertEqual('缺可核分鐘', item['screening_blocker'])
        ranked = API['propose']([item], [], HOLIDAYS)[0]
        self.assertFalse(ranked['selected'])
        self.assertIsNone(ranked['eligible_rank'])

    def test_later_original_cannot_backfill_or_leave_evidence(self):
        late = [doc('late', '2026-07-29', '2026-07-29T09:00+08:00'),
                event('A-9999-20260728', '2026-07-28', [{'fact': 'Q2', 'alternatives': [['late']]}], ['late'])]
        with self.assertRaisesRegex(ValueError, 'later event source'):
            self.build(late)
        outside = [doc('a', '2026-07-28', '2026-07-28T17:00+08:00'),
                   event('A-9999-20260728', '2026-07-28', [{'fact': 'Q2', 'alternatives': [['zzz']]}], ['a'])]
        with self.assertRaisesRegex(ValueError, 'outside evidence'):
            self.build(outside)
        legacy = [doc('a', '2026-07-28', '2026-07-28T17:00+08:00'),
                  event('A-9999-20260728', '2026-07-28', [{'fact': 'Q2', 'alternatives': [['a']]}], ['a'])]
        legacy[1]['time_evidence_ids'] = ['a']
        with self.assertRaisesRegex(ValueError, 'legacy timing'):
            self.build(legacy)

    def test_cross_day_boundary_groups_by_completion_day(self):
        early = doc('q1', '2026-09-11', '2026-09-11T15:00+08:00')
        late = doc('q2', '2026-09-12', '2026-09-12T10:00+08:00')
        facts = [{'fact': 'Q1', 'alternatives': [['q1']]}, {'fact': 'Q2', 'alternatives': [['q2']]}]
        wrong = [early, late, event('A-9999-20260911', '2026-09-11', facts, ['q1', 'q2'])]
        with self.assertRaises(ValueError):
            self.build(wrong)
        right = [early, late, event('B-9999-20260912', '2026-09-12', facts, ['q1', 'q2'], group='B')]
        item = self.build(right, 'B')[0]
        self.assertEqual('2026-09-12T10:00+08:00', item['info_available_at'])
        self.assertEqual('2026-09-11', item['provisional_start_date'])
        self.assertEqual('非交易日發布：12/02 待定', item['baseline_note'])
        self.assertEqual([], self.build(right, 'A'))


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
        self.assertEqual('13:30 整分：12/02 待定', by_id['A-1303-20260709']['baseline_note'])
        self.assertEqual('2026-07-03', by_id['A-1909-20260706']['provisional_start_date'])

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


class ReconciliationTests(unittest.TestCase):
    def setUp(self):
        self.batches = API['load']('scan-v2-batches.jsonl')
        self.log = API['load']('scan-log.jsonl')
        self.recon = API['load']('scan-v2-ir-reconcile.jsonl')
        self.links = API['load']('scan-v2-media-links.jsonl')

    def test_real_files_reconcile(self):
        self.assertEqual(16, API['check_ir_reconciliation'](self.batches, self.log, self.recon, {}))
        self.assertEqual(18, API['check_media_links'](self.batches, self.log, self.links))
        self.assertEqual(2707, sum(r['original_rows'] for r in self.recon))
        self.assertEqual(2691, sum(r['scan_log_rows'] for r in self.recon))

    def test_bad_ir_records_fail(self):
        target = next(i for i, r in enumerate(self.recon) if r['batch'] == 'ir-otc-08')
        mutations = []
        bad = copy.deepcopy(self.recon); bad[target]['batch'] = 'ir-otc-99'; mutations.append(bad)
        bad = copy.deepcopy(self.recon); bad[target]['duplicates'][1]['requery_row'] = bad[target]['duplicates'][0]['requery_row']; mutations.append(bad)
        bad = copy.deepcopy(self.recon); bad[target]['duplicates'][0]['evidence'] = ''; mutations.append(bad)
        bad = copy.deepcopy(self.recon); bad[target]['duplicates'][0]['kept_batch'] = 'ir-otc-07'; mutations.append(bad)
        bad = copy.deepcopy(self.recon); bad[target]['duplicates'].pop(); mutations.append(bad)
        bad = copy.deepcopy(self.recon); bad.append(copy.deepcopy(bad[target])); mutations.append(bad)
        for i, mutated in enumerate(mutations):
            with self.subTest(case=i), self.assertRaises(ValueError):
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
