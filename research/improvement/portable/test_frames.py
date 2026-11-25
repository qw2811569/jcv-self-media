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
import tempfile
import unittest

import frames
import intake
import report_frames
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
CORPUS_6862 = ROOT / "stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis/corpus"
CORPUS_INNOLUX = ROOT / "stock-reports/2026-07-22-innolux-3481/corpus"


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


@negative("F4 事件缺工具", "test_validate_ledger.py 的 E002／ledger: event 缺欄 FAIL",
          "F4.instrument")
def _():
    return frames.from_ledger_row(ledger_row(claim_id="E002", type="event", stage="definitive"))


@negative("F4 金額欄只有幣別", "6862 原帳 C020 在 amount 留 TWD，價格計算書的金額另在 methodology",
          "F4.amount_unit_only")
def _():
    source = CORPUS_6862 / "pipeline/sources.jsonl"
    return next(frames.from_ledger_row(row) for row in map(json.loads, source.read_text().splitlines())
                if row["claim_id"] == "C020")


@guard("F5 未知被填成零", "RS-39 §3.1 F5 的格式要求；RS-32 凱基金 Q3 原件維持 null／pending",
       "F5.unknown_filled")
def _():
    return dict(item("B-CUSTOMER"), value=0)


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
        self.assertEqual(codes(frames.from_blindspot(record)), ["F5.fields"])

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
        # RS-44 的負件凍結。比對同一批輸入在舊格式可表達的欄位。
        current = [{k: v for k, v in i.items() if k != "downgrade"}
                   if i["frame"] != "F5" else dict({k: i[k] for k in frames.GAP_KEYS}, frame="gap")
                   for i in ITEMS if i["frame"] in (*frames.CLAIM_FRAMES, "F5")]
        self.assertEqual([i for i in batch if not i["id"].startswith("RS44-")], current)

    def test_cli_check_exit_two_without_echoing_statements(self):
        result = subprocess.run([sys.executable, str(HERE / "frames.py"), "check", "--input", str(FIXTURE)],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertNotIn("另一份來件", result.stdout)
        self.assertEqual(json.loads(result.stdout)["summary"]["scan_findings"], 7)


class ResearchReportTests(unittest.TestCase):
    def test_report_entry_point_can_clear_bound_numeric_text_and_required_scope(self):
        # 保留 3481 C012 原帳與實際交易金額，縮成一份可獨立重跑的報告切片。
        source = ROOT / "stock-reports/2026-07-22-innolux-3481/corpus/pipeline/sources.jsonl"
        event = next(line for line in source.read_text().splitlines() if json.loads(line)["claim_id"] == "C012")
        self.assertIn("63.25 億元", json.loads(event)["amount"])
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            pipeline = root / "pipeline"
            pipeline.mkdir()
            (pipeline / "sources.jsonl").write_text(event + "\n", encoding="utf-8")
            (pipeline / "sources.md").write_text("ledger_count: 1\n", encoding="utf-8")
            (root / "coverage.md").write_text(
                "| req_id | 對象 | phase_id | coverage_status | evidence |\n"
                "| --- | --- | --- | --- | --- |\n"
                "| sale | 群創 | P4 | done | C012 |\n", encoding="utf-8")
            (root / "table.md").write_text("| 交易額（億元） |\n| --- |\n| 63.25 |\n", encoding="utf-8")
            fragment = "群創與矽品的南科廠房交易額為 63.25 億元"
            (root / "report.md").write_text(fragment + "。\n", encoding="utf-8")
            scope = root / "scope.json"
            scope.write_text(json.dumps({
                "required": [{"requirement_id": "sale", "subject": "群創"}],
                "traces": [{"file": "report.md", "line": 1, "fragment": fragment, "literal": "63.25 億元",
                            "source": {"table": "table.md", "line": 3, "column": 1}}],
            }), encoding="utf-8")
            result = frames.research_report(root, ["report.md"], scope, root)
        self.assertTrue(result["summary"]["clean"], result)
        self.assertEqual(result["narrative"]["matched_fragments"], 1)

    def test_rs47_round_five_6862_resolution_without_locators_stays_open(self):
        # RS-47 第五輪 proof v7：移除 C072 的兩個原件定位，保留原帳的 confirmed。
        rows = {row["claim_id"]: row for row in map(json.loads, (CORPUS_6862 / "pipeline/sources.jsonl").read_text().splitlines())}
        evidence = frames.from_ledger_row(rows["C072"])
        gap = {"frame": "F5", "id": "peer-comparison", "requirement_id": "peer-comparison",
               "affected_claims": ["peer-conclusion"], "reason": "待補同業比較", "trigger": "核實臺慶科的同日估值",
               "value": None, "status": "closed", "resolved_by": "C072"}
        downstream = dict(copy.deepcopy(evidence), id="peer-conclusion", claim_id="peer-conclusion")
        evidence["resolves"] = [gap["id"]]
        for source in evidence["sources"]:
            source["locator"] = None
        report = frames.check_batch([evidence, downstream, gap], ROOT)
        self.assertEqual(report["open_gaps"], [gap["id"]])
        self.assertFalse(report["summary"]["clean"])
        self.assertIn("F5.verified_resolution_required", {issue["code"] for issue in report["scan"]})
        self.assertIn({"check": "G4", "code": "G4.undowngraded_conclusion", "ids": ["peer-conclusion"], "ref": gap["id"]},
                      report["scan"])
        original = frames.from_ledger_row(rows["C072"])
        original["resolves"] = [gap["id"]]
        for status, changed_locator, expected in (
                (None, None, [gap["id"]]),
                ("unverified", None, [gap["id"]]),
                ("verified", "", [gap["id"]]),
                # RS-50 獨立 reviewer 用臺慶科原件定位重現：破損的主機仍被當成有效網址。
                ("verified", original["sources"][1]["locator"].replace("mopsov.", "mopsov^."), [gap["id"]]),
                # RS-50 第二輪：原站路徑的 %ZZ 不是有效編碼，同一缺口不能關閉。
                ("verified", original["sources"][1]["locator"] + "%ZZ", [gap["id"]]),
                ("verified", original["sources"][1]["locator"] + "?document=%ZZ", [gap["id"]]),
                ("verified", original["sources"][1]["locator"] + "#%ZZ", [gap["id"]]),
                ("verified", original["sources"][1]["locator"] + "%20", []),
                ("verified", "https://example.invalid:not-a-port/original", [gap["id"]]),
                ("verified", "repo://README-not-present.md", [gap["id"]]),
                ("verified", f"repo://{CORPUS_6862.relative_to(ROOT).as_posix()}/pipeline/", [gap["id"]]),
                ("verified", None, [])):
            with self.subTest(status=status, locator=changed_locator):
                supplement = copy.deepcopy(original)
                if status:
                    supplement["verification_status"] = status
                if changed_locator is not None:
                    supplement["sources"][1]["locator"] = changed_locator
                result = frames.check_batch([supplement, downstream, gap], ROOT)
                self.assertEqual(result["open_gaps"], expected)
                self.assertEqual(result["summary"]["clean"], not expected, result)

    def test_rs50_innolux_resolution_requires_verified_dependencies(self):
        # RS-50 獨立 reviewer 重播群創 C012 補件依賴 C011，但 C011 仍待核或原件有矛盾。
        source = CORPUS_INNOLUX / "pipeline/sources.jsonl"
        rows = {row["claim_id"]: row for row in map(json.loads, source.read_text().splitlines())}
        gap = {"frame": "F5", "id": "sale-gap", "requirement_id": "sale", "affected_claims": [],
               "scope": "non-claim", "reason": "待附南科廠房交易公告", "trigger": "核實雙方公告",
               "value": None, "status": "closed", "resolved_by": "C012"}
        filled = frames.from_ledger_row(dict(rows["C012"], verification_status="verified", resolves=[gap["id"]],
                                             depends_on=["C011"]))
        for status in ("unverified", "contradicted", "verified"):
            with self.subTest(status=status):
                supporting = frames.from_ledger_row(dict(rows["C011"], verification_status=status))
                result = frames.check_batch([supporting, filled, gap], ROOT)
                if status == "verified":
                    self.assertEqual(result["open_gaps"], [])
                    self.assertTrue(result["summary"]["clean"], result)
                else:
                    self.assertEqual(result["open_gaps"], [gap["id"]])
                    self.assertIn("F5.verified_resolution_required", {finding["code"] for finding in result["scan"]})
                    self.assertIn({"check": "G4", "code": "G4.undowngraded_conclusion", "ids": ["C012"], "ref": "C011"},
                                  result["scan"])

        # RS-50 第二輪：補件和直接依賴都標 verified，間接依賴缺件仍須擋結案、降級下游。
        supporting = frames.from_ledger_row(dict(rows["C011"], verification_status="verified", depends_on=["missing-source"]))
        downstream = frames.from_ledger_row(dict(rows["C013"], depends_on=["C012"]))
        result = frames.check_batch([supporting, filled, downstream, gap], ROOT)
        self.assertEqual(result["open_gaps"], [gap["id"]])
        self.assertIn("F5.verified_resolution_required", {finding["code"] for finding in result["scan"]})
        self.assertIn({"check": "G3", "code": "G3.dangling_ref", "ids": ["C011"], "ref": "missing-source"}, result["scan"])
        self.assertIn({"check": "G4", "code": "G4.undowngraded_conclusion", "ids": ["C013"], "ref": "C012"}, result["scan"])

    def test_rs60_everything_after_an_invalid_fill_must_downgrade(self):
        # RS-50 第三輪 Not proven：失效補件的直接下游漏報；缺件列成批次外編號時整條下游漏報。
        rows = {row["claim_id"]: row for row in
                map(json.loads, (CORPUS_INNOLUX / "pipeline/sources.jsonl").read_text().splitlines())}
        gap = {"frame": "F5", "id": "sale-gap", "requirement_id": "sale", "affected_claims": [],
               "scope": "non-claim", "reason": "待附南科廠房交易公告", "trigger": "核實雙方公告",
               "value": None, "status": "closed", "resolved_by": "C012"}
        filled = frames.from_ledger_row(dict(rows["C012"], verification_status="verified", resolves=[gap["id"]]))
        direct = frames.from_ledger_row(dict(rows["C013"], depends_on=["C012"]))

        def g4(items, external=()):
            result = frames.check_batch(items, ROOT, external)
            self.assertEqual(result["open_gaps"], [gap["id"]])
            return {(f["ids"][0], f["ref"]) for f in result["scan"] if f["code"] == "G4.undowngraded_conclusion"}

        broken = copy.deepcopy(filled)
        for source in broken["sources"]:
            source["locator"] = None  # 補件自己沒過單筆檢查
        refuted = dict(copy.deepcopy(filled), status="refuted")
        unverified = {key: value for key, value in filled.items() if key != "verification_status"}
        for label, fill in (("frame 不過", broken), ("已被推翻", refuted), ("沒有核實狀態", unverified)):
            with self.subTest(label):
                self.assertEqual(g4([fill, direct, gap]), {("C013", "C012")})
                self.assertEqual(g4([fill, dict(direct, downgrade="ACCEPTED-PARTIAL"), gap]), set())
        # 補件站得住、只是沒指回缺口：缺口照樣不能關，但引用它的結論不用降級。
        self.assertEqual(g4([{key: value for key, value in filled.items() if key != "resolves"}, direct, gap]), set())

        # 缺件在批次外：C011 靠 missing-source，C012（補件）靠 C011，C013 靠 C012。
        supporting = frames.from_ledger_row(dict(rows["C011"], verification_status="verified", depends_on=["missing-source"]))
        chained = dict(filled, depends_on=["C011"])
        want = {("C011", "missing-source"), ("C012", "C011"), ("C013", "C012")}
        self.assertEqual(g4([supporting, chained, direct, gap], ("missing-source",)), want)
        # 跟失效補件無關的批次外來源照常視為已知。
        other = frames.from_ledger_row(dict(rows["C014"], depends_on=["S08"]))
        self.assertEqual(g4([supporting, chained, direct, other, gap], ("missing-source", "S08")), want)
        # 無關的主張引用同一個批次外編號，也不被連帶點名（RS-60 第 1 輪審查）。
        other = frames.from_ledger_row(dict(rows["C014"], depends_on=["missing-source"]))
        self.assertEqual(g4([supporting, chained, direct, other, gap], ("missing-source",)), want)

    def test_rs60_narrative_citing_an_invalid_fill_needs_a_marker(self):
        # RS-60 第 1 輪審查：正文直接引用失效補件，要在引用旁標明狀態；補件核實後不用。
        source = CORPUS_INNOLUX / "pipeline/sources.jsonl"
        event = next(row for row in map(json.loads, source.read_text().splitlines()) if row["claim_id"] == "C012")
        gap = {"frame": "F5", "id": "sale-gap", "requirement_id": "sale", "affected_claims": [], "scope": "non-claim",
               "reason": "待附南科廠房交易公告", "trigger": "核實雙方公告", "value": None, "status": "closed", "resolved_by": "C012"}
        for status, flagged in (("unverified", True), (None, True), ("verified", False)):
            with self.subTest(status=status), tempfile.TemporaryDirectory() as scratch:
                root = Path(scratch)
                (root / "pipeline").mkdir()
                row = dict(event, resolves=[gap["id"]], **({"verification_status": status} if status else {}))
                (root / "pipeline/sources.jsonl").write_text(json.dumps(row, ensure_ascii=False) + "\n")
                (root / "pipeline/sources.md").write_text("ledger_count: 1\n")
                (root / "coverage.md").write_text("| req_id | 對象 | phase_id | coverage_status | evidence |\n"
                                                  "| --- | --- | --- | --- | --- |\n| sale | 群創 | P4 | done | C012 |\n")
                (root / "report.md").write_text("群創南科廠房已出售（C012）。\n")
                (root / "scope.json").write_text(json.dumps({"required": [{"requirement_id": "sale", "subject": "群創"}],
                                                             "gaps": [gap], "traces": []}))
                result = frames.research_report(root, ["report.md"], root / "scope.json", root)
                found = {i for f in result["scan"] if f["code"] == "G4.undowngraded_narrative" for i in f["ids"]}
                self.assertEqual("C012" in found, flagged, result["scan"])

    def test_rs60_pending_or_contradicted_fill_is_not_reported_as_filled(self):
        # RS-50 第三輪 Not proven：覆蓋表未標完成時，明列待核或有矛盾的補件被誤報已補齊。
        rows = {row["claim_id"]: row for row in
                map(json.loads, (CORPUS_INNOLUX / "pipeline/sources.jsonl").read_text().splitlines())}
        gap = {"frame": "F5", "id": "sale-gap", "requirement_id": "sale", "affected_claims": [],
               "scope": "non-claim", "reason": "待附南科廠房交易公告", "trigger": "核實雙方公告",
               "value": None, "status": "open", "resolved_by": None}
        for status, reported in (("unverified", False), ("contradicted", False), ("verified", True), (None, True)):
            with self.subTest(status=status):
                extra = {"verification_status": status} if status else {}
                fill = frames.from_ledger_row(dict(rows["C012"], resolves=[gap["id"]], **extra))
                result = frames.check_batch([fill, gap], ROOT)
                self.assertEqual("G3.gap_filled_not_closed" in {f["code"] for f in result["scan"]}, reported)
                # 覆蓋表真的標完成時，仍要點名缺口沒結案。
                done = frames.check_batch([fill, gap], ROOT, completed_requirements=("sale",))
                self.assertIn("G3.gap_filled_not_closed", {f["code"] for f in done["scan"]})

    def test_rs50_confirmed_event_without_a_source_locator_fails(self):
        # 同型重播，移除群創 C012 次來源的定位，保留另一來源和 confirmed。
        source = CORPUS_INNOLUX / "pipeline/sources.jsonl"
        event = next(row for row in map(json.loads, source.read_text().splitlines()) if row["claim_id"] == "C012")
        event["corroborating_origins"][0]["url"] = None
        self.assertIn("F1.locator_missing", codes(frames.from_ledger_row(event)))

    def test_rs50_rs24_calculation_does_not_accept_unicode_digits(self):
        # RS-24 A-03 的真算式不變，只替換輸入一個數字的字形。
        claim = item("RS24-A-03")
        value = claim["inputs"][0]["value"]
        claim["inputs"][0]["value"] = value[:-1] + "０１２３４５６７８９"[int(value[-1])]
        self.assertIn("F2.value_format", codes(claim))

    def test_rs50_g5_6862_trace_and_table_do_not_accept_superscripts(self):
        # 6862 正文與原表同列的 146.0 元，將末位零換成上標，保留原對照。
        body = CORPUS_6862.parent / "exports/report-text.txt"
        table = CORPUS_6862 / "sector-overview.md"
        fragment = "146.0 元"
        line = next(i for i, row in enumerate(table.read_text().splitlines(), 1) if "146.0" in row and row.startswith("|"))
        column = next(i for i, cell in enumerate(report_frames.table_cells(table.read_text().splitlines()[line - 1]), 1)
                      if "146.0" in cell)
        source = {"table": table.relative_to(ROOT).as_posix(), "line": line, "column": column}
        self.assertIn(fragment, body.read_text())
        changed = "146.⁰ 元"
        trace = {"literal": changed, "source": source}
        self.assertIsNone(report_frames.compare_trace(ROOT, changed, trace, {}, frames.report_scale))
        self.assertIsNone(report_frames.literal_number("146.⁰"))
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            changed_table = root / "table.md"
            changed_table.write_text(table.read_text().replace("146.0", "146.⁰"))
            self.assertIsNone(report_frames.table_value(root, dict(source, table="table.md")))
            body_slice = root / "body.txt"
            body_slice.write_text("收盤價¹元\n")
            issues, _ = report_frames.scan_narrative(root, ["body.txt"], [], set(), {}, frames.report_scale)
            self.assertEqual([issue["code"] for issue in issues], ["G5.manual_check_required"])

    def test_rs47_round_five_innolux_report_open_gap_after_fill(self):
        # RS-47 第五輪 proof v7：保留群創 C012 原帳，在報告切片明列補件與覆蓋表。
        source = CORPUS_INNOLUX / "pipeline/sources.jsonl"
        event = next(row for row in map(json.loads, source.read_text().splitlines()) if row["claim_id"] == "C012")
        self.assertEqual(event["status"], "confirmed")
        gap = {"frame": "F5", "id": "sale-gap", "requirement_id": "sale", "affected_claims": [],
               "scope": "non-claim", "reason": "待附南科廠房交易公告", "trigger": "核實雙方公告",
               "value": None, "status": "open", "resolved_by": None}
        for linked, disposition, downgraded in (
                (True, "done", False), (True, "out-of-scope-approved", False),
                (False, "done", False), (False, "out-of-scope-approved", False),
                # RS-50 獨立 reviewer 重播：已核補件的降級標記掩蓋了未結案。
                (True, "out-of-scope-approved", True)):
            with self.subTest(linked=linked, disposition=disposition, downgraded=downgraded), tempfile.TemporaryDirectory() as scratch:
                root = Path(scratch)
                pipeline = root / "pipeline"
                pipeline.mkdir()
                row = dict(event, resolves=[gap["id"]]) if linked else event
                if downgraded:
                    row.update(verification_status="verified", downgrade="unverified")
                (pipeline / "sources.jsonl").write_text(json.dumps(row, ensure_ascii=False) + "\n")
                (pipeline / "sources.md").write_text("ledger_count: 1\n")
                (root / "coverage.md").write_text(
                    "| req_id | 對象 | phase_id | coverage_status | evidence |\n"
                    "| --- | --- | --- | --- | --- |\n"
                    f"| sale | 群創 | P4 | {disposition} | C012 |\n")
                (root / "report.md").write_text("群創南科廠房交易公告。\n")
                scope = root / "scope.json"
                scope.write_text(json.dumps({"required": [{"requirement_id": "sale", "subject": "群創"}], "gaps": [gap]}))
                result = frames.research_report(root, ["report.md"], scope, root)
                self.assertEqual(result["open_gaps"], [gap["id"]])
                findings = [i for i in result["scan"] if i["code"] == "G3.gap_filled_not_closed"]
                self.assertEqual(result["summary"]["clean"], not (linked or disposition == "done"), result)
                self.assertEqual(bool(findings), linked or disposition == "done", result)

                # 第五輪同一份單筆報告在覆蓋表宣告 ¹，也曾被當成 1。
                if not linked and disposition == "out-of-scope-approved":
                    coverage = root / "coverage.md"
                    coverage.write_text(coverage.read_text().replace("| C012 |", "| ledger_count: ¹ |"))
                    result = frames.research_report(root, ["report.md"], scope, root)
                    self.assertIn("G6.coverage_ledger_count_review", {i["code"] for i in result["scan"]})
                if linked and disposition == "done":
                    (pipeline / "sources.jsonl").write_text(
                        json.dumps(dict(row, verification_status="verified"), ensure_ascii=False) + "\n")
                    closed = dict(gap, status="closed", resolved_by="C012")
                    scope.write_text(json.dumps({"required": [{"requirement_id": "sale", "subject": "群創"}], "gaps": [closed]}))
                    result = frames.research_report(root, ["report.md"], scope, root)
                    self.assertEqual(result["open_gaps"], [])
                    self.assertTrue(result["summary"]["clean"], result)

    def test_real_6862_report_findings_and_coverage_appendices(self):
        body = CORPUS_6862 / "sector-overview.md"
        report = frames.research_report(CORPUS_6862, [body])
        events = {r["id"] for r in report["items"] if r["frame"] == "F4"}
        self.assertEqual(events, {"C020", "C030", "C031", "C054"})
        self.assertFalse(report["summary"]["clean"])
        by_code = {}
        for issue in report["scan"]:
            by_code.setdefault(issue["code"], []).append(issue)
        # R3a 的 P0/P3、以及四張 req_id 開頭的缺口附表曾被首版誤判為壞列。
        self.assertNotIn("G6.coverage_row_format", by_code)
        # 6862 的覆蓋表仍引了早期 53 筆，sources.md 與實際 JSONL 均為 57 筆。
        tally, = by_code["G6.coverage_ledger_count_mismatch"]
        self.assertEqual((tally["ids"], tally["declared"], tally["actual"]), (["R0e"], 53, 57))
        self.assertNotIn("G6.ledger_count_mismatch", by_code)
        self.assertTrue(any("C023" in issue["ids"] for issue in by_code["G4.undowngraded_narrative"]))
        self.assertFalse(any("R1e" in issue["ids"] for issue in by_code["G4.undowngraded_narrative"]))
        self.assertTrue(any("249.5 元" in issue["excerpt"] for issue in by_code["G5.manual_check_required"]))

    def test_real_6862_chinese_amounts_are_sent_to_manual_review(self):
        # 第四輪 reviewer 用 6862 匯出原文重現：這兩筆中文金額先前沒有進入 G5。
        body = CORPUS_6862.parent / "exports/report-text.txt"
        lines = body.read_text().splitlines()
        original = {"營業利益兩億，", "稅後淨利一萬七"}
        expected = {(i, value.strip()) for i, value in enumerate(lines, 1) if value.strip() in original}
        self.assertEqual(len(expected), 2)
        issues, _ = report_frames.scan_narrative(ROOT, [body], [], set(), {}, frames.report_scale)
        self.assertTrue(expected <= {(row["line"], row["excerpt"]) for row in issues
                                     if row["code"] == "G5.manual_check_required"
                                     and row.get("reason") == "cjk_quantity" and row["action"] == "需人工核對"})

    def test_real_6862_f5_short_sample_cannot_close_gap(self):
        # 第四輪 reviewer 用 R5a 與原帳 C071／C072 重現：未核實的 22 個月樣本被當成補齊七年。
        path = CORPUS_6862 / "pipeline/sources.jsonl"
        raw = {row["claim_id"]: row for row in map(json.loads, path.read_text().splitlines())}
        sample = frames.from_ledger_row(raw["C071"])
        downstream = frames.from_ledger_row(raw["C072"])
        self.assertEqual(sample["status"], "unverified")
        self.assertIn("22 個月", sample["methodology"])
        self.assertTrue(any("R5a" in line and "84 個月" in line for line in (CORPUS_6862 / "coverage.md").read_text().splitlines()))
        gap = {"frame": "F5", "id": "GAP-R5a", "requirement_id": "R5a", "affected_claims": ["C072"],
               "reason": "有效歷史不足七年", "trigger": "取得完整 84 個月的資料並核實", "value": None,
               "status": "closed", "resolved_by": "C071"}
        result = frames.check_batch([sample, downstream, gap], ROOT)
        self.assertEqual(result["open_gaps"], ["GAP-R5a"])
        self.assertFalse(result["summary"]["clean"])
        by_code = {row["code"]: row for row in result["scan"]}
        self.assertEqual(by_code["F5.verified_resolution_required"]["ref"], "C071")
        self.assertEqual(by_code["F5.verified_resolution_required"]["effective_status"], "open")
        self.assertEqual(by_code["G4.undowngraded_conclusion"]["ids"], ["C072"])

        # 原帳已確認的同業對照可補「同業對照」這一項，R5a 的樣本要求仍由原 coverage 決定。
        peer_gap = dict(gap, id="peer-comparison", requirement_id="peer-comparison", affected_claims=["C071"],
                        reason="待補同業比較", trigger="核實臺慶科的同日估值", resolved_by="C072")
        evidence = dict(downstream, resolves=[peer_gap["id"]], verification_status="verified")
        completed = frames.check_batch([sample, evidence, peer_gap], ROOT)
        self.assertEqual(completed["open_gaps"], [])
        self.assertTrue(completed["summary"]["clean"], completed)

        _, partial, requirements, _ = report_frames.scan_coverage(CORPUS_6862 / "coverage.md", None, 57)
        incomplete = frames.check_batch([sample, evidence, dict(peer_gap, requirement_id="R5a")], ROOT,
                                        incomplete_requirements=partial & requirements)
        self.assertEqual(incomplete["open_gaps"], ["peer-comparison"])
        self.assertIn("F5.verified_resolution_required", [issue["code"] for issue in incomplete["scan"]])

    def test_real_events_blindspots_and_known_downstream(self):
        corpus = ROOT / "stock-reports/2026-07-22-innolux-3481/corpus"
        events = [r for r in frames.ledger_report(corpus)["items"] if r["frame"] == "F4"]
        self.assertEqual(len(events), 5)
        self.assertTrue(all(r["verdict"] == "pass" for r in events))
        gaps = [i for i in ITEMS if i["frame"] == "F5"]
        self.assertEqual(len(gaps), 5)
        self.assertTrue(all(not codes(i) and i["value"] is None for i in gaps))
        self.assertEqual(item("B-P4-G-SOURCE-EXPIRY")["scope"], "non-claim")

        # RS-40 演練中 A-01 的外部營收原件沒有取得。A-03 的年增幅依賴 A-01。
        # 投影拿掉下游降級，重現「只驗算就升格」的條件。
        upstream = item("RS24-A-01:2026H1")
        downstream = dict(item("RS24-A-03"), depends_on=["RS24-A-01"])
        del downstream["downgrade"]
        found = frames.check_batch([upstream, downstream], ROOT, EXTERNAL)["scan"]
        self.assertIn({"check": "G4", "code": "G4.undowngraded_conclusion", "ids": ["RS24-A-03"],
                       "ref": "RS24-A-01"}, found)

    def test_real_6862_narrative_trace_matches_table(self):
        body = CORPUS_6862.parent / "exports/report-text.txt"
        table = CORPUS_6862 / "sector-overview.md"
        rel = body.relative_to(ROOT).as_posix()
        fragment = "146.0 元"
        line = body.read_text().splitlines().index(fragment) + 1
        source_line = next(i for i, line in enumerate(table.read_text().splitlines(), 1)
                           if line.startswith("| **三集瑞-KY（6862）** | **146.0**"))
        traces = [{"file": rel, "line": line, "fragment": fragment, "literal": fragment,
                   "source": {"table": table.relative_to(ROOT).as_posix(), "line": source_line, "column": 2}}]
        issues, counts = report_frames.scan_narrative(ROOT, [body], traces, set(), {}, frames.report_scale)
        self.assertIs(report_frames.compare_trace(ROOT, fragment, traces[0], {}, frames.report_scale), True)
        self.assertEqual(counts["matched_fragments"], 0)
        at = next(issue for issue in issues if issue["line"] == line)
        self.assertEqual(at["reason"], "multiline_paragraph")
        self.assertIn("收盤價", at["context"])

        # RS-47 唯讀 reviewer 用同一格重現：表頭明列元，來件把正文和宣告單位都寫成億元仍誤過。
        wrong_fragment = "146.0 億元"
        wrong = dict(traces[0], literal=wrong_fragment)
        self.assertIs(report_frames.compare_trace(ROOT, wrong_fragment, wrong, {}, frames.report_scale), False)
        wrong["source"] = dict(wrong["source"], unit="億元")
        self.assertIsNone(report_frames.compare_trace(ROOT, wrong_fragment, wrong, {}, frames.report_scale))

        # 第二輪 reviewer 用原表同一格重播，空白讓日常寫法的正負號、括號與單位尾綴逃過舊規則。
        for ambiguous in ("收盤為 − 146.0 元", "( 146.0 元 )", "146.0 元 / 股"):
            with self.subTest(ambiguous=ambiguous):
                self.assertIsNone(report_frames.compare_trace(ROOT, ambiguous, traces[0], {}, frames.report_scale))

        # 第三輪 reviewer 用同一格重播，這些符號拆到下一行或前一行之後仍屬同一段。
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            (root / "table.md").write_bytes(table.read_bytes())
            source = {"table": "table.md", "line": source_line, "column": 2}
            for paragraph in ("收盤為 −\n146.0 元", "收盤為 (\n146.0 元\n)", "146.0 元\n/ 股"):
                with self.subTest(paragraph=paragraph):
                    (root / "body.md").write_text(paragraph + "\n", encoding="utf-8")
                    line = paragraph.splitlines().index(fragment) + 1
                    trace = dict(traces[0], file="body.md", line=line, source=source)
                    found, counts = report_frames.scan_narrative(root, ["body.md"], [trace], set(), {}, frames.report_scale)
                    self.assertEqual(counts["matched_fragments"], 0)
                    self.assertEqual([(i["code"], i["context"]) for i in found],
                                     [("G5.manual_check_required", paragraph)])

    def test_real_innolux_legacy_phase_exit_table_keeps_downgrade(self):
        # RS-47 唯讀 reviewer 抓到群創舊表頭被略過，使六筆已降級的要求被誤擋。
        corpus = ROOT / "stock-reports/2026-07-22-innolux-3481/corpus"
        issues, partial, _, _ = report_frames.scan_coverage(corpus / "coverage.md", None, 52)
        self.assertTrue({"P2", "P3", "P4", "P5"} <= partial)
        self.assertFalse(any(i["code"] in {"G4.coverage_phase_not_downgraded", "G6.phase_disposition"} for i in issues))

    def test_real_6862_trace_reference_propagates_unverified_without_visible_claim_id(self):
        # RS-47 reviewer 重現正文沒有 ID、對照卻明列單源，數字相符時不能漏報。
        body = CORPUS_6862.parent / "exports/report-text.txt"
        line_text = "146.0 元"
        line = body.read_text().splitlines().index(line_text) + 1
        ledger = CORPUS_6862 / "pipeline/sources.jsonl"
        claim = next(r for r in map(json.loads, ledger.read_text().splitlines()) if r["claim_id"] == "C070")
        self.assertEqual(claim["status"], "unverified")
        self.assertIn(line_text, claim["methodology"])
        traces = [{"file": body.relative_to(ROOT).as_posix(), "line": line, "fragment": line_text,
                   "literal": line_text, "source": "claim:C070"}]
        values = {"claim:C070": (report_frames.literal_number("146.0"), "元")}
        issues, _ = report_frames.scan_narrative(ROOT, [body], traces, {"C070"}, values, frames.report_scale)
        at = [i for i in issues if i["line"] == line and i["check"] == "G4"]
        self.assertEqual([(i["code"], i["ids"]) for i in at], [("G4.undowngraded_narrative", ["C070"])])

        # 第二輪 reviewer 重播 C070：前段同一 ID 已註明單源，後段宣稱本次已確認，且仍用它作對照。
        unmarked = "先前紀錄〔單源〕（C070），本次已確認收盤為 146.0 元"
        self.assertEqual(report_frames.unknown_trace_refs(unmarked, traces, {"C070"}), {"C070"})
        self.assertEqual(report_frames.unknown_trace_refs(unmarked + "〔單源〕", traces, {"C070"}), set())

    def test_real_6862_coverage_ledger_count_survives_evidence_prefix(self):
        # 第二／三輪 review 重播 R0e：同一筆舊值要能接前綴，也要能在英文句點結束。
        coverage = (CORPUS_6862 / "coverage.md").read_text()
        old = "53 筆 ledger 過 validator"
        self.assertIn(old, coverage)
        with tempfile.TemporaryDirectory() as scratch:
            path = Path(scratch) / "coverage.md"
            for punctuation in ("；", ". "):
                with self.subTest(punctuation=punctuation):
                    path.write_text(coverage.replace(old + "；", "起建驗收：" + old + punctuation, 1))
                    issues, _, _, _ = report_frames.scan_coverage(path, None, 57)
                    tally, = [row for row in issues if row["code"] == "G6.coverage_ledger_count_mismatch"]
                    self.assertEqual((tally["ids"], tally["declared"], tally["actual"]), (["R0e"], 53, 57))
            # 同一 R0e 的原寫法即使沒有 ledger_count 欄名，也不把含異體數字的筆數當成相符。
            # RS-50 獨立 reviewer 重播「53 至 57」、「５ 57」：尾數 57 原先會誤當整欄。
            # 第二輪重播「至多：57」、「伍拾參：57」：這兩個前綴不能當作欄名略過。
            for candidate in ("5⁷", "5₇", "５７", "٥٧", "五十七", "57 / 57", "57.0", "53 至 57", "５ 57",
                              "至多：57", "伍拾參：57"):
                with self.subTest(candidate=candidate):
                    path.write_text(coverage.replace(old, candidate + " 筆 ledger 過 validator", 1))
                    issues, _, _, _ = report_frames.scan_coverage(path, None, 57)
                    review, = (row for row in issues if row["code"] == "G6.coverage_ledger_count_review")
                    self.assertEqual(review["ids"], ["R0e"])
            # RS-50 第三輪 Not proven：一般英文句點加空格就是分句，後面的合法筆數不該送人工。
            for candidate in ("起建驗收. 57", "已通過檢查. 57", "起建驗收：57", "checked by validator. 57"):
                with self.subTest(candidate=candidate):
                    path.write_text(coverage.replace(old, candidate + " 筆 ledger 過 validator", 1))
                    issues, _, _, _ = report_frames.scan_coverage(path, None, 57)
                    self.assertFalse(any(row["check"] == "G6" and row["ids"] == ["R0e"] for row in issues), issues)
                    issues, _, _, _ = report_frames.scan_coverage(path, None, 58)
                    self.assertIn("G6.coverage_ledger_count_mismatch", {row["code"] for row in issues if row["ids"] == ["R0e"]})
            # 句點緊接數字、沒有空格，或前面就是數字，可能是小數或範圍，仍交人工。
            for candidate in ("已通過檢查.57", "53. 57", "53 . 57", "約. 5 至 57",
                              # RS-60 第 1 輪審查：縮寫與範圍用語後面的句點不是分句。
                              "53 vs. 57", "共 53 筆。vs. 57", "approx. 57", "至多. 57", "約. 57", "伍拾參. 57", "６８６２ 檢查. 57",
                              "檢查vs. 57", "more than. 57"):
                with self.subTest(candidate=candidate):
                    path.write_text(coverage.replace(old, candidate + " 筆 ledger 過 validator", 1))
                    issues, _, _, _ = report_frames.scan_coverage(path, None, 57)
                    self.assertIn("G6.coverage_ledger_count_review", {row["code"] for row in issues if row["ids"] == ["R0e"]})

    def test_real_6862_explicit_ledger_count_requires_one_integer(self):
        # 第四輪 reviewer 改寫 6862 R0e 的欄位，約 53 和 57 / 53 都曾誤過交件。
        lines = (CORPUS_6862 / "coverage.md").read_text().splitlines()
        index = next(i for i, line in enumerate(lines) if line.startswith("| R0e |"))
        cells = report_frames.table_cells(lines[index])
        self.assertIn("53 筆 ledger", cells[5])
        with tempfile.TemporaryDirectory() as scratch:
            path = Path(scratch) / "coverage.md"
            # RS-47 第五輪的 5⁷ 及同型數字都保留原 R0e 欄位重播。
            for candidate in ("約 53", "57 / 53", "57 筆", "57*", "**57**", "5⁷", "5₇", "５７", "٥٧", "57"):
                with self.subTest(candidate=candidate):
                    cells[5] = "ledger_count: " + candidate
                    lines[index] = "| " + " | ".join(cells) + " |"
                    path.write_text("\n".join(lines), encoding="utf-8")
                    issues, _, _, _ = report_frames.scan_coverage(path, None, 57)
                    found = [i for i in issues if i["check"] == "G6" and i["ids"] == ["R0e"]]
                    if candidate == "57":
                        self.assertEqual(found, [])
                    else:
                        self.assertEqual(len(found), 1, candidate)
                        review, = found
                        self.assertEqual(review["code"], "G6.coverage_ledger_count_review")
                        self.assertEqual(review["action"], "需人工核對")
                        self.assertEqual(review["excerpt"], "ledger_count: " + candidate)

    def test_playbook_stale_ownership_sentence_fails_against_corrected_value(self):
        # PLAYBOOK #2／#9：INDEX 已改用實查 46.64%，舊 sector-overview 敘事還用 51%。
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            fragment = "中美晶持環球晶 51%"
            (root / "sector-overview.md").write_text(fragment + "。\n", encoding="utf-8")
            traces = [{"file": "sector-overview.md", "line": 1, "fragment": fragment,
                       "literal": "51%", "source": "claim:ownership"}]
            values = {"claim:ownership": (report_frames.literal_number("46.64"), "%")}
            issues, counts = report_frames.scan_narrative(root, ["sector-overview.md"], traces, set(), values,
                                                             frames.report_scale)
        self.assertEqual(counts["matched_fragments"], 0)
        self.assertEqual([(r["code"], r["excerpt"]) for r in issues], [("G5.narrative_value_mismatch", fragment)])

    def test_note_from_rs40_parenthetical_sign_does_not_autopass(self):
        # VERIFICATION.md 明列 (12) 這種括號負數曾被當成正值開工單。
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            fragment = "成長率 (12%)"
            (root / "report.md").write_text(fragment + "\n", encoding="utf-8")
            traces = [{"file": "report.md", "line": 1, "fragment": fragment, "literal": "12%", "source": "claim:C001"}]
            values = {"claim:C001": (report_frames.literal_number("12"), "%")}
            issues, counts = report_frames.scan_narrative(root, ["report.md"], traces, set(), values, frames.report_scale)
        self.assertEqual(counts["matched_fragments"], 0)
        self.assertEqual([r["code"] for r in issues], ["G5.manual_check_required"])

    def test_ledger_count_keeps_historical_cross_line_rejection(self):
        # test_validate_ledger.py R5-N4：上一行的欄名與下一行的數字不得合併。
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            pipeline = root / "pipeline"
            pipeline.mkdir()
            (pipeline / "sources.jsonl").write_text(json.dumps(ledger_row()) + "\n", encoding="utf-8")
            (pipeline / "sources.md").write_text("ledger_count:\n1\nV001\n", encoding="utf-8")
            result = frames.ledger_report(root)
        self.assertGreater(result["ledger"]["validate_ledger_errors"], 0)
        self.assertIn("G6.ledger_count_format", [r["code"] for r in result["scan"]])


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
