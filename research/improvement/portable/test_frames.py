#!/usr/bin/env python3
"""frames.py（RS-44）測試。

負件（NEGATIVES）取自真實歷史漏網，每筆寫出處；brief 列名但找不到歷史失敗的規則另列 SPEC_GUARDS，
出處是規格原文，不冒充歷史漏網。
正件用 RS-24 六契約、RS-26 樣本與 11/19 兩平台試用的真回件（已提交的 checkpoint）。
"""

import contextlib
import copy
import io
import json
from pathlib import Path
import subprocess
import sys
import unittest

import frames
import intake
import test_intake
import test_verification


ROOT = intake.ROOT
HERE = Path(__file__).resolve().parent
FIXTURE = HERE / "frames-fixtures/contradiction-batch.json"
# 本人 11/19 兩平台試用前三步的真回件（第 4 步是 CLI 代跑，另列）。
REAL_RETURNS = ["ckpt-jcv-pilot-a-c2g-20261119T0514-01", "ckpt-jcv-pilot-a-c2g-20261119T0514-02",
                "06e80dd0-099a-495c-949e-f3baa99668f3"]
RS26_SAMPLES = ["rs26-local-forward-paused", "rs26-local-forward-complete",
                "rs26-local-reverse-paused", "rs26-local-reverse-complete"]
ITEMS, CONSISTENCY, EXTERNAL = frames.pilot_batch()
BY_ID = {i["id"]: i for i in ITEMS}


def item(identifier):
    return copy.deepcopy(BY_ID[identifier])


def codes(row):
    return frames.check_item(row, ROOT)["codes"]


def ledger_row(**kw):
    """research/scripts/research/test_validate_ledger.py 的 base_row，原樣抄錄。"""
    row = {
        "claim_id": "C001", "type": "claim", "entity": "合晶", "metric": "股數", "unit": "股",
        "denominator": "n/a", "as_of": "2026-07-17", "methodology": "交易所實查", "source_tier": "official",
        "url": "https://tpex.example/6182", "publisher": "TPEx", "published_at": "2026-07-17",
        "accessed_at": "2026-07-19", "origin_id": "tpex-6182", "status": "unverified", "reviewer": "codex",
    }
    row.update(kw)
    return row


def media(origin, url):
    return {"origin_id": origin, "url": url, "publisher": origin.upper(), "source_tier": "media"}


class RealInputTests(unittest.TestCase):
    """驗收 3：真資料跑過，與既有 pilot.py／intake 逐筆一致（不比它們寬、不無故更嚴）。"""

    def test_six_contracts_pass_and_agree_with_pilot(self):
        rows = [r for r in CONSISTENCY if r["kind"] == "contract"]
        self.assertEqual([r["input"] for r in rows], [f"RS24-A-{n:02d}" for n in range(1, 7)])
        report = frames.check_batch(ITEMS, ROOT, EXTERNAL)
        verdicts = {r["id"]: r for r in report["items"]}
        for row in rows:
            self.assertEqual(row["existing"], "received", row)
            self.assertTrue(row["frame_items"])
            for identifier in row["frame_items"]:
                self.assertEqual(verdicts[identifier]["verdict"], "pass", verdicts[identifier])
        frames_by_contract = {r["input"]: {BY_ID[i]["frame"] for i in r["frame_items"]} for r in rows}
        self.assertEqual(frames_by_contract, {"RS24-A-01": {"F1"}, "RS24-A-02": {"F1"}, "RS24-A-03": {"F2"},
                                              "RS24-A-04": {"F2"}, "RS24-A-05": {"F3"}, "RS24-A-06": {"F3"}})
        # forecast 兩筆都缺期限：照收、標 deadline_missing（RS-24），不能計分。
        for identifier in ("RS24-A-05", "RS24-A-06"):
            self.assertEqual(verdicts[identifier]["labels"], ["deadline_missing"])

    def test_real_returns_and_rs26_samples_pass_and_agree_with_intake(self):
        rows = {r["input"]: r for r in CONSISTENCY if r["kind"] == "checkpoint"}
        for identifier in REAL_RETURNS + RS26_SAMPLES:
            self.assertEqual(rows[identifier]["existing"], "received")
        report = frames.pilot_report(ROOT)
        rows = {r["input"]: r for r in report["consistency"]}
        for identifier in REAL_RETURNS + RS26_SAMPLES:
            self.assertTrue(rows[identifier]["agree"], rows[identifier])
            self.assertEqual(rows[identifier]["scan_codes"], [], rows[identifier])
        self.assertTrue(report["summary"]["consistent"])
        self.assertTrue(report["summary"]["clean"])
        self.assertEqual(report["scan"], [])

    def test_real_return_gap_codes_are_resolved_against_pilot_blindspots(self):
        findings = [i for i in ITEMS if i["frame"] == "finding" and i["checkpoint_id"] == REAL_RETURNS[1]]
        self.assertEqual(len(findings), 6)
        cited = {ref for f in findings for ref in f["gap_refs"]}
        self.assertEqual(cited, {"B-OFFICIAL-REV", "B-CUSTOMER", "B-FORECAST", "B-P4-FG"})
        # ChatGPT 反向停點一筆缺口代號都沒帶（AUTORUN.md 記載）；frame 不把「沒帶」當錯。
        reverse = [i for i in ITEMS if i["frame"] == "finding" and i["checkpoint_id"] == REAL_RETURNS[2]]
        self.assertEqual({ref for f in reverse for ref in f["gap_refs"]}, set())

    def test_cli_pilot_exit_zero_and_no_free_text(self):
        result = subprocess.run([sys.executable, str(HERE / "frames.py"), "pilot"], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        statement = BY_ID["RS24-A-01:2026H1"]["statement"]
        self.assertNotIn(statement, result.stdout)
        self.assertNotIn("附件的歷史快照", result.stdout)  # 回件自由文字不回顯


# (名稱, 出處, 建構負件, 期望代碼)
# NEGATIVES：真實歷史漏網（brief 第 2 點）。SPEC_GUARDS：brief 第 1 點列名的規則（例如 F3 不可含 expression），
# 找不到實際發生過的失敗，出處是規格或 gate 原文；分開列、不冒充歷史漏網（RS-44 審查第一輪 major）。
NEGATIVES = []
SPEC_GUARDS = []


def negative(name, provenance, expected):
    def register(build):
        NEGATIVES.append((name, provenance, build, expected))
        return build
    return register


def guard(name, provenance, expected):
    def register(build):
        SPEC_GUARDS.append((name, provenance, build, expected))
        return build
    return register


@negative("F1 confirmed 單源", "test_validate_ledger.py『ledger: confirmed 單源 FAIL』；PLAYBOOK 紀律 #3",
          "F1.single_source_confirmed")
def _():
    row = item("RS24-A-02:3236")  # 只有 S12 一個來源
    row["status"] = "confirmed"
    return row


@negative("F1 origin 空白變體算兩源", "test_validate_ledger.py『origin 空白變體』R4-N2a", "F1.single_source_confirmed")
def _():
    return frames.from_ledger_row(ledger_row(claim_id="C020", status="confirmed", origin_id="same-origin",
                                             corroborating_origins=[{"origin_id": "same-origin ", "url": "https://x.example",
                                                                     "publisher": "X", "source_tier": "filing"}]))


@negative("F1 confirmed 無一手源", "test_validate_ledger.py『confirmed 無一手源』", "F1.confirmed_without_primary")
def _():
    return frames.from_ledger_row(ledger_row(claim_id="C011", status="confirmed", source_tier="media",
                                             corroborating_origins=[media("x2", "https://x2.example")]))


@negative("F1 空白 origin 的一手 tier 不算", "test_validate_ledger.py『空白 primary origin 不算一手』R5-N3",
          "F1.confirmed_without_primary")
def _():
    return frames.from_ledger_row(ledger_row(claim_id="C021", status="confirmed", origin_id="   ", source_tier="official",
                                             corroborating_origins=[media("m1", "https://m1.example"),
                                                                    media("m2", "https://m2.example")]))


@negative("F1 日期欄夾說明文字", "RS-17 彩排 attempt-1 exported_at『2026-11-14 (time and timezone unknown)』退補",
          "F1.date_format")
def _():
    row = item("RS24-A-01:2026H1")
    row["as_of"] = "2026-11-14 (time and timezone unknown)"
    return row


@negative("F1 來源日期是說明句", "RS-17 彩排 attempt-1 data_as_of『none (fictional teaching example); … 2026-11-13』退補",
          "F1.date_format")
def _():
    row = item("RS24-A-01:2026H1")
    row["sources"][0]["published_at"] = "none (fictional teaching example); package official-sources checked_at 2026-11-13"
    return row


@negative("F1 星期錯", "test_validate_ledger.py『dates: 錯 weekday 抓到』（2026-07-20 實為星期一）", "F1.date_format")
def _():
    return frames.from_ledger_row(ledger_row(as_of="2026-07-20（星期日）"))


@negative("F1 未知被填成 0", "RS-32：判斷包因仍有未知值被 P4 原 schema 拒收；凱基金缺 Q3 維持 null／pending，填 0 就會假裝通過",
          "F1.value_without_readable_source")
def _():
    row = item("RS24-A-02:3236")
    row["value"] = "0"
    row["sources"] = [dict(row["sources"][0], sha256=None, path=None, access_status="unavailable")]
    return row


@negative("F1 值是 null 卻沒寫缺什麼", "RS-32 README：未知留 null 時同時寫『待 2026-11-30（星期一）後補查』",
          "F1.unknown_without_reason")
def _():
    row = item("RS24-A-02:3236")
    row["value"] = None
    row["missing"] = []
    return row


@guard("F1 沒讀到原件卻填指紋", "VERIFICATION.md（RS-40）：原件取不到照實寫 null，不能填值", "F1.unknown_filled")
def _():
    row = item("RS24-A-02:3236")
    row["sources"] = row["sources"] + [dict(row["sources"][0], origin_id="S12-copy", path=None, access_status="unavailable")]
    return row


@guard("F1 來源檔被換過", "pilot.py source_status『source_revision』（RS-24 固定 S04–S12 hash）", "F1.source_hash_mismatch")
def _():
    row = item("RS24-A-01:2026H1")
    row["sources"][1]["sha256"] = "0" * 64
    return row


@negative("F1 證據路徑斷鏈", "PLAYBOOK 紀律 #1：.tmp 被清理後 9 個被引用證據檔有 7 個消失，斷鏈不報錯",
          "F1.locator_unresolved")
def _():
    row = item("RS24-A-01:2026H1")
    row["sources"][0]["locator"] = "repo://.tmp/rs-evidence/removed-file.json"
    return row


@negative("F1 六元組分母未知", "RS-24 A-02 的分母真的待核（basis『三者分母待核』）；PLAYBOOK 紀律 #5",
          "F1.six_tuple_missing")
def _():
    row = item("RS24-A-02:3236")
    row["denominator"] = "未知"
    return row


@negative("F1 期間與截止日不同期", "VERIFICATION.md 已知缺口：單日截止日配季度原件會被判同期", "F1.period_as_of_mismatch")
def _():
    row = item("RS24-A-01:2026H1")
    row["as_of"] = "2026-03-31"
    return row


@negative("F1 兩來源同一定位", "RS-44 本票掃 6862 帳本抓到的真漏網：C084 兩個 origin 的網址相同（frame 全綠、G2 才抓到，已先修 gate）",
          "F1.confirmed_sources_not_distinct")
def _():
    portal = "https://www.cninfo.com.cn/new/disclosure/stock?stockCode=002138"
    return frames.from_ledger_row(ledger_row(
        claim_id="C084", entity="順絡電子（002138）", metric="datacenter_revenue_share", status="confirmed",
        origin_id="sunlord-ir-2026-06", url=portal, source_tier="company",
        corroborating_origins=[{"origin_id": "sunlord-annual-2025", "url": portal,
                                "publisher": "深圳順絡電子股份有限公司 2025 年年度報告", "source_tier": "filing"}]))


@negative("F2 重算不符", "pilot.py historical_checks『calculation_mismatch』；PLAYBOOK 紀律 #9（51% 敘事沒重算）",
          "F2.recompute_mismatch")
def _():
    row = item("RS24-A-03")
    row["claimed"]["value"] = "-27.62"
    return row


@guard("F2 不照宣告精度就不符", "RS-24 A-03：Decimal 精確比值後才顯示二位；精確值 -27.6136… ≠ -27.61",
          "F2.recompute_mismatch")
def _():
    row = item("RS24-A-03")
    row["rounding"] = None
    return row


@negative("F2 股與張混加", "PLAYBOOK 紀律 #5：法人買賣超單位＝股（÷1000 成張）", "F2.unit_mismatch")
def _():
    row = item("RS24-A-04")
    row["operation"] = "sum"
    row["inputs"][0].update(value="1500000", unit="股")
    row["inputs"][1].update(value="1500", unit="張")
    row["claimed"] = {"value": "1501500", "unit": "股"}
    return row


@guard("F2 百分比相減寫成 %", "RS-24 A-04 凍結契約 unit=percentage-point（規格）",
          "F2.result_unit_mismatch")
def _():
    row = item("RS24-A-04")
    row["claimed"]["unit"] = "%"
    return row


@guard("F2 輸入少列", "RS-39 §3.1 F2『輸入全列』；RS-24 A-03 需分子分母兩項", "F2.inputs_incomplete")
def _():
    row = item("RS24-A-03")
    row["inputs"] = row["inputs"][:1]
    return row


@negative("F2 欄名去空白後重複", "VERIFICATION.md 已知缺口：重複欄位名在去空白前比對，`a=1` 與 ` a=2` 後者蓋前者",
          "F2.inputs_incomplete")
def _():
    row = item("RS24-A-03")
    row["inputs"][1]["name"] = " current"
    return row


@guard("F2 輸入寫成算式", "pilot.py validate：『來件不能執行 expression、SQL 或 fetch』", "F2.expression_not_allowed")
def _():
    row = item("RS24-A-03")
    row["inputs"][0]["value"] = "911645/1259410"
    return row


@guard("F2 夾帶 formula 欄", "pilot.py validate：『來件不能執行 expression』；RS-39 §3.1", "F2.expression_not_allowed")
def _():
    row = item("RS24-A-03")
    row["formula"] = "(current/base-1)*100"
    return row


@guard("F2 未知填 0 當分母", "推論自 RS-32『未知不得填 0』；沒有實際發生過分母填 0（規格守門）", "F2.division_by_zero")
def _():
    row = item("RS24-A-03")
    row["inputs"][1]["value"] = "0"
    return row


@negative("F3 期限缺件沒說明", "RS-24 README：due_at／settle_by=null 必附 deadline_missing；pilot『forecast_window_or_deadline』",
          "F3.deadline_missing_unexplained")
def _():
    row = item("RS24-A-05")
    row["deadline_missing"] = None
    return row


@guard("F3 只給 due_at", "RS-24 README：due_at=T，settle_by=T+7 日曆日，兩個要一起", "F3.deadline_incomplete")
def _():
    row = item("RS24-A-05")
    row["due_at"], row["deadline_missing"] = "2027-05-15T23:59:59+08:00", None
    return row


@guard("F3 結算早於到期", "RS-24 README：settle_by=T+7 日曆日，不能早於 due_at", "F3.deadline_order")
def _():
    row = item("RS24-A-05")
    row.update(due_at="2027-05-15T23:59:59+08:00", settle_by="2027-05-01T23:59:59+08:00", deadline_missing=None)
    return row


@guard("F3 自填機率", "test_pilot.py p_internal=0.9 突變；pilot『unsupported_registry_or_confidence』",
          "F3.probability_without_registry")
def _():
    row = item("RS24-A-05")
    row["probability"] = "0.9"
    return row


@guard("F3 窗口開始後才登錄", "pilot.py validate『late』（received_at ≥ window_start）", "F3.late")
def _():
    row = item("RS24-A-05")
    row["received_at"] = "2027-01-02T00:00:00+08:00"
    return row


@guard("F3 operator 塞算式", "pilot.py：rule 只收固定白名單；『不能執行 expression』", "F3.operator")
def _():
    row = item("RS24-A-05")
    row["operator"] = "Revenue > 471241"
    return row


@guard("F3 夾帶 expression 欄", "pilot.py validate：『來件不能執行 expression』", "F3.expression_not_allowed")
def _():
    row = item("RS24-A-06")
    row["baseline"][0]["expression"] = "q1_2027/q1_2026-1"
    return row


@guard("F3 沒寫失效條件", "pilot.py『claim_contract_format』要求 counterevidence 文字", "F3.invalidation_missing")
def _():
    row = item("RS24-A-05")
    row["invalidation"] = ""
    return row


@guard("F3 基準只寫說明沒數字", "RS-24 A-05 baseline_ref『2026Q1 Revenue 471241仟元』；pilot『claim_contract_format』",
          "F3.baseline_missing")
def _():
    row = item("RS24-A-05")
    row["baseline"][0]["value"] = "2026Q1 Revenue 471241仟元"
    return row


@guard("F3 窗口顛倒", "RS-39 §3.1 F3 window；pilot『forecast_window_or_deadline』", "F3.window")
def _():
    row = item("RS24-A-06")
    row["window"] = {"start": row["window"]["end"], "end": row["window"]["start"]}
    return row


class NegativeTests(unittest.TestCase):
    """驗收 2：每個負件都有真實出處，而且被它該屬的 frame 擋下。"""

    def test_every_negative_has_provenance_and_is_caught(self):
        self.assertGreaterEqual(len(NEGATIVES), 15)
        self.assertGreaterEqual(len(SPEC_GUARDS), 15)
        for name, provenance, build, expected in NEGATIVES + SPEC_GUARDS:
            with self.subTest(name):
                self.assertTrue(provenance.strip())
                self.assertIn(expected, codes(build()), name)

    def test_unmutated_bases_pass(self):
        # 同一批底稿未突變時都過，確保負件擋下的是突變本身。
        for identifier in ("RS24-A-01:2026H1", "RS24-A-02:3236", "RS24-A-03", "RS24-A-04", "RS24-A-05", "RS24-A-06"):
            self.assertEqual(codes(item(identifier)), [], identifier)
        self.assertEqual(codes(frames.from_ledger_row(ledger_row())), [])
        self.assertEqual(codes(frames.from_ledger_row(ledger_row(
            claim_id="C002", status="confirmed",
            corroborating_origins=[{"origin_id": "semi-1", "url": "https://semi.example", "publisher": "SEMI",
                                    "source_tier": "official"}]))), [])

    def test_playbook_allowed_coarse_publication_dates_pass(self):
        # PLAYBOOK 紀律 #4：只有月／年粒度不得猜日，標「精確日未公告」；ASE 帳本實際這樣寫，不能誤擋。
        for value in ("2026-05", "2026", "精確日未公告", None, "2026-08-08（星期六）"):
            row = item("RS24-A-01:2026H1")
            row["sources"][0]["published_at"] = value
            self.assertEqual(codes(row), [], value)

    def test_repo_locator_resolves_and_secret_like_query_is_not_reflagged(self):
        # 6862 帳本實際用 repo:// 指自己的 pipeline，與帶 code= 參數的經濟部網址；第一版誤擋，已修。
        row = item("RS24-A-01:2026H1")
        row["sources"][0]["locator"] = "repo://stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis/corpus/pipeline/"
        self.assertEqual(codes(row), [])
        row["sources"][0]["locator"] = "https://dmz26.moea.gov.tw/GA/common/Common.aspx?code=G&no=1"
        self.assertEqual(codes(row), [])

    def test_registry_ref_cannot_unlock_probability(self):
        # 審查第一輪 major：registry_ref 填任何非 null 值都不能讓自填機率過關（同 pilot）。
        for ref, probability in (("", "0.9"), ("0", "0.9"), ("registry-x", None)):
            row = item("RS24-A-05")
            row["registry_ref"], row["probability"] = ref, probability
            self.assertIn("F3.probability_without_registry", codes(row), (ref, probability))

    def test_malformed_items_fail_alone_not_the_batch(self):
        # 審查第一輪 minor：型別怪的單筆被擋下，整批仍跑完。
        rows = [item("RS24-A-03"), "not-a-dict", dict(item("RS24-A-03"), id="bad-op", operation=["sum"]),
                dict(item("RS24-A-05"), id="bad-operator", operator=[">"]),
                dict(item("RS24-A-01:2026H1"), id="bad-status", status=["confirmed"])]
        report = frames.check_batch(rows, ROOT, EXTERNAL)
        verdicts = [r["verdict"] for r in report["items"]]
        self.assertEqual(verdicts, ["pass", "fail", "fail", "fail", "fail"])

    def test_scan_output_does_not_echo_free_text(self):
        # 審查第一輪 minor：塞進 id／ref 的自由文字不回顯。
        gap = {"frame": "gap", "id": "g", "affected_claims": ["任意 自由文字"], "status": "open", "resolved_by": None}
        report = frames.check_batch([gap], ROOT)
        self.assertNotIn("自由文字", json.dumps(report, ensure_ascii=False))
        self.assertIn(None, [f.get("ref") for f in report["scan"]])

    def test_unknown_blindspot_status_is_not_guessed_open(self):
        record = {"id": "B-X", "payload": {"affected_claims": ["RS24-A-01"], "status": "resolved"}}
        self.assertEqual(codes(frames.from_blindspot(record)), ["GAP.fields"])

    def test_rounding_matches_p4_diagnostic_fixed(self):
        import p4_diagnostic
        from fractions import Fraction
        for value in (Fraction(911645, 1259410) * 100 - 100, Fraction(-5, 1000), Fraction(5, 1000),
                      Fraction(-4, 1000), Fraction(31, 7)):
            self.assertEqual(frames.round_half_up(value, 2), Fraction(p4_diagnostic.fixed(value)), value)


# G 掃描的真實出處（批次層）
class ScanProvenanceTests(unittest.TestCase):
    def fact(self, identifier, value, unit="%", methodology="最新申報文件實查", period="2026-07-17", metric="持股％"):
        row = item("RS24-A-02:3236")
        row.update(id=identifier, claim_id=identifier, entity="合晶（6182）", metric=metric, unit=unit,
                   period=period, as_of=period, value=value, methodology=methodology)
        return row

    def scan(self, rows, external=()):
        report = frames.check_batch(rows, ROOT, external or EXTERNAL)
        self.assertTrue(report["summary"]["all_frames_pass"], report["items"])
        return {f["code"] for f in report["scan"]}

    def test_g1_memory_number_vs_filing(self):
        # PLAYBOOK 紀律 #2：記憶數字 51% → 實查 46.64%；兩筆各自格式全對，合起來矛盾。
        self.assertIn("G1.value_conflict", self.scan([self.fact("own-old", "51"), self.fact("own-new", "46.64")]))

    def test_g1_unit_scale(self):
        # PLAYBOOK 紀律 #5：法人買賣超單位＝股（÷1000 成張）。換算後相同不算衝突，不同才算。
        same = [self.fact("lots-a", "1500000", unit="股", metric="外資買賣超"), self.fact("lots-b", "1500", unit="張", metric="外資買賣超")]
        self.assertEqual(self.scan(same), set())
        wrong = [self.fact("lots-a", "1500000", unit="股", metric="外資買賣超"), self.fact("lots-b", "1500000", unit="張", metric="外資買賣超")]
        self.assertIn("G1.value_conflict", self.scan(wrong))
        mixed = [self.fact("x-a", "100", unit="股", metric="外資買賣超"), self.fact("x-b", "100", unit="TWD", metric="外資買賣超")]
        self.assertIn("G1.unit_conflict", self.scan(mixed))

    def test_g1_single_quarter_vs_cumulative(self):
        # PLAYBOOK 紀律 #5：FinMind 損益表＝單季、現金流＝累計；同一季兩種口徑。
        rows = [self.fact("q", "120", unit="TWD 百萬元", methodology="單季", period="2026Q2", metric="營業現金流"),
                self.fact("ytd", "260", unit="TWD 百萬元", methodology="年初至今累計", period="2026Q2", metric="營業現金流")]
        for row in rows:
            row["as_of"] = "2026-06-30"
        found = self.scan(rows)
        self.assertTrue({"G1.value_conflict", "G1.methodology_conflict"} <= found)

    def test_g2_syndicated_press_release(self):
        # PLAYBOOK：同一新聞稿／賣方報告的 N 家轉載＝同一 origin＝1 源；兩筆各自看都像兩源。
        x = item("RS24-A-02:3236")
        x.update(id="pr-x", claim_id="pr-x", status="confirmed", sources=[
            dict(x["sources"][0], origin_id="pr-1", source_tier="company", locator="https://ir.example.com/pr/1", path=None, sha256=None),
            dict(x["sources"][0], origin_id="news-1", source_tier="media", locator="https://news.example.com/1", path=None, sha256=None)])
        y = copy.deepcopy(x)
        y.update(id="pr-y", claim_id="pr-y", status="unverified",
                 sources=[dict(x["sources"][1], upstream_origin="pr-1")])
        self.assertEqual(self.scan([x]), set())
        self.assertIn("G2.confirmed_shared_origin", self.scan([x, y]))

    def test_g3_forward_reference_left_open(self):
        # RS-32：N12 留 PENDING_OWNER_RULING、兩家金控 Q3 待 2026-11-30 後補查＝前向參照；補上後沒關就是漏網。
        gap = {"frame": "gap", "id": "RS32-N12", "affected_claims": ["RS24-A-02"], "status": "open", "resolved_by": None}
        fill = item("RS24-A-02:3236")
        fill.update(id="N12-ruling", claim_id="N12-ruling", resolves=["RS32-N12"])
        rows = [i for i in ITEMS if i["frame"] in ("F1", "F2", "F3", "gap")] + [gap, fill]
        self.assertIn("G3.gap_filled_not_closed", self.scan(rows))
        closed = dict(gap, status="closed", resolved_by="N12-ruling")
        self.assertNotIn("G3.gap_filled_not_closed", self.scan(rows[:-2] + [closed, fill]))

    def test_g3_unknown_gap_code_and_dangling_claim(self):
        # 真回件 c2g-02 的 finding 形狀；改成引用不存在的缺口代號與 claim。
        rows = [i for i in ITEMS if i["frame"] in ("F1", "F2", "F3", "gap")]
        finding = {"frame": "finding", "id": "x:RS24-A-07", "claim_id": "RS24-A-07", "checkpoint_id": "x",
                   "gap_refs": ["B-OFFICIAL-REVENUE"]}
        found = self.scan(rows + [finding])
        self.assertTrue({"G3.dangling_ref", "G3.dangling_gap_ref"} <= found)


class ContradictionBatchTests(unittest.TestCase):
    """驗收 4：每個 frame 單獨全綠、合起來矛盾，G1～G3 必須抓到。"""

    EXPECTED = {
        ("G1.value_conflict", "RS44-C1-rev-2026H1"),
        ("G1.value_conflict", "RS44-C2-rev-2026Q1"),
        ("G2.confirmed_shared_origin", "RS44-C3-X"),
        ("G2.confirmed_shared_origin", "RS44-C4-X"),
        ("G3.dangling_ref", "RS44-C5-yoy"),
        ("G3.gap_filled_not_closed", "RS44-C6-GAP"),
        ("G3.gap_not_covering_claim", "RS44-C7:RS24-A-01"),
    }

    def test_each_frame_green_but_scan_catches_all_seven(self):
        batch, external = frames.load_batch(FIXTURE)
        report = frames.check_batch(batch, ROOT, external)
        self.assertTrue(report["summary"]["all_frames_pass"], [r for r in report["items"] if r["verdict"] != "pass"])
        caught = {(f["code"], i) for f in report["scan"] for i in f["ids"]}
        self.assertTrue(self.EXPECTED <= caught, self.EXPECTED - caught)
        self.assertEqual(report["summary"]["scan_findings"], 7)
        # 拿掉加進來的矛盾件，剩下的 RS-24 正本必須乾淨：抓到的是矛盾，不是誤報。
        base = [i for i in batch if not i["id"].startswith("RS44-")]
        self.assertEqual(frames.check_batch(base, ROOT, external)["scan"], [])

    def test_fixture_pilot_part_still_matches_adapters(self):
        batch, _ = frames.load_batch(FIXTURE)
        current = [i for i in ITEMS if i["frame"] in ("F1", "F2", "F3", "gap")]
        self.assertEqual([i for i in batch if not i["id"].startswith("RS44-")], current)

    def test_cli_check_exit_two_without_echoing_statements(self):
        result = subprocess.run([sys.executable, str(HERE / "frames.py"), "check", "--input", str(FIXTURE)],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertNotIn("另一份來件", result.stdout)
        self.assertEqual(json.loads(result.stdout)["summary"]["scan_findings"], 7)


class IntakeReceiptTests(test_verification.Base):
    """操作卡流程：intake 收件後，用收據 ID 跑 frame（checkpoint／feedback 各一）。"""

    def test_real_checkpoint_receipt(self):
        receipt = self.checkpoint_receipt()
        report = frames.intake_report(receipt["receipt_id"], self.repo, ROOT)
        self.assertEqual(report["input"]["kind"], "checkpoint")
        self.assertTrue(report["summary"]["clean"], report)
        claims = {i["id"] for i in report["items"] if i["frame"] in ("F1", "F2")}
        self.assertEqual(claims, {"RS24-A-01:2025H1", "RS24-A-01:2026H1", "RS24-A-02:3236", "RS24-A-02:3357",
                                  "RS24-A-02:6862", "RS24-A-03"})

    def test_feedback_receipt_source_layer(self):
        receipt = self.feedback_receipt()
        report = frames.intake_report(receipt["receipt_id"], self.repo, ROOT)
        self.assertEqual(report["input"]["kind"], "feedback")
        self.assertTrue(report["summary"]["clean"], report)

    def test_feedback_unknown_hash_filled_is_caught(self):
        data = test_intake.fake_feedback()
        data["items"][0]["sources"][0]["source_sha256"] = "c" * 64  # access_status 仍是 unavailable
        receipt = self.feedback_receipt(data)
        report = frames.intake_report(receipt["receipt_id"], self.repo, ROOT)
        self.assertIn("F1.unknown_filled", report["items"][0]["codes"])

    def test_refused_receipt_is_not_run(self):
        with contextlib.redirect_stderr(io.StringIO()):
            code = frames.main(["intake", "--receipt-id", "r-" + "0" * 32, "--intake-root", str(self.repo)])
        self.assertEqual(code, 1)


if __name__ == "__main__":
    unittest.main()
