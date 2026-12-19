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
                    self.assertEqual([(r["date"], r["values"]["daytrade_volume"]) for r in rows], [(PREV, None)])
                    self.assertIn("unit_unconfirmed", rows[0]["source"]["ref"])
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
             {"sbl_sell": None, "sbl_balance": "8"}, "9992"),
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
                else:
                    self.assertIn("unit-check_2026-12-13_n2", row["source"]["ref"])
                self.assertEqual(path.read_bytes(), original)
        self.assertEqual(sum(self.store.client.counts.values()), 0)

    def test_board_specific_units(self):
        example = {"sbl_sell": "7", "sbl_balance": "8.25"}
        for market, expected in (("twse", "8.25"), ("tpex", None), (None, None)):
            fields, meta = sources.row_evidence("sbl", example, {"kind": "finmind", "ref": "fixture"}, market)
            self.assertEqual(fields, {"sbl_sell": None, "sbl_balance": expected})
            self.assertIn("unit_unconfirmed", meta["ref"])
            if market == "twse":
                self.assertIn("unit-check_2026-12-13_n2", meta["ref"])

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


if __name__ == "__main__":
    unittest.main()
