"""Friday holiday selection uses the last real close, never an empty response alone."""

import unittest
from datetime import date, datetime
from unittest.mock import patch
from zoneinfo import ZoneInfo

from tools.scan_biaotai import DataAbort, fetch_price_history


class HolidaySelectionTest(unittest.TestCase):
    def setUp(self):
        self.friday = date(2026, 9, 25)
        self.thursday = date(2026, 9, 24)
        self.now = datetime(2026, 9, 25, 16, 30, tzinfo=ZoneInfo("Asia/Taipei"))
        self.fetcher = type("FakeFetcher", (), {"sources": {}})()

    def price_day(self, _fetcher, day, *, require_complete=False):
        self.fetcher.sources[f"mi_{day:%Y%m%d}.json"] = {"sha256": "a" * 64}
        self.fetcher.sources[f"tpexq_{day:%Y%m%d}.json"] = {"sha256": "b" * 64}
        if day == self.friday:
            return None
        if day == self.thursday:
            return {"上市": {"2330": {}}, "上櫃": {"6488": {}}}
        return None

    def test_verified_friday_closure_uses_thursday_close(self):
        with patch("tools.scan_biaotai.fetch_price_day", side_effect=self.price_day) as price:
            history, calendar = fetch_price_history(
                self.fetcher, self.friday, {self.thursday}, minimum_sessions=1,
                now_taipei=self.now, verified_closure_last_session=self.thursday,
            )
        self.assertEqual(list(history), [self.thursday])
        self.assertEqual(calendar["market_as_of_date"], "2026-09-24")
        self.assertEqual(calendar["selection_slot_date"], "2026-09-25")
        self.assertEqual(calendar["observations"][-1]["status"], "CLOSED")
        self.assertFalse(price.call_args_list[0].kwargs.get("require_complete", False))

    def test_no_closure_proof_does_not_treat_missing_quote_as_holiday(self):
        # 15:00 後時鐘放行，但當日行情缺失仍必須擋下，不得當休市。
        with patch("tools.scan_biaotai.fetch_price_day", side_effect=self.price_day):
            with self.assertRaisesRegex(DataAbort, "當日行情缺失"):
                fetch_price_history(self.fetcher, self.friday, {self.thursday},
                                    minimum_sessions=1, now_taipei=self.now)

    def test_before_close_buffer_still_blocks_same_day_selection(self):
        early = datetime(2026, 9, 25, 14, 59, tzinfo=ZoneInfo("Asia/Taipei"))
        with patch("tools.scan_biaotai.fetch_price_day", side_effect=self.price_day):
            with self.assertRaisesRegex(DataAbort, "安全盤後時間"):
                fetch_price_history(self.fetcher, self.friday, {self.thursday},
                                    minimum_sessions=1, now_taipei=early)

    def test_complete_same_day_quote_runs_before_eight_pm(self):
        # 週五 18:10 行情與法人都已公布：不必等到 20:00。
        evening = datetime(2026, 9, 25, 18, 15, tzinfo=ZoneInfo("Asia/Taipei"))

        def traded(fetcher, day, *, require_complete=False):
            self.price_day(fetcher, day, require_complete=require_complete)
            if day in (self.friday, self.thursday):
                return {"上市": {"2330": {}}, "上櫃": {"6488": {}}}
            return None

        with patch("tools.scan_biaotai.fetch_price_day", side_effect=traded) as price:
            history, calendar = fetch_price_history(
                self.fetcher, self.friday, {self.friday}, minimum_sessions=1, now_taipei=evening,
            )
        self.assertEqual(list(history), [self.friday])
        self.assertEqual(calendar["market_as_of_date"], "2026-09-25")
        self.assertTrue(price.call_args_list[0].kwargs.get("require_complete", False))

    def test_wrong_last_session_and_real_friday_quote_fail(self):
        with patch("tools.scan_biaotai.fetch_price_day", side_effect=self.price_day):
            with self.assertRaisesRegex(DataAbort, "最後交易日應為"):
                fetch_price_history(self.fetcher, self.friday, {self.thursday},
                                    minimum_sessions=1, now_taipei=self.now,
                                    verified_closure_last_session=date(2026, 9, 23))

        def unexpected_trade(fetcher, day, *, require_complete=False):
            self.price_day(fetcher, day, require_complete=require_complete)
            return {"上市": {"2330": {}}, "上櫃": {"6488": {}}}

        with patch("tools.scan_biaotai.fetch_price_day", side_effect=unexpected_trade):
            with self.assertRaisesRegex(DataAbort, "已驗休市卻取得完整交易行情"):
                fetch_price_history(self.fetcher, self.friday, {self.thursday},
                                    minimum_sessions=1, now_taipei=self.now,
                                    verified_closure_last_session=self.thursday)


if __name__ == "__main__":
    unittest.main()
