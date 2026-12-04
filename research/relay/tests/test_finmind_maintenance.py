"""RS-74：FinMind 每週日 00:00–07:00（Asia/Taipei）維護窗。假時鐘＋假 transport，全部離線。"""

import datetime as dt
import io
import json
from pathlib import Path
import sys
import unittest

# 不經 helpers：它在 import 時讀 pins，這裡只需要行情與帳本邏輯。
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from relaylib import ledger, prices  # noqa: E402
from relaylib.common import TAIPEI, RelayError  # noqa: E402

UTC = dt.timezone.utc


def taipei(text):
    return dt.datetime.fromisoformat(text).replace(tzinfo=TAIPEI)


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def ok_body(rows):
    return FakeResponse(json.dumps({"status": 200, "msg": "success", "data": rows}).encode("utf-8"))


class Window(unittest.TestCase):
    def test_boundaries(self):
        cases = {
            "2026-12-05T23:59:59": None,                      # 週六最後一秒
            "2026-12-06T00:00:00": "2026-12-06T07:00:00+08:00",  # 週日開窗
            "2026-12-06T06:59:59": "2026-12-06T07:00:00+08:00",
            "2026-12-06T07:00:00": None,                      # 07:00 不含
            "2026-12-06T12:00:00": None,
            "2026-12-04T03:00:00": None,                      # 平日凌晨
            "2026-12-07T03:00:00": None,                      # 週一凌晨
        }
        for text, expected in cases.items():
            until = prices.finmind_maintenance_until(taipei(text))
            self.assertEqual(until.isoformat() if until else None, expected, text)

    def test_judged_in_taipei_not_host_zone(self):
        # 週六 16:00 UTC＝週日 00:00 台北；週日 00:00 UTC＝週日 08:00 台北。
        self.assertIsNotNone(prices.finmind_maintenance_until(dt.datetime(2026, 12, 5, 16, 0, tzinfo=UTC)))
        self.assertIsNone(prices.finmind_maintenance_until(dt.datetime(2026, 12, 5, 23, 0, tzinfo=UTC)))

    def test_naive_time_rejected(self):
        with self.assertRaises(ValueError):
            prices.finmind_maintenance_until(dt.datetime(2026, 12, 6, 3, 0))


class FinMindPricesGate(unittest.TestCase):
    def make(self, now, calls):
        def opener(req, timeout=None):
            calls.append(req.full_url)
            return ok_body([{"stock_id": "2330", "date": "2026-11-20", "close": 100}])
        return prices.FinMindPrices("tok", opener, clock=lambda: now[0])

    def test_window_blocks_before_any_request(self):
        for text in ("2026-12-06T00:00:00", "2026-12-06T06:59:00"):
            calls, now = [], [taipei(text)]
            with self.assertRaises(RelayError) as caught:
                self.make(now, calls).us_rows("NVDA", "2026-11-20", "2026-12-05")
            self.assertEqual(caught.exception.code, "finmind_maintenance")
            self.assertIn("維護中", caught.exception.detail)
            self.assertIn("2026-12-06T07:00+08:00", caught.exception.detail)
            self.assertNotIn("tok", str(caught.exception))
            self.assertEqual(calls, [])

    def test_outside_window_requests(self):
        for text in ("2026-12-05T23:59:00", "2026-12-06T07:00:00", "2026-12-04T15:00:00"):
            calls, now = [], [taipei(text)]
            self.make(now, calls).us_rows("NVDA", "2026-11-20", "2026-12-05")
            self.assertEqual(len(calls), 1, text)

    def test_cache_hit_needs_no_network_and_is_not_blocked(self):
        calls, now = [], [taipei("2026-12-05T23:59:00")]
        client = self.make(now, calls)
        first = client.us_rows("NVDA", "2026-11-20", "2026-12-05")
        now[0] = taipei("2026-12-06T00:00:30")
        self.assertEqual(client.us_rows("NVDA", "2026-11-20", "2026-12-05"), first)
        self.assertEqual(len(calls), 1)
        # 同一個 client 跨窗後的新請求要攔，而且不寫進快取。
        with self.assertRaises(RelayError) as caught:
            client.us_rows("AMD", "2026-11-20", "2026-12-05")
        self.assertEqual(caught.exception.code, "finmind_maintenance")
        self.assertEqual(len(calls), 1)
        self.assertEqual(len(client.cache), 1)

    def test_series_second_request_crossing_into_window_is_blocked(self):
        # 價格在週六 23:59:59 拿到，除權息那一次已是週日 00:00:00：第二次也不能送。
        calls = []
        ticks = iter([taipei("2026-12-05T23:59:59"), taipei("2026-12-06T00:00:00")])

        def opener(req, timeout=None):
            calls.append(req.full_url)
            return ok_body([{"stock_id": "2330", "date": "2026-11-20", "close": 100}])

        client = prices.FinMindPrices("tok", opener, clock=lambda: next(ticks))
        with self.assertRaises(RelayError) as caught:
            client.series("2330", "2026-11-01", "2026-11-20")
        self.assertEqual(caught.exception.code, "finmind_maintenance")
        self.assertEqual(len(calls), 1)
        self.assertIn("TaiwanStockPrice", calls[0])

    def test_outside_window_keeps_original_error(self):
        def refuse(req, timeout=None):
            raise OSError("down")

        client = prices.FinMindPrices("tok", refuse, clock=lambda: taipei("2026-12-06T07:00:00"))
        with self.assertRaises(RelayError) as caught:
            client.us_rows("NVDA", "2026-11-20", "2026-12-05")
        self.assertEqual(caught.exception.code, "price_source_unavailable")

    def test_ledger_records_pending_not_success(self):
        calls, now = [], [taipei("2026-12-06T03:00:00")]
        body = {"metric": "close_above", "due_date": "2026-11-20", "stock_code": "2330", "base_date": "2026-11-10"}
        verdict = ledger.judge(body, self.make(now, calls), now[0])
        self.assertEqual(verdict, {"status": "pending", "reason": "finmind_maintenance"})
        self.assertEqual(calls, [])


if __name__ == "__main__":
    unittest.main()
