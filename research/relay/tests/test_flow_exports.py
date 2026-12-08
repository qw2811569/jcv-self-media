import json
import os
from pathlib import Path
import random
import shutil
import threading
import unittest
import unittest.mock

from helpers import AREA, CONFIG, PIN, TODAY, FakeAdapter, FakePrices, StateCase, at, bear, claim, labels_in, make_packet, reviewer
from relaylib import exporters, flow, jsjson, ledger, packet, triggers
from relaylib.common import RelayError

P1 = Path(os.environ.get("RELAY_P1_REPO", "/Volumes/JCV-Projects/app/portfolio-dashboard"))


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

    def test_different_questions_on_one_stock_are_not_agreement(self):
        # 2026-11-24 真模型：一個出股價題、一個出事實題，舊版湊成「同意」。
        fact = claim(metric="manual", threshold=None, condition="公司揭露 CoWoS 路線圖")
        a = FakeAdapter("a", {"claims": [claim(metric="excess_return_pct", due_date="2026-12-31"), claim(due_date="2026-11-26")]})
        b = FakeAdapter("b", {"claims": [dict(fact, due_date="2026-12-31"), claim(stock_code="3711")]})
        self.assertEqual(run(self, [a, b])["reconcile"], {"agree": 0, "conflict": 0, "only_one": 4})
        other = dict(fact, condition="測試機台交期拉長到 20 週")  # 同一檔、同一欄位，但不是同一題
        fields = [FakeAdapter("a", {"claims": [claim(), fact]}), FakeAdapter("b", {"claims": [claim(stock_code="3711"), other]})]
        self.assertEqual(run(self, fields, attempt=3)["reconcile"], {"agree": 0, "conflict": 0, "only_one": 4})
        both = [FakeAdapter("a", {"claims": [claim(), fact]}), FakeAdapter("b", {"claims": [claim(), fact]})]
        self.assertEqual(run(self, both, attempt=2)["reconcile"], {"agree": 4, "conflict": 0, "only_one": 0})

    def test_same_words_about_two_companies_are_two_questions(self):
        fact = claim(metric="manual", threshold=None, condition="公司上修全年財測", due_date="2026-12-31", map_field=None)
        for attempt, chance in enumerate((0.7, 0.3)):
            a = FakeAdapter("a", {"claims": [claim(), fact]})
            b = FakeAdapter("b", {"claims": [claim(stock_code="2382"), dict(fact, stock_code="3711", probability=chance)]})
            receipt = run(self, [a, b], attempt=attempt + 1)
            self.assertEqual(receipt["reconcile"], {"agree": 0, "conflict": 0, "only_one": 4})
        # 同一個模型對兩家公司寫同一句，兩題都要留。
        one = run(self, [FakeAdapter("a", {"claims": [claim(), fact, dict(fact, stock_code="3711")]})], attempt=3)
        self.assertEqual((one["claims"], one["voided"]), (3, {}))
        # 沒說在講誰的，不跟別人比。
        vague = dict(fact, stock_code=None, stance="neutral", direction_id=10, map_field="缺", map_effect="supports")
        for attempt, chance in enumerate((0.6, 0.2)):
            made = [FakeAdapter(n, {"claims": [claim(stock_code=c), dict(vague, probability=p)]})
                    for n, c, p in (("a", "2382", 0.6), ("b", "3711", chance))]
            self.assertEqual(run(self, made, attempt=4 + attempt)["reconcile"], {"agree": 0, "conflict": 0, "only_one": 4})
        # 審查者登記的是他審的那一題，不會被自己的同字題吃掉。
        made = [FakeAdapter(n, {"claims": [claim(stock_code=c), vague]}, reviewer("disagree", "gap", 0.2))
                for n, c in (("c", "2382"), ("d", "3711"))]
        run(self, made, attempt=9)
        rows = [p for p in ledger.Ledger(self.state).read()[0] if p["forecaster"]["adapter"] == "c" and "未指定" in p["question"]]
        self.assertEqual(sorted(p["role"] for p in rows), ["author", "reviewer"])

    def test_same_question_opposite_answer_is_conflict(self):
        # 同一題一個說會、一個說不會；模型自填的 stance 一樣也不能算同意。
        for attempt, pair in enumerate(((claim(), claim(probability=0.4)),
                                        (claim(metric="manual", threshold=None), claim(metric="manual", threshold=None, probability=0.3)),
                                        (claim(metric="close_price", threshold=900.0), claim(metric="close_price", threshold=900.0, probability=0.2)))):
            rows = [[row] if row["metric"] != "manual" else [row, claim(stock_code=code)] for row, code in zip(pair, ("3711", "2382"))]
            made = [FakeAdapter(n, {"claims": r}) for n, r in zip("ab", rows)]
            states = {c["question"]: c["state"] for c in claims_of(self, run(self, made, attempt=attempt + 1))}
            self.assertEqual(states[[q for q in states if "2330" in q or "人工" in q][0]], "conflict", pair)
        # 推不出方向的不算同意票。
        vague = [FakeAdapter(n, {"claims": [claim(op=">=", threshold=-3.0)]}) for n in "ab"]
        self.assertEqual(run(self, vague, attempt=9)["reconcile"], {"agree": 0, "conflict": 0, "only_one": 2})

    def test_opposite_effect_on_one_map_field_is_conflict(self):
        a = FakeAdapter("a", {"claims": [claim()]})
        b = FakeAdapter("b", {"claims": [claim(stock_code="3711", map_effect="weakens")]})
        receipt = run(self, [a, b])
        self.assertEqual(receipt["reconcile"]["conflict"], 2)
        self.assertEqual({r for c in claims_of(self, receipt) for r in c["conflict_reasons"]}, {"map_opposite"})

    def test_two_reviewers_take_different_roles(self):
        made = [FakeAdapter("a", {"claims": [claim()]}, reviewer()), FakeAdapter("x", offline="offline"),
                FakeAdapter("b", {"claims": [claim(stock_code="3711")]}, reviewer())]
        roles = [s["role"] for s in run(self, made)["stages"] if s["stage"] == "review"]
        self.assertEqual(sorted(roles), ["bear", "bull"])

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

    def test_infinite_number_in_one_answer(self):
        receipt = run(self, [FakeAdapter("inf", {"claims": [claim(probability=float("inf"))]}),
                             FakeAdapter("good", {"claims": [claim()]}, reviewer())])
        got = {s["adapter"]: s["reason"] for s in receipt["stages"] if s["stage"] == "propose"}
        self.assertEqual((receipt["status"], got["inf"]), ("complete", "json_invalid"))

    def test_manual_condition_is_anonymized_too(self):
        a = FakeAdapter("alpha", {"claims": [claim(), claim(metric="manual", threshold=None, condition="作為 Claude 我看公司會公告")]})
        b = FakeAdapter("beta", {"claims": [claim(stock_code="3711")]}, reviewer())
        run(self, [a, b])
        self.assertNotIn("Claude", [p for kind, p in b.prompts if kind == "review"][0].split("<DATA>")[0])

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
        # P4 快照換了也是另一輪。
        self.assertFalse(run(self, [FakeAdapter("a", {"claims": [claim()]})], pin=dict(PIN, p4_commit="f" * 40))["duplicate"])
        # 換模型、換截止日、換日期都是另一輪。
        self.assertFalse(run(self, [FakeAdapter("a", {"claims": [claim()]}, model="other")])["duplicate"])
        self.assertFalse(run(self, [FakeAdapter("a", {"claims": [claim()]})], cutoff="2026-11-20")["duplicate"])

    def test_crash_between_rename_and_register_recovers(self):
        one = run(self, [FakeAdapter("a", {"claims": [claim()]})])
        shutil.rmtree(self.state / "ledger")
        run(self, [FakeAdapter("a", {"claims": [claim()]})])  # 下一次跑輪會先補登記
        self.assertEqual(len(ledger.Ledger(self.state).read()[0]), one["newly_registered"])

    def test_repair_keeps_the_earliest_answer(self):
        run(self, [FakeAdapter("a", {"claims": [claim()]})], as_of=at(hour=9))
        shutil.rmtree(self.state / "ledger")  # 09 點那輪登記前當掉
        run(self, [FakeAdapter("a", {"claims": [claim(probability=0.9)]})], as_of=at(hour=20), attempt=2)
        book = ledger.Ledger(self.state)
        self.assertEqual([p["probability"] for p in book.read()[0]], [0.6])
        book.check_runs()
        for hour, chance in ((7, 0.55), (6, 0.8)):  # 兩輪都沒登記到：補的時候照時間先後，不照檔名
            run(self, [FakeAdapter("b", {"claims": [claim(probability=chance)]})], as_of=at(hour=hour), attempt=10 + hour)
        shutil.rmtree(self.state / "ledger")
        book = ledger.Ledger(self.state)
        self.assertEqual(flow.repair(book, self.state), 2)
        self.assertEqual(sorted(p["probability"] for p in book.read()[0]), [0.6, 0.8])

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
            self.assertIn("由人工判定" if "人工判定" in record["text"] else "由程式用行情判定", record["next_check"])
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
        again = exporters.research_packet(receipt, files, merged)
        self.assertEqual(len(again["records"]), len(merged["records"]))

    def test_replay_is_dated_by_execution_and_kept_apart(self):
        receipt = run(self, [FakeAdapter("a", {"claims": [claim(due_date="2026-11-25")]})], mode="replay", executed_at=at("2026-11-24"))
        out = exporters.export_research(self.state, receipt["run"]["run_id"], make_packet())
        self.assertTrue(out["sample_only"])
        self.assertIn("/samples/", out["path"])
        value = jsjson.loads(Path(out["path"]).read_bytes())
        self.assertEqual({r["available_on"] for r in value["records"] if r["id"].startswith("relay:")}, {"2026-11-24"})

    def test_small_samples_export_only_the_denominator(self):
        hit = {"n": 19, "hits": 15, "no_call": 0, "hit_rate": 0.79, "brier": 0.1, "note": "樣本不足（19 題），不可當勝率"}
        self.assertEqual(exporters.hit_text(hit), "樣本不足（19 題），不可當勝率")
        self.assertEqual([exporters.public_hit(hit)[k] for k in ("n", "hits", "rate", "brier")], [19, None, None, None])
        self.assertIn("命中 15／20", exporters.hit_text(dict(hit, n=20, note="未正式封存，僅供描述")))

    def test_wrong_parent_or_tampered_run(self):
        def changed(edit):
            value = make_packet()
            edit(value)
            value["source_sha"] = packet.source_sha(value)
            return value

        # 比該輪更新的包可以併（新紀錄要留著）；引用過的紀錄被改過就不行。
        extra = dict(make_packet()["records"][0], id="TEST:newer")
        out = exporters.export_research(self.state, self.run_id, changed(lambda v: v["records"].append(extra)))
        self.assertIn("TEST:newer", [r["id"] for r in packet.load(out["path"])["records"]])
        for edit, want in ((lambda v: v["records"][1].update(text="載板交期縮短了。"), "cited_record_changed"),
                           (lambda v: v["records"].pop(1), "cited_record_changed"),
                           (lambda v: v["sources"][1].update(sha256="c" * 64), "cited_source_changed")):
            with self.assertRaises(RelayError) as caught:
                exporters.export_research(self.state, self.run_id, changed(edit))
            self.assertEqual(caught.exception.code, want)
        target = self.state / "runs" / self.run_id / "claims.json"
        target.write_text(target.read_text().replace("先進封裝", "記憶體"))
        with self.assertRaises(RelayError) as caught:
            exporters.export_research(self.state, self.run_id, make_packet())
        self.assertEqual(caught.exception.code, "run_file_changed")
        for bad in ("../x", "run-../../x", "run-nope"):
            with self.assertRaises(RelayError):
                exporters.load_run(self.state, bad)

    def test_p1_accepts(self):
        if os.environ.get("RELAY_REQUIRE_P1") != "1":
            self.skipTest("開發機才有 P1；設 RELAY_REQUIRE_P1=1 才跑")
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
        out = exporters.export_map(self.state, self.make(), at().isoformat())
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
        exporters.export_map(self.state, run_id, at().isoformat())
        before = (self.state / "map-candidates" / "changes.jsonl").read_bytes()
        self.assertEqual(exporters.export_map(self.state, run_id, at("2026-11-21").isoformat())["added"], 0)
        self.assertEqual((self.state / "map-candidates" / "changes.jsonl").read_bytes(), before)
        store = exporters.MapCandidates(self.state)
        target = self.view()["rows"][0]["rowId"]
        store.retract(at().isoformat(), "TEST 引文過期", row_id=target)
        self.assertEqual((len(self.view()["rows"]), self.view()["retracted"]), (1, [target]))
        # 回退後重跑同一輪，不會把它帶回來。
        self.assertEqual(exporters.export_map(self.state, run_id, at().isoformat())["added"], 0)
        self.assertEqual(len(self.view()["rows"]), 1)
        store.retract(at().isoformat(), "TEST 誤退", to_version=2)
        self.assertEqual((len(self.view()["rows"]), self.view()["version"]), (2, 4))

    def test_new_p4_snapshot_does_not_duplicate_or_revive(self):
        run_id = self.make()
        exporters.export_map(self.state, run_id, at().isoformat())
        target = self.view()["rows"][0]["rowId"]
        exporters.MapCandidates(self.state).retract(at().isoformat(), "TEST", row_id=target)
        newer = dict(PIN, p4_commit="f" * 40)
        with unittest.mock.patch.object(exporters.pins, "load", lambda *a: newer):
            self.assertEqual(exporters.export_map(self.state, run_id, at().isoformat())["added"], 0)
        receipt, files = exporters.load_run(self.state, run_id)
        files["pin.json"] = (newer,) + files["pin.json"][1:]
        self.assertEqual(exporters.MapCandidates(self.state).add(exporters.map_rows(receipt, files), at().isoformat()), [])
        self.assertEqual(len(self.view()["rows"]), 1)

    def test_replay_goes_to_samples_only(self):
        out = exporters.export_map(self.state, self.make(mode="replay"), at().isoformat())
        self.assertTrue(out["sample_only"])
        self.assertIn("map-samples", out["path"])
        self.assertFalse((self.state / "map-candidates").exists())

    def test_deleted_change_log_is_noticed(self):
        run_id = self.make()
        exporters.export_map(self.state, run_id, at().isoformat())
        for name in ("changes.jsonl", "changes.head.json"):
            (self.state / "map-candidates" / name).unlink()
        with self.assertRaises(RelayError) as caught:
            exporters.export_map(self.state, run_id, at().isoformat())
        self.assertEqual(caught.exception.code, "map_log_truncated")

    def test_retract_whole_run_and_same_day_second_run(self):
        one, two = self.make(), self.make(attempt=2)
        for run_id in (one, two):
            exporters.export_map(self.state, run_id, at().isoformat())
        self.assertEqual(len(self.view()["rows"]), 4)
        exporters.MapCandidates(self.state).retract(at().isoformat(), "TEST", run_id=one)
        self.assertEqual({r["origin"]["runId"] for r in self.view()["rows"]}, {two})
        for kwargs in ({"row_id": "M-x"}, {"run_id": one}, {"to_version": 99}, {}, {"row_id": "a", "run_id": "b"}):
            with self.assertRaises(RelayError):
                exporters.MapCandidates(self.state).retract(at().isoformat(), "TEST", **kwargs)

    def test_tampered_log_and_bad_row_refused(self):
        exporters.export_map(self.state, self.make(), at().isoformat())
        row = self.view()["rows"][0]
        current = dict(row["basedOn"], current={"from": 0, "to": 1})
        for change in ({"basedOn": current}, {"scoreChange": 5}, {"level": 1}, {"status": "adopted"}, {"field": "total"}, {"effect": "none"}):
            # 連 rowId 都重算過，才證明擋的是 schema 而不是指紋。
            with self.assertRaises(RelayError) as caught:
                exporters.check_row(exporters.seal_row(dict(row, **change)))
            self.assertEqual(caught.exception.code, "map_row_schema")
        # 錯誤只印定位與規則名，不帶欄位值（模型寫的字不進錯誤訊息）。
        for change, where in (({"status": "祕密文字XYZ"}, "/status "), ({"claim": "", "condition": "祕密文字XYZ", "dueDate": "祕密文字XYZ"}, "/")):
            with self.assertRaises(RelayError) as caught:
                exporters.check_row(exporters.seal_row(dict(row, **change)))
            self.assertTrue(caught.exception.detail.startswith(where), caught.exception.detail)
            self.assertNotIn("XYZ", caught.exception.detail)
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
        got = self.book.hit_rate("a", "close_return_pct:<=7d")
        self.assertEqual((got["n"], got["hits"]), (2, 2))

    def test_exact_threshold_and_excess(self):
        self.start(claim(threshold=2.0), claim(metric="excess_return_pct", threshold=1.5))
        self.book.resolve(prices(self.UP, ["100", "100", "100", "100", "100", "101", "101"]), at("2026-11-26"))
        outcomes = self.book.read()[1]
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
                               (prices(["100", "100", "50", "50", "50", "50", "50"]), "abnormal_jump")):
            self.assertEqual(ledger.judge(self.book.make(
                {"registered_at": at().isoformat(), "run_id": "run-x", "mode": "live", "packet_source_sha": "x"},
                dict(claim(), claim_id="K", citations=[]), {"adapter": "a", "identity": "i"}, "author", 0.6, False),
                source, at("2026-11-26"))["reason"], reason)

    def test_base_is_registration_day_so_same_day_drop_is_not_credited(self):
        # 11/20 盤中登記，當天已大跌 8%；之後持平。「一週內跌 3%」不能因為當天的跌幅算中。
        for hour in (9, 14, 20):
            self.start(bear(threshold=-3.0, probability=0.9), as_of=at("2026-11-20", hour), attempt=hour)
        self.book.resolve(prices(["100", "92", "92", "92", "92", "92", "92"]), at("2026-11-26"))
        _, outcomes = self.book.read()
        self.assertEqual({(o["base_session"], o["outcome"]) for o in outcomes.values()}, {("2026-11-20", 0)})

    def test_unknown_corporate_action_waits_instead_of_locking(self):
        self.start()
        blind = FakePrices(prices(self.UP).rows, None)
        self.assertEqual(self.book.resolve(blind, at("2026-11-26"))["pending"], {"corporate_action_unknown": 1})
        self.assertEqual(self.book.resolve(prices(self.UP), at("2026-11-26"))["resolved"], 1)

    def test_manual_never_auto_and_human_can_settle_it(self):
        self.start(claim(), claim(metric="manual", threshold=None))
        self.assertEqual(self.book.resolve(prices(self.UP), at("2026-11-26"))["pending"], {"manual_question": 1})
        by_metric = {p["metric"]: p["prediction_id"] for p in self.book.read()[0]}
        late = {"prediction_id": by_metric["close_return_pct"], "status": "resolved", "outcome": 0}
        self.assertEqual(self.book._record([late]), [])  # 兩個程序同時判，晚到的不覆蓋
        with self.assertRaises(RelayError):  # 程式判過的不准人改
            self.book.adjudicate(by_metric["close_return_pct"], 0, "TEST", "t", at("2026-11-26"))
        with self.assertRaises(RelayError):
            self.book.adjudicate(by_metric["manual"], 1, "TEST", "t", at("2026-11-25"))
        self.book.adjudicate(by_metric["manual"], 1, "TEST", "t", at("2026-11-26"))
        with self.assertRaises(RelayError):
            self.book.adjudicate(by_metric["manual"], 0, "TEST", "t", at("2026-11-26"))
        self.assertEqual([r["n"] for r in self.book.scoreboard()["rows"] if r["question_type"] == "ALL"], [2])

    def test_human_settles_corporate_action(self):
        self.start()
        self.book.resolve(FakePrices(prices(self.UP).rows, [("2330", "2026-11-24")]), at("2026-11-26"))
        one = self.book.read()[0][0]["prediction_id"]
        self.assertEqual(self.book.scoreboard()["rows"][0]["manual_review"], 1)
        self.book.adjudicate(one, None, "TEST 除息，判不了", "t", at("2026-11-27"))
        self.assertEqual((self.book.scoreboard()["rows"][0]["void"], self.book.scoreboard()["rows"][0]["n"]), (1, 0))

    def test_same_model_same_question_counts_once(self):
        two = [FakeAdapter("a", {"claims": [claim()]}, reviewer("disagree", "gap", 0.3)),
               FakeAdapter("b", {"claims": [claim()]}, reviewer("disagree", "gap", 0.3))]
        receipt = run(self, two)
        self.assertEqual((receipt["reconcile"]["conflict"], receipt["newly_registered"]), (2, 2))
        self.assertEqual({(p["role"], p["probability"]) for p in self.book.read()[0]}, {("author", 0.6)})
        run(self, [FakeAdapter("a", {"claims": [claim(probability=0.9)]})], attempt=2)
        self.assertEqual(len(self.book.read()[0]), 2)

    def test_question_without_code_counts_once_per_model_per_day(self):
        # 沒代號的人工題：同一個模型同一天重跑，同一句只算一題；別家寫同一句、審查者各審各的，仍是不同題。
        vague = claim(metric="manual", threshold=None, stock_code=None, condition="三星宣布停供", stance="neutral")
        for attempt, chance in ((1, 0.6), (2, 0.9)):
            run(self, [FakeAdapter("a", {"claims": [claim(), dict(vague, probability=chance)]})], attempt=attempt)
        rows = [p for p in self.book.read()[0] if p["metric"] == "manual"]
        self.assertEqual([p["probability"] for p in rows], [0.6])
        self.book.check_runs()
        run(self, [FakeAdapter("b", {"claims": [claim(stock_code="2382"), vague]})], attempt=3)
        rows = [p for p in self.book.read()[0] if p["metric"] == "manual"]
        self.assertEqual({p["forecaster"]["adapter"] for p in rows}, {"a", "b"})
        self.assertEqual(len({p["question"] for p in rows}), 2)

    def test_replay_does_not_touch_live_rate(self):
        self.start(mode="replay")
        self.book.resolve(prices(self.UP), at("2026-11-26"))
        self.assertEqual(self.book.scoreboard()["rows"], [])
        self.assertEqual(self.book.hit_rate("a", "close_return_pct:<=7d")["n"], 0)
        self.assertEqual(self.book.scoreboard("replay")["rows"][0]["n"], 1)

    def test_tamper_truncate_and_duplicate(self):
        self.start(claim(), claim(stock_code="3711"))
        path, head = (self.state / "ledger" / name for name in ("predictions.jsonl", "predictions.head.json"))
        good, top = path.read_text(), head.read_bytes()
        for bad in (good.replace('"probability":0.6', '"probability":0.9'), good.splitlines()[0] + "\n", "", good + "\n",
                    good.rstrip("\n")):
            path.write_text(bad)
            with self.assertRaises(RelayError):
                self.book.read()
        # 刪尾再把 HEAD 改小、或刪掉 HEAD，都過不了。
        path.write_text(good.splitlines()[0] + "\n")
        for fake in (b'{"count":0,"sha":""}', None):
            head.unlink() if fake is None else head.write_bytes(fake)
            with self.assertRaises(RelayError):
                self.book.read()
        path.write_text(good)
        head.write_bytes(top)
        self.assertEqual(len(self.book.read()[0]), 2)
        self.assertEqual(self.book.register(self.book.read()[0]), [])

    def test_whole_ledger_deleted_is_noticed(self):
        self.start(claim())
        self.book.check_runs()
        shutil.rmtree(self.state / "ledger")
        with self.assertRaises(RelayError) as caught:
            ledger.Ledger(self.state).check_runs()
        self.assertEqual(caught.exception.code, "ledger_missing_run")

    def test_rewritten_ledgers_are_noticed(self):
        def rebuild(name, edit):
            chain = ledger.ChainFile(self.state / "ledger", name)
            bodies = edit(chain.read()[0])
            for path in (chain.path, chain.head):
                path.unlink()
            chain.append(bodies, "question_key" if name == "predictions" else "outcome_id")

        self.start(claim())
        self.book.resolve(prices(self.UP), at("2026-11-26"))
        self.start(claim(stock_code="3711", due_date="2026-12-03"), as_of=at("2026-11-27"))
        self.book.check_runs()
        # 整條鏈重算、收據沒動：改機率、刪結果帳都抓得到。
        rebuild("predictions", lambda rows: [dict(r, probability=0.9) for r in rows])
        with self.assertRaises(RelayError) as caught:
            self.book.check_runs()
        self.assertEqual(caught.exception.code, "ledger_differs_from_run")
        # 換編號、換成別輪、多塞一列也一樣。
        original = [dict(r, probability=0.6) for r in self.book.read()[0]]
        for edit in (lambda rows: [dict(r, probability=0.9, prediction_id="P-x" + r["prediction_id"]) for r in original],
                     lambda rows: [dict(r, run_id="run-" + "0" * 16) for r in original],
                     lambda rows: original + [dict(original[0], question_key="fake", prediction_id="P-fake")]):
            rebuild("predictions", edit)
            with self.assertRaises(RelayError) as caught:
                self.book.check_runs()
            self.assertEqual(caught.exception.code, "ledger_differs_from_run")
        rebuild("predictions", lambda rows: original)
        self.book.check_runs()
        rebuild("outcomes", lambda rows: [dict(r, outcome=0) for r in rows])
        with self.assertRaises(RelayError) as caught:
            self.book.check_runs()
        self.assertEqual(caught.exception.code, "outcomes_truncated")
        for name in ("outcomes.jsonl", "outcomes.head.json"):
            (self.state / "ledger" / name).unlink()
        with self.assertRaises(RelayError):
            self.book.check_runs()

    def test_index_gap_does_not_move_the_base_back(self):
        self.start()
        gap = prices(self.UP)
        del gap.rows["TAIEX"]["2026-11-20"]
        self.assertEqual(self.book.resolve(gap, at("2026-11-26"))["pending"], {"base_session_missing": 1})

    def test_duplicate_rows_written_directly_are_noticed(self):
        self.start(claim(), as_of=at(hour=9))
        self.start(claim(probability=0.9), as_of=at(hour=20), attempt=2)
        first = self.book.read()[0][0]
        later = [p for d in (self.state / "runs").iterdir() if d.name.startswith("run-")
                 for p in jsjson.loads((d / "predictions.json").read_bytes()) if p["probability"] == 0.9][0]
        chain = ledger.ChainFile(self.state / "ledger", "predictions")
        for rows in ([first, first], [later, first], [first, later]):
            prev, lines = "", []
            for body in rows:  # 不經過 append，直接照格式寫出一條合法的鏈
                digest = ledger.sha256(prev + jsjson.canonical(body))
                lines.append(jsjson.canonical({"prev": prev, "sha": digest, "body": body}))
                prev = digest
            chain.path.write_text("\n".join(lines) + "\n")
            chain.head.write_text(jsjson.canonical({"count": len(rows), "sha": prev}))
            self.assertEqual(len(self.book.read()[0]), 2)
            with self.assertRaises(RelayError) as caught:
                self.book.check_runs()
            self.assertEqual(caught.exception.code, "ledger_duplicate_question")

    def test_random_rewrites_of_the_ledger_are_noticed(self):
        # 隨機刪、重複、改欄位、換成別輪的列，重寫成一條合法的鏈：只要內容跟原本不同就一定被抓到。
        rng = random.Random(59)
        for i, hour in enumerate((8, 9, 10, 11)):
            self.start(claim(probability=0.5 + hour / 100), claim(stock_code=("3711", "2382", "3037", "3231")[i]), as_of=at(hour=hour),
                       attempt=hour)
        chain = ledger.ChainFile(self.state / "ledger", "predictions")
        good = chain.read()[0]
        spare = [p for d in (self.state / "runs").iterdir() if d.name.startswith("run-")
                 for p in jsjson.loads((d / "predictions.json").read_bytes()) if p not in good]
        self.assertTrue(len(good) >= 5 and spare)
        for _ in range(300):
            rows = list(good)
            for _ in range(rng.randint(1, 3)):
                at_row = rng.randrange(len(rows)) if rows else 0
                kind = rng.choice(("drop", "copy", "edit", "swap", "add"))
                if kind == "add" or not rows:
                    rows.insert(at_row, rng.choice(spare))
                elif kind == "drop":
                    rows.pop(at_row)
                elif kind == "copy":
                    rows.insert(rng.randrange(len(rows) + 1), rows[at_row])
                elif kind == "swap":
                    rows[at_row] = rng.choice(spare)
                else:
                    field, value = rng.choice((("probability", 0.99), ("threshold", -50.0), ("run_id", "run-" + "0" * 16),
                                               ("prediction_id", "P-x"), ("question_key", "x"), ("mode", "replay"), ("due_date", "2027-01-01")))
                    rows[at_row] = dict(rows[at_row], **{field: value})
            prev, lines = "", []
            for body in rows:
                digest = ledger.sha256(prev + jsjson.canonical(body))
                lines.append(jsjson.canonical({"prev": prev, "sha": digest, "body": body}))
                prev = digest
            chain.path.write_text("\n".join(lines) + "\n" if lines else "")
            chain.head.write_text(jsjson.canonical({"count": len(rows), "sha": prev}))
            same = sorted(map(jsjson.canonical, rows)) == sorted(map(jsjson.canonical, good))
            if same:
                self.book.check_runs()
            else:
                with self.assertRaises(RelayError):
                    self.book.check_runs()

    def test_missing_run_file_is_a_code(self):
        receipt = run(self, [FakeAdapter("a", {"claims": [claim()]})])
        (self.state / "runs" / receipt["run"]["run_id"] / "pin.json").unlink()
        with self.assertRaises(RelayError) as caught:
            run(self, [FakeAdapter("a", {"claims": [claim()]})], attempt=2)
        self.assertEqual((caught.exception.code, caught.exception.detail), ("run_file_missing", receipt["run"]["run_id"]))

    def test_every_file_of_a_round_is_checked_including_raw_answers(self):
        two = [FakeAdapter("a", {"claims": [claim()]}, reviewer()), FakeAdapter("b", {"claims": [claim(stock_code="2382")]}, reviewer())]
        receipt = run(self, two)
        folder = self.state / "runs" / receipt["run"]["run_id"]
        names = sorted(p.name for p in folder.iterdir() if p.name != "receipt.json")
        self.assertEqual(names, sorted(receipt["files"]))
        self.assertEqual([n for n in names if n.startswith("answer-")],
                         ["answer-a-propose.json", "answer-a-review.json", "answer-b-propose.json", "answer-b-review.json"])
        for name in names:
            raw = (folder / name).read_bytes()
            for damage, want in ((lambda f: f.write_bytes(raw + b" "), "run_file_changed"), (lambda f: f.unlink(), "run_file_missing")):
                damage(folder / name)
                with self.assertRaises(RelayError) as caught:
                    run(self, [FakeAdapter("c", {"claims": [claim()]})], attempt=2)
                self.assertEqual(caught.exception.code, want, name)
                (folder / name).write_bytes(raw)
        self.assertFalse(run(self, [FakeAdapter("c", {"claims": [claim()]})], attempt=2)["duplicate"])

    def test_live_time_is_taken_after_the_lock(self):
        made = [at(hour=10), at(hour=11)]
        with unittest.mock.patch.object(flow, "taipei_now", lambda: made[0]):
            receipt = flow.run_round(make_packet(), [FakeAdapter("a", {"claims": [claim()]})], CONFIG, self.state, None,
                                     cutoff="2026-11-19")
        self.assertEqual(receipt["run"]["registered_at"], at(hour=10).isoformat())

    def test_later_answer_cannot_replace_the_first(self):
        self.start(claim(), as_of=at(hour=9))
        self.start(claim(probability=0.9), as_of=at(hour=20), attempt=2)
        second = [p for d in (self.state / "runs").iterdir() if d.name.startswith("run-")
                  for p in jsjson.loads((d / "predictions.json").read_bytes()) if p["probability"] == 0.9]
        chain = ledger.ChainFile(self.state / "ledger", "predictions")
        for path in (chain.path, chain.head):
            path.unlink()
        chain.append(second, "question_key")
        with self.assertRaises(RelayError) as caught:
            self.book.check_runs()
        self.assertEqual(caught.exception.code, "ledger_differs_from_run")

    def test_old_receipt_is_a_code_not_a_crash(self):
        receipt = run(self, [FakeAdapter("a", {"claims": [claim()]})])
        path = self.state / "runs" / receipt["run"]["run_id"] / "receipt.json"
        old = jsjson.loads(path.read_bytes())
        old.pop("outcomes_version")
        path.write_text(json.dumps(old))
        with self.assertRaises(RelayError) as caught:
            self.book.check_runs()
        self.assertEqual(caught.exception.code, "receipt_old_format")

    def test_index_gap_on_due_day_waits_and_human_can_settle_later(self):
        self.start()
        gap = prices(self.UP)
        del gap.rows["TAIEX"]["2026-11-26"]
        self.assertEqual(self.book.resolve(gap, at("2026-11-27"))["pending"], {"market_session_missing": 1})
        one = self.book.read()[0][0]["prediction_id"]
        with self.assertRaises(RelayError):
            self.book.adjudicate(one, 1, "TEST", "t", at("2026-12-05"))
        self.book.adjudicate(one, 1, "TEST 行情源缺日", "t", at("2026-12-06"))
        self.assertEqual(self.book.resolve(prices(self.UP), at("2026-12-07")), {"resolved": 0, "manual_review": 0, "pending": {}})

    def test_changed_prediction_file_is_not_registered(self):
        receipt = run(self, [FakeAdapter("a", {"claims": [claim()]})])
        shutil.rmtree(self.state / "ledger")
        target = self.state / "runs" / receipt["run"]["run_id"] / "predictions.json"
        target.write_text(target.read_text().replace('"probability": 0.6', '"probability": 0.9'))
        with self.assertRaises(RelayError) as caught:
            run(self, [FakeAdapter("a", {"claims": [claim()]})])
        self.assertEqual(caught.exception.code, "run_file_changed")

    def test_crash_at_any_write_recovers(self):
        self.start(claim())
        head, path = (self.state / "ledger" / name for name in ("predictions.head.json", "predictions.jsonl"))
        real, writes = ledger.write_atomic, []

        def crash(target, data):
            if len(writes) == stop:
                raise OSError("TEST crash")
            writes.append(target)
            return real(target, data)

        for stop in (0, 1, 2):
            writes.clear()
            with unittest.mock.patch.object(ledger, "write_atomic", crash), self.assertRaises(OSError):
                self.start(claim(threshold=2.0 + stop), attempt=10 + stop)
            self.assertIn(len(self.book.read()[0]), (1 + stop, 2 + stop))
            self.start(claim(threshold=2.0 + stop), attempt=10 + stop)  # 重跑補登記
            self.assertEqual(len(self.book.read()[0]), 2 + stop)
        self.assertEqual(jsjson.loads(head.read_bytes())["count"], path.read_text().count("\n"))

    def test_broken_ledger_stops_before_calling_models(self):
        self.start(claim())
        (self.state / "ledger" / "predictions.head.json").unlink()
        made = FakeAdapter("a", {"claims": [claim()]})
        with self.assertRaises(RelayError):
            run(self, [made], attempt=2)
        self.assertEqual(made.prompts, [])

    def test_odd_line_separators_do_not_break_the_log(self):
        log = ledger.ChainFile(self.state / "x", "log")
        for i in range(3):
            log.append([{"id": i, "text": "甲\u2028乙\u2029丙\x85丁\x0b"}], "id")
        self.assertEqual(len(log.read()[0]), 3)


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
        talk = make_packet(records=[dict(base, stock_codes=["1303"], text="和 TAIEX 同期相比，公司營收持平。"),
                                    dict(base, id="TEST:two")])
        got = self.decide("2026-11-20", price_rows=index, parent=talk)
        # 大盤事件不從「提到大盤」的紀錄擴散，改照每日輪替挑方向。
        self.assertEqual((got["kind"], got["basis"][0]["via"], got["basis"][-1]["via"]), ("event", "market_wide", "daily_rotation"))
        listed = dict(base, id="TEST:outcome", kind="selection_outcome", stock_codes=["1303"], text="清單提到 NVIDIA。")
        mine = dict(base, id="relay:x", status="relay-candidate-unverified", stock_codes=["1303"], text="候選提到 NVIDIA。")
        got = self.decide("2026-11-20", price_rows=NVDA, parent=make_packet(records=[base, listed, mine]))
        self.assertNotIn("1303", got["codes"])

    def test_quiet_day_and_word_boundaries(self):
        quiet = [{"stock_id": "2330", "date": "2026-11-19", "close": 100}, {"stock_id": "2330", "date": "2026-11-20", "close": 101}]
        got = self.decide("2026-11-20", price_rows=quiet, news_rows=[{"title": "公司說明會", "published_at": "2026-11-20"},
                                                                     {"title": "輝達辭職", "published_at": "2026-11-18"}])
        self.assertEqual((got["kind"], got["events"]), ("daily", []))
        self.assertFalse(triggers.mentions("MU", "MULTI sanction"))
        self.assertFalse(triggers.mentions("2330", "12330 張"))
        self.assertTrue(triggers.mentions("MU", "美光（MU）"))

    def test_us_close_is_seen_next_morning_once(self):
        # 台北 11/21 早上才看得到美股 11/20 收盤；週末再問也還是同一個事件。
        one = self.decide("2026-11-21", price_rows=NVDA, state_dir=self.state)
        self.assertEqual((one["kind"], one["events"][0]["date"]), ("event", "2026-11-20"))
        triggers.commit(self.state, one)
        for date in ("2026-11-21", "2026-11-22", "2026-11-23"):
            self.assertEqual(self.decide(date, price_rows=NVDA, state_dir=self.state)["events"], [])
        self.assertEqual(self.decide("2026-11-30", price_rows=NVDA)["events"], [])  # 太舊的不算

    def test_news_time_is_taipei(self):
        row = {"title": "輝達財測下修", "published_at": "2026-11-19T20:00:00Z"}
        self.assertEqual(self.decide("2026-11-20", news_rows=[row])["kind"], "event")
        self.assertEqual(self.decide("2026-11-19", news_rows=[row])["events"], [])
        got = self.decide("2026-11-20", news_rows=[dict(row, published_at="2026-11-20T08:00:00"), "x", {"title": 1}])
        self.assertEqual((got["events"], got["ignored_news"]), ([], 3))

    def test_map_names_in_news(self):
        got = self.decide("2026-11-20", news_rows=[{"title": t, "published_at": "2026-11-20"} for t in ("緯創財測下修", "奇鋐財測下修")])
        self.assertEqual([e["entities"] for e in got["events"]], [["3231"], ["3017"]])
        self.assertEqual([d["id"] for d in got["directions"]], [1, 3])
        # 會撞詞的名字只認代號。
        got = self.decide("2026-11-20", news_rows=[{"title": "這個創意因關稅停擺", "published_at": "2026-11-20"}])
        self.assertEqual((got["events"], len(got["needs_human"])), ([], 1))
        got = self.decide("2026-11-20", news_rows=[{"title": "創意（3443）財測下修", "published_at": "2026-11-20"}])
        self.assertEqual(got["events"][0]["entities"], ["3443"])

    def test_unmapped_news_neither_fires_nor_eats_the_daily_round(self):
        news = [{"title": t, "published_at": "2026-11-20"} for t in ("某公司執行長辭職", "另一家公司執行長辭職")]
        got = self.decide("2026-11-20", news_rows=news, state_dir=self.state)
        self.assertEqual((got["kind"], len(got["needs_human"])), ("daily", 2))
        # 不在地圖上的個股大跌也一樣：只列給人看。
        off_map = [{"stock_id": "9999", "date": "2026-11-19", "close": 100}, {"stock_id": "9999", "date": "2026-11-20", "close": 91}]
        self.assertEqual([e["entities"] for e in self.decide("2026-11-20", price_rows=off_map)["needs_human"]], [["9999"]])
        triggers.commit(self.state, got)
        got = self.decide("2026-11-20", news_rows=news, state_dir=self.state)
        self.assertEqual((got["fire"], got["kind"], len(got["needs_human"])), (False, "none", 2))
        triggers.commit(self.state, got, human=True)
        self.assertEqual(self.decide("2026-11-20", news_rows=news, state_dir=self.state)["needs_human"], [])

    def test_event_without_material_does_not_block_the_daily_round(self):
        # 資料包只有 2330／3711 的料；1519 大跌對得到方向但沒料，不能一直卡著每日輪。
        rows = [{"stock_id": "1519", "date": "2026-11-19", "close": 100}, {"stock_id": "1519", "date": "2026-11-20", "close": 90}]
        got = self.decide("2026-11-20", price_rows=rows, parent=make_packet(), state_dir=self.state)
        self.assertEqual((got["kind"], [e["entities"] for e in got["needs_human"]]), ("daily", [["1519"]]))
        self.assertEqual(self.decide("2026-11-20", price_rows=rows)["kind"], "event")

    def test_synonyms_are_the_same_event(self):
        def news(title, day="2026-11-20"):
            return [{"title": title, "published_at": day}]

        one = self.decide("2026-11-20", news_rows=news("輝達執行長辭職"), state_dir=self.state)
        triggers.commit(self.state, one)
        for title in ("輝達執行長請辭", "NVIDIA CEO steps down"):
            self.assertEqual(self.decide("2026-11-20", news_rows=news(title), state_dir=self.state)["events"], [])
        # 昨天最後一次檢查之後才出的新聞，今天還看得到；已處理的不會再來。
        self.assertEqual(self.decide("2026-11-21", news_rows=news("輝達執行長辭職"), state_dir=self.state)["events"], [])
        late = self.decide("2026-11-21", news_rows=news("輝達財測下修"), state_dir=self.state)
        self.assertEqual((late["kind"], late["events"][0]["date"]), ("event", "2026-11-20"))

    def test_one_more_company_in_the_title_does_not_refire_the_first(self):
        def news(*titles):
            return [{"title": t, "published_at": "2026-11-20"} for t in titles]

        triggers.commit(self.state, self.decide("2026-11-20", news_rows=news("輝達執行長請辭"), state_dir=self.state))
        got = self.decide("2026-11-20", news_rows=news("輝達執行長請辭 台積電早盤重挫", "輝達執行長請辭，財測下修"), state_dir=self.state)
        self.assertEqual(sorted((e["entities"][0], e["topics"][0]) for e in got["events"]), [("2330", "人事異動"), ("NVDA", "財測下修")])
        two = self.decide("2026-11-20", news_rows=news("輝達、台積電都受出口管制影響"))
        self.assertEqual(sorted(e["entities"][0] for e in two["events"]), ["2330", "NVDA"])
        # 不同類別不會互相吞掉。
        one = self.decide("2026-11-20", news_rows=news("美光減產", "美光調漲價格漲價"))
        self.assertEqual(sorted(e["topics"][0] for e in one["events"]), ["減產", "漲價"])

    def test_event_rounds_leave_room_for_the_daily_round(self):
        for i, title in enumerate(("輝達執行長請辭", "輝達財測下修", "輝達停產")):
            got = self.decide("2026-11-20", news_rows=[{"title": title, "published_at": "2026-11-20"}], state_dir=self.state)
            self.assertEqual(got["kind"], "event" if i < 2 else "daily")
            triggers.count_round(self.state, got)
            triggers.commit(self.state, got)
            triggers.commit(self.state, got)  # 重複記沒有副作用
        self.assertEqual([e["title"] for e in got["deferred"]], ["輝達停產"])
        # 舊格式沒有 rounds 也讀得動。
        path = self.state / "triggers" / "fired.json"
        old = jsjson.loads(path.read_bytes())
        old.pop("rounds")
        path.write_text(json.dumps(old))
        self.assertEqual(self.decide("2026-11-20", state_dir=self.state)["kind"], "none")
        # 沒處理的、還在時窗內的，隔天看得到。
        late = self.decide("2026-11-21", news_rows=[{"title": "輝達停產", "published_at": "2026-11-20"}], state_dir=self.state)
        self.assertEqual(late["kind"], "event")

    def test_record_too_long_for_the_packet_is_not_material(self):
        rows = [{"stock_id": "3711", "date": "2026-11-19", "close": 100}, {"stock_id": "3711", "date": "2026-11-20", "close": 90}]
        long = make_packet(records=[dict(make_packet()["records"][1], text="長" * 5000)])
        self.assertEqual(self.decide("2026-11-20", price_rows=rows, parent=make_packet())["kind"], "event")
        wordy = make_packet(records=[dict(make_packet()["records"][1], text="短句一句在這裡。" * 600)])
        self.assertEqual(self.decide("2026-11-20", price_rows=rows, parent=wordy)["kind"], "event")
        self.assertFalse(self.decide("2026-11-20", price_rows=rows, parent=wordy, max_chars=4000)["fire"])
        # 整篇沒有一句能引的，模型寫了也會全部作廢，一樣不算有料。
        self.assertFalse(self.decide("2026-11-20", price_rows=rows, parent=long)["fire"])
        got = self.decide("2026-11-20", price_rows=rows, parent=long, max_chars=4000)
        self.assertEqual((got["fire"], len(got["needs_human"])), (False, 1))

    def test_place_names_do_not_look_like_companies(self):
        got = self.decide("2026-11-20", news_rows=[{"title": "市長因京華城案請辭", "published_at": "2026-11-20"}])
        self.assertEqual((got["events"], len(got["needs_human"])), ([], 1))
        got = self.decide("2026-11-20", news_rows=[{"title": "世芯財測下修", "published_at": "2026-11-20"}])
        self.assertEqual(got["events"][0]["entities"], ["3661"])
        got = self.decide("2026-11-20", news_rows=[{"title": "AES cuts guidance", "published_at": "2026-11-20"}])
        self.assertEqual(got["events"], [])

    def test_event_and_daily_are_separate_and_fire_once(self):
        one = self.decide("2026-11-20", price_rows=NVDA, state_dir=self.state)
        self.assertEqual(self.decide("2026-11-20", price_rows=NVDA, state_dir=self.state)["kind"], "event")  # 還沒 commit
        triggers.commit(self.state, one)
        two = self.decide("2026-11-20", price_rows=NVDA, state_dir=self.state)
        self.assertEqual((two["kind"], len(two["already_fired"])), ("daily", 1))  # 事件輪不占每日輪
        triggers.commit(self.state, two)
        self.assertFalse(self.decide("2026-11-20", price_rows=NVDA, state_dir=self.state)["fire"])
        self.assertEqual(self.decide("2026-11-21", state_dir=self.state)["kind"], "daily")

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
        for change in ({"price_move_pct": {}}, {"news_keywords": ["辭職"]}, {"news_keywords": {"x": [""]}}):
            with self.assertRaises(RelayError):
                triggers.decide(dict(self.config, **change), PIN, "2026-11-20")


if __name__ == "__main__":
    unittest.main()
