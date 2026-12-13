"""Offline acceptance checks for time boundaries and private market storage."""
import datetime as dt
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest

RELAY = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RELAY))

from relaylib.common import RelayError, TAIPEI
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
        self.seed("inst", CODE, DAY, {"foreign_net": "3"}, 1, DAY + "T18:00:01+08:00")
        def history(cutoff):
            return [r["values"]["foreign_net"] for r in self.store.rows(
                "inst", CODE, PREV, DAY, as_of=DAY + cutoff)]
        self.assertEqual(history("T17:59+08:00"), ["1"])
        self.assertEqual(history("T18:00+08:00"), ["1", "2"])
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
        for ds, time in (("price", "14:30"), ("index_tr", "14:30"), ("inst", "18:00"),
                         ("margin", "21:30"), ("sbl", "21:30")):
            self.assertEqual(available_at(ds, DAY), DAY + "T" + time + ":00+08:00")
        self.assertEqual(available_at("tdcc", DAY), "2026-09-16T12:00:00+08:00")
        self.assertEqual(available_at("revenue", "2026-12-01"), "2027-01-10T23:59:00+08:00")
        self.assertEqual(available_at("fin_q", "2026-12-31"), "2027-03-31T23:59:00+08:00")
        self.assertEqual(available_at("fin_q", "2026-06-30", "2026-08-01"),
                         "2026-08-01T23:59:00+08:00")


if __name__ == "__main__":
    unittest.main()
