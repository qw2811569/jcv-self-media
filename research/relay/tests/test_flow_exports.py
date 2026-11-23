import json
import os
from pathlib import Path
import shutil
import threading
import unittest

from helpers import AREA, CONFIG, PIN, TODAY, FakeAdapter, FakePrices, StateCase, at, bear, claim, labels_in, make_packet, reviewer
from relaylib import exporters, flow, jsjson, ledger, packet, triggers
from relaylib.common import RelayError

P1 = Path(os.environ.get("RELAY_P1_REPO", "/home/chenkuichen/app/test"))


def run(case, made, **kwargs):
    options = dict({"as_of": at(), "cutoff": "2026-11-19"}, **kwargs)
    return flow.run_round(make_packet(), made, CONFIG, case.state, **options)


def claims_of(case, receipt):
    return jsjson.loads((case.state / "runs" / receipt["run"]["run_id"] / "claims.json").read_bytes())["claims"]


class Flow(StateCase):
    def test_blind_then_anonymous_review(self):
        a = FakeAdapter("alpha", {"claims": [claim(claim="作為 Claude 我看好先進封裝")]}, reviewer("disagree", "gap", 0.3))
        b = FakeAdapter("beta", {"claims": [bear()]}, reviewer("agree", "holds", 0.7))
        receipt = run(self, [a, b])
        self.assertEqual(receipt["status"], "complete")
        propose = [p for kind, p in a.prompts + b.prompts if kind == "propose"]
        self.assertEqual(propose[0], propose[1])  # 同一包同一提示，看不到別人
        self.assertNotIn("<CLAIMS>\n", propose[0])
        seen_by_b = [p for kind, p in b.prompts if kind == "review"][0]
        items = labels_in(seen_by_b)
        self.assertEqual([set(i) for i in items], [{"claim", "text", "condition", "citations"}])
        for leak in ("alpha", "Claude", "0.6", "probability\":"):
            self.assertNotIn(leak, json.dumps(items, ensure_ascii=False))
        self.assertEqual(len([p for kind, p in a.prompts if kind == "review"]), 1)
        self.assertNotIn("先進封裝短期偏弱", json.dumps(labels_in(seen_by_b), ensure_ascii=False))  # 不審自己的

    def test_conflict_is_kept_and_both_registered(self):
        a = FakeAdapter("alpha", {"claims": [claim()]}, reviewer("disagree", "holds", 0.2))
        b = FakeAdapter("beta", {"claims": [bear()]}, reviewer("disagree", "holds", 0.3))
        receipt = run(self, [a, b])
        self.assertEqual(receipt["reconcile"], {"agree": 0, "conflict": 2, "only_one": 0})
        self.assertEqual(receipt["newly_registered"], 4)  # 兩個作者＋兩個審查者各自登記
        found, _ = ledger.Ledger(self.state).read()
        self.assertEqual(sorted((p["forecaster"]["adapter"], p["role"]) for p in found),
                         [("alpha", "author"), ("alpha", "reviewer"), ("beta", "author"), ("beta", "reviewer")])
        self.assertTrue(all(p["conflict"] for p in found))
        for item in claims_of(self, receipt):
            self.assertIn("blind_opposite", item["conflict_reasons"])
            self.assertEqual(item["hit_rate"]["note"], "無樣本")
            self.assertEqual(item["reviews"][0]["hit_rate"]["n"], 0)

    def test_agree_needs_two_different_models(self):
        same = [FakeAdapter("a1", {"claims": [claim()]}, reviewer(), model="m"),
                FakeAdapter("a2", {"claims": [claim()]}, reviewer(), model="m")]
        receipt = run(self, same)
        self.assertEqual(receipt["reconcile"], {"agree": 0, "conflict": 0, "only_one": 2})
        self.assertTrue(all(r["same_model"] for c in claims_of(self, receipt) for r in c["reviews"]))
        self.assertTrue(all(c["review_support"] == 0 for c in claims_of(self, receipt)))
        two = [FakeAdapter("a1", {"claims": [claim()]}, reviewer()), FakeAdapter("a2", {"claims": [claim()]}, reviewer())]
        self.assertEqual(run(self, two)["reconcile"], {"agree": 2, "conflict": 0, "only_one": 0})

    def test_reviewer_nod_is_not_agreement(self):
        a = FakeAdapter("alpha", {"claims": [claim()]}, reviewer())
        b = FakeAdapter("beta", {"claims": [claim(stock_code="3711")]}, reviewer("agree"))
        self.assertEqual(run(self, [a, b])["reconcile"], {"agree": 0, "conflict": 0, "only_one": 2})

    def test_broken_models_do_not_stop_the_round(self):
        fake = claim(citations=[{"record": "R01", "quote": "這句話是模型自己編出來的。"}])
        made = [FakeAdapter("good", {"claims": [claim()]}, reviewer()),
                FakeAdapter("liar", {"claims": [claim(stock_code="3711"), fake]}, "timeout"),
                FakeAdapter("shape", {"oops": 1}, {"reviews": []}), FakeAdapter("empty", "empty_content"),
                FakeAdapter("slow", "timeout"), FakeAdapter("away", {"claims": [claim()]}, offline="offline"),
                FakeAdapter("leaky", {"claims": [claim(claim="sk-ant-" + "a" * 30)]})]
        receipt = run(self, made)
        got = {(s["stage"], s["adapter"]): (s["status"], s["reason"]) for s in receipt["stages"]}
        self.assertEqual(got[("propose", "shape")], ("failed", "answer_keys"))
        self.assertEqual(got[("propose", "empty")], ("failed", "empty_content"))
        self.assertEqual(got[("propose", "slow")], ("failed", "timeout"))
        self.assertEqual(got[("propose", "away")], ("skipped", "offline"))
        self.assertEqual(got[("propose", "leaky")], ("failed", "secret_like"))
        self.assertEqual(got[("review", "liar")], ("failed", "timeout"))
        self.assertEqual(got[("review", "shape")], ("failed", "review_incomplete"))
        self.assertEqual(receipt["voided"], {"quote_not_found": 1})
        self.assertEqual((receipt["status"], receipt["claims"]), ("complete", 2))
        stored = "".join(p.read_text() for p in (self.state / "runs").rglob("*.json"))
        self.assertNotIn("sk-ant-", stored)

    def test_unexpected_crash_in_one_adapter(self):
        def boom(_):
            raise ZeroDivisionError("內部細節")

        receipt = run(self, [FakeAdapter("bad", boom), FakeAdapter("odd", {"claims": [claim(claim="\ud800壞字")]}),
                             FakeAdapter("good", {"claims": [claim()]}, reviewer())])
        got = {s["adapter"]: s["reason"] for s in receipt["stages"] if s["stage"] == "propose"}
        self.assertEqual((got["bad"], got["good"]), ("adapter_error_ZeroDivisionError", None))
        self.assertNotIn("內部細節", json.dumps(receipt, ensure_ascii=False))

    def test_all_failed_keeps_receipt_and_can_rerun(self):
        receipt = run(self, [FakeAdapter("a", "timeout")])
        self.assertEqual((receipt["status"], receipt["newly_registered"]), ("failed", 0))
        self.assertTrue(list((self.state / "runs").glob("failed-run-*")))
        self.assertEqual(run(self, [FakeAdapter("a", {"claims": [claim()]})])["status"], "complete")

    def test_same_input_does_not_call_or_write_again(self):
        first = FakeAdapter("a", {"claims": [claim()]}, reviewer())
        one = run(self, [first])
        before = {p: p.read_bytes() for p in self.state.rglob("*") if p.is_file() and "lock" not in p.name}
        again = FakeAdapter("a", {"claims": [claim()]}, reviewer())
        two = run(self, [again])
        self.assertEqual((two["duplicate"], two["newly_registered"], again.prompts), (True, 0, []))
        self.assertEqual(two["run"]["run_id"], one["run"]["run_id"])
        self.assertEqual(before, {p: p.read_bytes() for p in self.state.rglob("*") if p.is_file() and "lock" not in p.name})
        # 換模型、換截止日、換日期都是另一輪。
        self.assertFalse(run(self, [FakeAdapter("a", {"claims": [claim()]}, model="other")])["duplicate"])
        self.assertFalse(run(self, [FakeAdapter("a", {"claims": [claim()]})], cutoff="2026-11-20")["duplicate"])

    def test_crash_between_rename_and_register_recovers(self):
        one = run(self, [FakeAdapter("a", {"claims": [claim()]})])
        shutil.rmtree(self.state / "ledger")
        self.assertEqual(run(self, [FakeAdapter("a", {"claims": [claim()]})])["newly_registered"], one["newly_registered"])

    def test_cutoff_not_after_today(self):
        with self.assertRaises(RelayError):
            run(self, [FakeAdapter("a", {"claims": [claim()]})], cutoff="2026-11-21")

    def test_blind_calls_run_at_the_same_time(self):
        gate = threading.Barrier(2, timeout=10)

        def wait(_):
            gate.wait()
            return {"claims": [claim()]}

        self.assertEqual(run(self, [FakeAdapter("a", wait, reviewer()), FakeAdapter("b", wait, reviewer())])["claims"], 2)

    def test_files_are_private(self):
        run(self, [FakeAdapter("a", {"claims": [claim()]})])
        for path in self.state.rglob("*.json"):
            self.assertEqual(path.stat().st_mode & 0o077, 0, path)


class Research(StateCase):
    def setUp(self):
        super().setUp()
        self.receipt = run(self, [FakeAdapter("alpha", {"claims": [claim(), claim(metric="manual", threshold=None, stock_code=None,
                                                                                  stance="neutral")]}, reviewer("agree")),
                                  FakeAdapter("beta", {"claims": [bear()]}, reviewer("disagree", "gap", 0.2)),
                                  FakeAdapter("away", offline="offline")])
        self.run_id = self.receipt["run"]["run_id"]

    def test_packet_keeps_parent_and_is_valid(self):
        parent = make_packet()
        out = exporters.export_research(self.state, self.run_id, parent)
        value = packet.load(out["path"])
        self.assertEqual(value["records"][:3], parent["records"])
        self.assertEqual((out["added"], len(value["records"])), (3, 6))
        self.assertTrue(set(parent["gaps"]) < set(value["gaps"]))
        self.assertFalse(out["publish_allowed"])
        for record in value["records"][3:]:
            self.assertEqual(record["status"], "relay-candidate-unverified")
            self.assertTrue(record["text"].startswith("【中繼候選・未核實】"))
            self.assertIn("同題型命中率：無樣本", record["text"])
            self.assertIn("relay/%s/claims.json" % self.run_id, record["source_ids"])
            self.assertNotIn("機率", record["text"])
            self.assertIn("衝突" if "2330" in record["stock_codes"] and record["kind"] == "company_research" else "對帳",
                          record["text"])
        self.assertTrue(any("away 盲寫 未採用：skipped（offline）" == g for g in value["gaps"]))

    def test_rerun_is_byte_identical(self):
        one = exporters.export_research(self.state, self.run_id, make_packet())
        before = Path(one["path"]).read_bytes()
        two = exporters.export_research(self.state, self.run_id, make_packet())
        self.assertEqual((two["action"], Path(two["path"]).read_bytes()), ("unchanged", before))
        # 已經併過的父包再併一次也不會長出重複紀錄。
        merged = packet.load(one["path"])
        receipt, files = exporters.load_run(self.state, self.run_id)
        receipt["run"]["packet_source_sha"] = merged["source_sha"]
        again = exporters.research_packet(receipt, files, merged)
        self.assertEqual(len(again["records"]), len(merged["records"]))

    def test_wrong_parent_or_tampered_run(self):
        other = make_packet()
        other["gaps"].append("x")
        other["source_sha"] = packet.source_sha(other)
        with self.assertRaises(RelayError):
            exporters.export_research(self.state, self.run_id, other)
        target = self.state / "runs" / self.run_id / "claims.json"
        target.write_text(target.read_text().replace("先進封裝", "記憶體"))
        with self.assertRaises(RelayError) as caught:
            exporters.export_research(self.state, self.run_id, make_packet())
        self.assertEqual(caught.exception.code, "run_file_changed")
        for bad in ("../x", "run-../../x", "run-nope"):
            with self.assertRaises(RelayError):
                exporters.load_run(self.state, bad)

    def test_p1_accepts(self):
        if not (P1 / "scripts" / "publish-shared-research.mjs").is_file() or not shutil.which("node"):
            if os.environ.get("RELAY_REQUIRE_P1") == "1":
                self.fail("RELAY_REQUIRE_P1=1 但找不到 P1 或 node")
            self.skipTest("本機沒有 P1 repo")
        for delta in (False, True):
            out = exporters.export_research(self.state, self.run_id, make_packet(), delta)
            got = exporters.p1_dry_run(out["path"], P1)
            self.assertEqual((got["dryRun"], got["source_sha"], got["recordCount"]), (True, out["source_sha"], out["records"]))
        bad = json.loads(Path(out["path"]).read_text())
        bad["records"][0]["text"] += "x"
        Path(out["path"]).write_text(json.dumps(bad))
        with self.assertRaises(RelayError) as caught:
            exporters.p1_dry_run(out["path"], P1)
        self.assertEqual(caught.exception.code, "p1_rejected")


class Map(StateCase):
    def make(self, **kwargs):
        receipt = run(self, [FakeAdapter("alpha", {"claims": [claim(), claim(claim="沒對到地圖", map_field=None)]},
                                         reviewer("agree")),
                             FakeAdapter("beta", {"claims": [bear()]}, reviewer("disagree", "gap", 0.2))], **kwargs)
        return receipt["run"]["run_id"]

    def view(self):
        return jsjson.loads((self.state / "map-candidates" / "candidate-evidence.json").read_bytes())

    def test_rows_have_provenance_and_no_score(self):
        out = exporters.export_map(self.state, self.make(), PIN, at().isoformat())
        self.assertEqual((out["rows_in_run"], out["added"], out["score_changed"]), (2, 2, False))
        row = [r for r in self.view()["rows"] if r["origin"]["adapter"] == "alpha"][0]
        self.assertEqual((row["directionId"], row["field"], row["effect"], row["code"], row["codeInDirection"]),
                         (10, "factors.缺", "supports", "2330", True))
        self.assertEqual((row["reconcile"]["conflict"], row["hitRate"]["n"], row["scoreChange"]), (True, 0, None))
        self.assertEqual(row["basedOn"]["current"], PIN["directions"][9]["current"]["factors.缺"])
        self.assertEqual(row["citations"][0]["sources"][0]["sha256"], "b" * 64)
        self.assertNotIn("probability", json.dumps(self.view()))

    def test_rerun_adds_nothing_and_retract_sticks(self):
        run_id = self.make()
        exporters.export_map(self.state, run_id, PIN, at().isoformat())
        before = (self.state / "map-candidates" / "changes.jsonl").read_bytes()
        self.assertEqual(exporters.export_map(self.state, run_id, PIN, at("2026-11-21").isoformat())["added"], 0)
        self.assertEqual((self.state / "map-candidates" / "changes.jsonl").read_bytes(), before)
        store = exporters.MapCandidates(self.state)
        target = self.view()["rows"][0]["rowId"]
        store.retract(at().isoformat(), "TEST 引文過期", row_id=target)
        self.assertEqual((len(self.view()["rows"]), self.view()["retracted"]), (1, [target]))
        # 回退後重跑同一輪，不會把它帶回來。
        self.assertEqual(exporters.export_map(self.state, run_id, PIN, at().isoformat())["added"], 0)
        self.assertEqual(len(self.view()["rows"]), 1)
        store.retract(at().isoformat(), "TEST 誤退", to_version=2)
        self.assertEqual((len(self.view()["rows"]), self.view()["version"]), (2, 4))

    def test_retract_whole_run_and_same_day_second_run(self):
        one, two = self.make(), self.make(attempt=2)
        for run_id in (one, two):
            exporters.export_map(self.state, run_id, PIN, at().isoformat())
        self.assertEqual(len(self.view()["rows"]), 4)
        exporters.MapCandidates(self.state).retract(at().isoformat(), "TEST", run_id=one)
        self.assertEqual({r["origin"]["runId"] for r in self.view()["rows"]}, {two})
        for kwargs in ({"row_id": "M-x"}, {"run_id": one}, {"to_version": 99}, {}, {"row_id": "a", "run_id": "b"}):
            with self.assertRaises(RelayError):
                exporters.MapCandidates(self.state).retract(at().isoformat(), "TEST", **kwargs)

    def test_tampered_log_and_bad_row_refused(self):
        exporters.export_map(self.state, self.make(), PIN, at().isoformat())
        row = self.view()["rows"][0]
        for change in ({"scoreChange": 5}, {"level": 1}, {"status": "adopted"}, {"field": "total"}, {"effect": "none"}):
            # 連 rowId 都重算過，才證明擋的是 schema 而不是指紋。
            body = dict(row, **change)
            body.pop("rowId")
            body["rowId"] = "M-" + jsjson.fingerprint(body)[:24]
            with self.assertRaises(RelayError) as caught:
                exporters.check_row(body)
            self.assertEqual(caught.exception.code, "map_row_schema")
        with self.assertRaises(RelayError):
            exporters.check_row(dict(row, claim="改過"))
        path = self.state / "map-candidates" / "changes.jsonl"
        path.write_text(path.read_text().replace("supports", "weakens"))
        with self.assertRaises(RelayError):
            exporters.MapCandidates(self.state).rebuild()


def prices(stock, index=None):
    days = ["2026-11-19", "2026-11-20", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"]
    return FakePrices({"2330": dict(zip(days, stock)), "TAIEX": dict(zip(days, index or ["100"] * len(days)))})


class Resolve(StateCase):
    UP = ["100", "100", "101", "101", "101", "102", "102"]

    def setUp(self):
        super().setUp()
        self.book = ledger.Ledger(self.state)

    def start(self, *rows, **kwargs):
        run(self, [FakeAdapter("a", {"claims": list(rows) or [claim()]})], **kwargs)

    def test_hit_miss_and_brier(self):
        self.start(claim(), claim(op="<=", threshold=-1.0, probability=0.3))
        self.assertEqual(self.book.resolve(prices(self.UP), at("2026-11-26"))["resolved"], 2)
        row = [r for r in self.book.scoreboard()["rows"] if r["question_type"] == "ALL"][0]
        self.assertEqual((row["n"], row["hits"], row["hit_rate"]), (2, 2, 1.0))
        self.assertAlmostEqual(row["brier"], (0.16 + 0.09) / 2)
        self.assertIn("樣本不足", row["note"])
        self.assertEqual(self.book.resolve(prices(self.UP), at("2026-11-27"))["resolved"], 0)  # 只判一次
        got = self.book.hit_rate("fake:a", "close_return_pct:<=7d")
        self.assertEqual((got["n"], got["hits"]), (2, 2))

    def test_exact_threshold_and_excess(self):
        self.start(claim(threshold=2.0), claim(metric="excess_return_pct", threshold=1.5))
        self.book.resolve(prices(self.UP, ["100", "100", "100", "100", "100", "101", "101"]), at("2026-11-26"))
        outcomes = {o["prediction_id"]: o for o in self.book.read()[1]}
        by_metric = {p["metric"]: outcomes[p["prediction_id"]] for p in self.book.read()[0]}
        self.assertEqual((by_metric["close_return_pct"]["outcome"], by_metric["excess_return_pct"]["outcome"]), (1, 0))
        self.assertEqual(by_metric["close_return_pct"]["base_session"], "2026-11-20")

    def test_not_due_and_missing_data_wait(self):
        self.start()
        cases = [(prices(self.UP), at("2026-11-25"), "not_due"), (prices(self.UP), at("2026-11-26", 14), "not_due"),
                 (prices(self.UP[:5], ["100"] * 5), at("2026-11-26"), "calendar_not_covering"),
                 (FakePrices({"TAIEX": prices(self.UP).rows["TAIEX"]}), at("2026-11-26"), "price_missing")]
        for source, now, reason in cases:
            self.assertEqual(self.book.resolve(source, now), {"resolved": 0, "manual_review": 0, "pending": {reason: 1}})

    def test_weekend_due_waits_for_next_session(self):
        self.start(claim(due_date="2026-11-22"))
        early = prices(self.UP[:2])
        self.assertEqual(self.book.resolve(early, at("2026-11-22"))["pending"], {"calendar_not_covering": 1})
        # 到期日前只有登記當天那個交易日，沒有新的收盤可判，轉人工。
        self.assertEqual(self.book.resolve(prices(self.UP), at("2026-11-23"))["manual_review"], 1)

    def test_corporate_action_and_jump_go_to_human(self):
        for source, reason in ((FakePrices(prices(self.UP).rows, [("2330", "2026-11-24")]), "corporate_action"),
                               (FakePrices(prices(self.UP).rows, None), "corporate_action_unknown"),
                               (prices(["100", "100", "50", "50", "50", "50", "50"]), "abnormal_jump")):
            self.assertEqual(ledger.judge(self.book.make(
                {"registered_at": at().isoformat(), "run_id": "run-x", "mode": "live", "packet_source_sha": "x"},
                dict(claim(), claim_id="K", citations=[]), {"adapter": "a", "identity": "i"}, "author", 0.6, False),
                source, at("2026-11-26"))["reason"], reason)

    def test_base_before_close_uses_previous_day(self):
        self.assertEqual(ledger.base_date(at("2026-11-20", 9)), "2026-11-19")
        self.assertEqual(ledger.base_date(at("2026-11-20", 15)), "2026-11-20")

    def test_manual_never_auto(self):
        self.start(claim(), claim(metric="manual", threshold=None))
        self.assertEqual(self.book.resolve(prices(self.UP), at("2026-11-26"))["pending"], {"manual_question": 1})

    def test_replay_does_not_touch_live_rate(self):
        self.start(mode="replay")
        self.book.resolve(prices(self.UP), at("2026-11-26"))
        self.assertEqual(self.book.scoreboard()["rows"], [])
        self.assertEqual(self.book.hit_rate("fake:a", "close_return_pct:<=7d")["n"], 0)
        self.assertEqual(self.book.scoreboard("replay")["rows"][0]["n"], 1)

    def test_tamper_truncate_and_duplicate(self):
        self.start(claim(), claim(stock_code="3711"))
        path = self.state / "ledger" / "predictions.jsonl"
        good = path.read_text()
        for bad in (good.replace('"probability":0.6', '"probability":0.9'), good.splitlines()[0] + "\n", ""):
            path.write_text(bad)
            with self.assertRaises(RelayError):
                self.book.read()
        path.write_text(good)
        self.assertEqual(len(self.book.read()[0]), 2)
        self.assertEqual(self.book.register(self.book.read()[0]), [])

    def test_crash_before_head_is_written_recovers(self):
        self.start(claim())
        head = self.state / "ledger" / "predictions.head.json"
        old = head.read_bytes()
        self.start(claim(stock_code="3711"), attempt=2)
        head.write_bytes(old)
        self.assertEqual(len(self.book.read()[0]), 2)
        self.start(claim(stock_code="3711", threshold=2.0), attempt=3)
        self.assertEqual(jsjson.loads(head.read_bytes())["count"], 3)
        head.unlink()
        self.assertEqual(len(self.book.read()[0]), 3)
        (self.state / "ledger" / "predictions.jsonl").unlink()
        head.write_bytes(old)
        with self.assertRaises(RelayError):
            self.book.read()


NVDA = [{"stock_id": "NVDA", "date": "2026-11-19", "Close": 145.98}, {"stock_id": "NVDA", "date": "2026-11-20", "Close": 125.53}]


class Triggers(StateCase):
    def setUp(self):
        super().setUp()
        self.config = jsjson.loads((AREA / "triggers.json").read_bytes())

    def decide(self, date, **kwargs):
        return triggers.decide(self.config, PIN, date, **kwargs)

    def test_nvda_drop(self):
        got = self.decide("2026-11-20", price_rows=NVDA)
        self.assertEqual((got["kind"], got["events"][0]["change_pct"]), ("event", -14.01))
        self.assertTrue({1, 3, 10} <= {d["id"] for d in got["directions"]})
        self.assertTrue({"3231", "3017", "2330"} <= set(got["codes"]))

    def test_nvda_news(self):
        for title in ("輝達執行長黃仁勳請辭", "美國擬對 NVIDIA 晶片祭新出口管制"):
            got = self.decide("2026-11-12", news_rows=[{"title": title, "published_at": "2026-11-12T08:00:00+08:00"}])
            self.assertEqual((got["kind"], got["events"][0]["entities"]), ("event", ["NVDA"]))
            self.assertIn(1, [d["id"] for d in got["directions"]])

    def test_local_stock_maps_to_its_direction(self):
        rows = [{"stock_id": "3017", "date": "2026-11-19", "close": 100}, {"stock_id": "3017", "date": "2026-11-20", "close": 92}]
        self.assertEqual([d["id"] for d in self.decide("2026-11-20", price_rows=rows)["directions"]], [3])

    def test_daily_rotates_over_directions_with_material(self):
        days = ["2026-11-%02d" % d for d in range(1, 11)]
        picked = [tuple(d["id"] for d in self.decide(day)["directions"]) for day in days]
        self.assertTrue(all(len(p) == 3 for p in picked))
        self.assertEqual({i for p in picked for i in p}, set(range(1, 21)))
        # 測試包只有 2330／3711 的料，對到「先進封裝」一個方向。
        self.assertEqual([d["id"] for d in self.decide(days[0], parent=make_packet())["directions"]], [10])

    def test_index_move_and_outcome_lists_do_not_spread(self):
        index = [{"stock_id": "TAIEX", "date": "2026-11-19", "close": 100}, {"stock_id": "TAIEX", "date": "2026-11-20", "close": 94}]
        base = make_packet()["records"][0]
        talk = make_packet(records=[dict(base, text="和 TAIEX 同期相比，公司營收持平。")])
        got = self.decide("2026-11-20", price_rows=index, parent=talk)
        self.assertEqual((got["kind"], got["directions"], got["codes"]), ("event", [], None))
        listed = dict(base, id="TEST:outcome", kind="selection_outcome", stock_codes=["1303"], text="清單提到 NVIDIA。")
        got = self.decide("2026-11-20", price_rows=NVDA, parent=make_packet(records=[base, listed]))
        self.assertNotIn("1303", got["codes"])

    def test_quiet_unmapped_and_word_boundaries(self):
        quiet = [{"stock_id": "2330", "date": "2026-11-19", "close": 100}, {"stock_id": "2330", "date": "2026-11-20", "close": 101}]
        got = self.decide("2026-11-20", price_rows=quiet, news_rows=[{"title": "公司說明會", "published_at": "2026-11-20"},
                                                                     {"title": "輝達辭職", "published_at": "2026-11-19"}])
        self.assertEqual((got["kind"], got["events"]), ("daily", []))
        got = self.decide("2026-11-20", news_rows=[{"title": "某公司執行長辭職", "published_at": "2026-11-20"}])
        self.assertEqual((got["kind"], len(got["unmapped_events"]), got["directions"]), ("event", 1, []))
        self.assertFalse(triggers.mentions("MU", "MULTI sanction"))
        self.assertFalse(triggers.mentions("2330", "12330 張"))
        self.assertTrue(triggers.mentions("MU", "美光（MU）"))

    def test_fires_once_per_day(self):
        one = self.decide("2026-11-20", price_rows=NVDA, state_dir=self.state, commit=True)
        two = self.decide("2026-11-20", price_rows=NVDA, state_dir=self.state, commit=True)
        self.assertEqual((one["fire"], two["fire"], two["kind"], len(two["already_fired"])), (True, False, "none", 1))
        self.assertEqual(self.decide("2026-11-21", state_dir=self.state, commit=True)["kind"], "daily")

    def test_dry_decision_does_not_write(self):
        self.decide("2026-11-20", price_rows=NVDA, state_dir=self.state)
        self.assertFalse((self.state / "triggers" / "fired.json").exists())

    def test_trigger_selects_records_and_changes_fingerprint(self):
        got = self.decide("2026-11-20", price_rows=NVDA, parent=make_packet())
        one = run(self, [FakeAdapter("a", {"claims": [claim()]})], trigger=got, as_of=at("2026-11-20"))
        two = run(self, [FakeAdapter("a", {"claims": [claim()]})])
        self.assertNotEqual(one["run"]["run_id"], two["run"]["run_id"])
        self.assertEqual(one["trigger"]["kind"], "event")

    def test_bad_input(self):
        self.assertEqual(self.decide("2026-11-20", price_rows=["x", {"stock_id": "NVDA", "date": "bad", "Close": 1}, {
            "stock_id": "NVDA", "date": "2026-11-20", "Close": "nan"}])["events"], [])
        for change in ({"price_move_pct": {}}, {"news_keywords": [""]}):
            with self.assertRaises(RelayError):
                triggers.decide(dict(self.config, **change), PIN, "2026-11-20")


if __name__ == "__main__":
    unittest.main()
