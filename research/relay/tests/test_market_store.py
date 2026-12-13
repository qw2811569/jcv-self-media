"""Offline acceptance checks for time boundaries and private market storage."""
import datetime as dt
import contextlib
import io
import json
import subprocess
import time
import os
from pathlib import Path
import sys
import tempfile
import unittest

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
        # Two fresh interpreters contend for the same single remaining source slot.
        # The transport appends its monotonic timestamp, without any network access.
        code = """
import sys,time
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from relaylib.market import sources
from relaylib.common import taipei_now, RelayError
root=Path(sys.argv[2])
def transport(req):
    with (root/'times').open('a') as out:
        out.write(str(time.monotonic())+chr(10))
    return 200, b'{"data":[],"status":200}'
sources.LIMITS['finmind']=(2,0.15)
client=sources.Client('injected',{'finmind':transport},root/'shared',taipei_now)
try: client.get(sources.finmind('TaiwanStockPrice','9991','2026-09-15','2026-09-15',''))
except RelayError as err:
    sys.exit(43 if err.code=='market_daily_cap' else 2)
"""
        code = code.replace("root/'shared',taipei_now", "root/'shared',lambda: __import__('datetime').datetime.fromisoformat('2026-09-16T19:00:00+08:00')")
        children = [subprocess.Popen([sys.executable, "-c", code, str(RELAY), str(self.root)]) for _ in range(3)]
        self.assertEqual(sorted(p.wait() for p in children), [0, 0, 43])
        times = [float(v) for v in (self.root / "times").read_text().splitlines()]
        self.assertGreaterEqual(times[1] - times[0], 0.14)

    def test_no_credentials_and_offline_behavior(self):
        store = MarketStore(self.market, ledger_dir=self.ledger, now_fn=lambda: CLOCK)
        with self.assertRaisesRegex(RelayError, "finmind_token_missing"):
            store.rows("price_adj", CODE, DAY, DAY, as_of=DAY)
        self.assertEqual(sum(store.client.counts.values()), 0)
        self.assertEqual(self.store.rows("price_adj", CODE, DAY, DAY, as_of=DAY), [])
        self.assertEqual(self.store.coverage("price_adj", CODE, DAY, DAY, as_of=DAY)["reason"], "not_fetched")


if __name__ == "__main__":
    unittest.main()
