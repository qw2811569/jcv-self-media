#!/usr/bin/env python3
"""fetch-us-market G3：每一檔都要涵蓋目標交易日，任一檔不符就整次不印數字（followups #32）。"""
from __future__ import annotations

import contextlib
import datetime
import importlib.util
import io
import json
from pathlib import Path
import unittest
from unittest import mock


MODULE_PATH = Path(__file__).resolve().parents[1] / "tools" / "fetch-us-market.py"
SPEC = importlib.util.spec_from_file_location("fetch_us_market", MODULE_PATH)
assert SPEC and SPEC.loader
FETCH = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(FETCH)


def day_rows(year, closes):
    # 美股日線時間戳落在當天 UTC 13:30（開盤），utcfromtimestamp 取到的就是當天日期
    return [(datetime.datetime(year, 7, d, 13, 30), c) for d, c in closes]


THIS_YEAR = day_rows(2026, [(14, 111.11), (15, 222.22), (16, 333.33), (17, 444.44)])
LAST_YEAR = day_rows(2025, [(14, 901.01), (15, 902.02), (16, 903.03), (17, 904.04)])


def run(symbols, fake):
    out, err = io.StringIO(), io.StringIO()
    argv = ["fetch-us-market.py", "--start", "2026-07-14", "--end", "2026-07-17",
            "--expect", "2026-07-16", "--symbols", symbols]
    code = 0
    with mock.patch.object(FETCH, "fetch", side_effect=fake), mock.patch("sys.argv", argv), \
            contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        try:
            FETCH.main()
        except SystemExit as exit_:
            code = exit_.code
    return code, out.getvalue(), err.getvalue()


class PerSymbolCoverageTest(unittest.TestCase):
    def test_all_symbols_cover_target_prints_numbers(self):
        code, out, _ = run("TSM,NVDA", lambda sym, d1, d2: THIS_YEAR)
        self.assertEqual(code, 0)
        self.assertIn("2026-07-16(Thu) = 333.33", out)
        self.assertEqual(out.count("✓涵蓋目標日"), 2)
        self.assertIn("G3 通過：每一檔都涵蓋目標交易日", out)

    def test_one_symbol_on_wrong_year_aborts_and_prints_no_numbers_at_all(self):
        # 2026-07-17 事故的形狀：一檔回到去年，另一檔正確——以前會照印兩檔
        fake = lambda sym, d1, d2: LAST_YEAR if sym == "NVDA" else THIS_YEAR
        code, out, err = run("TSM,NVDA", fake)
        self.assertEqual(code, 2)
        for price in ("333.33", "903.03", "111.11", "901.01"):
            self.assertNotIn(price, out, "有一檔不符時，連涵蓋的那檔也不得印數字")
        self.assertNotIn("G3 通過", out)
        self.assertIn("NVDA: 未涵蓋目標日（回傳 2025-07-14..2025-07-17）", err)
        self.assertIn("1/2 檔沒有涵蓋目標交易日 2026-07-16", err)

    def test_error_or_empty_symbol_also_aborts(self):
        def fake(sym, d1, d2):
            if sym == "BAD":
                raise OSError("HTTP 404")
            return [] if sym == "EMPTY" else THIS_YEAR
        code, out, err = run("TSM,BAD,EMPTY", fake)
        self.assertEqual(code, 2)
        self.assertNotIn("333.33", out)
        self.assertIn("BAD: ERR HTTP 404", err)
        self.assertIn("EMPTY: 無資料", err)
        self.assertIn("2/3 檔沒有涵蓋目標交易日", err)

    def test_zero_symbols_is_not_a_pass(self):
        code, out, err = run(" , ", lambda sym, d1, d2: THIS_YEAR)
        self.assertEqual(code, 2)
        self.assertNotIn("G3 通過", out)
        self.assertIn("零檔不算通過", err)



def chart_payload(closes, stamps):
    return {"chart": {"result": [{"timestamp": stamps, "indicators": {"quote": [{"close": closes}]}}]}}


TARGET_STAMP = int(datetime.datetime(2026, 7, 16, 13, 30, tzinfo=datetime.timezone.utc).timestamp())
PREV_STAMP = TARGET_STAMP - 86400


def run_through_parser(symbols, payload_for):
    """走真正的 fetch() JSON 解析與 main()，只把網路換成假回應。"""
    out, err = io.StringIO(), io.StringIO()
    argv = ["fetch-us-market.py", "--start", "2026-07-14", "--end", "2026-07-17",
            "--expect", "2026-07-16", "--symbols", symbols]

    def fake_urlopen(request, timeout=None):
        sym = request.full_url.split("/chart/")[1].split("?")[0]
        return io.StringIO(json.dumps(payload_for(sym)))

    code = 0
    with mock.patch.object(FETCH.urllib.request, "urlopen", side_effect=fake_urlopen), \
            mock.patch("sys.argv", argv), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        try:
            FETCH.main()
        except SystemExit as exit_:
            code = exit_.code
    return code, out.getvalue(), err.getvalue()


class ClosePriceValidityTest(unittest.TestCase):
    GOOD = chart_payload([321.09, 333.33], [PREV_STAMP, TARGET_STAMP])

    def test_valid_prices_pass_through_the_real_parser(self):
        code, out, _ = run_through_parser("GOOD", lambda sym: self.GOOD)
        self.assertEqual(code, 0)
        self.assertIn("2026-07-16(Thu) = 333.33", out)

    def test_invalid_close_aborts_and_no_symbol_prints_prices(self):
        # json.dumps 會把 nan／inf 寫成 NaN／Infinity，json.load 再讀回 float——跟 Yahoo 壞回應同路徑
        for label, bad in [("NaN", float("nan")), ("Infinity", float("inf")), ("bool", True),
                           ("string", "oops"), ("zero", 0), ("negative", -5.0)]:
            for order in ("GOOD,BAD", "BAD,GOOD"):
                with self.subTest(close=label, order=order):
                    payloads = {"GOOD": self.GOOD, "BAD": chart_payload([300.0, bad], [PREV_STAMP, TARGET_STAMP])}
                    code, out, err = run_through_parser(order, lambda sym: payloads[sym])
                    self.assertEqual(code, 2)
                    for price in ("321.09", "333.33", "300.0", "nan", "inf"):
                        self.assertNotIn(price, out)
                    self.assertNotIn("G3 通過", out)
                    self.assertIn("BAD: ERR", err)
                    self.assertIn("收盤價不合法", err)

    def test_output_boundaries_after_rounding_and_percent(self):
        # raw close 都是有限正數，但印出來的值不是：四捨五入成 0、漲跌幅溢位成 inf
        cases = [("rounds-to-zero", [0.00001, 0.00002], "收盤價四捨五入後不是有限正數"),
                 ("percent-overflow", [0.0001, 1e308], "漲跌幅不是有限數值")]
        for label, closes, message in cases:
            for order in ("GOOD,BAD", "BAD,GOOD"):
                with self.subTest(case=label, order=order):
                    payloads = {"GOOD": self.GOOD, "BAD": chart_payload(closes, [PREV_STAMP, TARGET_STAMP])}
                    code, out, err = run_through_parser(order, lambda sym: payloads[sym])
                    self.assertEqual(code, 2)
                    for printed in ("321.09", "333.33", "= 0.0", "inf"):
                        self.assertNotIn(printed, out)
                    self.assertNotIn("G3 通過", out)
                    self.assertIn(message, err)

if __name__ == "__main__":
    unittest.main()
