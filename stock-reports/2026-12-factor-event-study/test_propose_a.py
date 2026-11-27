"""Regression tests for local scan replay and listing eligibility."""
import copy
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
        pool = API['build_pool'](log, {})
        self.assertEqual(API['load']('a-pool.jsonl'), pool)
        entry = next(r for r in log if r['kind'] == 'event' and r['symbol'] == '1773')
        refs = {r['announcement_id']: r for r in log if r['announcement_id'] in entry['evidence_ids']}
        cases = [entry, *refs.values()]
        for bad_date in ('2026-12-01', None):
            mutated = copy.deepcopy(cases)
            mutated[-1]['date'] = bad_date
            with self.assertRaisesRegex(ValueError, 'later event source'):
                API['build_pool'](mutated, {})


if __name__ == '__main__':
    unittest.main()
