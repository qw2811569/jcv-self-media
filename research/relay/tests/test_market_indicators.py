"""以手算的合成資料驗證三個週期、交易日窗與資料截止時間。"""

import json
from datetime import date, timedelta
from decimal import localcontext
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from relaylib.market.indicators import compute_all


CODE = "9991"
AS_OF = "2025-01-31"
BANNED = ("買進", "賣出", "推薦", "建議", "加碼", "減碼", "目標價", "進場", "出場", "停損", "停利")


def row(dataset, day, *, code=CODE, revision=0, available=None, **values):
    stamp = available or day + "T21:30:00+08:00"
    units = {"open": "twd", "high": "twd", "low": "twd", "close": "twd", "volume": "shares",
             "revenue": "twd", "eps": "twd", "pe": "multiple", "pb": "multiple",
             "daytrade_volume": "shares"}
    default = "lots" if dataset in ("inst", "margin", "sbl") else "pct"
    return {"schema": "market-row/v1", "dataset": dataset, "date": day, "code": code,
            "available_at": stamp, "revision": revision,
            "source": {"kind": "fixture", "ref": dataset, "fetched_at": stamp, "raw_sha256": "0" * 64},
            "units": {key: units.get(key, default) for key in values},
            "values": {key: None if value is None else str(value) for key, value in values.items()}}


def sample():
    dates = []
    day = date.fromisoformat(AS_OF)
    while len(dates) < 1260:
        if day.weekday() < 5 and day.isoformat() != "2025-01-29":
            dates.append(day.isoformat())
        day -= timedelta(days=1)
    dates.reverse()
    rows = {name: [] for name in ("price", "price_adj", "inst", "margin", "sbl", "daytrade",
                                  "valuation", "revenue", "tdcc", "fin_q")}
    benchmark, industry = [], []
    for offset, day in enumerate(dates):
        last = day == AS_OF
        benchmark.append(row("index_tr", day, code="TAIEX_TR", close=105 if last else 100))
        industry.append(row("industry_index", day, code="IND_X", close=98 if last else 100))
        rows["valuation"].append(row("valuation", day, pe=20 if last else 30 if offset < 504 else 10,
                                     pb=20 if last else 10 if offset < 504 else 30))
        if offset < 1260 - 252:
            continue
        rows["price_adj"].append(row("price_adj", day, open=102, close=110 if last else 100,
                                     high=130 if offset == 1008 else 120))
        rows["price"].append(row("price", day, close=50, high=76 if last else 60,
                                 low=70 if last else 40, volume=39000 if last else 19000))
        rows["inst"].append(row("inst", day, foreign_net=2 if offset >= 1257 else -1,
                                trust_net=-1, dealer_net=0))
        rows["margin"].append(row("margin", day, margin_balance=offset * 2, short_balance=1500-offset))
        rows["sbl"].append(row("sbl", day, sbl_sell=2 * offset))
    rows["daytrade"] = [row("daytrade", AS_OF, daytrade_volume=3900, daytrade_ratio=None)]
    rows["revenue"] = [row("revenue", "2023-12-01", revenue=80),
                       row("revenue", "2024-10-01", revenue_yoy=10),
                       row("revenue", "2024-11-01", revenue_yoy=16),
                       row("revenue", "2024-12-01", revenue=100, revenue_yoy=None)]
    rows["fin_q"] = [row("fin_q", "2024-06-30", gross_margin=15, eps=2),
                     row("fin_q", "2024-09-30", gross_margin=12, eps="2.125")]
    rows["tdcc"] = [row("tdcc", "2025-01-17", big400_ratio=45, big1000_ratio=30, small50_ratio=20),
                    row("tdcc", "2025-01-24", big400_ratio=48, big1000_ratio=29, small50_ratio=20)]
    return rows, benchmark, industry


ANSWERS = {
    "short.inst_streak": ("3", "up"), "short.trust_streak": ("-5", "down"),
    "short.dealer_streak": ("0", "flat"),
    "short.foreign_volume_pct": ("10.00", "up"), "short.trust_volume_pct": ("-5.00", "down"),
    "short.dealer_volume_pct": ("0.00", "flat"),
    "short.margin_balance_change_1d": ("2", "up"), "short.margin_balance_change_5d": ("10", "up"),
    "short.short_balance_change_1d": ("-1", "down"), "short.short_balance_change_5d": ("-5", "down"),
    "short.sbl_change": ("2", "up"), "short.daytrade_pct": ("10.00", None),
    "short.volume_ratio": ("1.95", "up"), "short.gap": ("2.00", "up"),
    "swing.ret_5d": ("10.00", "up"), "swing.ret_20d": ("10.00", "up"),
    "swing.ret_60d": ("10.00", "up"),
    "swing.relative_index_tr": ("5.00", "up"), "swing.relative_industry_index": ("12.00", "up"),
    "swing.ma_20d": ("9.45", "up"), "swing.ma_60d": ("9.82", "up"),
    "swing.ma_120d": ("9.91", "up"), "swing.high_52w": ("-15.38", "down"),
    "swing.atr_14d": ("20.43", None), "swing.drawdown": ("-8.33", "down"),
    "medium.revenue_yoy": ("25.00", "up"), "medium.revenue_trend": ("15.00", "up"),
    "medium.gross_margin_trend": ("-3.00", "down"), "medium.eps_trend": ("0.13", "up"),
    "medium.pe_pctile_3y": ("100.00", "up"), "medium.pe_pctile_5y": ("60.00", "up"),
    "medium.pb_pctile_3y": ("0.13", "down"), "medium.pb_pctile_5y": ("40.08", "down"),
    "medium.big400_ratio_change": ("3.00", "up"), "medium.big1000_ratio_change": ("-1.00", "down"),
    "medium.small50_ratio_change": ("0.00", "flat"), "medium.rk_num": (None, None),
}


def calculate(rows, benchmark, industry, **kwargs):
    return compute_all(rows, code=CODE, as_of=AS_OF, benchmark_rows=benchmark,
                       industry_rows=industry, **kwargs)


class MarketIndicatorsTest(unittest.TestCase):
    def test_every_indicator_and_determinism(self):
        rows, benchmark, industry = sample()
        payload = {"code": CODE, "rows": [{"eps": "2.125", "sources": []}]}
        output = calculate(rows, benchmark, industry, rk_num=payload)
        self.assertEqual(len(output), len(ANSWERS))
        self.assertEqual({item["id"]: (item["value"], item["direction"]) for item in output}, ANSWERS)
        for item in output:
            self.assertIsNone(item["missing"], item["id"])
            self.assertEqual(item["as_of"], AS_OF + "T23:59:59+08:00")
            self.assertEqual(item["horizon"], item["id"].split(".")[0])
            self.assertEqual(item["ruler"], "market-rulers/v0-provisional")
            self.assertTrue(item["inputs"])
        self.assertEqual(output[-1]["payload"], payload)
        self.assertEqual(output[-1]["inputs"], [{"source": "rk num"}])
        self.assertIsNone(output[-1]["unit"])
        wire = json.dumps(output, ensure_ascii=False).encode()
        with localcontext() as context:
            context.prec = 4
            second = calculate(rows, benchmark, industry, rk_num=payload)
        self.assertEqual(wire, json.dumps(second, ensure_ascii=False).encode())
        self.assertFalse(any(word.encode() in wire for word in BANNED))

    def test_every_indicator_missing(self):
        output = calculate({}, [], None)
        self.assertEqual({item["id"] for item in output}, ANSWERS.keys())
        for item in output:
            self.assertIsNone(item["value"], item["id"])
            self.assertIsNone(item["direction"])
            self.assertEqual(item["missing"], "no_data")

    def test_missing_sessions_periods_and_zero_denominator(self):
        rows, benchmark, industry = sample()
        del rows["price_adj"][-6]
        del rows["revenue"][-2]
        rows["tdcc"][0]["date"] = "2025-01-10"
        rows["price"][-1]["values"]["volume"] = "0"
        rows["valuation"][-8]["values"]["pe"] = None
        output = {item["id"]: item for item in calculate(rows, benchmark, industry[:-1])}
        for name in ("swing.ret_5d", "swing.ma_20d", "medium.revenue_trend",
                     "medium.small50_ratio_change", "swing.relative_industry_index"):
            self.assertEqual(output[name]["missing"], "insufficient_history", name)
        self.assertEqual(output["medium.pe_pctile_3y"]["missing"], "no_data")
        self.assertEqual(output["short.daytrade_pct"]["missing"], "not_applicable")
        self.assertEqual(output["swing.ret_20d"]["value"], "10.00")

    def test_late_row_in_any_input_is_an_error(self):
        for which in ("unused", "benchmark", "industry"):
            with self.subTest(which=which):
                late = [row("inst", AS_OF, available="2025-02-01T00:00:00+08:00")]
                with self.assertRaisesRegex(ValueError, "available_at"):
                    calculate({"unused": late} if which == "unused" else {},
                              late if which == "benchmark" else [], late if which == "industry" else [])

    def test_holiday_and_revision_inputs(self):
        rows, benchmark, industry = sample()
        rows["margin"].insert(0, row("margin", AS_OF, revision=1, margin_balance=2500))
        rows["margin"].append(row("margin", AS_OF, code="9992", revision=2, margin_balance=9999))
        output = {item["id"]: item for item in calculate(rows, benchmark, industry)}
        change = output["short.margin_balance_change_5d"]
        self.assertEqual(change["value"], "-8")
        self.assertEqual([(ref["date"], ref["revision"]) for ref in change["inputs"]],
                         [(AS_OF, 1), ("2025-01-23", 0)])


if __name__ == "__main__":
    unittest.main()
