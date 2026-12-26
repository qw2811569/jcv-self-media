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
from relaylib.common import RelayError
from relaylib.market import card


DATE = "2026-09-15"
CUTOFF = DATE + "T23:59:59+08:00"
BANNED = "買進 賣出 推薦 建議 加碼 減碼 目標價 進場 出場 停損 停利".split()
SERIES = (("short", "inst_streak", "inst"), ("swing", "ret_20d", "price_adj"),
          ("medium", "pe_pctile_5y", "valuation"))
DATASETS = {horizon + "." + (name if index == 0 else "metric_" + str(index)): (dataset,)
            for horizon, name, dataset in SERIES for index in range(11)}
DATASETS["short.daytrade_pct"] = ("daytrade", "price", "index_tr")


def card_validator():
    with patch.object(sys, "path", [str(AREA.parent / "scripts" / "research"), *sys.path]):
        from json_schema_subset import Validator
    return Validator(json.loads((AREA / "schema" / "rk-card-v1.json").read_text()))


class Store:
    def __init__(self, root, *, offline):
        assert offline
        self.future = False
        self.empty = set()
        self.errors = {}
        self.gap_counts = None

    def rows(self, dataset, code, start, end, *, as_of):
        assert start < end == DATE and as_of == CUTOFF
        error = self.errors.get((dataset, code), self.errors.get(dataset))
        if error:
            raise RelayError(error)
        if dataset in self.empty or (dataset, code) in self.empty:
            return []
        row = dict(schema="market-row/v1", dataset=dataset, code=code, date=end,
                   available_at=end + "T18:00:00+08:00", revision=0, values={"close": "2"},
                   units={"close": "twd"}, source={"ref": "fixture/daily", "kind": "fixture",
                   "fetched_at": as_of, "raw_sha256": "1" * 64})
        return [row, dict(row, revision=1, available_at="2026-09-16T00:00:00+08:00")] if self.future else [row]

    def industry_of(self, code, *, as_of):
        return {"industry": "測試", "index_code": "IND_X"}

    def coverage(self, dataset, code, start, end, *, as_of):
        if dataset == "daytrade" and self.gap_counts is not None:
            return {"gap_counts": self.gap_counts, "reason": None}
        return {"have": 0, "expected": 1, "missing_dates": [end], "reason": "not_fetched"}


def indicators(rows, *, code, as_of, ruler, benchmark_rows, industry_rows, rk_num):
    assert all(row["code"] == "TAIEX_TR" for row in benchmark_rows)
    assert all(row["code"] == "IND_X" for row in industry_rows or ())
    result = []
    for horizon, name, dataset in SERIES:
        inputs = [{key: row[key] for key in ("dataset", "code", "date", "revision")} for row in rows[dataset]]
        for index in range(11):
            ident = horizon + "." + (name if index == 0 else "metric_" + str(index))
            result.append(dict(id=ident, horizon=horizon, label=str(index) + "合成測試指標含資料範圍與視窗天數的完整長標籤",
                               ruler=ruler, value=("2" if code == "9991" else "10") if inputs else None,
                               unit="pct", direction="up" if inputs else None, as_of=as_of,
                               inputs=inputs, missing=None if inputs else "no_data"))
    result.append(dict(id="short.daytrade_pct", horizon="short", ruler=ruler, label="當沖比", as_of=as_of,
                       unit="pct", value="10.00" if rows["daytrade"] else None, direction=None,
                       inputs=[{key: row[key] for key in ("dataset", "code", "date", "revision")}
                               for row in rows["daytrade"]], missing=None if rows["daytrade"] else "no_data"))
    result.append(dict(id="medium.rk_num", horizon="medium", ruler=ruler, label="財報", as_of=as_of,
                       unit=None, value=None, direction=None, inputs=[{"source": "rk num"}],
                       missing=None if rk_num else "no_data", payload=rk_num))
    return result


class IndustryCardTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.store = Store(self.home, offline=True)
        self.snapshot = {"basis": "later_snapshot", "snapshot_date": "2026-09-19"}
        self.label = "分類取自 as-of 之後（快照日期 2026-09-19）"

    def build(self, classification):
        def compute(*args, **kwargs):
            metrics = indicators(*args, **kwargs)
            metrics.insert(12, dict(id="swing.relative_industry_index", horizon="swing",
                                    label="相對產業指數報酬差", ruler=card.RULER, unit="pp",
                                    as_of=CUTOFF, value="1" if kwargs["industry_rows"] else None,
                                    inputs=[], missing=None if kwargs["industry_rows"] else "no_data",
                                    direction=None))
            return metrics

        with patch.object(self.store, "industry_of", return_value=classification):
            return card.build_card(self.store, compute, {"stock_code": "0007"}, cutoff=card.cutoff_time(DATE),
                                   home=self.home, decks=[], clock=lambda: dt.datetime.fromisoformat(CUTOFF),
                                   indicator_datasets=card.rulers.INDICATOR_DATASETS)

    def test_published_classification_matches_base_body(self):
        result = self.build({"industry": "合成甲", "index_code": "IND_X"})
        self.assertNotIn("industry_basis", result["body"])
        self.assertNotIn("分類取自", card.render_card(result, card.rulers.INDICATOR_DATASETS))
        # Canonical body (including inputs_sha256) on bd026e0.
        self.assertEqual(jsjson.fingerprint(result["body"]),
                         "3291466136270a7cbf641d87be305bdf1440fb3a20992432a56ac7d9305a40b8")

    def test_later_snapshot_label_and_schema(self):
        result = self.build(dict(self.snapshot, industry="合成甲", index_code="IND_X"))
        body = result["body"]
        self.assertEqual(body.get("industry_basis"), self.snapshot)
        metric = next(m for m in body["sections"]["swing"] if m["id"] == "swing.relative_industry_index")
        self.assertIn(self.label, metric["label"])
        self.assertIn(self.label, card.metric_line(metric))
        self.assertNotRegex(self.label, card.BANNED)
        page = card.render_card(result, card.rulers.INDICATOR_DATASETS)
        self.assertIn("完整指標與出處見 --json", page)
        self.assertLessEqual(len(page), card.PAGE_LIMIT)
        for line in (line for line in page.splitlines() if "相對產業指數" in line):
            self.assertIn(self.label, line)
        self.assertIn(self.label, page.split("三個週期方向並排")[1])
        validator = card_validator()
        self.assertEqual(validator.errors(result), [])
        for bad in (dict(self.snapshot, extra=True), dict(self.snapshot, basis="as_of"),
                    dict(self.snapshot, snapshot_date="20260919"), {"basis": "later_snapshot"}):
            body["industry_basis"] = bad
            result["card_sha256"] = jsjson.fingerprint(body)
            self.assertFalse(validator.is_valid(result))

    def test_missing_classification_and_missing_index_are_distinct(self):
        body = self.build(None)["body"]
        self.assertNotIn("industry_basis", body)
        self.assertIn({"dataset": "industry_index", "reason": "no_data"}, body["missing"])
        self.store.empty.add("industry_index")
        result = self.build(dict(self.snapshot, industry="合成甲", index_code="IND_X"))
        self.assertIn({"dataset": "industry_index", "reason": "not_fetched"}, result["body"]["missing"])
        page = card.render_card(result, card.rulers.INDICATOR_DATASETS)
        self.assertIn(self.label, next(line for line in page.splitlines() if "缺：industry_index" in line))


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
                schema=deck.SCHEMA, stock_code=code, company_name="甲公司" if code == "9991" else "乙公司",
                doc_date=DATE, original_sha256="d" * 64, intake_source="verified", eligible=True, original="verified",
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
                             pins_path=None, market_factory=lambda root, *, offline, **kwargs: self.store if offline else None,
                             market_compute=indicators, market_clock=lambda: self.now,
                             market_indicator_datasets=DATASETS)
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
        document.update(original_sha256="f" * 64, company_name="晚到的名稱", verification={"captured_at": self.now.isoformat()})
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
        validator = card_validator()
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
        self.assertIn("完整指標與出處見 --json", page)
        self.store.empty.add("inst")
        status, page = self.cli("card", "9991")
        self.assertEqual(status, 3)
        self.assertIn("缺：inst（not_fetched）", page)

    def test_empty_market_and_future_name(self):
        self.store.empty.update(card.WINDOW_MONTHS)
        (self.home / "verified" / "9991.json").unlink()
        (self.home / "company-names.json").unlink()
        (self.home / "financials" / "9991" / "report.json").unlink()
        status, raw = self.cli("card", "9991", "--json")
        self.assertEqual(status, 3)
        original = json.loads(raw)
        self.assertEqual(original["body"]["name"], "")
        document = json.loads((self.home / "verified" / "9992.json").read_text())
        document.update(stock_code="9991", company_name="晚到的名稱", doc_date="2026-09-16",
                        verification={"captured_at": "2026-09-16T12:00:00+08:00"})
        (self.home / "verified" / "late.json").write_text(json.dumps(document))
        self.assertEqual(original["body"], json.loads(self.cli("card", "9991", "--json")[1])["body"])
        status, page = self.cli("card", "9991")
        self.assertEqual(status, 3)
        self.assertIn("缺：rk num（no_data）", page)
        self.assertLessEqual(len(page), 2200)

    def test_source_text_and_diagnostics_obey_output_vocabulary(self):
        path = self.home / "financials" / "9991" / "report.json"
        report = json.loads(path.read_text())
        report["metrics"]["basic_eps"]["raw_field_name"] = BANNED[0]
        path.write_text(json.dumps(report))
        status, raw = self.cli("card", "9991", "--json")
        self.assertEqual(status, 3, raw)
        self.assertIn({"dataset": "rk num", "reason": "source_word"}, json.loads(raw)["body"]["missing"])
        self.assertEqual(self.cli("scan", BANNED[0], "--json")[0], 2)

    def test_actual_indicators_with_full_session_history(self):
        sys.path.insert(0, str(AREA / "tests"))
        self.addCleanup(sys.path.pop, 0)
        from test_market_indicators import ANSWERS, AS_OF, row as market_row, sample

        series, benchmark, industry = sample()
        for row in series["price"]:
            row["source"]["volume_scope"] = "incl_block"
        series["price"][-2]["source"]["volume_scope"] = "excl_block"
        series["price"][-3]["source"]["volume_scope"] = "unknown"
        del series["price"][-4]["source"]["volume_scope"]
        series.update(index_tr=benchmark, industry_index=industry)
        stamp = AS_OF + "T23:59:59+08:00"
        financial = self.home / "financials" / "9991" / "report.json"
        report = json.loads(financial.read_text())
        report.update(period="2024Q3")
        report["source"]["captured_at"] = stamp
        for metric in report["metrics"].values():
            metric["source"]["captured_at"] = stamp
        financial.write_text(json.dumps(report))
        verified = self.home / "verified" / "9991.json"
        document = json.loads(verified.read_text())
        document.update(doc_date=AS_OF, verification={"captured_at": stamp})
        verified.write_text(json.dumps(document))

        self.market.mkdir(mode=0o700)
        (self.market / "industry").mkdir()
        (self.market / "industry" / "9991.json").write_text(json.dumps([{
            "date": AS_OF, "industry": "測試", "index_code": "IND_X", "source": "fixture", "market": "twse"}]))
        coverage = self.market / "coverage" / "official" / "index_tr"
        coverage.mkdir(parents=True)
        (coverage / "TAIEX_TR.json").write_text(json.dumps([[benchmark[0]["date"], AS_OF, None]]))
        for session in benchmark[-4:-1]:
            series["daytrade"].append(market_row("daytrade", session["date"], daytrade_ratio=10))
        for dataset, rows in series.items():
            files = {}
            for record in rows:
                path = self.market / "rows" / dataset / record["code"] / (record["date"][:4] + ".jsonl")
                files.setdefault(path, []).append(jsjson.canonical(record))
            for path, lines in files.items():
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("\n".join(lines) + "\n")

        def invoke(command, *options, expected=0):
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                status = rk.main(["--home", str(self.home), command, "9991", "--as-of", AS_OF,
                                  "--market-dir", str(self.market), "--offline", *options],
                                 pins_path=None)
            self.assertEqual(status, expected, output.getvalue()[:500])
            self.assertFalse(any(word in output.getvalue() for word in BANNED))
            return output.getvalue()

        result = json.loads(invoke("card", "--json"))
        self.assertEqual(card_validator().errors(result), [])
        metrics = {item["id"]: (item["value"], item["direction"])
                   for group in result["body"]["sections"].values() for item in group if "direction" in item}
        self.assertEqual(metrics, ANSWERS)
        short = {item["id"]: item for item in result["body"]["sections"]["short"]}
        volume = [ref for ref in short["short.volume_ratio"]["inputs"] if ref["dataset"] == "price"]
        self.assertEqual({ref["volume_scope"] for ref in volume}, {"incl_block", "excl_block", "unknown"})
        self.assertEqual(sum(ref["volume_scope"] == "unknown" for ref in volume), 2)
        self.assertTrue(all("volume_scope" not in ref for ref in short["short.inst_streak"]["inputs"]))
        self.assertEqual(short["short.daytrade_pct"]["gap_counts"], {
            "awaiting_final": 0, "source_missing": 0, "not_fetched": 0})
        self.assertIn("不含鉅額", card.metric_line(short["short.volume_ratio"]))
        self.assertNotIn("不含鉅額", card.metric_line(short["short.daytrade_pct"]))
        atr = next(item for item in result["body"]["sections"]["swing"] if item["id"] == "swing.atr_14d")
        self.assertNotIn("不含鉅額", card.metric_line(atr))
        self.assertNotIn("鉅額口徑未知", card.metric_line(atr))
        page = invoke("card")
        self.assertIn("不含鉅額", page)
        self.assertIn("鉅額口徑未知", page)
        self.assertLessEqual(len(page), 2200)
        table = json.loads(invoke("scan", "--sort", "medium.pb_pctile_5y", "--json"))
        self.assertIn("medium.pb_pctile_5y", table["columns"])
        self.assertEqual(table["rows"][0]["card_sha256"], result["card_sha256"])
        for dataset, healthy in (("inst", "price"), ("price", "daytrade")):
            path = self.market / "rows" / dataset / "9991" / (AS_OF[:4] + ".jsonl")
            complete = path.read_text()
            path.write_text("\n".join(line for line in complete.splitlines() if json.loads(line)["date"] != AS_OF) + "\n")
            gaps = json.loads(invoke("card", "--json", expected=3))["body"]["missing"]
            self.assertIn({"dataset": dataset, "reason": "insufficient_history"}, gaps)
            self.assertNotIn(healthy, {gap["dataset"] for gap in gaps})
            path.write_text(complete)
        source = self.market / "rows" / "price" / "9991" / (AS_OF[:4] + ".jsonl")
        future = dict(series["price"][-1], revision=1, available_at="2025-02-01T00:00:00+08:00",
                      values={"volume": "90000"})
        with source.open("a") as stream:
            stream.write(jsjson.canonical(future) + "\n")
        self.assertEqual(result["body"], json.loads(invoke("card", "--json"))["body"])
        path = self.market / "rows" / "daytrade" / "9991" / (AS_OF[:4] + ".jsonl")
        path.write_text(jsjson.canonical(series["daytrade"][0]) + "\n")
        partial = json.loads(invoke("card", "--json", expected=3))
        self.assertIn({"dataset": "daytrade", "reason": "not_fetched", "count": 3}, partial["body"]["missing"])
        self.assertIn("當沖：未抓 3 日", invoke("card", expected=3))
        for dataset in ("inst", "margin", "sbl", "price"):
            record = series[dataset][-1]
            legacy = dict(record, revision=2, source=dict(record["source"], kind="tpex", ref="fixture"))
            legacy["source"].pop("volume_scope", None)
            path = self.market / "rows" / dataset / "9991" / (AS_OF[:4] + ".jsonl")
            with path.open("a") as stream:
                stream.write(jsjson.canonical(legacy) + "\n")
        partial = json.loads(invoke("card", "--json", expected=3))["body"]
        for dataset in ("inst", "margin", "sbl"):
            self.assertIn({"dataset": dataset, "reason": "unit_unconfirmed"}, partial["missing"])
            self.assertNotIn({"dataset": dataset, "reason": "no_data"}, partial["missing"])
        self.assertNotIn("price", {item["dataset"] for item in partial["missing"]})
        values = {item["id"]: item.get("value") for group in partial["sections"].values() for item in group}
        for ident in ("swing.atr_14d", "short.volume_ratio"):
            self.assertEqual(values[ident], ANSWERS[ident][0])
        self.assertIn("缺：margin（單位未確認）", invoke("card", expected=3))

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
        self.store.empty.add(("price_adj", "9992"))
        status, raw = self.cli("scan", "9992,9991", "--sort", "swing.ret_20d", "--json")
        self.assertEqual(status, 3)
        self.assertEqual([row["code"] for row in json.loads(raw)["rows"]], ["9991", "9992"])

    def history_gaps(self, dataset, removed_index):
        with patch.object(sys, "path", [str(AREA / "tests"), *sys.path]):
            from test_market_indicators import AS_OF, sample
        series, benchmark, industry = sample()
        series.update(index_tr=benchmark, industry_index=industry)
        del series[dataset][removed_index]
        output = io.StringIO()
        with patch.object(self.store, "rows", side_effect=lambda name, *args, **kwargs: series[name]), \
                contextlib.redirect_stdout(output):
            status = rk.main(["--home", str(self.home), "card", "9991", "--offline", "--as-of", AS_OF,
                              "--market-dir", str(self.market), "--json"], pins_path=None,
                             market_factory=lambda *args, **kwargs: self.store)
        self.assertEqual(status, 3)
        return {gap["dataset"] for gap in json.loads(output.getvalue())["body"]["missing"]
                if gap["reason"] == "insufficient_history"}

    def test_latest_institution_and_margin_rows_missing_with_full_calendar(self):
        for dataset in ("inst", "margin"):
            with self.subTest(dataset=dataset):
                self.assertEqual(self.history_gaps(dataset, -1), {dataset})

    def test_early_valuation_row_and_short_calendar_have_distinct_gaps(self):
        self.assertEqual(self.history_gaps("valuation", 0), {"valuation"})
        self.assertEqual(self.history_gaps("index_tr", 0), {"index_tr"})

    def test_source_errors_keep_card_and_most_severe_status(self):
        for dataset, reason, expected in (("inst", "finmind_maintenance", 3), ("price_adj", "finmind_token_missing", 3),
                                          ("price", "market_source_error", 3), ("sbl", "market_daily_cap", 43),
                                          ("valuation", "market_source_blocked", 42)):
            self.store.errors[dataset] = reason
            for command, query in (("card", "9991"), ("scan", "9991,9992")):
                status, raw = self.cli(command, query, "--json")
                self.assertEqual(status, expected, raw)
                data = json.loads(raw)
                missing = data["body"]["missing"] if command == "card" else data["rows"][1]["missing"]
                self.assertIn({"dataset": dataset, "reason": reason}, missing)
                self.assertFalse(any("." in item["dataset"] for item in missing))
        self.store.errors = {("inst", "9992"): "market_source_blocked"}
        status, raw = self.cli("scan", "9991,9992", "--json")
        self.assertEqual(status, 42)
        self.assertEqual(json.loads(raw)["rows"][0]["missing"], [])

    def test_daytrade_coverage_separates_pending_from_missing(self):
        self.store.gap_counts = {"awaiting_final": 2, "source_missing": 1, "not_fetched": 3}
        status, raw = self.cli("card", "9991", "--json")
        self.assertEqual(status, 3)
        body = json.loads(raw)["body"]
        self.assertEqual(body["missing"], [{"dataset": "daytrade", "reason": "not_fetched", "count": 3},
                                           {"dataset": "daytrade", "reason": "source_missing", "count": 1}])
        self.assertIn("當沖：尚未定案 2 日、來源沒有 1 日、未抓 3 日", self.cli("card", "9991")[1])
        self.store.gap_counts.update(source_missing=0, not_fetched=0)
        self.assertEqual(self.cli("card", "9991", "--json")[0], 0)
        with patch.object(self.store, "coverage", side_effect=RelayError("market_daily_cap")):
            status, raw = self.cli("card", "9991", "--json")
        self.assertEqual(status, 43)
        short = json.loads(raw)["body"]["sections"]["short"]
        self.assertEqual(next(item["value"] for item in short if item["id"] == "short.daytrade_pct"), "10.00")

    def test_month_start_includes_prior_year_revenue_base(self):
        from relaylib.market import calendar
        rows = []
        for offset in range(17):
            year, month = divmod(2025 * 12 + 4 + offset, 12)
            day = dt.date(year, month + 1, 1).isoformat()
            rows.append({"schema": "market-row/v1", "dataset": "revenue", "code": "9991", "date": day,
                         "available_at": calendar.available_at("revenue", day), "revision": 0,
                         "values": {"revenue": str({12: 100, 13: 110, 14: 125}.get(offset, 100)), "revenue_yoy": None},
                         "units": {"revenue": "twd", "revenue_yoy": "pct"}, "source": {"kind": "fixture"}})

        class RevenueStore(Store):
            def rows(self, dataset, code, start, end, *, as_of):
                return [row for row in rows if dataset == "revenue" and start <= row["date"] <= end]

        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            status = rk.main(["--home", str(self.home), "card", "9991", "--offline", "--as-of", "2026-09-05",
                              "--market-dir", str(self.market), "--json"], pins_path=None,
                             market_factory=lambda root, **kwargs: RevenueStore(root, offline=True))
        self.assertEqual(status, 3)
        body = json.loads(output.getvalue())["body"]
        trend = next(item for item in body["sections"]["medium"] if item["id"] == "medium.revenue_trend")
        self.assertEqual(trend["value"], "25.00")
        self.assertNotIn("revenue", {gap["dataset"] for gap in body["missing"]})

    def test_private_destination(self):
        for kind in ("git", "symlink", "nested_git"):
            root = self.root / kind
            root.mkdir(mode=0o700)
            if kind == "git":
                (root / ".git").write_text("gitdir: elsewhere")
            elif kind == "nested_git":
                (root / "cards").mkdir(mode=0o700)
                (root / "cards" / "9991").mkdir(mode=0o700)
                (root / "cards" / "9991" / ".git").mkdir()
            else:
                (root / "cards").symlink_to(self.home, target_is_directory=True)
            self.market = root
            self.assertEqual(self.cli("card", "9991", "--json")[0], 2)
        self.assertFalse((self.home / "9991").exists())

    def test_prerelease_daytrade_zero_ignored_in_card(self):
        with patch.object(sys, "path", [str(AREA / "tests"), *sys.path]):
            from test_market_indicators import AS_OF, row as market_row, sample
        series, benchmark, industry = sample()
        series.update(index_tr=benchmark, industry_index=industry)
        series["daytrade"] = [dict(
            market_row("daytrade", AS_OF, daytrade_volume=0, daytrade_ratio=None),
            source={"kind": "finmind", "ref": "TaiwanStockDayTrading",
                    "fetched_at": AS_OF + "T19:00:00+08:00", "raw_sha256": "5" * 64})]
        self.market.mkdir(mode=0o700)
        for dataset, rows in series.items():
            files = {}
            for record in rows:
                path = self.market / "rows" / dataset / record["code"] / (record["date"][:4] + ".jsonl")
                files.setdefault(path, []).append(jsjson.canonical(record))
            for path, lines in files.items():
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("\n".join(lines) + "\n")
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            status = rk.main(["--home", str(self.home), "card", "9991", "--as-of", AS_OF,
                              "--market-dir", str(self.market), "--offline", "--json"],
                             pins_path=None)
        self.assertEqual(status, 3)
        body = json.loads(output.getvalue())["body"]
        dt_metric = next(item for item in body["sections"]["short"] if item["id"] == "short.daytrade_pct")
        self.assertIsNone(dt_metric["value"])
        self.assertEqual(dt_metric["missing"], "no_data")
        self.assertIn("daytrade", {gap["dataset"] for gap in body["missing"]})

    def test_as_of_today_yesterday_and_timestamp_card_and_scan(self):
        today_now = dt.datetime(2026, 9, 15, 19, 0, 0, tzinfo=dt.timezone(dt.timedelta(hours=8)))
        tomorrow_now = dt.datetime(2026, 9, 16, 19, 0, 0, tzinfo=dt.timezone(dt.timedelta(hours=8)))

        def make_store(root, *, offline, **kwargs):
            class ClockStore(Store):
                def rows(self, dataset, code, start, end, *, as_of):
                    limit = card.cutoff_time(as_of)
                    release_hm = "20:00" if dataset == "inst" else "17:30"
                    release = card.cutoff_time(DATE + "T" + release_hm + ":00+08:00")
                    if release > limit:
                        return []
                    row = dict(schema="market-row/v1", dataset=dataset, code=code, date=DATE,
                               available_at=release.isoformat(), revision=0, values={"close": "2"},
                               units={"close": "twd"}, source={"ref": "fixture/daily", "kind": "fixture",
                               "fetched_at": release.isoformat(), "raw_sha256": "1" * 64})
                    return [row]
            return ClockStore(root, offline=True)

        def invoke(command, as_of_arg, clock_dt, extra=()):
            out = io.StringIO()
            with patch.dict(os.environ, {"RK_MARKET_DIR": str(self.market)}), contextlib.redirect_stdout(out):
                rk.main(["--home", str(self.home), command, "9991", "--offline", "--as-of", as_of_arg, *extra],
                        pins_path=None, market_factory=make_store,
                        market_compute=indicators, market_clock=lambda: clock_dt,
                        market_indicator_datasets=DATASETS)
            return out.getvalue()

        card_today = json.loads(invoke("card", DATE, today_now, ("--json",)))
        self.assertEqual(card_today["body"]["as_of"], "2026-09-15T19:00:00+08:00")
        self.assertIn("2026-09-15T19:00:00+08:00", invoke("card", DATE, today_now).splitlines()[0])
        self.assertIn("inst", {g["dataset"] for g in card_today["body"]["missing"]})
        self.assertNotIn("price_adj", {g["dataset"] for g in card_today["body"]["missing"]})

        scan_today = json.loads(invoke("scan", DATE, today_now, ("--json",)))
        self.assertEqual(scan_today["as_of"], "2026-09-15T19:00:00+08:00")

        yday_date = invoke("card", DATE, tomorrow_now, ("--json",))
        yday_explicit = invoke("card", DATE + "T23:59:59+08:00", tomorrow_now, ("--json",))
        self.assertEqual(yday_date, yday_explicit)
        self.assertEqual(json.loads(yday_date)["body"]["as_of"], "2026-09-15T23:59:59+08:00")

        scan_yday = invoke("scan", DATE, tomorrow_now, ("--json",))
        scan_yday_explicit = invoke("scan", DATE + "T23:59:59+08:00", tomorrow_now, ("--json",))
        self.assertEqual(scan_yday, scan_yday_explicit)

        explicit_card = json.loads(invoke("card", DATE + "T18:00+08:00", today_now, ("--json",)))
        self.assertEqual(explicit_card["body"]["as_of"], "2026-09-15T18:00:00+08:00")
        explicit_scan = json.loads(invoke("scan", DATE + "T18:00+08:00", today_now, ("--json",)))
        self.assertEqual(explicit_scan["as_of"], "2026-09-15T18:00:00+08:00")

    def test_prerelease_cached_index_tr_reports_missing_in_card(self):
        with patch.object(sys, "path", [str(AREA / "tests"), *sys.path]):
            from test_market_indicators import AS_OF, sample
        series, benchmark, industry = sample()
        series.update(index_tr=benchmark, industry_index=industry)
        # Mark the latest session as pre-release on index_tr and price_adj.
        early_day = benchmark[-1]["date"]
        series["index_tr"][-1] = dict(
            series["index_tr"][-1],
            source=dict(series["index_tr"][-1]["source"], fetched_at=early_day + "T16:00:00+08:00"))
        series["price_adj"][-1] = dict(
            series["price_adj"][-1],
            source=dict(series["price_adj"][-1]["source"], fetched_at=early_day + "T16:00:00+08:00"))
        self.market.mkdir(mode=0o700)
        for dataset, rows in series.items():
            files = {}
            for record in rows:
                path = self.market / "rows" / dataset / record["code"] / (record["date"][:4] + ".jsonl")
                files.setdefault(path, []).append(jsjson.canonical(record))
            for path, lines in files.items():
                path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                path.write_text("\n".join(lines) + "\n")
        coverage = self.market / "coverage" / "official" / "index_tr"
        coverage.mkdir(mode=0o700, parents=True)
        (coverage / "TAIEX_TR.json").write_text(json.dumps([[benchmark[0]["date"], AS_OF, None]]))

        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            status = rk.main(["--home", str(self.home), "card", "9991", "--as-of", AS_OF,
                              "--market-dir", str(self.market), "--offline", "--json"],
                             pins_path=None)
        self.assertEqual(status, 3)
        body = json.loads(output.getvalue())["body"]
        self.assertIn({"dataset": "index_tr", "reason": "not_fetched"}, body["missing"])
        ret_20d = next(m for m in body["sections"]["swing"] if m["id"] == "swing.ret_20d")
        self.assertIsNone(ret_20d["value"])
        self.assertEqual(ret_20d["missing"], "insufficient_history")

    def test_prerelease_cached_index_tr_middle_of_window_preserves_ret20d_and_other_gaps(self):
        with patch.object(sys, "path", [str(AREA / "tests"), *sys.path]):
            from test_market_indicators import ANSWERS, AS_OF, sample
        series, benchmark, industry = sample()
        series.update(index_tr=benchmark, industry_index=industry)
        mid_day = benchmark[-10]["date"]
        orig_source = {"kind": "twse", "ref": "MFI94U", "fetched_at": mid_day + "T16:00:00+08:00",
                       "raw_sha256": "a" * 64}
        series["index_tr"][-10] = dict(series["index_tr"][-10], source=orig_source)
        sbl_last = series["sbl"][-1]
        series["sbl"][-1] = dict(
            sbl_last,
            values=dict.fromkeys(sbl_last["values"]),
            source=dict(sbl_last["source"], kind="tpex", ref="tpex_margin_sbl#unit_unconfirmed"))
        self.market.mkdir(mode=0o700)
        for dataset, rows in series.items():
            files = {}
            for record in rows:
                path = self.market / "rows" / dataset / record["code"] / (record["date"][:4] + ".jsonl")
                files.setdefault(path, []).append(jsjson.canonical(record))
            for path, lines in files.items():
                path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                path.write_text("\n".join(lines) + "\n")
        coverage = self.market / "coverage" / "official" / "index_tr"
        coverage.mkdir(mode=0o700, parents=True)
        (coverage / "TAIEX_TR.json").write_text(json.dumps([[benchmark[0]["date"], AS_OF, None]]))

        hidden = card.MarketStore(self.market, offline=True).hidden_calendar_rows(
            benchmark[0]["date"], AS_OF, as_of=AS_OF)
        self.assertEqual(len(hidden), 1)
        self.assertEqual(hidden[0]["source"], orig_source)
        self.assertIsNone(hidden[0]["values"]["close"])

        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            status = rk.main(["--home", str(self.home), "card", "9991", "--as-of", AS_OF,
                              "--market-dir", str(self.market), "--offline", "--json"],
                             pins_path=None)
        self.assertEqual(status, 3)
        body = json.loads(output.getvalue())["body"]
        ret_20d = next(m for m in body["sections"]["swing"] if m["id"] == "swing.ret_20d")
        self.assertEqual(ret_20d["value"], ANSWERS["swing.ret_20d"][0])
        self.assertEqual([ref["date"] for ref in ret_20d["inputs"]],
                         [benchmark[-1]["date"], benchmark[-21]["date"]])
        self.assertIn({"dataset": "index_tr", "reason": "not_fetched"}, body["missing"])
        self.assertIn({"dataset": "sbl", "reason": "unit_unconfirmed"}, body["missing"])

    def test_online_index_tr_fetch_error_does_not_fabricate_calendar_from_hidden_rows(self):
        with patch.object(sys, "path", [str(AREA / "tests"), *sys.path]):
            from test_market_indicators import AS_OF, row as market_row, sample
        from relaylib.market.store import MarketStore
        series, benchmark, industry = sample()
        series.update(industry_index=industry)
        hidden_pair = [
            dict(benchmark[idx],
                 source=dict(benchmark[idx]["source"], fetched_at=benchmark[idx]["date"] + "T16:00:00+08:00"))
            for idx in (-10, -2)
        ]
        series["index_tr"] = hidden_pair
        series["daytrade"] = [market_row("daytrade", benchmark[-2]["date"], daytrade_ratio=10)]
        self.market.mkdir(mode=0o700)
        (self.market / "industry").mkdir(mode=0o700)
        (self.market / "industry" / "9991.json").write_text(json.dumps([{
            "date": AS_OF, "industry": "測試", "index_code": "IND_X", "source": "fixture", "market": "twse"}]))
        for dataset, rows in series.items():
            files = {}
            for record in rows:
                path = self.market / "rows" / dataset / record["code"] / (record["date"][:4] + ".jsonl")
                files.setdefault(path, []).append(jsjson.canonical(record))
            for path, lines in files.items():
                path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                path.write_text("\n".join(lines) + "\n")

        clock = dt.datetime.fromisoformat(AS_OF + "T23:59:59+08:00")
        class FailingIndexStore(MarketStore):
            def rows(self, dataset, code, start, end, *, as_of):
                if dataset == "index_tr":
                    raise RelayError("market_source_error", "MFI94U: http_500")
                return self._visible(dataset, code, start, end, card.cutoff_time(as_of))

            def coverage(self, dataset, code, start, end, *, as_of):
                return {"have": 1, "expected": 1, "missing_dates": [], "reason": None}

            def industry_of(self, code, *, as_of):
                return {"industry": "測試", "index_code": "IND_X"}

        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            status = rk.main(["--home", str(self.home), "card", "9991", "--as-of", AS_OF,
                              "--market-dir", str(self.market), "--json"],
                             pins_path=None,
                             market_factory=lambda root, **kw: FailingIndexStore(root, offline=False, now_fn=lambda: clock))
        self.assertEqual(status, 3)
        body = json.loads(output.getvalue())["body"]
        self.assertIn({"dataset": "index_tr", "reason": "market_source_error"}, body["missing"])
        by_id = {m["id"]: m for m in body["sections"]["short"]}
        for ident in ("short.gap", "short.margin_balance_change_1d", "short.sbl_change", "short.daytrade_pct"):
            with self.subTest(metric=ident):
                self.assertIsNone(by_id[ident]["value"])
                self.assertEqual(by_id[ident]["missing"], "no_data")
