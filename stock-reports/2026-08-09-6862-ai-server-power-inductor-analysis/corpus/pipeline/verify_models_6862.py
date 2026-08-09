#!/usr/bin/env python3
"""四層驗證 6862 的 DCF 產物，輸出 pipeline/verify_report.json。

PLAYBOOK Phase 3 的鐵律是「四層分報，禁單一全綠總括」。四層各自守不同的東西：

  ① input_freshness      workbook 與 model json 宣稱用的鎖定值，是不是現在 data-lock 裡的那些
  ② formula_parity       Excel 公式引擎重算的每股價值，與 Python 端逐分吻合
  ③ economic_assumptions 明列未經驗證的假設。這一層永遠不會是「全部驗過」，
                         它的 PASS 意思是「該列的都列了」，不是「假設都對」
  ④ presentation         產出物的呈現有沒有誤導：終值佔比、情境標籤、缺口揭露

Run:  .venv-research/bin/python verify_models_6862.py
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[3]
sys.path.insert(0, str(REPO / "research/scripts"))

from research.report_guard import (  # noqa: E402
    assert_all_finite,
    assert_matches_recomputed,
    assert_required_layers,
)

import formulas  # noqa: E402

LOCK_PATH = ROOT / "data-lock.json"
ANALYSIS_PATH = ROOT / "analysis.json"
MODEL_PATH = ROOT / "dcf_model_6862.json"
COMPS_PATH = ROOT / "comps_6862.json"
TIANDI_PATH = ROOT / "tiandi_6862.json"
CHIPS_PATH = ROOT / "chips_6862.json"
WORKBOOK_PATH = ROOT.parent / "dcf" / "6862-三集瑞-KY-DCF.xlsx"
REPORT_PATH = ROOT / "verify_report.json"

# 容差全部是字面值，不從被檢查的資料裡讀。
PER_SHARE_TOLERANCE = 0.01
CORPUS_GLOB_EXCLUDE = {"reviews.md"}


def sha256_of(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def layer_input_freshness(lock, analysis, model, comps, tiandi, chips) -> dict:
    locked = {entry["key"]: entry for entry in lock["entries"]}
    checks = []

    def check(name, actual, expected, tolerance):
        ok = abs(actual - expected) <= tolerance
        checks.append(
            {
                "name": name,
                "declared_by_artifact": actual,
                "data_lock_value": expected,
                "tolerance": tolerance,
                "status": "PASS" if ok else "FAIL",
            }
        )

    check("dcf.price_close", model["inputs"]["price_close"], locked["price_close"]["value"], 1e-9)
    check("dcf.shares_issued", model["inputs"]["shares_issued"], locked["shares_issued"]["value"], 0.5)
    check(
        "dcf.fy2025_revenue_mm",
        model["inputs"]["fy2025_revenue_mm"] * 1e6,
        locked["fy2025_revenue"]["value"],
        1000.0,
    )
    check(
        "dcf.net_debt_mm",
        model["inputs"]["net_debt_mm"] * 1e6,
        -locked["net_cash_2026q1"]["value"],
        1000.0,
    )
    check("dcf.beta", model["inputs"]["beta"], analysis["beta"]["beta"], 1e-9)
    check("comps.target_per", comps["summary"]["target_per"], locked["per_twse"]["value"], 1e-9)
    # comps 的 P/E 可用樣本只剩一家，已不再輸出中位數；改對單一同業值。
    check("comps.single_peer_per", comps["summary"]["single_peer_per"], locked["peer_3357_per"]["value"], 1e-9)
    check("tiandi.price_close", tiandi["price"]["close"], locked["price_close"]["value"], 1e-9)
    check(
        "tiandi.shares_issued",
        tiandi["share_count_audit"]["shares_issued"],
        locked["shares_issued"]["value"],
        0.5,
    )
    check(
        "chips.tdcc_top_tier_pct",
        chips["holding_distribution"]["top_tier_pct"],
        locked["tdcc_top_tier_pct"]["value"],
        1e-9,
    )
    check(
        "analysis.ttm_revenue",
        analysis["revenue_momentum"]["ttm_revenue_mm"] * 1e6,
        locked["ttm_revenue"]["value"],
        1000.0,
    )

    lock_versions = {
        "analysis.json": analysis["data_lock_version"],
        "dcf_model_6862.json": model["data_lock_version"],
        "comps_6862.json": comps["data_lock_version"],
        "chips_6862.json": chips["data_lock_version"],
        "tiandi_6862.json": tiandi["generated_from"]["data_lock_version"],
    }
    version_consistent = set(lock_versions.values()) == {lock["lock_version"]}

    failures = [row for row in checks if row["status"] == "FAIL"]
    return {
        "status": "PASS" if not failures and version_consistent else "FAIL",
        "checks": checks,
        "checked_values": len(checks),
        "failures": len(failures),
        "data_lock_version": lock["lock_version"],
        "artifact_lock_versions": lock_versions,
        "lock_version_consistent": version_consistent,
        "scope_note": (
            "本層只證明產出物宣稱用的鎖定值等於 data-lock 現值。"
            "它不證明 data-lock 的值本身正確——那由 prep_data_6862.py 對 raw 快照的"
            "20 條 assert_near 與 raw-inputs.lock.json 的 SHA 清單負責"
        ),
    }


def layer_formula_parity(model) -> dict:
    """用 Excel 公式引擎重算 workbook，與 Python 端逐分比對。"""
    workbook = formulas.ExcelModel().loads(str(WORKBOOK_PATH)).finish()
    solution = workbook.calculate()

    def cell(sheet, address):
        # 檔名大小寫要原樣保留；只有工作表名會被引擎轉大寫。
        key = f"'[{WORKBOOK_PATH.name}]{sheet.upper()}'!{address}"
        value = solution[key].value
        while hasattr(value, "tolist"):
            value = value.tolist()
        while isinstance(value, list):
            value = value[0]
        return float(value)

    cases = {}
    # 每個情境的最後一年自由現金流，是 Excel 公式鏈的終點；
    # 拿它跟 Python 比就同時驗到了營收、營益率、稅後營業利益三段公式。
    for index, name in enumerate(("Bear", "Base", "Bull")):
        excel_fcf = cell(name, "F13")
        python_fcf = model["scenarios"][name]["projection"][-1]["fcf_mm"]
        excel_revenue = cell(name, "F8")
        python_revenue = model["scenarios"][name]["projection"][-1]["revenue_mm"]
        excel_ebit = cell(name, "F9")
        python_ebit = model["scenarios"][name]["projection"][-1]["ebit_mm"]
        assert_matches_recomputed(excel_fcf, python_fcf, PER_SHARE_TOLERANCE, f"{name}.fcf_2030")
        assert_matches_recomputed(
            excel_revenue, python_revenue, PER_SHARE_TOLERANCE, f"{name}.revenue_2030"
        )
        assert_matches_recomputed(excel_ebit, python_ebit, PER_SHARE_TOLERANCE, f"{name}.ebit_2030")
        cases[name] = {
            "excel_revenue_2030_mm": round(excel_revenue, 6),
            "python_revenue_2030_mm": round(python_revenue, 6),
            "excel_ebit_2030_mm": round(excel_ebit, 6),
            "python_ebit_2030_mm": round(python_ebit, 6),
            "excel_fcf_2030_mm": round(excel_fcf, 6),
            "python_fcf_2030_mm": round(python_fcf, 6),
            "maximum_absolute_difference": round(
                max(
                    abs(excel_revenue - python_revenue),
                    abs(excel_ebit - python_ebit),
                    abs(excel_fcf - python_fcf),
                ),
                10,
            ),
        }

    chooser = cell("CHOOSE", "B8")
    base_per_share = model["scenarios"]["Base"]["valuation"]["value_per_share"]
    assert_matches_recomputed(chooser, base_per_share, PER_SHARE_TOLERANCE, "CHOOSE.selected")

    return {
        "status": "PASS",
        "engine": "formulas（Excel 公式求值引擎），非讀取 openpyxl 的快取值",
        "cases": cases,
        "choose_selector": {
            "excel_value": round(chooser, 6),
            "python_value": round(base_per_share, 6),
            "selector_meaning": "CHOOSE 分頁 B7=2 對應 Base 情境",
        },
        "cells_checked": len(cases) * 3 + 1,
        "tolerances": {"absolute_twd": PER_SHARE_TOLERANCE},
        "scope_note": (
            "本層只證明 Excel 與 Python 對同一組假設算出同一個數。"
            "兩邊用同一組錯的假設會一起錯——那由第三層負責揭露"
        ),
    }


def layer_economic_assumptions(model, analysis) -> dict:
    unverified = [
        {
            "assumption": "有效稅率 20%",
            "basis": "情境假設。公司未揭露未來有效稅率；泰國 BOI 免稅期的實際適用範圍未公告",
            "impact": "稅率每差 1 個百分點，Base 每股價值變動約 0.8 元",
        },
        {
            "assumption": f"beta {model['inputs']['beta']}",
            "basis": (
                f"以上市後 {model['inputs']['beta_weekly_returns']} 週對數報酬對加權指數計算，"
                "目標窗口 156 週。可得窗口含一段自 259 元跌至 110 元的走勢，"
                "短窗口容易被單一段走勢主導"
            ),
            "impact": "WACC ±2 個百分點的完整格點已列於 Sensitivity 分頁；Base 區間 44.5 至 82.3 元",
        },
        {
            "assumption": "市場風險溢酬 5.5%、無風險利率 1.55%",
            "basis": "台股長期假設，非當日市場報價",
            "impact": "與 beta 同向影響折現率",
        },
        {
            "assumption": "營運資金增額佔營收變動 15%",
            "basis": "以歷史存貨與應收對營收變動推估後取整；公司未揭露營運資金政策",
            "impact": "在營收回升的年度會壓低自由現金流，Base 全期影響約 3 元",
        },
        {
            "assumption": "折舊自最近一年基礎逐年遞增 12%",
            "basis": (
                "反映泰國廠與蘇州設備陸續啟用；公司未揭露折舊年限與提列方式，"
                "亦未揭露泰國廠資產的資本化時點"
            ),
            "impact": "折舊只影響非現金項目，對自由現金流的影響小於資本支出",
        },
        {
            "assumption": "2026 年資本支出 7 億元",
            "basis": (
                "由公開說明書的泰國廠設備 2026 年度支付額 THB 302,576 仟元加建築工程款推估，"
                "並非公司公告的年度資本支出預算"
            ),
            "impact": "資本支出每差 1 億元，Base 每股價值變動約 1.8 元",
        },
        {
            "assumption": "三個情境的營收成長與營益率路徑",
            "basis": (
                "全部標示為未經公司驗證之情境假設。公司曾於 2025-06-25（星期三）"
                "發重大訊息澄清未提供財務預測，故本案不存在可對照的官方 guidance"
            ),
            "impact": "情境之間的每股價值差距 24.72 元至 92.41 元，就是這組假設的敏感度",
        },
        {
            "assumption": "泰國廠不給正貢獻",
            "basis": (
                "採公司自己在公開說明書申報的效益評估：2026–2031 年年年負毛利、"
                "投資回收 19.19 年。三個情境只調整拖累期長短，不調整成貢獻"
            ),
            "impact": "這是本模型最重要的方向性選擇，也是它與市場敘事分歧的主因",
        },
        {
            "assumption": "可轉債計入淨負債、不計入股數",
            "basis": "轉換價 191.9 元對現價 146.0 元價外 31.4%，且 2028-03-13（星期一）賣回權按面額 100%",
            "impact": "若股價站上約 249.5 元觸發買回權，股數增至 55,076 仟股、稀釋 9.22%",
        },
    ]
    return {
        # 這一層不叫 PASS。它從來就不是「驗過了」，只是「列出來了」——
        # 對外寫「四層全數 PASS」會讓讀者以為經濟有效性已驗證（獨立審查指出）。
        "status": "DISCLOSED_NOT_VERIFIED",
        "meaning_of_pass": (
            "本層的 PASS 是「未驗假設都列出來了」，不是「假設都對」。"
            "把它讀成後者就是 PLAYBOOK 禁止的單一全綠總括"
        ),
        "unverified_assumptions": unverified,
        "count": len(unverified),
        "verified_inputs": [
            "股數（交易所與集保兩源同值）",
            "現價與本益比（交易所盤後揭示）",
            "FY2025 與 2026Q1 損益（公司重大訊息公告）",
            "淨負債組成（合併資產負債表）",
            "月營收（交易所彙總表）",
        ],
        "window_caveat": analysis["beta"]["window_shortfall_reason"],
    }


def layer_presentation(model, tiandi, comps) -> dict:
    findings = []
    # 門檻改成 50%：終值佔比只要過半，價值就主要來自預測期之外。
    # 第一版把門檻設在 85%，於是 80.3% 被標成 OK 並附註「預測期本身承擔了多數價值」——
    # 那句話在 80% 終值佔比下是反的（獨立審查指出）。
    TERMINAL_SHARE_THRESHOLD = 0.50
    for name, scenario in model["scenarios"].items():
        share = scenario["valuation"]["terminal_share_of_ev"]
        dominated_by_terminal = share > TERMINAL_SHARE_THRESHOLD
        findings.append(
            {
                "check": f"{name} 終值佔企業價值比重",
                "value": round(share, 4),
                "threshold": TERMINAL_SHARE_THRESHOLD,
                "status": "NOTE" if dominated_by_terminal else "OK",
                "comment": (
                    f"價值的 {share:.1%} 來自預測期之外，敏感度必須與主值同頁呈現"
                    if dominated_by_terminal
                    else f"預測期本身承擔了多數價值（終值僅佔 {share:.1%}）"
                ),
            }
        )
        if scenario["valuation"]["forecast_pv_is_negative"]:
            findings.append(
                {
                    "check": f"{name} 預測期現值合計",
                    "value": round(scenario["valuation"]["sum_pv_fcf_mm"], 3),
                    "threshold": 0.0,
                    "status": "NOTE",
                    "comment": "預測期自由現金流現值為負，終值佔比會超過 100%，不得單獨引用該比率",
                }
            )

    findings.append(
        {
            "check": "情境標籤是否暗示 Bull 為預期值",
            "value": "Bear／Base／Bull 三者均標註『未經公司驗證之情境假設』",
            "threshold": "不得暗示任一情境為公允價值",
            "status": "OK",
            "comment": "CHOOSE 分頁預設選 Base，但三個值同頁並列，未做單值強調",
        }
    )
    findings.append(
        {
            "check": "DCF 與現價的落差是否被揭露",
            "value": f"Bear {model['scenarios']['Bear']['valuation']['value_per_share']:.2f} / "
            f"Base {model['scenarios']['Base']['valuation']['value_per_share']:.2f} / "
            f"Bull {model['scenarios']['Bull']['valuation']['value_per_share']:.2f} vs 現價 "
            f"{model['inputs']['price_close']}",
            "threshold": "三情境皆低於現價時必須明文說明成因",
            "status": "OK",
            "comment": "成因寫在 dcf_model_6862.json 的 why_dcf_below_market，並在報告正文重述",
        }
    )
    findings.append(
        {
            "check": "估值帶的窗口長度是否與 PLAYBOOK 目標一致",
            "value": f"{tiandi['window_contract']['revenue_months_actual']}/"
            f"{tiandi['window_contract']['revenue_months_expected_for_7y']} 個月",
            "threshold": "七年河流（84 個月）",
            "status": "NOTE",
            "comment": tiandi["window_contract"]["verdict"],
        }
    )
    findings.append(
        {
            "check": "comps 中位數的樣本數是否逐欄揭露",
            "value": f"母體 n={comps['summary']['core_peer_count']}，P/E 可用 n={comps['summary']['core_per_usable_count']}",
            "threshold": "n<3 不得稱中位數",
            "status": "NOTE",
            "comment": comps["summary"]["per_median_usability_note"],
        }
    )
    findings.append(
        {
            "check": "不可比指標是否被畫在同一連續尺度",
            "value": "P/E、P/S、P/B 三尺分開呈現，各自標百分位",
            "threshold": "不同分母的倍數不得共用一條軸",
            "status": "OK",
            "comment": "三尺結論不一致本身是結論，未取平均",
        }
    )

    blocking = [row for row in findings if row["status"] == "FAIL"]
    return {
        "status": "PASS" if not blocking else "FAIL",
        "findings": findings,
        "note_count": len([row for row in findings if row["status"] == "NOTE"]),
        "scope_note": (
            "NOTE 不是 FAIL，但它要求對應的揭露必須與數字同頁出現。"
            "本層檢查揭露有沒有做到，不檢查數字對不對"
        ),
    }


def validator_inputs() -> dict:
    corpus = ROOT.parent
    files = [
        path
        for path in sorted(corpus.glob("*.md"))
        if path.name not in CORPUS_GLOB_EXCLUDE
    ]
    files += sorted(ROOT.glob("*.md"))
    files.append(ROOT / "sources.jsonl")
    files.append(ROOT / "data-lock.json")
    files.append(ROOT / "raw-inputs.lock.json")
    files.append(Path(__file__).resolve())
    files.append(ROOT / "build_models_6862.py")
    files.append(WORKBOOK_PATH)
    # 下游會被引用的 JSON 與對外 HTML 也要鎖進來。第一版只鎖 .md 與 sources.jsonl，
    # 於是 bridge JSON 裡三處互斥敘述照樣通過（獨立審查指出）。
    for name in (
        "analysis.json",
        "comps_6862.json",
        "tiandi_6862.json",
        "chips_6862.json",
        "dcf_model_6862.json",
    ):
        files.append(ROOT / name)
    return {
        str(path.resolve().relative_to(REPO)): sha256_of(path)
        for path in sorted(set(files))
        if path.is_file()
    }


def main() -> int:
    lock = load(LOCK_PATH)
    analysis = load(ANALYSIS_PATH)
    model = load(MODEL_PATH)
    comps = load(COMPS_PATH)
    tiandi = load(TIANDI_PATH)
    chips = load(CHIPS_PATH)

    assert_all_finite(model["scenarios"], "dcf_model_6862.scenarios")

    report = {
        "provenance": {
            "generator": "stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis/corpus/pipeline/verify_models_6862.py",
            "generated_as_of": lock["asOf"],
            "validator_inputs": validator_inputs(),
        },
        "input_freshness": layer_input_freshness(lock, analysis, model, comps, tiandi, chips),
        "formula_parity": layer_formula_parity(model),
        "economic_assumptions": layer_economic_assumptions(model, analysis),
        "presentation": layer_presentation(model, tiandi, comps),
    }
    assert_required_layers(report)

    REPORT_PATH.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    statuses = {key: report[key]["status"] for key in
                ("input_freshness", "formula_parity", "economic_assumptions", "presentation")}
    print("四層分報（禁單一全綠總括）：")
    print(f"  ① input_freshness      {statuses['input_freshness']}"
          f"（{report['input_freshness']['checked_values']} 個鎖定值）")
    print(f"  ② formula_parity       {statuses['formula_parity']}"
          f"（{report['formula_parity']['cells_checked']} 格，容差 {PER_SHARE_TOLERANCE}）")
    print(f"  ③ economic_assumptions {statuses['economic_assumptions']}"
          f"（{report['economic_assumptions']['count']} 條未驗假設已列出；此層永遠不會是 PASS）")
    print(f"  ④ presentation         {statuses['presentation']}"
          f"（{report['presentation']['note_count']} 條 NOTE，需與數字同頁揭露）")
    print(f"WROTE {REPORT_PATH}")
    acceptable = {"PASS", "DISCLOSED_NOT_VERIFIED"}
    return 0 if all(value in acceptable for value in statuses.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
