"""Offline acceptance checks for time boundaries and private market storage."""
import datetime as dt
import contextlib
import io
import json
import socket
import subprocess
import time
import os
from pathlib import Path
import sys
import tempfile
import unittest
from urllib.error import URLError

RELAY = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RELAY))

from relaylib.common import RelayError, TAIPEI
import rk
from relaylib.market import sources
from relaylib.market.calendar import available_at
from relaylib.market.store import MarketStore

CODE = "9991"
DAY = "2026-09-15"
PREV = "2026-09-14"
CLOCK = dt.datetime(2026, 9, 16, 19, tzinfo=TAIPEI)


class MarketTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.market = self.root / "market"
        self.ledger = self.root / "ledger"
        self.store = MarketStore(self.market, offline=True, ledger_dir=self.ledger,
                                 now_fn=lambda: CLOCK)

    def seed(self, dataset, code, date, values, revision=0, available=None):
        path = self.market / "rows" / dataset / code / (date[:4] + ".jsonl")
        path.parent.mkdir(parents=True, exist_ok=True)
        row = {"schema": "market-row/v1", "dataset": dataset, "code": code, "date": date,
               "available_at": available or available_at(dataset, date), "values": values,
               "units": dict.fromkeys(values, "lots"), "revision": revision, "crosscheck": None,
               "source": {"kind": "fixture", "ref": "offline", "fetched_at": CLOCK.isoformat(),
                          "raw_sha256": "1" * 64}}
        with path.open("a") as stream:
            stream.write(json.dumps(row) + "\n")

    def test_industry_snapshot_precedence_and_routing(self):
        code = "0007"
        self.assertIsNone(self.store.industry_of(code, as_of=DAY))
        path = self.market / "industry" / (code + ".json")
        path.parent.mkdir(parents=True)
        nearest = dict(date="2026-09-16", source="twse", market="twse",
                       industry="合成甲", index_code="IND_A")
        entries = [dict(nearest, date="2026-09-20", market="tpex", index_code="IND_B"),
                   dict(nearest, source="finmind", index_code="IND_C"), nearest]
        path.write_text(json.dumps(entries))
        expected = {"industry": "合成甲", "index_code": "IND_A"}
        self.assertEqual(self.store.industry_of(code, as_of=DAY),
                         dict(expected, basis="later_snapshot", snapshot_date="2026-09-16"))
        self.assertEqual(self.store.market_hint[code], "tpex")
        self.assertEqual(self.store.industry_of(code, as_of="2026-09-16T17:29:59+08:00"),
                         dict(expected, basis="later_snapshot", snapshot_date="2026-09-16"))
        self.assertEqual(self.store.industry_of(code, as_of="2026-09-16T17:30:00+08:00"), expected)
        self.assertEqual(self.store.market_hint[code], "twse")

    def test_later_classification_keeps_daily_index_cutoff(self):
        from unittest.mock import Mock
        from relaylib.market import card

        path = self.market / "industry" / "0007.json"
        path.parent.mkdir(parents=True)
        later = "2026-09-16"
        path.write_text(json.dumps([dict(date=later, source="fixture", market="twse",
                                         industry="合成甲", index_code="IND_A")]))
        for date in (PREV, DAY, later):
            self.seed("industry_index", "IND_A", date, {"close": "10"})
        self.seed("industry_index", "IND_A", DAY, {"close": "99"}, 1, later + "T18:00:00+08:00")
        visible = self.store.rows("industry_index", "IND_A", PREV, later, as_of=DAY)
        self.assertEqual([(r["date"], r["revision"]) for r in visible], [(PREV, 0), (DAY, 0)])
        compute = Mock(wraps=card.compute_all)
        card.build_card(self.store, compute, {"stock_code": "0007"}, cutoff=card.cutoff_time(DAY),
                        home=self.root, decks=[], clock=lambda: CLOCK, indicator_datasets=card.rulers.INDICATOR_DATASETS)
        self.assertEqual(compute.call_args.kwargs["industry_rows"], visible)

    def test_release_cutoff_and_revisions(self):
        self.seed("inst", CODE, PREV, {"foreign_net": "1"})
        self.seed("inst", CODE, DAY, {"foreign_net": "2"})
        self.seed("inst", CODE, DAY, {"foreign_net": "3"}, 1, DAY + "T20:00:01+08:00")
        def history(cutoff):
            return [r["values"]["foreign_net"] for r in self.store.rows(
                "inst", CODE, PREV, DAY, as_of=DAY + cutoff)]
        self.assertEqual(history("T17:59+08:00"), ["1"])
        self.assertEqual(history("T18:00+08:00"), ["1"])
        self.assertEqual(history("T19:59:59+08:00"), ["1"])
        self.assertEqual(history("T20:00+08:00"), ["1", "2"])
        self.assertEqual(history(""), ["1", "3"])

    def test_sessions_and_missing_dates(self):
        for day in (PREV, DAY):
            self.seed("index_tr", "TAIEX_TR", day, {"close": "12"})
        self.seed("price", CODE, PREV, {"close": "7"})
        self.assertEqual(self.store.sessions("2026-09-12", DAY, as_of=DAY), [PREV, DAY])
        cov = self.store.coverage("price", CODE, "2026-09-12", DAY, as_of=DAY)
        self.assertEqual(cov, {"have": 1, "expected": 2, "missing_dates": [DAY],
                               "reason": "not_fetched"})

    def test_private_paths(self):
        with self.assertRaises(RelayError):
            MarketStore(RELAY / "bad-market")
        link = self.root / "link"
        link.symlink_to(self.root, target_is_directory=True)
        with self.assertRaises(RelayError):
            MarketStore(link / "cache")
        self.market.mkdir(mode=0o700, exist_ok=True)
        (self.market / "rows").symlink_to(self.root, target_is_directory=True)
        with self.assertRaises(RelayError):
            self.store.rows("inst", CODE, DAY, DAY, as_of=DAY)

    def test_release_schedule(self):
        for ds, time in (("price", "17:30"), ("index_tr", "17:30"), ("inst", "20:00"), ("valuation", "18:00"),
                         ("foreign_hold", "21:00"), ("daytrade", "21:30"),
                         ("margin", "21:30"), ("sbl", "22:30")):
            self.assertEqual(available_at(ds, DAY), DAY + "T" + time + ":00+08:00")
        self.assertEqual(available_at("tdcc", DAY), "2026-09-16T12:00:00+08:00")
        self.assertEqual(available_at("revenue", "2026-12-01"), "2027-01-10T23:59:00+08:00")
        self.assertEqual(available_at("fin_q", "2026-12-31"), "2027-03-31T23:59:00+08:00")
        self.assertEqual(available_at("fin_q", "2026-06-30", "2026-08-01"),
                         "2026-08-01T23:59:00+08:00")

    def test_tpex_release_uses_two_actual_sessions(self):
        self.assertEqual(available_at("daytrade", PREV, market="tpex",
                                    sessions=[PREV, DAY, "2026-09-18"]), "2026-09-18T21:30:00+08:00")
        self.assertIsNone(available_at("daytrade", PREV, market="tpex", sessions=[PREV, DAY]))

    def test_network_crosscheck_cache_and_revision(self):
        close = ["10"]
        clock = [CLOCK]
        def twse(req):
            return 200, json.dumps({"stat": "OK", "fields": ["日期", "收盤價"], "data": [
                ["115/09/15", close[0]]]}).encode()
        def finmind(req):
            return 200, json.dumps({"status": 200, "data": [
                {"stock_id": CODE, "date": DAY, "close": 11}]}).encode()
        store = MarketStore(self.market, ledger_dir=self.ledger, finmind_env_file="injected",
                            transports={"twse": twse, "finmind": finmind}, now_fn=lambda: clock[0])
        store.market_hint[CODE] = "twse"
        row, = store.rows("price", CODE, DAY, DAY, as_of=DAY)
        self.assertEqual(row["values"]["close"], "10")
        self.assertEqual(row["crosscheck"]["fields_differ"], ["close"])
        receipt, = (self.market / "receipts").glob("*-crosscheck-*.json")
        self.assertEqual(json.loads(receipt.read_bytes())["differences"], {"close": ["10", "11"]})
        self.assertTrue((self.market / "raw" / row["source"]["raw_sha256"]).is_file())
        calls = dict(store.client.counts)
        self.assertEqual(store.rows("price", CODE, DAY, DAY, as_of=DAY), [row])
        self.assertEqual(calls, store.client.counts)
        close[0] = "12"
        clock[0] += dt.timedelta(days=1)
        updated, = store.rows("price", CODE, DAY, DAY, as_of=clock[0].isoformat())
        self.assertEqual(updated["available_at"], updated["source"]["fetched_at"])
        self.assertEqual((updated["revision"], updated["values"]["close"]), (1, "12"))
        self.assertEqual(store.rows("price", CODE, DAY, DAY, as_of=DAY), [row])
        self.assertEqual(len(store._history("price", CODE, DAY, DAY)), 2)
        self.assertEqual(self.market.stat().st_mode & 0o777, 0o700)
        self.assertTrue(all(path.stat().st_mode & 0o777 == 0o600 for path in self.market.rglob("*") if path.is_file()))

    def test_cli_exits_and_output_vocabulary(self):
        forbidden = ("買進", "賣出", "推薦", "建議", "加碼", "減碼", "目標價", "進場", "出場", "停損", "停利")
        def invoke(client, *args):
            def factory(path, **kwargs):
                return client
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                rc = rk.main(["--home", str(self.root / "home"), "market", *args, "--json"],
                             pins_path=None, market_factory=factory)
            self.assertFalse(any(word in out.getvalue() for word in forbidden))
            return rc, json.loads(out.getvalue())

        def blocked(req):
            return 403, b""
        store = MarketStore(self.market, ledger_dir=self.ledger, transports={"twse": blocked}, now_fn=lambda: CLOCK)
        rc, report = invoke(store, "fetch", CODE, "--as-of", DAY, "--days", "2")
        self.assertEqual((rc, report["code"]), (42, "market_source_blocked"))
        cap = MarketStore(self.root / "other", ledger_dir=self.root / "cap", now_fn=lambda: CLOCK)
        ledger = cap.client._ledger("twse")
        ledger.path.write_text(json.dumps({"schema": sources.fetch.LEDGER_SCHEMA, "date": ledger.date,
                                           "count": 100, "blocked": None}))
        rc, report = invoke(cap, "fetch", CODE, "--as-of", DAY, "--days", "2")
        self.assertEqual((rc, report["code"]), (43, "market_daily_cap"))
        maintenance = MarketStore(self.market, ledger_dir=self.ledger, finmind_env_file="injected",
                                  now_fn=lambda: dt.datetime(2026, 9, 20, 3, tzinfo=TAIPEI))
        rc, report = invoke(maintenance, "fetch", CODE, "--as-of", DAY, "--days", "2")
        self.assertEqual((rc, report["code"]), (3, "finmind_maintenance"))
        self.assertEqual(invoke(store, "status")[0], 0)

    def test_shared_ledger_across_processes(self):
        # Three interpreters contend for two source slots.
        # The transport appends its monotonic timestamp, without any network access.
        code = """
import sys,time
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from relaylib.market import sources
from relaylib.common import RelayError
from datetime import datetime
clock=lambda: datetime.fromisoformat('2026-09-16T19:00:00+08:00')
root=Path(sys.argv[2])
def transport(req):
    with (root/'times').open('a') as out:
        out.write(str(time.monotonic())+chr(10))
    return 200, b'{"data":[],"status":200}'
sources.LIMITS['finmind']=(2,0.15)
client=sources.Client('injected',{'finmind':transport},root/'shared',clock)
try: client.get(sources.finmind('TaiwanStockPrice','9991','2026-09-15','2026-09-15',''))
except RelayError as err:
    sys.exit(43 if err.code=='market_daily_cap' else 2)
"""
        children = [subprocess.Popen([sys.executable, "-c", code, str(RELAY), str(self.root)]) for _ in range(3)]
        self.assertEqual(sorted(p.wait() for p in children), [0, 0, 43])
        times = [float(v) for v in (self.root / "times").read_text().splitlines()]
        self.assertGreaterEqual(times[1] - times[0], 0.14)

    def test_market_source_error_reasons(self):
        cases = [
            ("twse", "STOCK_DAY", TimeoutError("private"), "timeout"),
            ("twse", "STOCK_DAY", URLError(TimeoutError("private")), "timeout"),
            ("twse", "STOCK_DAY", socket.timeout("private"), "timeout"),
            ("twse", "STOCK_DAY", URLError(socket.timeout("private")), "timeout"),
            ("twse", "STOCK_DAY", OSError("private"), "network"),
            ("twse", "STOCK_DAY", ValueError("private"), "network"),
            ("twse", "STOCK_DAY", (500, b"private"), "http_500"),
            ("twse", "STOCK_DAY", (200, b"x" * (32 * 1024 * 1024 + 1)), "response_too_large"),
            ("twse", "STOCK_DAY", (200, b"{"), "parse"),
            ("twse", "STOCK_DAY", (200, b"null"), "shape"),
            ("twse", "STOCK_DAY", (200, b'{"stat":"OK"}'), "shape"),
            ("twse", "STOCK_DAY", (200, b'{"tables":[null]}'), "shape"),
            ("tpex", "tradingStock", (200, b'{"stat":"private"}'), "stat"),
            ("tdcc", "1-5", (200, b"\xff"), "parse"),
            ("tdcc", "1-5", (200, '資料日期,證券代號\n"unterminated'.encode()), "parse"),
            ("tdcc", "1-5", (200, b"wrong,header"), "shape"),
            ("finmind", "TaiwanStockPrice", (200, b'[]'), "shape"),
            ("finmind", "TaiwanStockPrice", (200, b'{"status":400}'), "finmind_status_400"),
            ("finmind", "TaiwanStockPrice", (200, b'{"status":"400"}'), "finmind_status_other"),
            ("finmind", "TaiwanStockPrice", (200, b'{"status":true}'), "finmind_status_other"),
            ("finmind", "TaiwanStockPrice", (200, b'{"status":200,"data":{}}'), "finmind_data"),
        ]
        for i, (kind, endpoint, result, reason) in enumerate(cases):
            with self.subTest(case=i, reason=reason):
                def transport(req):
                    if isinstance(result, Exception):
                        raise result
                    return result
                client = sources.Client(None, {kind: transport}, self.ledger / str(i), lambda: CLOCK)
                req = sources.Request(kind, endpoint, "https://example.invalid", {"code": "0001"}, DAY)
                with self.assertRaises(RelayError) as caught:
                    raw = client.get(req)
                    list(sources.records(req, raw, "tdcc" if kind == "tdcc" else "price", "0001"))
                self.assertEqual(caught.exception.code, "market_source_error")
                self.assertEqual(caught.exception.detail, f"{endpoint}: {reason}")

    def test_market_source_error_excludes_finmind_message(self):
        def transport(req):
            return 200, b'{"status":402,"msg":"private explanation"}'
        store = MarketStore(self.market, ledger_dir=self.ledger, finmind_env_file="injected",
                            transports={"finmind": transport}, now_fn=lambda: CLOCK)
        with self.assertRaises(RelayError) as caught:
            store.rows("price", "0001", DAY, DAY, as_of=DAY)
        self.assertEqual(caught.exception.code, "market_source_error")
        self.assertEqual(caught.exception.detail, "TaiwanStockPrice: finmind_status_402")
        self.assertNotIn("private explanation", caught.exception.detail)
        self.assertEqual(store.errors, {("price", "0001")})

    def test_market_source_error_rewrap_preserves_detail_or_code(self):
        for i, detail in enumerate(("STOCK_DAY: network", "")):
            with self.subTest(detail=detail):
                def transport(req):
                    raise RelayError("transport_error", detail)
                store = MarketStore(self.market, ledger_dir=self.ledger / str(i),
                                    transports={"twse": transport}, now_fn=lambda: CLOCK)
                with self.assertRaises(RelayError) as caught:
                    store.rows("price", "0001", DAY, DAY, as_of=DAY)
                self.assertEqual(caught.exception.code, "market_source_error")
                self.assertEqual(caught.exception.detail, detail or "transport_error")
                self.assertEqual(store.errors, {("price", "0001")})

    def test_first_source_error_stops_before_other_requests(self):
        calls = []
        def unauthorized(req):
            calls.append(req.kind)
            return 401, b""
        def unexpected(req):
            self.fail("unexpected second request")
        store = MarketStore(self.market, finmind_env_file="injected", ledger_dir=self.ledger,
                            transports={"finmind": unauthorized, "twse": unexpected}, now_fn=lambda: CLOCK)
        with self.assertRaisesRegex(RelayError, "market_source_error.*401"):
            store.rows("price", CODE, DAY, DAY, as_of=DAY)
        self.assertEqual(calls, ["finmind"])
        self.assertEqual(sum(store.client.counts.values()), 1)

    def test_no_credentials_and_offline_behavior(self):
        store = MarketStore(self.market, ledger_dir=self.ledger, now_fn=lambda: CLOCK)
        with self.assertRaisesRegex(RelayError, "finmind_token_missing"):
            store.rows("price_adj", CODE, DAY, DAY, as_of=DAY)
        self.assertEqual(sum(store.client.counts.values()), 0)
        self.assertEqual(self.store.rows("price_adj", CODE, DAY, DAY, as_of=DAY), [])
        self.assertEqual(self.store.coverage("price_adj", CODE, DAY, DAY, as_of=DAY)["reason"], "not_fetched")

    def test_sources_parse_daily_monthly_weekly_and_quarterly_tables(self):
        def source_rows(ds, kind, endpoint, data, code=CODE):
            request = sources.Request(kind, endpoint, "", {}, DAY)
            raw = json.dumps(data, ensure_ascii=False).encode()
            return list(sources.records(request, raw, ds, code))
        def fm(ds, fields):
            row, = source_rows(ds, "finmind", sources.FM[ds], {"data": [
                dict({"stock_id": CODE, "date": DAY}, **fields)]})
            return row[1]
        def table(ds, keys, cells, code=CODE, kind="twse"):
            doc = {"stat": "ok", "date": DAY.replace("-", ""), "tables": [{"fields": keys, "data": [cells]}]}
            row, = source_rows(ds, kind, "fixture", doc, code)
            return row[1]
        p = table("price", ["日 期", "成交張數", "成交仟元", "收盤"], ["115/9/15", "2", "3", "5"], kind="tpex")
        self.assertEqual((p["volume"], p["turnover"], p["close"]), ("2000", "3000", "5"))
        self.assertEqual(fm("price_adj", {"open": 3, "max": 4, "min": 1, "close": 2})["high"], "4")
        self.assertEqual(table("index_tr", ["日　期", "發行量加權股價報酬指數"], ["115/9/15", "1,234.00"], "TAIEX_TR"), {"close": "1234"})
        self.assertEqual(table("industry_index", ["類股名稱", "收市"], ["半導體業", "10"],
                               sources.industry_code("tpex", "半導體業"), kind="tpex"), {"close": "10"})
        self.assertEqual(table("inst", ["證券代號", "投信買賣超股數"], [CODE, "-1,200"])["trust_net"], "-1.2")
        self.assertEqual(fm("margin", {"MarginPurchaseTodayBalance": 7, "MarginPurchaseYesterdayBalance": 2})["margin_change"], "5")
        self.assertEqual(table("sbl", ["代號", "當日賣出", "當日餘額"], [CODE, "1,500", "2,000"]),
                         {"sbl_sell": "1.5", "sbl_balance": "2"})
        self.assertEqual(fm("sbl", {"SBLShortSalesCurrentDayBalance": 102}), {"sbl_sell": None, "sbl_balance": "0.102"})
        self.assertEqual(table("daytrade", ["證券代號", "當日沖銷交易成交股數"], [CODE, "200"])["daytrade_volume"], "200")
        self.assertEqual(fm("foreign_hold", {"ForeignInvestmentSharesRatio": 5})["foreign_ratio"], "5")
        self.assertEqual(fm("valuation", {"PER": -3, "PBR": 2}), {"pe": None, "pb": "2", "dividend_yield": None})
        holdings = [{"stock_id": CODE, "date": DAY, "HoldingSharesLevel": str(i), "people": 2, "percent": 1}
                    for i in range(1, 16)]
        for endpoint in ("1-5", sources.FM["tdcc"]):
            ref = sources.Request("tdcc", endpoint, "", {}).ref
            for boundary in ("big400_ratio>=400001shares", "big1000_ratio>=1000001shares", "small50_ratio<=50000shares"):
                self.assertIn(boundary, ref)
        h, = source_rows("tdcc", "finmind", "fixture", {"data": holdings})
        self.assertEqual(h[1], {"holders_total": "30", "small50_ratio": "8", "big400_ratio": "4", "big1000_ratio": "1"})
        rev, = source_rows("revenue", "finmind", "fixture", {"data": [
            {"stock_id": CODE, "date": "2026-09-01", "revenue_year": 2026, "revenue_month": 8, "revenue": 8}]})
        self.assertEqual((rev[0], rev[1]["revenue"]), ("2026-08-01", "8"))
        q, = source_rows("fin_q", "finmind", "fixture", {"data": [
            {"stock_id": CODE, "date": "2026-06-30", "type": k, "value": v}
            for k, v in (("EPS", 5), ("Revenue", 200), ("GrossProfit", 60))]})
        self.assertEqual(q[1], {"eps": "5", "revenue": "200", "gross_profit": "60", "gross_margin": "30"})

    def test_market_directory_order_and_plain_text_output(self):
        from unittest.mock import patch
        fallback = self.root / "home"
        explicit = self.root / "explicit"
        with patch.dict(os.environ, RK_HOME=str(fallback), RK_MARKET_DIR=str(self.market)):
            self.assertEqual(MarketStore(None).root, self.market)
            self.assertEqual(MarketStore(explicit).root, explicit)
            del os.environ["RK_MARKET_DIR"]
            self.assertEqual(MarketStore(None).root, fallback / "market")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(rk.main(["market", "status", "--market-dir", str(self.market)],
                                     pins_path=None, ledger_dir=self.ledger), 0)
        for word in ("買進", "賣出", "推薦", "建議", "加碼", "減碼", "目標價", "進場", "出場", "停損", "停利"):
            self.assertNotIn(word, out.getvalue())

    def test_final_tpex_daily_from_store(self):
        from unittest.mock import patch
        sessions = [PREV, DAY, "2026-09-18"]
        def response(req):
            if req.endpoint == "MFI94U":
                data = {"stat": "OK", "fields": ["日期", "發行量加權股價報酬指數"],
                        "data": [[d, "25"] for d in sessions]}
            elif req.endpoint == "stat":
                self.assertEqual(req.date, PREV)
                return 200, (RELAY / "tests/fixtures/market/tpex-intraday.json").read_bytes()
            else:
                self.fail(req.endpoint)
            return 200, json.dumps(data).encode()
        clock = dt.datetime(2026, 9, 18, 22, tzinfo=TAIPEI)
        online = MarketStore(self.market, ledger_dir=self.ledger, now_fn=lambda: clock,
                             transports={"twse": response, "tpex": response})
        online.market_hint[CODE] = "tpex"
        with patch.dict(sources.LIMITS, twse=(100, 0), tpex=(100, 0)):
            for cutoff in ("2026-09-18T21:29:59+08:00", "2026-09-18T21:30:00+08:00"):
                rows = online.rows("daytrade", CODE, PREV, DAY, as_of=cutoff)
                if "21:29" in cutoff:
                    self.assertEqual(rows, [])
                else:
                    self.assertEqual([(r["date"], r["values"]["daytrade_volume"]) for r in rows], [(PREV, "1200")])
                    self.assertIn("unit-check_2026-12-23", rows[0]["source"]["ref"])
                    self.assertNotIn("unit_unconfirmed", rows[0]["source"]["ref"])
            coverage = online.coverage("daytrade", CODE, PREV, DAY, as_of=clock.isoformat())
            self.assertEqual(coverage["expected"], 1)
            self.assertEqual(coverage["missing_dates"], [])

    def test_no_mixed_adjustment_basis(self):
        from unittest.mock import patch
        phase = [1]
        def source(req):
            price = 100 if phase[0] == 1 else 50
            data = [{"stock_id": CODE, "date": d, "close": price} for d in (PREV, DAY)
                    if req.params["start_date"] <= d <= req.params["end_date"]]
            return 200, json.dumps({"status": 200, "data": data}).encode()
        online = MarketStore(self.market, ledger_dir=self.ledger, now_fn=lambda: CLOCK,
                             finmind_env_file="injected", transports={"finmind": source})
        with patch.dict(sources.LIMITS, finmind=(300, 0)):
            row, = online.rows("price_adj", CODE, PREV, PREV, as_of=PREV)
            self.assertEqual(row["values"]["close"], "100")
            phase[0] = 2
            rows = online.rows("price_adj", CODE, PREV, DAY, as_of=CLOCK.isoformat())
            self.assertEqual([r["values"]["close"] for r in rows], ["50", "50"])
            self.assertEqual(self.store.rows("price_adj", CODE, PREV, PREV, as_of=PREV), [row])
            before = self.store.rows("price_adj", CODE, PREV, DAY, as_of=DAY)
            self.assertLessEqual(len({r["values"]["close"] for r in before}), 1)
            self.assertEqual(online.client.counts["finmind"], 2)
            self.assertEqual(online.rows("price_adj", CODE, PREV, DAY, as_of=CLOCK.isoformat()), rows)
            self.assertEqual(online.client.counts["finmind"], 2)

    def test_unknown_units_remain_missing(self):
        self.seed("index_tr", "TAIEX_TR", DAY, {"close": "100"})
        self.seed("sbl", CODE, DAY, {"sbl_sell": None, "sbl_balance": None})
        path = self.market / "rows" / "sbl" / CODE / (DAY[:4] + ".jsonl")
        row = json.loads(path.read_bytes())
        row["source"]["ref"] = "TaiwanDailyShortSaleBalances#sbl_sell=unit_unconfirmed,sbl_balance=unit_unconfirmed"
        path.write_text(json.dumps(row) + "\n")
        self.assertEqual(self.store.coverage("sbl", CODE, DAY, DAY, as_of=DAY)["reason"], "unit_unconfirmed")

    def test_300_sessions_share_one_official_month_and_repeat_offline(self):
        from unittest.mock import patch
        from relaylib.market.store import fetch_company
        calls = []
        def transport(req):
            calls.append((req.kind, req.endpoint, req.params.copy()))
            if req.kind == "tdcc":
                return 200, "資料日期,證券代號,持股分級,人數,股數,占集保庫存數比例%\n".encode()
            if req.kind == "finmind":
                symbol = req.params.get("data_id")
                rows = []
                if req.endpoint in ("TaiwanStockPrice", "TaiwanStockPriceAdj", "TaiwanStockTotalReturnIndex"):
                    from relaylib.market.calendar import dates, day
                    for d in dates(req.params["start_date"], req.params["end_date"]):
                        if day(d).weekday() < 5:
                            rows.append({"stock_id": symbol, "date": d, "close": "10", "price": "10"})
                body = {"status": 200, "data": rows}
            elif req.endpoint == "t187ap03_L":
                body = [{"公司代號": CODE, "產業別": "24", "出表日期": PREV}]
            elif req.kind == "mops" or req.endpoint in ("mopsfin_t187ap03_O", "tpex_reward_index"):
                body = []
            else:
                body = {"stat": "OK", "date": DAY.replace("-", ""), "fields": ["日期"], "data": []}
            return 200, json.dumps(body).encode()
        with patch.dict(sources.LIMITS, {kind: (100, 0) for kind in sources.LIMITS}):
            for run in (1, 2):
                store = MarketStore(self.market, ledger_dir=self.ledger, now_fn=lambda: CLOCK,
                                    finmind_env_file="injected", transports=dict.fromkeys(sources.LIMITS, transport))
                store.home = self.root / "empty-home"
                before = len(calls)
                report, rc = fetch_company(store, CODE, DAY, 300, DAY)
                self.assertEqual(rc, 0)
                self.assertEqual(report["sessions"], 300)
                if run == 1:
                    self.assertLessEqual(sum(1 for kind, _, _ in calls if kind != "finmind"), 16)
                    for endpoint in ("MFI94U", "STOCK_DAY"):
                        queried = [params["date"] for _, name, params in calls if name == endpoint]
                        self.assertEqual(queried, [DAY[:7].replace("-", "") + "01"])
                else:
                    self.assertEqual(calls[before:], [])

    def test_otc_scope_and_official_ohlc_are_independently_auditable(self):
        from unittest.mock import patch
        def reply(req):
            if req.kind == "finmind":
                body = {"status": 200, "data": [{"date": DAY, "stock_id": CODE, "close": "9",
                                                  "Trading_Volume": 1200000, "Trading_money": 12345678}]}
            else:
                body = {"stat": "ok", "fields": ["日 期", "成交張數", "成交仟元", "收盤"],
                        "data": [[DAY, "333", "3210", "9"]]}
            return 200, json.dumps(body).encode()
        with patch.dict(sources.LIMITS, finmind=(300, 0), tpex=(100, 0)):
            for paired in (False, True):
                root = self.root / ("paired" if paired else "official")
                online = MarketStore(root, now_fn=lambda: CLOCK, ledger_dir=self.ledger,
                                     finmind_env_file="injected" if paired else None,
                                     transports={"finmind": reply, "tpex": reply})
                online.market_hint[CODE] = "tpex"
                row, = online.rows("price", CODE, DAY, DAY, as_of=DAY)
                self.assertEqual(row["source"]["volume_scope"], "incl_block" if paired else "excl_block")
                self.assertEqual(row["values"]["volume"], "1200000" if paired else "333000")
                self.assertEqual(online.differences, 0)
                if paired:
                    self.assertTrue(row["crosscheck"]["equal"])
                    path, = (root / "receipts").glob("*crosscheck*.json")
                    receipt = json.loads(path.read_bytes())
                    self.assertEqual(set(receipt["scope_difference"]), {"volume", "turnover"})
                    self.assertEqual(receipt["official_minus_finmind"]["volume"], "-867000")
                    self.assertEqual(receipt["official_reported_values"], {"volume": "333", "turnover": "3210"})

    def test_legacy_volume_scope_is_unknown_without_mutating_cache(self):
        self.seed("price", CODE, DAY, {"close": "12", "volume": "250"})
        path = self.market / "rows" / "price" / CODE / (DAY[:4] + ".jsonl")
        original = path.read_bytes()
        row, = self.store.rows("price", CODE, DAY, DAY, as_of=DAY)
        self.assertEqual(row["source"]["volume_scope"], "unknown")
        self.assertEqual(row["values"]["volume"], "250")
        self.assertEqual(path.read_bytes(), original)
        self.assertEqual(sum(self.store.client.counts.values()), 0)

    def test_legacy_board_units_read_offline_without_changing_revisions(self):
        def legacy(dataset, kind, ref, values, code=CODE):
            self.seed(dataset, code, DAY, values)
            path = self.market / "rows" / dataset / code / (DAY[:4] + ".jsonl")
            row = json.loads(path.read_bytes())
            row["source"].update(kind=kind, ref=ref)
            row["units"] = sources.UNITS[dataset]
            path.write_text(json.dumps(row) + "\n")
            return path

        self.seed("index_tr", "TAIEX_TR", DAY, {"close": "12"})
        legacy("price", "tpex", "tradingStock", {"close": "12"})
        legacy("price", "twse", "STOCK_DAY", {"close": "12"}, code="9992")
        cases = [
            ("inst", "tpex", "dailyTrade", {"trust_net": "8"}, {"trust_net": None}, CODE),
            ("margin", "finmind", "TaiwanStockMarginPurchaseShortSale#margin_balance,margin_change=lots;short_balance,short_change=unit_unconfirmed",
             {"margin_balance": "12"}, {"margin_balance": None}, CODE),
            ("daytrade", "finmind", "TaiwanStockDayTrading", {"daytrade_volume": "1000"}, {"daytrade_volume": None}, CODE),
            ("sbl", "twse", "TWT93U#sbl_sell=shares,sbl_balance=shares", {"sbl_sell": "7", "sbl_balance": "8"},
             {"sbl_sell": "7", "sbl_balance": "8"}, "9992"),
            ("inst", "finmind", "TaiwanStockInstitutionalInvestorsBuySell", {"trust_net": "8"}, {"trust_net": "8"}, "9992"),
        ]
        for dataset, kind, ref, values, expected, code in cases:
            with self.subTest(dataset=dataset, kind=kind):
                path = legacy(dataset, kind, ref, values, code)
                original = path.read_bytes()
                row, = self.store.rows(dataset, code, DAY, DAY, as_of=DAY)
                self.assertEqual(row["values"], expected)
                self.assertEqual(row["revision"], 0)
                if None in expected.values():
                    self.assertIn("unit_unconfirmed", row["source"]["ref"])
                    self.assertEqual(self.store.coverage(dataset, code, DAY, DAY, as_of=DAY)["reason"], "unit_unconfirmed")
                elif dataset == "sbl" and code == "9992":
                    self.assertIn("unit-check_2026-12-23", row["source"]["ref"])
                    self.assertNotIn("unit_unconfirmed", row["source"]["ref"])
                else:
                    self.assertIn("unit-check_2026-12-13_n2", row["source"]["ref"])
                self.assertEqual(path.read_bytes(), original)
        self.assertEqual(sum(self.store.client.counts.values()), 0)

    def test_board_specific_units(self):
        example = {"sbl_sell": "7", "sbl_balance": "8.25"}
        for market in ("twse", "tpex"):
            fields, meta = sources.row_evidence("sbl", example, {"kind": "finmind", "ref": "fixture"}, market)
            self.assertEqual(fields, {"sbl_sell": "7", "sbl_balance": "8.25"})
            self.assertIn("unit-check_2026-12-23", meta["ref"])
            self.assertNotIn("unit_unconfirmed", meta["ref"])
        fields, meta = sources.row_evidence("sbl", example, {"kind": "finmind", "ref": "fixture"}, None)
        self.assertEqual(fields, {"sbl_sell": None, "sbl_balance": None})
        self.assertIn("unit_unconfirmed", meta["ref"])

    def test_completed_tpex_range_does_not_retry_unpublished_tail(self):
        from unittest.mock import patch
        days = [PREV, DAY, "2026-09-16", "2026-09-17"]
        now = dt.datetime(2026, 9, 17, 22, tzinfo=TAIPEI)
        calls = []
        def reply(req):
            calls.append(req.endpoint)
            if req.endpoint == "TaiwanStockTotalReturnIndex":
                data = [{"date": d, "stock_id": "TAIEX", "price": 20} for d in days]
            elif req.endpoint == "TaiwanStockDayTrading":
                data = [{"date": PREV, "stock_id": CODE, "Volume": 20}]
            elif req.endpoint == "MFI94U":
                return 200, json.dumps({"stat": "OK", "fields": ["日期", "發行量加權股價報酬指數"],
                                        "data": [[d, 20] for d in days]}).encode()
            else:
                return 200, json.dumps({"stat": "ok", "date": req.date, "fields": ["證券代號"], "data": []}).encode()
            return 200, json.dumps({"status": 200, "data": data}).encode()
        with patch.dict(sources.LIMITS, {kind: (100, 0) for kind in sources.LIMITS}):
            for run in (1, 2):
                before = len(calls)
                store = MarketStore(self.market, now_fn=lambda: now, ledger_dir=self.ledger,
                                    finmind_env_file="injected", transports=dict.fromkeys(sources.LIMITS, reply))
                store.market_hint[CODE] = "tpex"
                result = store.coverage("daytrade", CODE, PREV, days[-1], as_of=now.isoformat())
                self.assertEqual(result["expected"], 2)
                self.assertEqual(result["missing_dates"], [DAY])
                self.assertEqual(result["gap_counts"], {"awaiting_final": 2, "source_missing": 1, "not_fetched": 0})
                if run == 2:
                    self.assertEqual(before, len(calls))

    def test_unit_check_pairs_raw_stock_and_date_and_only_emits_counts(self):
        from relaylib.market.store import digest, packed, save
        self.seed("sbl", CODE, DAY, {"sbl_sell": None, "sbl_balance": None})
        def cached(endpoint, kind, body):
            raw = json.dumps(body).encode()
            sha = digest(raw)
            save(self.market / "raw" / sha, raw)
            save(self.market / "requests" / (sha + ".json"), packed({
                "kind": kind, "ref": endpoint + "?fixture=1", "raw_sha256": sha, "fetched_at": CLOCK.isoformat()}))
        cached("TWT93U", "twse", {"stat": "OK", "date": DAY, "fields": ["代號", "今日餘額", "當日賣出", "當日餘額"],
                                  "data": [[CODE, "2000", "1500", "2100"], ["9992", "9000", "5000", "8000"]]})
        cached(sources.FM["sbl"], "finmind", {"status": 200, "data": [
            {"date": DAY, "stock_id": CODE, "MarginShortSalesCurrentDayBalance": 2,
             "SBLShortSalesShortSales": 1500, "SBLShortSalesCurrentDayBalance": 0},
            {"date": PREV, "stock_id": CODE, "MarginShortSalesCurrentDayBalance": 2}]})
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            rc = rk.main(["market", "unit-check", "--market-dir", str(self.market), "--json"])
        self.assertEqual(rc, 0)
        report = json.loads(out.getvalue())
        def counts(field):
            return report["TWT93U." + field + " / TaiwanDailyShortSaleBalances." + field]
        self.assertEqual(counts("short_balance")["near_1000"], 1)
        self.assertEqual(counts("sbl_sell")["near_1"], 1)
        self.assertEqual(counts("sbl_balance")["zero_denominator"], 1)
        self.assertEqual(counts("short_balance")["paired"], 1)
        self.assertNotIn(CODE, out.getvalue())
        self.assertNotIn(DAY, out.getvalue())
        self.assertNotIn("2100", out.getvalue())
        self.assertTrue(all(type(n) is int for group in report.values() for n in group.values()))

    def test_unit_check_otc_pairs_and_no_leaks(self):
        from relaylib.market.store import digest, packed, save
        code = "0011"
        self.seed("sbl", code, DAY, {"sbl_sell": None, "sbl_balance": None})

        def cached(endpoint, kind, body):
            raw = json.dumps(body, ensure_ascii=False).encode()
            sha = digest(raw)
            save(self.market / "raw" / sha, raw)
            save(self.market / "requests" / (sha + ".json"), packed({
                "kind": kind, "ref": endpoint + "?fixture=1", "raw_sha256": sha, "fetched_at": CLOCK.isoformat()}))

        repeated = ["證券代號", "證券名稱",
                    "買進股數", "賣出股數", "買賣超股數",
                    "買進股數", "賣出股數", "買賣超股數",
                    "買進股數", "賣出股數", "買賣超股數",
                    "買進股數", "賣出股數", "買賣超股數",
                    "買進股數", "賣出股數", "買賣超股數",
                    "買進股數", "賣出股數", "買賣超股數",
                    "買進股數", "賣出股數", "買賣超股數",
                    "三大法人買賣超股數合計"]
        inst_row = [code, "合成丙"] + ["111"] * 21 + ["4500"]
        cached("dailyTrade", "tpex", {"stat": "ok", "date": DAY.replace("-", "/"),
                                      "tables": [{"fields": repeated, "data": [inst_row]}]})
        cached("tpex_mainboard_margin_balance", "tpex", [
            {"Date": "1150915", "SecuritiesCompanyCode": code,
             "MarginPurchaseBalance": "312", "MarginPurchaseBalancePreviousDay": "300",
             "ShortSaleBalance": "17", "ShortSaleBalancePreviousDay": "15"}])
        cached("tpex_margin_sbl", "tpex", [
            {"Date": "1150915", "SecuritiesCompanyCode": code,
             "SecuritiesBorrowingSale": "2400",
             "SecuritiesBorrowingBalanceOfTheMarketDay": "8600",
             "SaleBalanceOfTheMarketDay": "17000"}])
        cached("stat", "tpex", {"stat": "ok", "date": DAY.replace("-", ""),
                                "tables": [{"title": "", "fields": ["證券代號", "證券名稱", "當日沖銷交易成交股數"],
                                            "data": [[code, "合成丙", "13,200"]]}]})
        cached(sources.FM["inst"], "finmind", {"status": 200, "data": [
            {"date": DAY, "stock_id": code, "name": "Foreign_Investor", "buy": 3000, "sell": 1000},
            {"date": DAY, "stock_id": code, "name": "Foreign_Dealer_Self", "buy": 0, "sell": 0},
            {"date": DAY, "stock_id": code, "name": "Investment_Trust", "buy": 2000, "sell": 500},
            {"date": DAY, "stock_id": code, "name": "Dealer_self", "buy": 1000, "sell": 0},
            {"date": DAY, "stock_id": code, "name": "Dealer_Hedging", "buy": 0, "sell": 0}]})
        cached(sources.FM["margin"], "finmind", {"status": 200, "data": [
            {"date": DAY, "stock_id": code, "MarginPurchaseTodayBalance": 312, "ShortSaleTodayBalance": 17}]})
        cached(sources.FM["sbl"], "finmind", {"status": 200, "data": [
            {"date": DAY, "stock_id": code, "MarginShortSalesCurrentDayBalance": 17,
             "SBLShortSalesShortSales": 2400, "SBLShortSalesCurrentDayBalance": 8600}]})
        cached(sources.FM["daytrade"], "finmind", {"status": 200, "data": [
            {"date": DAY, "stock_id": code, "Volume": 13200}]})

        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            rc = rk.main(["market", "unit-check", "--market-dir", str(self.market), "--json"])
        self.assertEqual(rc, 0)
        text = out.getvalue()
        report = json.loads(text)
        expected = {
            "dailyTrade.total_net / TaiwanStockInstitutionalInvestorsBuySell.total_net": "near_1",
            "tpex_mainboard_margin_balance.margin_balance / TaiwanStockMarginPurchaseShortSale.margin_balance": "near_1",
            "tpex_mainboard_margin_balance.short_balance / TaiwanStockMarginPurchaseShortSale.short_balance": "near_1",
            "tpex_margin_sbl.sbl_sell / TaiwanDailyShortSaleBalances.sbl_sell": "near_1",
            "tpex_margin_sbl.sbl_balance / TaiwanDailyShortSaleBalances.sbl_balance": "near_1",
            "tpex_margin_sbl.short_balance / tpex_mainboard_margin_balance.short_balance": "near_1000",
            "tpex_margin_sbl.short_balance / TaiwanStockMarginPurchaseShortSale.short_balance": "near_1000",
            "stat.daytrade_volume / TaiwanStockDayTrading.daytrade_volume": "near_1",
        }
        for pair, bucket in expected.items():
            with self.subTest(pair=pair):
                self.assertIn(pair, report)
                self.assertEqual(report[pair]["paired"], 1)
                self.assertEqual(report[pair][bucket], 1)
                self.assertEqual(report[pair]["other"], 0)
        for group in report.values():
            self.assertEqual(group["other"], 0)
            self.assertTrue(all(type(n) is int for n in group.values()))
        for secret in (code, DAY, "1150915", "4500", "312", "2400", "8600", "17000", "13200"):
            self.assertNotIn(secret, text)

    def test_otc_four_datasets_paired_and_finmind_only(self):
        from unittest.mock import patch
        code = "0012"
        sessions = [PREV, DAY, "2026-09-16", "2026-09-17"]
        clock = dt.datetime(2026, 9, 17, 22, tzinfo=TAIPEI)
        repeated = ["證券代號", "證券名稱"] + ["買進股數", "賣出股數", "買賣超股數"] * 7 + ["三大法人買賣超股數合計"]
        inst_cells = [code, "合成丁"] + ["999"] * 21 + ["4500"]

        def make_transport(official_has_rows):
            def transport(req):
                if req.endpoint == "MFI94U":
                    return 200, json.dumps({"stat": "OK", "fields": ["日期", "發行量加權股價報酬指數"],
                                            "data": [[d, "25"] for d in sessions]}).encode()
                if req.endpoint == "TaiwanStockTotalReturnIndex":
                    return 200, json.dumps({"status": 200, "data": [
                        {"date": d, "stock_id": "TAIEX", "price": 25} for d in sessions]}).encode()
                if req.endpoint == "t187ap03_L":
                    return 200, b"[]"
                if req.endpoint == "mopsfin_t187ap03_O":
                    return 200, json.dumps([{"公司代號": code, "產業別": "24", "出表日期": PREV}]).encode()
                if req.endpoint == "TaiwanStockInfo":
                    return 200, json.dumps({"status": 200, "data": []}).encode()
                if req.endpoint == "dailyTrade":
                    rows = [inst_cells] if official_has_rows else []
                    return 200, json.dumps({"stat": "ok", "date": req.date, "tables": [
                        {"fields": repeated, "data": rows}]}, ensure_ascii=False).encode()
                if req.endpoint == "tpex_mainboard_margin_balance":
                    body = [{"Date": "1150915", "SecuritiesCompanyCode": code,
                             "MarginPurchaseBalance": "312", "MarginPurchaseBalancePreviousDay": "300",
                             "ShortSaleBalance": "17", "ShortSaleBalancePreviousDay": "15"}] if official_has_rows else []
                    return 200, json.dumps(body).encode()
                if req.endpoint == "tpex_margin_sbl":
                    body = [{"Date": "1150915", "SecuritiesCompanyCode": code,
                             "SecuritiesBorrowingSale": "2400",
                             "SecuritiesBorrowingBalanceOfTheMarketDay": "8600",
                             "SaleBalanceOfTheMarketDay": "17000"}] if official_has_rows else []
                    return 200, json.dumps(body).encode()
                if req.endpoint == "stat":
                    rows = [[code, "合成丁", "13,200"]] if official_has_rows else []
                    return 200, json.dumps({"stat": "ok", "date": req.date, "tables": [
                        {"fields": ["證券代號", "證券名稱", "當日沖銷交易成交股數"], "data": rows}]},
                        ensure_ascii=False).encode()
                if req.endpoint == sources.FM["inst"]:
                    return 200, json.dumps({"status": 200, "data": [
                        {"date": DAY, "stock_id": code, "name": "Foreign_Investor", "buy": 3000, "sell": 1000},
                        {"date": DAY, "stock_id": code, "name": "Foreign_Dealer_Self", "buy": 0, "sell": 0},
                        {"date": DAY, "stock_id": code, "name": "Investment_Trust", "buy": 2000, "sell": 500},
                        {"date": DAY, "stock_id": code, "name": "Dealer_self", "buy": 1000, "sell": 0},
                        {"date": DAY, "stock_id": code, "name": "Dealer_Hedging", "buy": 0, "sell": 0}]}).encode()
                if req.endpoint == sources.FM["margin"]:
                    return 200, json.dumps({"status": 200, "data": [
                        {"date": DAY, "stock_id": code, "MarginPurchaseTodayBalance": 312,
                         "MarginPurchaseYesterdayBalance": 300, "ShortSaleTodayBalance": 17,
                         "ShortSaleYesterdayBalance": 15}]}).encode()
                if req.endpoint == sources.FM["sbl"]:
                    return 200, json.dumps({"status": 200, "data": [
                        {"date": DAY, "stock_id": code, "SBLShortSalesShortSales": 2400,
                         "SBLShortSalesCurrentDayBalance": 8600}]}).encode()
                if req.endpoint == sources.FM["daytrade"]:
                    return 200, json.dumps({"status": 200, "data": [
                        {"date": DAY, "stock_id": code, "Volume": 13200}]}).encode()
                self.fail(req.endpoint)
            return transport

        expected = {
            "inst": {"foreign_net": "2", "trust_net": "1.5", "dealer_net": "1", "total_net": "4.5"},
            "margin": {"margin_balance": "312", "margin_change": "12", "short_balance": "17", "short_change": "2"},
            "sbl": {"sbl_sell": "2.4", "sbl_balance": "8.6"},
            "daytrade": {"daytrade_volume": "13200", "daytrade_ratio": None},
        }
        with patch.dict(sources.LIMITS, {k: (100, 0) for k in sources.LIMITS}):
            for mode, has_official in (("paired", True), ("finmind_only", False)):
                root = self.root / ("otc-" + mode)
                online = MarketStore(root, ledger_dir=self.ledger / mode, finmind_env_file="injected",
                                     now_fn=lambda: clock,
                                     transports=dict.fromkeys(sources.LIMITS, make_transport(has_official)))
                for ds, want in expected.items():
                    with self.subTest(mode=mode, ds=ds):
                        row, = online.rows(ds, code, DAY, DAY, as_of=clock.isoformat())
                        self.assertEqual(row["values"], want)
                        self.assertIn("+unit-check_2026-12-23", row["source"]["ref"])
                        self.assertNotIn("unit_unconfirmed", row["source"]["ref"])

            # Official-only dailyTrade must never guess the 7 repeated columns.
            off_root = self.root / "otc-official-only"
            official_only = MarketStore(off_root, ledger_dir=self.ledger / "off",
                                        now_fn=lambda: clock,
                                        transports=dict.fromkeys(sources.LIMITS, make_transport(True)))
            official_only.market_hint[code] = "tpex"
            row, = official_only.rows("inst", code, DAY, DAY, as_of=clock.isoformat())
            self.assertEqual(row["values"], {"foreign_net": None, "trust_net": None,
                                             "dealer_net": None, "total_net": "4.5"})
            self.assertIn("+unit-check_2026-12-23", row["source"]["ref"])
            self.assertNotIn("unit_unconfirmed", row["source"]["ref"])

            # TWSE sbl_sell must be unmasked in both paired and official-only modes.
            def twse_sbl(req):
                if req.endpoint == "MFI94U":
                    return 200, json.dumps({"stat": "OK", "fields": ["日期", "發行量加權股價報酬指數"],
                                            "data": [[d, "25"] for d in sessions]}).encode()
                if req.endpoint == "TaiwanStockTotalReturnIndex":
                    return 200, json.dumps({"status": 200, "data": [
                        {"date": d, "stock_id": "TAIEX", "price": 25} for d in sessions]}).encode()
                if req.endpoint == "t187ap03_L":
                    return 200, json.dumps([{"公司代號": "0013", "產業別": "24", "出表日期": PREV}]).encode()
                if req.endpoint == "mopsfin_t187ap03_O":
                    return 200, b"[]"
                if req.endpoint == "TaiwanStockInfo":
                    return 200, json.dumps({"status": 200, "data": []}).encode()
                if req.endpoint == "TWT93U":
                    return 200, json.dumps({"stat": "OK", "date": DAY.replace("-", ""),
                                            "fields": ["代號", "當日賣出", "當日餘額"],
                                            "data": [["0013", "3,000", "9,000"]]}).encode()
                if req.endpoint == sources.FM["sbl"]:
                    return 200, json.dumps({"status": 200, "data": [
                        {"date": DAY, "stock_id": "0013", "SBLShortSalesShortSales": 3000,
                         "SBLShortSalesCurrentDayBalance": 9000}]}).encode()
                return 200, b"[]"

            for name, env in (("twse-paired", "injected"), ("twse-official", None)):
                store = MarketStore(self.root / name, ledger_dir=self.ledger / name, finmind_env_file=env,
                                    now_fn=lambda: clock, transports=dict.fromkeys(sources.LIMITS, twse_sbl))
                if env is None:
                    store.market_hint["0013"] = "twse"
                row, = store.rows("sbl", "0013", DAY, DAY, as_of=clock.isoformat())
                self.assertEqual(row["values"], {"sbl_sell": "3", "sbl_balance": "9"})
                self.assertIn("+unit-check_2026-12-23", row["source"]["ref"])
                self.assertNotIn("unit_unconfirmed", row["source"]["ref"])

    def test_unknown_board_remains_masked_and_uses_late_release(self):
        from unittest.mock import patch
        code = "0014"
        sessions = [PREV, DAY, "2026-09-16", "2026-09-17"]

        def reply(req):
            if req.endpoint == "TaiwanStockTotalReturnIndex":
                return 200, json.dumps({"status": 200, "data": [
                    {"date": d, "stock_id": "TAIEX", "price": 20} for d in sessions]}).encode()
            if req.endpoint == "MFI94U":
                return 200, json.dumps({"stat": "OK", "fields": ["日期", "發行量加權股價報酬指數"],
                                        "data": [[d, "20"] for d in sessions]}).encode()
            if req.endpoint == sources.FM["inst"]:
                return 200, json.dumps({"status": 200, "data": [
                    {"date": DAY, "stock_id": code, "name": "Foreign_Investor", "buy": 2000, "sell": 0},
                    {"date": DAY, "stock_id": code, "name": "Foreign_Dealer_Self", "buy": 0, "sell": 0},
                    {"date": DAY, "stock_id": code, "name": "Investment_Trust", "buy": 0, "sell": 0},
                    {"date": DAY, "stock_id": code, "name": "Dealer_self", "buy": 0, "sell": 0},
                    {"date": DAY, "stock_id": code, "name": "Dealer_Hedging", "buy": 0, "sell": 0}]}).encode()
            if req.endpoint == sources.FM["margin"]:
                return 200, json.dumps({"status": 200, "data": [
                    {"date": DAY, "stock_id": code, "MarginPurchaseTodayBalance": 100,
                     "MarginPurchaseYesterdayBalance": 90, "ShortSaleTodayBalance": 5,
                     "ShortSaleYesterdayBalance": 4}]}).encode()
            if req.endpoint == sources.FM["sbl"]:
                return 200, json.dumps({"status": 200, "data": [
                    {"date": DAY, "stock_id": code, "SBLShortSalesShortSales": 1000,
                     "SBLShortSalesCurrentDayBalance": 5000}]}).encode()
            if req.endpoint == sources.FM["daytrade"]:
                return 200, json.dumps({"status": 200, "data": [
                    {"date": DAY, "stock_id": code, "Volume": 7000}]}).encode()
            if req.kind == "finmind":
                return 200, json.dumps({"status": 200, "data": []}).encode()
            if req.kind in ("twse", "tpex") and req.endpoint in ("t187ap03_L", "mopsfin_t187ap03_O",
                                                                 "tpex_mainboard_margin_balance", "tpex_margin_sbl"):
                return 200, b"[]"
            return 200, json.dumps({"stat": "ok", "date": req.date, "fields": ["證券代號"], "data": []}).encode()

        self.assertIsNone(sources.board_on(DAY, [], {}))
        with patch.dict(sources.LIMITS, {k: (100, 0) for k in sources.LIMITS}):
            early = dt.datetime(2026, 9, 16, 22, tzinfo=TAIPEI)
            store_early = MarketStore(self.root / "unk-early", ledger_dir=self.ledger / "ue",
                                      finmind_env_file="injected", now_fn=lambda: early,
                                      transports=dict.fromkeys(sources.LIMITS, reply))
            self.assertEqual(store_early.rows("daytrade", code, DAY, DAY, as_of=early.isoformat()), [])

            late = dt.datetime(2026, 9, 17, 22, tzinfo=TAIPEI)
            store_late = MarketStore(self.root / "unk-late", ledger_dir=self.ledger / "ul",
                                     finmind_env_file="injected", now_fn=lambda: late,
                                     transports=dict.fromkeys(sources.LIMITS, reply))
            for ds in ("inst", "margin", "sbl", "daytrade"):
                with self.subTest(ds=ds):
                    row, = store_late.rows(ds, code, DAY, DAY, as_of=late.isoformat())
                    self.assertTrue(all(v is None for v in row["values"].values()))
                    self.assertIn("#unit_unconfirmed", row["source"]["ref"])
                    if ds == "daytrade":
                        self.assertEqual(row["available_at"], "2026-09-17T21:30:00+08:00")

    def test_old_masked_and_legacy_otc_rows_backfill(self):
        from unittest.mock import patch
        from relaylib.market.store import digest, packed, save
        code = "0015"
        twse_code = "0016"
        clock = dt.datetime(2026, 9, 18, 22, tzinfo=TAIPEI)
        sessions = [PREV, DAY, "2026-09-16", "2026-09-17"]

        self.market.mkdir(mode=0o700, exist_ok=True)
        for sub in ("rows", "rows/index_tr", "rows/index_tr/TAIEX_TR"):
            (self.market / sub).mkdir(mode=0o700, exist_ok=True)
        for s in sessions:
            self.seed("index_tr", "TAIEX_TR", s, {"close": "100"})
        idx_path = self.market / "rows" / "index_tr" / "TAIEX_TR" / "2026.jsonl"
        idx_rows = [json.loads(line) for line in idx_path.read_text().splitlines()]
        for r in idx_rows:
            r["source"]["fetched_at"] = clock.isoformat()
        idx_path.write_text("\n".join(packed(r) for r in idx_rows) + "\n")
        cov_idx = self.market / "coverage" / "paired" / "index_tr" / "TAIEX_TR.json"
        save(cov_idx, packed([[PREV, "2026-09-18", None]]))

        # Prove board via industry snapshots
        save(self.market / "industry" / (code + ".json"), packed([
            {"date": PREV, "market": "tpex", "industry": "合成甲", "source": "tpex", "index_code": "IND_O_1"}]))
        save(self.market / "industry" / (twse_code + ".json"), packed([
            {"date": PREV, "market": "twse", "industry": "合成甲", "source": "twse", "index_code": "IND_L_1"}]))

        def cache_req(req, body, fetched_at):
            raw = json.dumps(body, ensure_ascii=False).encode()
            sha = digest(raw)
            save(self.market / "raw" / sha, raw)
            key = digest(packed(req.key()).encode())
            meta = {"kind": req.kind, "ref": req.ref, "raw_sha256": sha, "fetched_at": fetched_at}
            save(self.market / "requests" / (key + ".json"), packed(meta))
            return sha

        # (a) Masked OTC margin row with cached raw + coverage
        m_req_real = next(r for r in sources.requests_for(
            "margin", code, DAY, DAY, "tpex", True, clock.date().isoformat(), None,
            sessions=sessions, limit=clock, observations={}) if r.kind == "tpex")
        m_req_real.vintage += "-released"
        m_sha = cache_req(m_req_real, [{"Date": "1150915", "SecuritiesCompanyCode": code,
                                        "MarginPurchaseBalance": "50", "MarginPurchaseBalancePreviousDay": "40",
                                        "ShortSaleBalance": "6", "ShortSaleBalancePreviousDay": "5"}],
                          clock.isoformat())
        fm_m_req = next(r for r in sources.requests_for(
            "margin", code, DAY, DAY, "tpex", True, clock.date().isoformat(), None,
            sessions=sessions, limit=clock, observations={}) if r.kind == "finmind")
        fm_m_req.vintage += "-released"
        cache_req(fm_m_req, {"status": 200, "data": [
            {"date": DAY, "stock_id": code, "MarginPurchaseTodayBalance": 50,
             "MarginPurchaseYesterdayBalance": 40, "ShortSaleTodayBalance": 6,
             "ShortSaleYesterdayBalance": 5}]}, clock.isoformat())
        masked_row = {
            "schema": "market-row/v1", "dataset": "margin", "code": code, "date": DAY,
            "available_at": available_at("margin", DAY),
            "values": {"margin_balance": None, "margin_change": None, "short_balance": None, "short_change": None},
            "units": sources.UNITS["margin"], "revision": 0, "crosscheck": None,
            "source": {"kind": "tpex", "ref": "tpex_mainboard_margin_balance#unit_unconfirmed",
                       "fetched_at": clock.isoformat(), "raw_sha256": m_sha},
        }
        m_path = self.market / "rows" / "margin" / code / "2026.jsonl"
        m_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        m_path.write_text(packed(masked_row) + "\n")
        save(self.market / "coverage" / "paired" / "margin" / (code + ".json"), packed([[DAY, DAY, None]]))

        # (b) Pre-12/13 legacy OTC inst row (no unit marker, non-null stored value)
        legacy_row = {
            "schema": "market-row/v1", "dataset": "inst", "code": code, "date": DAY,
            "available_at": available_at("inst", DAY),
            "values": {"foreign_net": "99", "trust_net": "88", "dealer_net": "77", "total_net": "66"},
            "units": sources.UNITS["inst"], "revision": 0, "crosscheck": None,
            "source": {"kind": "tpex", "ref": "dailyTrade?date=2026/09/15",
                       "fetched_at": clock.isoformat(), "raw_sha256": "2" * 64},
        }
        i_path = self.market / "rows" / "inst" / code / "2026.jsonl"
        i_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        i_path.write_text(packed(legacy_row) + "\n")
        save(self.market / "coverage" / "paired" / "inst" / (code + ".json"), packed([[DAY, DAY, None]]))

        # (c) Old TWSE sbl row with sbl_sell=unit_unconfirmed
        old_sbl_row = {
            "schema": "market-row/v1", "dataset": "sbl", "code": twse_code, "date": DAY,
            "available_at": available_at("sbl", DAY),
            "values": {"sbl_sell": None, "sbl_balance": "4"},
            "units": sources.UNITS["sbl"], "revision": 0, "crosscheck": None,
            "source": {"kind": "twse", "ref": "TWT93U#TWT93U_shares_to_lots+unit-check_2026-12-13_n2,sbl_sell=unit_unconfirmed",
                       "fetched_at": clock.isoformat(), "raw_sha256": "3" * 64},
        }
        s_path = self.market / "rows" / "sbl" / twse_code / "2026.jsonl"
        s_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        s_path.write_text(packed(old_sbl_row) + "\n")
        save(self.market / "coverage" / "paired" / "sbl" / (twse_code + ".json"), packed([[DAY, DAY, None]]))

        # (d) Masked old_official OTC daytrade row + FinMind-only refetch
        old_dt_row = {
            "schema": "market-row/v1", "dataset": "daytrade", "code": code, "date": DAY,
            "available_at": available_at("daytrade", DAY, market="tpex", sessions=sessions),
            "values": {"daytrade_volume": None, "daytrade_ratio": None},
            "units": sources.UNITS["daytrade"], "revision": 0, "crosscheck": None,
            "source": {"kind": "tpex", "ref": "stat#unit_unconfirmed",
                       "fetched_at": clock.isoformat(), "raw_sha256": "4" * 64},
        }
        d_path = self.market / "rows" / "daytrade" / code / "2026.jsonl"
        d_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        d_path.write_text(packed(old_dt_row) + "\n")
        for sub in (self.market / "rows", *(self.market / "rows").rglob("*")):
            if sub.is_dir():
                os.chmod(sub, 0o700)
        save(self.market / "coverage" / "paired" / "daytrade" / (code + ".json"), packed([[DAY, DAY, None]]))

        m_orig = m_path.read_bytes()
        i_orig = i_path.read_bytes()
        s_orig = s_path.read_bytes()
        d_orig = d_path.read_bytes()

        # Offline read: masked remains None, legacy OTC remains masked None, files untouched
        offline = MarketStore(self.market, offline=True, ledger_dir=self.ledger, now_fn=lambda: clock)
        off_m, = offline.rows("margin", code, DAY, DAY, as_of=clock.isoformat())
        self.assertIsNone(off_m["values"]["margin_balance"])
        off_i, = offline.rows("inst", code, DAY, DAY, as_of=clock.isoformat())
        self.assertTrue(all(v is None for v in off_i["values"].values()))
        self.assertIn("unit_unconfirmed", off_i["source"]["ref"])
        self.assertEqual(m_path.read_bytes(), m_orig)
        self.assertEqual(i_path.read_bytes(), i_orig)

        calls = []
        def transport(req):
            calls.append((req.kind, req.endpoint))
            if req.endpoint == sources.FM["inst"]:
                return 200, json.dumps({"status": 200, "data": [
                    {"date": DAY, "stock_id": code, "name": "Foreign_Investor", "buy": 1000, "sell": 0},
                    {"date": DAY, "stock_id": code, "name": "Foreign_Dealer_Self", "buy": 0, "sell": 0},
                    {"date": DAY, "stock_id": code, "name": "Investment_Trust", "buy": 0, "sell": 0},
                    {"date": DAY, "stock_id": code, "name": "Dealer_self", "buy": 0, "sell": 0},
                    {"date": DAY, "stock_id": code, "name": "Dealer_Hedging", "buy": 0, "sell": 0}]}).encode()
            if req.endpoint == sources.FM["daytrade"]:
                return 200, json.dumps({"status": 200, "data": [
                    {"date": DAY, "stock_id": code, "Volume": 5500}]}).encode()
            if req.endpoint == "TWT93U":
                return 200, json.dumps({"stat": "OK", "date": DAY.replace("-", ""),
                                        "fields": ["代號", "當日賣出", "當日餘額"],
                                        "data": [[twse_code, "2,000", "4,000"]]}).encode()
            if req.endpoint == sources.FM["sbl"]:
                return 200, json.dumps({"status": 200, "data": [
                    {"date": DAY, "stock_id": twse_code, "SBLShortSalesShortSales": 2000,
                     "SBLShortSalesCurrentDayBalance": 4000}]}).encode()
            if req.endpoint in ("t187ap03_L", "mopsfin_t187ap03_O"):
                return 200, b"[]"
            if req.endpoint == "TaiwanStockInfo":
                return 200, json.dumps({"status": 200, "data": []}).encode()
            if req.endpoint in ("dailyTrade", "stat"):
                return 200, json.dumps({"stat": "ok", "date": req.date, "tables": [
                    {"fields": ["證券代號", "三大法人買賣超股數合計"], "data": []}]}).encode()
            self.fail(f"unexpected network call: {req.kind}/{req.endpoint}")

        with patch.dict(sources.LIMITS, {k: (100, 0) for k in sources.LIMITS}):
            online = MarketStore(self.market, ledger_dir=self.ledger, finmind_env_file="injected",
                                 now_fn=lambda: clock, transports=dict.fromkeys(sources.LIMITS, transport))
            online.market_hint[code] = "tpex"
            online.market_hint[twse_code] = "twse"

            # Margin already has cached raw files -> 0 network calls!
            m_row, = online.rows("margin", code, DAY, DAY, as_of=clock.isoformat())
            self.assertEqual(calls, [])
            self.assertEqual(m_row["revision"], 1)
            self.assertEqual(m_row["values"], {"margin_balance": "50", "margin_change": "10",
                                               "short_balance": "6", "short_change": "1"})
            self.assertTrue(m_path.read_bytes().startswith(m_orig))

            i_row, = online.rows("inst", code, DAY, DAY, as_of=clock.isoformat())
            self.assertEqual(i_row["revision"], 1)
            self.assertEqual(i_row["values"]["foreign_net"], "1")
            self.assertTrue(i_path.read_bytes().startswith(i_orig))

            s_row, = online.rows("sbl", twse_code, DAY, DAY, as_of=clock.isoformat())
            self.assertEqual(s_row["revision"], 1)
            self.assertEqual(s_row["values"], {"sbl_sell": "2", "sbl_balance": "4"})
            self.assertTrue(s_path.read_bytes().startswith(s_orig))

            # Daytrade: masked old_official must NOT be kept over new FinMind-only row.
            d_row, = online.rows("daytrade", code, DAY, DAY, as_of=clock.isoformat())
            self.assertEqual(d_row["revision"], 1)
            self.assertEqual(d_row["source"]["kind"], "finmind")
            self.assertEqual(d_row["values"]["daytrade_volume"], "5500")
            self.assertTrue(d_path.read_bytes().startswith(d_orig))

            # Second fetch: 0 network calls, 0 new revisions, bytes unchanged.
            snap = {p: p.read_bytes() for p in (m_path, i_path, s_path, d_path)}
            before_calls = list(calls)
            online2 = MarketStore(self.market, ledger_dir=self.ledger, finmind_env_file="injected",
                                  now_fn=lambda: clock, transports=dict.fromkeys(sources.LIMITS, transport))
            online2.market_hint[code] = "tpex"
            online2.market_hint[twse_code] = "twse"
            online2.rows("margin", code, DAY, DAY, as_of=clock.isoformat())
            online2.rows("inst", code, DAY, DAY, as_of=clock.isoformat())
            online2.rows("sbl", twse_code, DAY, DAY, as_of=clock.isoformat())
            online2.rows("daytrade", code, DAY, DAY, as_of=clock.isoformat())
            self.assertEqual(calls, before_calls)
            for p, content in snap.items():
                self.assertEqual(p.read_bytes(), content)

    def test_pre_release_guard_all_ten_datasets(self):
        from unittest.mock import patch
        code = "0017"
        datasets = (
            ("price", "09:00", {"close": "10", "Trading_Volume": 100, "Trading_money": 1000},
             {"close": "15", "Trading_Volume": 200, "Trading_money": 3000}, ("close", "15")),
            ("price_adj", "09:00", {"close": "10"}, {"close": "16"}, ("close", "16")),
            ("index_tr", "09:00", {"price": "20000"}, {"price": "20500"}, ("close", "20500")),
            ("industry_index", "09:00", None, None, ("close", "150")),
            ("inst", "18:00", {"name": "Foreign_Investor", "buy": 1000, "sell": 0},
             {"name": "Foreign_Investor", "buy": 5000, "sell": 0}, ("foreign_net", "5")),
            ("margin", "20:00", {"MarginPurchaseTodayBalance": 10, "MarginPurchaseYesterdayBalance": 9,
                                  "ShortSaleTodayBalance": 2, "ShortSaleYesterdayBalance": 1},
             {"MarginPurchaseTodayBalance": 25, "MarginPurchaseYesterdayBalance": 9,
              "ShortSaleTodayBalance": 2, "ShortSaleYesterdayBalance": 1}, ("margin_balance", "25")),
            ("sbl", "21:00", {"SBLShortSalesShortSales": 1000, "SBLShortSalesCurrentDayBalance": 5000},
             {"SBLShortSalesShortSales": 3000, "SBLShortSalesCurrentDayBalance": 7000}, ("sbl_sell", "3")),
            ("daytrade", "19:00", {"Volume": 0}, {"Volume": 8800}, ("daytrade_volume", "8800")),
            ("foreign_hold", "20:00", {"ForeignInvestmentSharesRatio": 12.5},
             {"ForeignInvestmentSharesRatio": 18.25}, ("foreign_ratio", "18.25")),
            ("valuation", "17:00", {"PER": 10, "PBR": 2, "dividend_yield": 3},
             {"PER": 14, "PBR": 2.5, "dividend_yield": 4}, ("pe", "14")),
        )
        for ds, early_hm, early_fm, late_fm, expected_kv in datasets:
            with self.subTest(dataset=ds):
                root = self.root / ("guard-" + ds)
                h, m = map(int, early_hm.split(":"))
                early = dt.datetime(2026, 9, 15, h, m, tzinfo=TAIPEI)
                late = dt.datetime(2026, 9, 15, 23, 0, tzinfo=TAIPEI)
                symbol = "TAIEX_TR" if ds == "index_tr" else (sources.industry_code("twse", "半導體業") if ds == "industry_index" else code)
                released = [False]

                def reply(req):
                    if req.endpoint == "TaiwanStockTotalReturnIndex":
                        today_price = 20500 if (ds == "index_tr" and released[0]) else 20000
                        rows = [{"date": PREV, "stock_id": "TAIEX", "price": 20000},
                                {"date": DAY, "stock_id": "TAIEX", "price": today_price}]
                        return 200, json.dumps({"status": 200, "data": rows}).encode()
                    if req.endpoint == "MFI94U":
                        today_price = "20500" if (ds == "index_tr" and released[0]) else "20000"
                        return 200, json.dumps({"stat": "OK", "fields": ["日期", "發行量加權股價報酬指數"],
                                                "data": [[PREV, "20000"], [DAY, today_price]]}).encode()
                    if req.endpoint == "MI_INDEX":
                        val = "150" if released[0] else "0"
                        return 200, json.dumps({"stat": "OK", "date": DAY.replace("-", ""),
                                                "tables": [{"fields": ["指數", "收盤指數"],
                                                            "data": [["半導體類指數", val]]}]},
                                               ensure_ascii=False).encode()
                    if req.endpoint == "t187ap03_L":
                        return 200, json.dumps([{"公司代號": symbol, "產業別": "24", "出表日期": PREV}]).encode()
                    if req.endpoint == "mopsfin_t187ap03_O":
                        return 200, b"[]"
                    if req.kind == "finmind" and req.endpoint == sources.FM.get(ds):
                        if ds == "daytrade":
                            vol = 8800 if released[0] else 0
                            return 200, json.dumps({"status": 200, "data": [
                                {"date": DAY, "stock_id": symbol, "Volume": vol}]}).encode()
                        if ds == "inst":
                            val = 5000 if released[0] else 1000
                            return 200, json.dumps({"status": 200, "data": [
                                {"date": DAY, "stock_id": symbol, "name": "Foreign_Investor", "buy": val, "sell": 0},
                                {"date": DAY, "stock_id": symbol, "name": "Foreign_Dealer_Self", "buy": 0, "sell": 0},
                                {"date": DAY, "stock_id": symbol, "name": "Investment_Trust", "buy": 0, "sell": 0},
                                {"date": DAY, "stock_id": symbol, "name": "Dealer_self", "buy": 0, "sell": 0},
                                {"date": DAY, "stock_id": symbol, "name": "Dealer_Hedging", "buy": 0, "sell": 0}]}).encode()
                        row = dict(late_fm if released[0] else early_fm, date=DAY, stock_id=symbol)
                        return 200, json.dumps({"status": 200, "data": [row]}).encode()
                    if req.kind == "twse":
                        return 200, json.dumps({"stat": "OK", "date": DAY.replace("-", ""),
                                                "fields": ["證券代號"], "data": []}).encode()
                    return 200, json.dumps({"status": 200, "data": []}).encode()

                with patch.dict(sources.LIMITS, {k: (100, 0) for k in sources.LIMITS}):
                    s_early = MarketStore(root, ledger_dir=self.ledger / ("ge-" + ds),
                                          finmind_env_file="injected", now_fn=lambda: early,
                                          transports=dict.fromkeys(sources.LIMITS, reply))
                    if ds not in sources.BOARD_UNITS:
                        s_early.market_hint[symbol] = "twse"
                    self.assertEqual(s_early.rows(ds, symbol, DAY, DAY, as_of=early.isoformat()), [])
                    row_file = root / "rows" / ds / symbol / "2026.jsonl"
                    self.assertFalse(row_file.exists())
                    cov = s_early.coverage(ds, symbol, DAY, DAY, as_of=late.isoformat())
                    self.assertIn(DAY, cov["missing_dates"])

                    released[0] = True
                    s_late = MarketStore(root, ledger_dir=self.ledger / ("gl-" + ds),
                                         finmind_env_file="injected", now_fn=lambda: late,
                                         transports=dict.fromkeys(sources.LIMITS, reply))
                    if ds not in sources.BOARD_UNITS:
                        s_late.market_hint[symbol] = "twse"
                    rows = s_late.rows(ds, symbol, DAY, DAY, as_of=late.isoformat())
                    self.assertEqual(len(rows), 1)
                    field, expected_val = expected_kv
                    self.assertEqual(rows[0]["values"][field], expected_val)

    def test_pre_release_cached_zero_ignored_offline(self):
        code = "0018"
        self.market.mkdir(mode=0o700, exist_ok=True)
        (self.market / "industry").mkdir(mode=0o700, exist_ok=True)
        (self.market / "industry" / (code + ".json")).write_text(json.dumps([
            {"date": PREV, "market": "twse", "industry": "合成甲", "source": "twse", "index_code": "IND_L_1"}]))
        self.seed("index_tr", "TAIEX_TR", DAY, {"close": "100"})
        path = self.market / "rows" / "daytrade" / code / "2026.jsonl"
        path.parent.mkdir(parents=True, exist_ok=True)
        row = {
            "schema": "market-row/v1", "dataset": "daytrade", "code": code, "date": DAY,
            "available_at": DAY + "T21:30:00+08:00",
            "values": {"daytrade_volume": "0", "daytrade_ratio": None},
            "units": sources.UNITS["daytrade"], "revision": 0, "crosscheck": None,
            "source": {"kind": "finmind", "ref": "TaiwanStockDayTrading",
                       "fetched_at": DAY + "T19:00:00+08:00", "raw_sha256": "5" * 64},
        }
        path.write_text(json.dumps(row) + "\n")
        self.assertEqual(self.store.rows("daytrade", code, DAY, DAY, as_of=CLOCK.isoformat()), [])
        cov = self.store.coverage("daytrade", code, DAY, DAY, as_of=CLOCK.isoformat())
        self.assertIn(DAY, cov["missing_dates"])

    def test_market_fetch_as_of_today_yesterday_and_timestamp(self):
        from relaylib.market import calendar
        today_now = dt.datetime(2026, 9, 15, 19, 12, 34, 567890, tzinfo=TAIPEI)
        self.assertEqual(calendar.cutoff("2026-09-15"),
                         dt.datetime(2026, 9, 15, 23, 59, 59, tzinfo=TAIPEI))

        def run_fetch(as_of_arg, clock_dt, label):
            root = self.root / ("mf-" + label)
            home = self.root / ("mf-home-" + label)
            home.mkdir()
            (home / "company-names.json").write_text(json.dumps({CODE: "合成甲"}))
            def transport(req):
                if req.endpoint == "MFI94U":
                    return 200, json.dumps({"stat": "OK", "fields": ["日期", "發行量加權股價報酬指數"],
                                            "data": [[PREV, "100"], [DAY, "100"]]}).encode()
                if req.kind == "tdcc":
                    return 200, "資料日期,證券代號,持股分級,人數,股數,占集保庫存數比例%\n".encode()
                if req.kind == "mops" or req.endpoint in ("t187ap03_L", "mopsfin_t187ap03_O",
                                                           *sources.OTC_SNAPSHOT.values()):
                    return 200, b"[]"
                return 200, json.dumps({"stat": "OK", "date": DAY.replace("-", ""),
                                        "fields": ["證券代號"], "data": []}).encode()
            store = MarketStore(root, ledger_dir=self.ledger / ("mf-" + label),
                                transports={"twse": transport, "tpex": transport, "tdcc": transport, "mops": transport},
                                now_fn=lambda: clock_dt)
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                rk.main(["--home", str(home), "market", "fetch", CODE, "--as-of", as_of_arg,
                         "--days", "1", "--market-dir", str(root), "--json"],
                        pins_path=None, market_factory=lambda *a, **kw: store)
            receipt, = (root / "receipts").glob("*-fetch-*.json")
            return json.loads(receipt.read_bytes())["as_of"]

        self.assertEqual(run_fetch("2026-09-15", today_now, "today"), "2026-09-15T19:12:34+08:00")
        self.assertEqual(run_fetch("2026-09-15", dt.datetime(2026, 9, 16, 10, tzinfo=TAIPEI), "yesterday"), "2026-09-15")
        self.assertEqual(run_fetch("2026-09-15T18:00+08:00", today_now, "explicit"), "2026-09-15T18:00+08:00")

    def test_official_only_skips_150d_stale_units_and_finmind_backfills(self):
        from unittest.mock import patch
        from relaylib.market.store import packed, save

        days = []
        cursor = dt.date(2026, 9, 4)
        while len(days) < 150:
            if cursor.weekday() < 5:
                days.append(cursor.isoformat())
            cursor -= dt.timedelta(days=1)
        days.reverse()
        first, last = days[0], days[-1]
        clock = dt.datetime(2026, 9, 18, 22, tzinfo=TAIPEI)

        cases = (
            ("twse_sbl", "0021", "twse", "sbl",
             {"sbl_sell": None, "sbl_balance": "4"},
             "TWT93U#TWT93U_shares_to_lots+unit-check_2026-12-13_n2,sbl_sell=unit_unconfirmed",
             {"sbl_sell": "2", "sbl_balance": "4"}),
            ("tpex_inst", "0022", "tpex", "inst",
             {"foreign_net": None, "trust_net": None, "dealer_net": None, "total_net": None},
             "dailyTrade#unit_unconfirmed",
             {"foreign_net": "1", "trust_net": "2", "dealer_net": "0.5", "total_net": "3.5"}),
        )
        for label, code, market, ds, old_vals, old_ref, expected in cases:
            with self.subTest(case=label):
                root = self.root / ("cap-" + label)
                root.mkdir(mode=0o700, exist_ok=True)
                idx_dir = root / "rows" / "index_tr" / "TAIEX_TR"
                idx_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
                idx_lines = [packed({
                    "schema": "market-row/v1", "dataset": "index_tr", "code": "TAIEX_TR",
                    "date": d, "available_at": available_at("index_tr", d),
                    "values": {"close": "100"}, "units": sources.UNITS["index_tr"],
                    "revision": 0, "crosscheck": None,
                    "source": {"kind": "twse", "ref": "MFI94U", "fetched_at": clock.isoformat(),
                               "raw_sha256": "1" * 64}}) for d in days]
                (idx_dir / "2026.jsonl").write_text("\n".join(idx_lines) + "\n")
                save(root / "coverage" / "paired" / "index_tr" / "TAIEX_TR.json", packed([[first, last, None]]))
                save(root / "industry" / (code + ".json"), packed([
                    {"date": first, "market": market, "industry": "合成甲",
                     "source": market, "index_code": "IND_1"}]))

                row_dir = root / "rows" / ds / code
                row_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
                old_lines = [packed({
                    "schema": "market-row/v1", "dataset": ds, "code": code, "date": d,
                    "available_at": available_at(ds, d), "values": old_vals,
                    "units": sources.UNITS[ds], "revision": 0, "crosscheck": None,
                    "source": {"kind": market, "ref": old_ref, "fetched_at": clock.isoformat(),
                               "raw_sha256": "2" * 64}}) for d in days]
                (row_dir / "2026.jsonl").write_text("\n".join(old_lines) + "\n")
                save(root / "coverage" / "paired" / ds / (code + ".json"), packed([[first, last, None]]))

                calls = []
                def transport(req):
                    calls.append((req.kind, req.endpoint, req.date))
                    if req.endpoint == "TWT93U":
                        return 200, json.dumps({"stat": "OK", "date": req.date.replace("-", ""),
                                                "fields": ["代號", "當日賣出", "當日餘額"],
                                                "data": [[code, "2,000", "4,000"]]}).encode()
                    if req.endpoint == "dailyTrade":
                        return 200, json.dumps({"stat": "ok", "date": req.date, "tables": [
                            {"fields": ["證券代號", "三大法人買賣超股數合計"],
                             "data": [[code, "3,500"]]}]}, ensure_ascii=False).encode()
                    if req.endpoint == sources.FM["sbl"]:
                        return 200, json.dumps({"status": 200, "data": [
                            {"date": d, "stock_id": code, "SBLShortSalesShortSales": 2000,
                             "SBLShortSalesCurrentDayBalance": 9000 if d == first else 4000} for d in days]}).encode()
                    if req.endpoint == sources.FM["inst"]:
                        data = []
                        for d in days:
                            data.extend([
                                {"date": d, "stock_id": code, "name": "Foreign_Investor", "buy": 1000, "sell": 0},
                                {"date": d, "stock_id": code, "name": "Foreign_Dealer_Self", "buy": 0, "sell": 0},
                                {"date": d, "stock_id": code, "name": "Investment_Trust", "buy": 2000, "sell": 0},
                                {"date": d, "stock_id": code, "name": "Dealer_self", "buy": 500, "sell": 0},
                                {"date": d, "stock_id": code, "name": "Dealer_Hedging", "buy": 0, "sell": 0},
                            ])
                        return 200, json.dumps({"status": 200, "data": data}).encode()
                    self.fail(f"unexpected call: {req.kind}/{req.endpoint}")

                with patch.dict(sources.LIMITS, {k: (100, 0) for k in sources.LIMITS}):
                    # Official-only must make 0 official requests and keep masked fields missing.
                    official_store = MarketStore(
                        root, ledger_dir=self.ledger / ("cap-off-" + label),
                        now_fn=lambda: clock, transports=dict.fromkeys(sources.LIMITS, transport))
                    official_store.market_hint[code] = market
                    off_rows = official_store.rows(ds, code, first, last, as_of=clock.isoformat())
                    self.assertEqual(calls, [])
                    self.assertEqual(len(off_rows), 150)
                    for r in off_rows:
                        self.assertEqual(r["values"], old_vals)

                    # Paired (with FinMind) on the same cache must backfill all 150 days.
                    fm_store = MarketStore(
                        root, ledger_dir=self.ledger / ("cap-fm-" + label),
                        finmind_env_file="injected", now_fn=lambda: clock,
                        transports=dict.fromkeys(sources.LIMITS, transport))
                    fm_store.market_hint[code] = market
                    fm_rows = fm_store.rows(ds, code, first, last, as_of=clock.isoformat())
                    fm_calls = [c for c in calls if c[0] == "finmind"]
                    off_calls = [c for c in calls if c[0] != "finmind"]
                    self.assertEqual(len(fm_calls), 1)
                    self.assertLessEqual(len(off_calls), 1)
                    self.assertEqual(len(fm_rows), 150)
                    for r in fm_rows:
                        self.assertEqual(r["revision"], 1)
                        self.assertEqual(r["values"], expected)
                        self.assertIn("+unit-check_2026-12-23", r["source"]["ref"])
                    if label == "twse_sbl":
                        self.assertEqual(fm_rows[0]["crosscheck"],
                                         {"other_kind": "finmind", "equal": False, "fields_differ": ["sbl_balance"]})
                        self.assertEqual(fm_rows[1]["crosscheck"],
                                         {"other_kind": "finmind", "equal": True, "fields_differ": []})

    def test_official_only_still_refetches_prerelease_row(self):
        from unittest.mock import patch
        from relaylib.market.store import packed, save

        code = "0023"
        days = []
        cursor = dt.date(2026, 9, 15)
        while len(days) < 150:
            if cursor.weekday() < 5:
                days.append(cursor.isoformat())
            cursor -= dt.timedelta(days=1)
        days.reverse()
        first, last = days[0], days[-1]
        clock = dt.datetime(2026, 9, 16, 19, tzinfo=TAIPEI)

        root = self.root / "cap-early-only"
        root.mkdir(mode=0o700, exist_ok=True)
        idx_dir = root / "rows" / "index_tr" / "TAIEX_TR"
        idx_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        idx_lines = [packed({
            "schema": "market-row/v1", "dataset": "index_tr", "code": "TAIEX_TR",
            "date": d, "available_at": available_at("index_tr", d),
            "values": {"close": "100"}, "units": sources.UNITS["index_tr"],
            "revision": 0, "crosscheck": None,
            "source": {"kind": "twse", "ref": "MFI94U", "fetched_at": clock.isoformat(),
                       "raw_sha256": "1" * 64}}) for d in days]
        (idx_dir / "2026.jsonl").write_text("\n".join(idx_lines) + "\n")
        save(root / "coverage" / "official" / "index_tr" / "TAIEX_TR.json", packed([[first, last, None]]))
        save(root / "industry" / (code + ".json"), packed([
            {"date": first, "market": "twse", "industry": "合成甲",
             "source": "twse", "index_code": "IND_1"}]))

        row_dir = root / "rows" / "sbl" / code
        row_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        lines = []
        for d in days:
            fetched = "2026-09-15T19:00:00+08:00" if d == last else clock.isoformat()
            lines.append(packed({
                "schema": "market-row/v1", "dataset": "sbl", "code": code, "date": d,
                "available_at": available_at("sbl", d),
                "values": {"sbl_sell": "2", "sbl_balance": "4"},
                "units": sources.UNITS["sbl"], "revision": 0, "crosscheck": None,
                "source": {"kind": "twse", "ref": "TWT93U#TWT93U_shares_to_lots+unit-check_2026-12-23",
                           "fetched_at": fetched, "raw_sha256": "2" * 64}}))
        (row_dir / "2026.jsonl").write_text("\n".join(lines) + "\n")
        save(root / "coverage" / "official" / "sbl" / (code + ".json"), packed([[first, last, None]]))

        calls = []
        def transport(req):
            calls.append((req.kind, req.endpoint, req.date))
            if req.endpoint == "TWT93U":
                return 200, json.dumps({"stat": "OK", "date": req.date.replace("-", ""),
                                        "fields": ["代號", "當日賣出", "當日餘額"],
                                        "data": [[code, "5,000", "8,000"]]}).encode()
            self.fail(f"unexpected call: {req.kind}/{req.endpoint}")

        with patch.dict(sources.LIMITS, {k: (100, 0) for k in sources.LIMITS}):
            store = MarketStore(root, ledger_dir=self.ledger / "cap-early-only",
                                now_fn=lambda: clock, transports=dict.fromkeys(sources.LIMITS, transport))
            store.market_hint[code] = "twse"
            rows = store.rows("sbl", code, first, last, as_of=clock.isoformat())
            self.assertEqual(calls, [("twse", "TWT93U", last)])
            self.assertEqual(len(rows), 150)
            self.assertEqual(rows[-1]["revision"], 1)
            self.assertEqual(rows[-1]["values"], {"sbl_sell": "5", "sbl_balance": "8"})
            self.assertEqual(rows[0]["revision"], 0)

    def test_prerelease_cached_index_tr_not_treated_as_holiday(self):
        from relaylib.market.store import packed, save
        self.market.mkdir(mode=0o700, exist_ok=True)
        idx_dir = self.market / "rows" / "index_tr" / "TAIEX_TR"
        idx_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        rows = [
            {"schema": "market-row/v1", "dataset": "index_tr", "code": "TAIEX_TR",
             "date": PREV, "available_at": available_at("index_tr", PREV),
             "values": {"close": "100"}, "units": sources.UNITS["index_tr"],
             "revision": 0, "crosscheck": None,
             "source": {"kind": "twse", "ref": "MFI94U", "fetched_at": PREV + "T18:00:00+08:00",
                        "raw_sha256": "1" * 64}},
            {"schema": "market-row/v1", "dataset": "index_tr", "code": "TAIEX_TR",
             "date": DAY, "available_at": available_at("index_tr", DAY),
             "values": {"close": "101"}, "units": sources.UNITS["index_tr"],
             "revision": 0, "crosscheck": None,
             "source": {"kind": "twse", "ref": "MFI94U", "fetched_at": DAY + "T16:00:00+08:00",
                        "raw_sha256": "2" * 64}},
        ]
        (idx_dir / "2026.jsonl").write_text("\n".join(packed(r) for r in rows) + "\n")
        save(self.market / "coverage" / "official" / "index_tr" / "TAIEX_TR.json",
             packed([[PREV, DAY, None]]))
        self.seed("price", CODE, PREV, {"close": "10"})

        self.assertEqual(self.store.sessions(PREV, DAY, as_of=CLOCK.isoformat()), [PREV, DAY])
        self.assertEqual([r["date"] for r in self.store.rows("index_tr", "TAIEX_TR", PREV, DAY, as_of=CLOCK.isoformat())], [PREV])
        self.assertEqual(self.store.hidden_calendar_dates(PREV, DAY, as_of=CLOCK.isoformat()), [DAY])
        idx_cov = self.store.coverage("index_tr", "TAIEX_TR", PREV, DAY, as_of=CLOCK.isoformat())
        self.assertIn(DAY, idx_cov["missing_dates"])
        self.assertEqual(idx_cov["reason"], "not_fetched")
        price_cov = self.store.coverage("price", CODE, PREV, DAY, as_of=CLOCK.isoformat())
        self.assertIn(DAY, price_cov["missing_dates"])

    def test_twse_sbl_partial_backfill_skips_when_finmind_board_unproven(self):
        from unittest.mock import patch
        from relaylib.market.store import packed, save

        code = "0024"
        clock = dt.datetime(2026, 9, 18, 22, tzinfo=TAIPEI)
        self.market.mkdir(mode=0o700, exist_ok=True)
        idx_dir = self.market / "rows" / "index_tr" / "TAIEX_TR"
        idx_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        idx_row = {"schema": "market-row/v1", "dataset": "index_tr", "code": "TAIEX_TR",
                   "date": DAY, "available_at": available_at("index_tr", DAY),
                   "values": {"close": "100"}, "units": sources.UNITS["index_tr"],
                   "revision": 0, "crosscheck": None,
                   "source": {"kind": "twse", "ref": "MFI94U", "fetched_at": clock.isoformat(),
                              "raw_sha256": "1" * 64}}
        (idx_dir / "2026.jsonl").write_text(packed(idx_row) + "\n")
        save(self.market / "coverage" / "paired" / "index_tr" / "TAIEX_TR.json", packed([[DAY, DAY, None]]))

        old_ref = "TWT93U#TWT93U_shares_to_lots+unit-check_2026-12-13_n2,sbl_sell=unit_unconfirmed"
        sbl_path = self.market / "rows" / "sbl" / code / "2026.jsonl"
        sbl_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        old_row = {"schema": "market-row/v1", "dataset": "sbl", "code": code, "date": DAY,
                   "available_at": available_at("sbl", DAY),
                   "values": {"sbl_sell": None, "sbl_balance": "4"},
                   "units": sources.UNITS["sbl"], "revision": 0, "crosscheck": None,
                   "source": {"kind": "twse", "ref": old_ref, "fetched_at": clock.isoformat(),
                              "raw_sha256": "2" * 64}}
        sbl_path.write_text(packed(old_row) + "\n")
        save(self.market / "coverage" / "paired" / "sbl" / (code + ".json"), packed([[DAY, DAY, None]]))
        original = sbl_path.read_bytes()

        # Pre-release price_adj row must not suppress finmind_token_missing when offline/no token.
        pa_path = self.market / "rows" / "price_adj" / code / "2026.jsonl"
        pa_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        pa_row = {"schema": "market-row/v1", "dataset": "price_adj", "code": code, "date": DAY,
                  "available_at": available_at("price_adj", DAY), "values": {"close": "10"},
                  "units": sources.UNITS["price_adj"], "revision": 0, "crosscheck": None,
                  "source": {"kind": "finmind", "ref": "TaiwanStockPriceAdj",
                             "fetched_at": DAY + "T12:00:00+08:00", "raw_sha256": "3" * 64}}
        pa_path.write_text(packed(pa_row) + "\n")
        no_token = MarketStore(self.market, ledger_dir=self.ledger / "no-tok", now_fn=lambda: clock)
        with self.assertRaisesRegex(RelayError, "finmind_token_missing"):
            no_token.rows("price_adj", code, DAY, DAY, as_of=clock.isoformat())

        def reply(req):
            if req.endpoint == sources.FM["sbl"]:
                return 200, json.dumps({"status": 200, "data": [
                    {"date": DAY, "stock_id": code, "SBLShortSalesShortSales": 2000,
                     "SBLShortSalesCurrentDayBalance": 4000}]}).encode()
            if req.endpoint in ("t187ap03_L", "mopsfin_t187ap03_O", "tpex_margin_sbl"):
                return 200, b"[]"
            if req.endpoint == "TaiwanStockInfo":
                return 200, json.dumps({"status": 200, "data": []}).encode()
            if req.endpoint == "TWT93U":
                return 200, json.dumps({"stat": "OK", "date": DAY.replace("-", ""),
                                        "fields": ["代號", "當日賣出", "當日餘額"], "data": []}).encode()
            self.fail(f"unexpected call: {req.kind}/{req.endpoint}")

        with patch.dict(sources.LIMITS, {k: (100, 0) for k in sources.LIMITS}):
            paired = MarketStore(self.market, ledger_dir=self.ledger / "unproven",
                                 finmind_env_file="injected", now_fn=lambda: clock,
                                 transports=dict.fromkeys(sources.LIMITS, reply))
            row, = paired.rows("sbl", code, DAY, DAY, as_of=clock.isoformat())
            self.assertEqual(sbl_path.read_bytes(), original)
            self.assertEqual(row["revision"], 0)
            self.assertIsNone(row["values"]["sbl_sell"])
            self.assertIn("sbl_sell=unit_unconfirmed", row["source"]["ref"])
            self.assertEqual(paired.coverage("sbl", code, DAY, DAY, as_of=clock.isoformat())["reason"],
                             "unit_unconfirmed")
            self.assertEqual(list((self.market / "receipts").glob("*-crosscheck-*.json")), [])


if __name__ == "__main__":
    unittest.main()
