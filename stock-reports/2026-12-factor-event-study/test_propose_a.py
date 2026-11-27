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
        self.assertEqual({'公告', '媒體'}, {ref['source_type'] for ref in acq['info_basis']})
        self.assertNotIn('selected', acq)

    def test_half_year_disclosure_and_recovered_quarter_are_ranked(self):
        cases = {row['id']: row for row in API['load']('a-pool.jsonl')}
        proposal = {row['id']: row for row in API['load']('a-proposed.jsonl')}
        for key, previous, half, quarter, expected_selected in (
            ('A-2459-20260715', 186277, 406714, 220437, True),
            ('A-3264-20260723', 1096525, 2473880, 1377355, False),
        ):
            with self.subTest(key=key):
                event = cases[key]
                self.assertEqual(['F1', 'F2'], event['criteria_met']['財'])
                self.assertEqual(
                    (previous, half, quarter),
                    tuple(event['financial'][field] for field in (
                        'q1_op_income', 'h1_op_income', 'q2_op_income')))
                self.assertEqual({'2026-05-08', '2026-07-15'} if expected_selected
                                 else {'2026-04-30', '2026-07-23'},
                                 {source['document_date'] for source in event['sources']})
                self.assertEqual(expected_selected, proposal[key]['selected'])
                self.assertIsNotNone(proposal[key]['eligible_rank'])


if __name__ == '__main__':
    unittest.main()
