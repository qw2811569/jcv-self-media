"""證據卡與掃描 CLI 的離線驗收，市場介面只用合成資料。"""

import contextlib
import datetime as dt
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

AREA = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(AREA))
import rk
from relaylib import deck, jsjson, toolbox
from relaylib.market import card


DATE = "2026-09-15"
CUTOFF = DATE + "T23:59:59+08:00"
BANNED = "買進 賣出 推薦 建議 加碼 減碼 目標價 進場 出場 停損 停利".split()


class Store:
    def __init__(self, root, *, offline):
        assert offline
        self.future = False
        self.empty = set()

    def rows(self, dataset, code, start, end, *, as_of):
        assert start < end == DATE and as_of == CUTOFF
        if dataset in self.empty:
            return []
        row = dict(schema="market-row/v1", dataset=dataset, code=code, date=end,
                   available_at=end + "T18:00:00+08:00", revision=0, values={"close": "2"},
                   units={"close": "twd"}, source={"ref": "fixture/daily", "kind": "fixture",
                   "fetched_at": as_of, "raw_sha256": "1" * 64})
        return [row, dict(row, revision=1, available_at="2026-09-16T00:00:00+08:00")] if self.future else [row]

    def industry_of(self, code, *, as_of):
        return {"industry": "測試", "index_code": "IND_X"}

    def coverage(self, dataset, code, start, end, *, as_of):
        return {"have": 0, "expected": 1, "missing_dates": [end], "reason": "not_fetched"}


def indicators(rows, *, code, as_of, ruler, benchmark_rows, industry_rows, rk_num):
    assert benchmark_rows[0]["code"] == "TAIEX_TR" and industry_rows[0]["code"] == "IND_X"
    result = []
    for horizon, name, dataset in (("short", "inst_streak", "inst"), ("swing", "ret_20d", "price_adj"),
                                   ("medium", "pe_pctile_5y", "valuation")):
        inputs = [{key: row[key] for key in ("dataset", "code", "date", "revision")} for row in rows[dataset]]
        for index in range(11):
            ident = horizon + "." + (name if index == 0 else "metric_" + str(index))
            result.append(dict(id=ident, horizon=horizon, label="合成測試指標" + str(index),
                               ruler=ruler, value=("2" if code == "9991" else "10") if inputs else None,
                               unit="pct", direction="up" if inputs else None, as_of=as_of,
                               inputs=inputs, missing=None if inputs else "no_data"))
    result.append(dict(id="medium.rk_num", horizon="medium", ruler=ruler, label="財報", as_of=as_of,
                       unit=None, value=None, direction=None, inputs=[{"source": "rk num"}],
                       missing=None if rk_num else "no_data", payload=rk_num))
    return result


class CardTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.market = self.root / "market"
        self.home = self.root / "rk"
        self.home.mkdir()
        (self.home / "company-names.json").write_text('{"9991":"甲公司","9992":"乙公司"}')
        self.store = Store(self.market, offline=True)
        self.now = dt.datetime.fromisoformat(CUTOFF)
        for code in ("9991", "9992"):
            verified = self.home / "verified"
            verified.mkdir(exist_ok=True)
            (verified / (code + ".json")).write_text(json.dumps(dict(
                schema=deck.SCHEMA, stock_code=code, doc_date=DATE, original_sha256="d" * 64,
                source_url="https://example.invalid/deck.pdf", verification={"captured_at": CUTOFF})))
            financials = self.home / "financials" / code
            financials.mkdir(parents=True)
            source = {"raw_sha256": "a" * 64, "url": "https://example.invalid/report",
                      "captured_at": "2026-09-01T12:00:00+08:00"}
            metrics = {key: {"value": "4", "unit": "TWD", "source": source} for key in
                       ("revenue", "operating_profit", "net_profit_parent", "basic_eps")}
            (financials / "report.json").write_text(json.dumps(dict(company_code=code, period="2026Q2",
                status="ok", company_type="general", source=source, metrics=metrics)))

    def cli(self, *args):
        out = io.StringIO()
        with patch.dict(os.environ, {"RK_MARKET_DIR": str(self.market)}), contextlib.redirect_stdout(out):
            status = rk.main(["--home", str(self.home), *args, "--offline", "--as-of", DATE],
                             pins_path=None, market_store_factory=lambda root, *, offline: self.store if offline else None,
                             market_compute=indicators, market_clock=lambda: self.now)
        for word in BANNED:
            self.assertNotIn(word, out.getvalue())
        return status, out.getvalue()

    def test_replay_cutoff_and_saved_file(self):
        status, raw = self.cli("card", "甲公司", "--json")
        self.assertEqual(status, 0, raw)
        first = json.loads(raw)
        self.assertEqual(jsjson.fingerprint(first["body"]), first["card_sha256"])
        self.now += dt.timedelta(days=1)
        self.store.future = True
        later = (self.home / "financials" / "9991" / "later.json")
        correction = json.loads(later.with_name("report.json").read_text())
        correction["source"].update(captured_at=self.now.isoformat(), raw_sha256="c" * 64)
        correction["metrics"]["basic_eps"]["value"] = "12"
        later.write_text(json.dumps(correction))
        future_deck = self.home / "verified" / "later.json"
        document = json.loads(future_deck.with_name("9991.json").read_text())
        document.update(original_sha256="f" * 64, verification={"captured_at": self.now.isoformat()})
        future_deck.write_text(json.dumps(document))
        status, raw = self.cli("card", "9991", "--json")
        second = json.loads(raw)
        self.assertEqual(status, 0)
        for key in ("body", "card_sha256"):
            self.assertEqual(first[key], second[key])
        self.assertNotEqual(first["meta"], second["meta"])
        path = self.market / "cards" / "9991" / (CUTOFF + "-" + second["card_sha256"][:12] + ".json")
        self.assertEqual(json.loads(path.read_text())["body"], first["body"])
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        for folder in (self.market, path.parent.parent, path.parent):
            self.assertEqual(folder.stat().st_mode & 0o777, 0o700)

    def test_schema_and_num_payload(self):
        sys.path.insert(0, str(AREA.parent / "scripts" / "research"))
        self.addCleanup(sys.path.pop, 0)
        from json_schema_subset import Validator
        validator = Validator(json.loads((AREA / "schema" / "rk-card-v1.json").read_text()))
        for missing in (False, True):
            if missing:
                self.store.empty.add("valuation")
            status, raw = self.cli("card", "9991", "--json")
            self.assertEqual(status, 3 if missing else 0, raw)
            data = json.loads(raw)
            self.assertEqual(validator.errors(data), [])
            num = next(item for item in data["body"]["sections"]["medium"] if item["id"] == "medium.rk_num")
            self.assertEqual(num["payload"], toolbox.run_num("9991", home=self.home, pins_path=None))
            data["card_sha256"] = "bad"
            self.assertFalse(validator.is_valid(data))

    def test_page_and_missing(self):
        status, page = self.cli("card", "9991")
        self.assertEqual(status, 0, page)
        for term in ("短線", "波段與動能", "中長期", "三個週期方向並排", "2026Q2", "基本EPS", "dddddddddddd"):
            self.assertIn(term, page)
        self.assertLessEqual(len(page), 2200)
        self.store.empty.add("inst")
        status, page = self.cli("card", "9991")
        self.assertEqual(status, 3)
        self.assertIn("缺：inst（not_fetched）", page)

    def test_scan_order_file_sort_missing_last_and_sha(self):
        listing = self.root / "list.txt"
        listing.write_text("甲公司\n乙公司\n")
        for args, expected in [([str(listing)], ["9991", "9992"]),
                               (["9991,乙公司", "--sort", "swing.ret_20d"], ["9992", "9991"])]:
            status, raw = self.cli("scan", *args, "--json")
            self.assertEqual(status, 0, raw)
            rows = json.loads(raw)["rows"]
            self.assertEqual([item["code"] for item in rows], expected)
            self.assertEqual(rows[0]["card_sha256"], json.loads(self.cli("card", expected[0], "--json")[1])["card_sha256"])
        self.assertEqual(self.cli("scan", "9991", "--sort", "bad", "--json")[0], 2)

    def test_private_destination(self):
        for kind in ("git", "symlink"):
            root = self.root / kind
            root.mkdir()
            if kind == "git":
                (root / ".git").write_text("gitdir: elsewhere")
            else:
                (root / "cards").symlink_to(self.home, target_is_directory=True)
            self.market = root
            self.assertEqual(self.cli("card", "9991", "--json")[0], 2)
        self.assertFalse((self.home / "9991").exists())
