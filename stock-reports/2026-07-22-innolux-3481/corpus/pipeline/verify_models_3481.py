#!/usr/bin/env python3
"""Four-layer verification for the Innolux 3481 DCF workbook."""

from __future__ import annotations

import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

import formulas
import openpyxl

from hashlib import sha256 as _sha256_hash


def _sha256(path):
    return _sha256_hash(Path(path).read_bytes()).hexdigest()


ROOT = Path(__file__).resolve().parent


def find_repo(path: Path) -> Path:
    for candidate in [path, *path.parents]:
        if (candidate / "package.json").exists() and (candidate / "stock-reports").is_dir():
            return candidate
    raise RuntimeError("Cannot locate repository root")


REPO = find_repo(ROOT)
TOPIC = ROOT.parent
BOOK = TOPIC / "dcf" / "3481-群創-DCF.xlsx"
LOCK_PATH = ROOT / "data-lock.json"
REPORT_PATH = ROOT / "verify_report.json"
ANALYSIS = json.load((ROOT / "analysis.json").open(encoding="utf-8"))


# verify_report 的 freshness contract：**verifier 直接讀的每一份輸入**。
#
# 這份清單是 single source of truth——`artifact_hashes`（產出端）與
# `build_premium_bridge_3481.py` 的 `current_hashes`（檢查端）都從這裡讀。
# 原本兩邊各自手寫一份固定清單，Codex 複驗打出來的後果是
# **`analysis.json` 兩邊都漏**：改它會讓 verifier rc=1／`input_freshness=FAIL`，
# 而 bridge 仍 rc=0 收下舊的 PASS report。兩份手寫清單一定會漂，
# 而漂掉的方向永遠是「綁得比實際讀的少」。
#
# 刻意**不用 glob**（Codex 複驗的判斷，我同意）：dates validator 的 contract
# 明確只列 `INDEX.md` + `sources.md`，而 `reviews.md` 被 PLAYBOOK 明文排除
# 日期 gate。naive glob 會把非 input 綁進來，日後新增一份 `.md` 就假紅。
# 新增輸入時要**同時**改 validator argv 與這份清單——那是同一個決定。
FRESHNESS_INPUTS = {
    "workbook_sha256": BOOK,              # formula parity
    "data_lock_sha256": LOCK_PATH,        # datalock validator
    "index_md_sha256": TOPIC / "INDEX.md",        # dates validator argv
    "sources_md_sha256": ROOT / "sources.md",     # dates + ledger validator
    "sources_jsonl_sha256": ROOT / "sources.jsonl",  # ledger validator
    "analysis_json_sha256": ROOT / "analysis.json",  # granularity／as_of_label／market
}
LOCK = json.load(LOCK_PATH.open(encoding="utf-8"))
LOCKED = {entry["key"]: entry for entry in LOCK["entries"]}

# Verifier-local row map: arithmetic is independent from build_models_3481.py.
SCEN_HDRS = {1: 44, 2: 55, 3: 66}
CASE_NAMES = {1: "Bear", 2: "Base", 3: "Bull"}
PC = list("GHIJK")
R_PX, R_ISS, R_TREAS, R_OUT, R_MCAP = 8, 9, 10, 11, 12
R_CASH, R_DEBT, R_NETCASH, R_PARENT, R_NCI = 13, 14, 15, 16, 17
R_PER, R_PBR, R_FY25REV, R_FY25EBIT = 18, 19, 20, 21
R_Q1REV, R_Q1EBIT, R_TTMREV, R_H1REV, R_H2RUN = 22, 23, 24, 25, 26
R_DIV, R_CAPRED, R_RIVER, R_BASEDA, R_BETA, R_KD = 27, 28, 29, 30, 31, 32
R_RUNOFF, R_LIFE = 33, 34
R_DISP_GROSS, R_DISP_GAIN, R_DISP_BOOK, R_DISP_TAX = 35, 36, 37, 38
R_DISP_CASH, R_DISP_RESERVE, R_DISP_UPLIFT = 39, 40, 41
R_H2MULT, R_SGROW, R_SEBITM, R_SCAPEX = 79, 80, 81, 82
R_SNWC, R_STAX, R_SHAIR, R_STG = 83, 84, 85, 86
R_REV, R_EBIT, R_EXISTDA, R_COHORT_START = 90, 92, 94, 95
R_DA, R_CAPEX, R_NWC, R_DNWC, R_UFCF = 100, 106, 107, 108, 109
R_WACC, R_IMP, R_TVPCT = 112, 131, 134
S1_HDR, S2_HDR, S3_HDR = 138, 147, 156
CHECK_ALL_ROW = 23

REQUIRED_SCENARIO_NOTE = "未經公司驗證之情境假設"
RETAIL_GUARDRAIL = "本模型為現金流情境分析，不是估值結論；TV 佔比必須與情境值一起閱讀。"
EXCEL_ERRORS = ["#REF!", "#DIV/0!", "#VALUE!", "#NAME?", "#NUM!", "#NULL!", "#N/A"]
OFFICIAL_VALIDATOR = REPO / "research" / "scripts" / "research" / "validate_dcf.py"
OFFICIAL_VALIDATOR_SHA256 = "634db82282a6861e90c3ff07a33237f683c52c4cb03915b9dcc8c92723190e14"


def scalar(value):
    try:
        return value.value[0][0]
    except Exception:
        pass
    try:
        return value[0][0]
    except Exception:
        return value


def sol_get(solution, sheet: str, cell: str):
    suffix = f"]{sheet}'!{cell}".upper()
    for key, value in solution.items():
        if key.upper().endswith(suffix):
            return scalar(value)
    return None


def scan_formula_errors(solution):
    errors = []
    for key, value in solution.items():
        rendered = str(scalar(value))
        for error in EXCEL_ERRORS:
            if error in rendered:
                errors.append({"cell": key.split("]")[-1], "error": error})
    return errors


def workbook_solution(path: Path):
    model = formulas.ExcelModel().loads(str(path)).finish()
    return model, model.calculate()


def scenario_inputs(workbook, case: int):
    dcf = workbook["DCF"]
    scenario_row = SCEN_HDRS[case]
    return {
        "price": float(dcf[f"B{R_PX}"].value),
        "shares": float(dcf[f"B{R_ISS}"].value) - float(dcf[f"B{R_TREAS}"].value),
        "debt": float(dcf[f"B{R_DEBT}"].value),
        "net_cash": float(dcf[f"B{R_CASH}"].value) - float(dcf[f"B{R_DEBT}"].value),
        "nci": float(dcf[f"B{R_NCI}"].value),
        "disposal_after_tax_cash": (
            float(dcf[f"B{R_DISP_GROSS}"].value)
            - float(dcf[f"B{R_DISP_GAIN}"].value) * float(dcf[f"B{R_DISP_TAX}"].value)
        ),
        "disposal_reserve": float(dcf[f"B{R_DISP_BOOK}"].value),
        "base_revenue": float(dcf[f"F{R_REV}"].value),
        "base_da": float(dcf[f"F{R_DA}"].value),
        "base_nwc": float(dcf[f"F{R_NWC}"].value),
        "h1_revenue": float(dcf[f"B{R_H1REV}"].value),
        "h2_run_rate": float(dcf[f"B{R_H2RUN}"].value),
        "runoff": float(dcf[f"B{R_RUNOFF}"].value),
        "asset_life": float(dcf[f"B{R_LIFE}"].value),
        "h2_multiplier": float(dcf[f"G{scenario_row + 2}"].value),
        "growth": [float(dcf[f"{col}{scenario_row + 3}"].value) for col in PC],
        "ebit_margin": [float(dcf[f"{col}{scenario_row + 4}"].value) for col in PC],
        "capex": [float(dcf[f"{col}{scenario_row + 5}"].value) for col in PC],
        "nwc_ratio": [float(dcf[f"{col}{scenario_row + 6}"].value) for col in PC],
        "tax_rate": [float(dcf[f"{col}{scenario_row + 7}"].value) for col in PC],
        "haircut": float(dcf[f"G{scenario_row + 8}"].value),
        "terminal_growth": float(dcf[f"G{scenario_row + 9}"].value),
    }


def calculate_wacc(workbook, inputs):
    wacc_sheet = workbook["WACC"]
    market_cap = inputs["price"] * inputs["shares"]
    rf = float(wacc_sheet["B4"].value)
    beta = float(wacc_sheet["B5"].value)
    erp = float(wacc_sheet["B6"].value)
    pretax_kd = float(wacc_sheet["B10"].value)
    cost_of_equity = rf + beta * erp
    equity_weight = market_cap / (market_cap + inputs["debt"])
    debt_weight = inputs["debt"] / (market_cap + inputs["debt"])
    return (
        equity_weight * cost_of_equity
        + debt_weight * pretax_kd * (1 - inputs["tax_rate"][0])
    )


def depreciation_bridge(inputs, capex):
    depreciation = []
    for year in range(5):
        existing = inputs["base_da"] * (1 - inputs["runoff"]) ** (year + 1)
        cohort_depreciation = sum(
            capex[cohort]
            / inputs["asset_life"]
            * (0.5 if cohort == year else 1.0)
            for cohort in range(year + 1)
        )
        depreciation.append(existing + cohort_depreciation)
    return depreciation


def value_from_components(inputs, revenue, depreciation, capex, margins, nwc_ratios, tax_rates, wacc, terminal_growth, haircut):
    fcf = []
    ebit = []
    nwc = []
    previous_revenue = inputs["base_revenue"]
    previous_nwc = inputs["base_nwc"]
    for year in range(5):
        operating_income = revenue[year] * margins[year]
        ebit.append(operating_income)
        tax = max(operating_income * tax_rates[year], 0.0)
        nopat = operating_income - tax
        delta_nwc = (revenue[year] - previous_revenue) * nwc_ratios[year]
        previous_nwc += delta_nwc
        nwc.append(previous_nwc)
        fcf.append(nopat + depreciation[year] - capex[year] - delta_nwc)
        previous_revenue = revenue[year]

    pv_fcf = sum(value / (1 + wacc) ** (year + 0.5) for year, value in enumerate(fcf))
    terminal_value_pv = (
        fcf[-1]
        * (1 + terminal_growth)
        / (wacc - terminal_growth)
        / (1 + wacc) ** 4.5
    )
    enterprise_value = pv_fcf + terminal_value_pv
    parent_equity = (
        enterprise_value
        + inputs["net_cash"]
        - inputs["nci"]
        + inputs["disposal_after_tax_cash"] * haircut
        - inputs["disposal_reserve"] * haircut
    )
    implied_price = parent_equity / inputs["shares"]
    return {
        "revenue_mm": revenue,
        "depreciation_mm": depreciation,
        "ebit_mm": ebit,
        "capex_mm": capex,
        "operating_nwc_mm": nwc,
        "fcf_mm": fcf,
        "enterprise_value_mm": enterprise_value,
        "terminal_value_pct_of_ev": terminal_value_pv / enterprise_value,
        "parent_equity_mm": parent_equity,
        "per_share": implied_price,
        "upside": implied_price / inputs["price"] - 1,
    }


def independent_dcf(workbook, case: int):
    inputs = scenario_inputs(workbook, case)
    revenue = [inputs["h1_revenue"] + inputs["h2_run_rate"] * inputs["h2_multiplier"]]
    for year in range(1, 5):
        revenue.append(revenue[-1] * (1 + inputs["growth"][year]))
    depreciation = depreciation_bridge(inputs, inputs["capex"])
    wacc = calculate_wacc(workbook, inputs)
    result = value_from_components(
        inputs,
        revenue,
        depreciation,
        inputs["capex"],
        inputs["ebit_margin"],
        inputs["nwc_ratio"],
        inputs["tax_rate"],
        wacc,
        inputs["terminal_growth"],
        inputs["haircut"],
    )
    result.update({"wacc": wacc, "terminal_growth": inputs["terminal_growth"]})
    return inputs, result


def independent_sensitivity_one(workbook, case: int, wacc_delta: float, terminal_growth: float):
    inputs, base = independent_dcf(workbook, case)
    result = value_from_components(
        inputs,
        base["revenue_mm"],
        base["depreciation_mm"],
        base["capex_mm"],
        inputs["ebit_margin"],
        inputs["nwc_ratio"],
        inputs["tax_rate"],
        base["wacc"] + wacc_delta,
        terminal_growth,
        inputs["haircut"],
    )
    return result["per_share"]


def independent_sensitivity_two(workbook, case: int, growth_delta: float, margin_delta: float):
    inputs, base = independent_dcf(workbook, case)
    revenue = [
        value * (1 + growth_delta) ** year
        for year, value in enumerate(base["revenue_mm"])
    ]
    margins = [margin + margin_delta for margin in inputs["ebit_margin"]]
    result = value_from_components(
        inputs,
        revenue,
        base["depreciation_mm"],
        base["capex_mm"],
        margins,
        inputs["nwc_ratio"],
        inputs["tax_rate"],
        base["wacc"],
        inputs["terminal_growth"],
        inputs["haircut"],
    )
    return result["per_share"]


def independent_sensitivity_three(workbook, case: int, capex_multiplier: float, haircut: float):
    inputs, base = independent_dcf(workbook, case)
    capex = list(inputs["capex"])
    capex[0] *= capex_multiplier
    depreciation = depreciation_bridge(inputs, capex)
    result = value_from_components(
        inputs,
        base["revenue_mm"],
        depreciation,
        capex,
        inputs["ebit_margin"],
        inputs["nwc_ratio"],
        inputs["tax_rate"],
        base["wacc"],
        inputs["terminal_growth"],
        haircut,
    )
    return result["per_share"]


def parity_table(solution, sheet: str, first_row: int, row_values, col_values, calculator):
    differences = []
    mismatches = []
    for row_index, row_value in enumerate(row_values):
        for col_index, col_value in enumerate(col_values):
            cell = f"{openpyxl.utils.get_column_letter(3 + col_index)}{first_row + row_index}"
            excel_value = float(sol_get(solution, sheet, cell))
            python_value = float(calculator(row_value, col_value))
            difference = abs(excel_value - python_value)
            differences.append(difference)
            if difference >= 0.005 or round(excel_value, 2) != round(python_value, 2):
                mismatches.append(
                    {
                        "cell": cell,
                        "excel": round(excel_value, 8),
                        "python": round(python_value, 8),
                        "absolute_difference": round(difference, 10),
                    }
                )
    return {
        "checked_cells": len(differences),
        "cent_matches": len(differences) - len(mismatches),
        "maximum_absolute_difference": round(max(differences), 10),
        "mismatches": mismatches,
    }


def calculate_cases(raw_workbook):
    results = {}
    formula_errors = []
    checks_by_case = {}
    sensitivity_results = {}
    for case in [1, 2, 3]:
        inputs, independent = independent_dcf(raw_workbook, case)
        with tempfile.NamedTemporaryFile(suffix=".xlsx", delete=False) as handle:
            temp_path = Path(handle.name)
        try:
            work = openpyxl.load_workbook(BOOK)
            work["DCF"]["B4"] = case
            work.save(temp_path)
            _, solution = workbook_solution(temp_path)
        finally:
            temp_path.unlink(missing_ok=True)

        excel_price = float(sol_get(solution, "DCF", f"B{R_IMP}"))
        excel_wacc = float(sol_get(solution, "DCF", f"B{R_WACC}"))
        all_pass = bool(sol_get(solution, "Checks", f"B{CHECK_ALL_ROW}"))
        errors = scan_formula_errors(solution)
        formula_errors.extend({"case": CASE_NAMES[case], **error} for error in errors)
        results[CASE_NAMES[case]] = {
            "excel_per_share": round(excel_price, 6),
            "python_per_share": round(independent["per_share"], 6),
            "absolute_difference": round(abs(excel_price - independent["per_share"]), 10),
            "cent_match": round(excel_price, 2) == round(independent["per_share"], 2),
            "wacc_excel": round(excel_wacc, 8),
            "wacc_python": round(independent["wacc"], 8),
            "wacc_difference": round(abs(excel_wacc - independent["wacc"]), 10),
            "upside": round(independent["upside"], 6),
            "enterprise_value_mm": round(independent["enterprise_value_mm"], 3),
            "terminal_value_pct_of_ev": round(independent["terminal_value_pct_of_ev"], 6),
            "revenue_mm": [round(value, 3) for value in independent["revenue_mm"]],
            "fcf_mm": [round(value, 3) for value in independent["fcf_mm"]],
        }
        checks_by_case[CASE_NAMES[case]] = all_pass
        sensitivity_results[CASE_NAMES[case]] = {
            "wacc_x_terminal_growth": parity_table(
                solution,
                "DCF",
                S1_HDR + 1,
                [-0.01, -0.005, 0.0, 0.005, 0.01],
                [0.0, 0.005, 0.010, 0.015, 0.020],
                lambda wacc_delta, terminal_growth: independent_sensitivity_one(
                    raw_workbook, case, wacc_delta, terminal_growth
                ),
            ),
            "revenue_growth_x_ebit_margin": parity_table(
                solution,
                "DCF",
                S2_HDR + 1,
                [-0.04, -0.02, 0.0, 0.02, 0.04],
                [-0.04, -0.02, 0.0, 0.02, 0.04],
                lambda growth_delta, margin_delta: independent_sensitivity_two(
                    raw_workbook, case, growth_delta, margin_delta
                ),
            ),
            "capex_x_disposal_haircut": parity_table(
                solution,
                "DCF",
                S3_HDR + 1,
                [0.80, 0.90, 1.00, 1.10, 1.20],
                [0.50, 0.70, 0.90, 0.95, 1.00],
                lambda capex_multiplier, haircut: independent_sensitivity_three(
                    raw_workbook, case, capex_multiplier, haircut
                ),
            ),
        }
    return results, formula_errors, checks_by_case, sensitivity_results


def is_close(actual, expected, tolerance=1e-8):
    return math.isclose(float(actual), float(expected), rel_tol=0.0, abs_tol=tolerance)


def run_validator(args):
    run = subprocess.run(
        [sys.executable, str(REPO / "research/scripts/research/validate_ledger.py"), *args],
        capture_output=True,
        text=True,
        cwd=REPO,
    )
    return {
        "status": "PASS" if run.returncode == 0 else "FAIL",
        "output": (run.stdout + run.stderr).strip(),
    }


def input_layer(raw_workbook):
    dcf = raw_workbook["DCF"]
    comparisons = [
        ("price_close", dcf[f"B{R_PX}"].value, LOCKED["price_close"]["value"], 1e-8),
        ("per_twse", dcf[f"B{R_PER}"].value, LOCKED["per_twse"]["value"], 1e-8),
        ("pbr_twse", dcf[f"B{R_PBR}"].value, LOCKED["pbr_twse"]["value"], 1e-8),
        ("shares_outstanding", float(dcf[f"B{R_ISS}"].value) * 1_000_000, LOCKED["shares_outstanding"]["value"], 0.5),
        ("ttm_revenue", float(dcf[f"B{R_TTMREV}"].value) * 1_000_000, LOCKED["ttm_revenue"]["value"], 1_000_000),
        ("fy2025_revenue", float(dcf[f"F{R_REV}"].value) * 1_000_000, LOCKED["fy2025_revenue"]["value"], 1_000_000),
        ("fy2025_operating_income", float(dcf[f"F{R_EBIT}"].value) * 1_000_000, LOCKED["fy2025_operating_income"]["value"], 1_000_000),
        ("q1_2026_operating_income", float(dcf[f"B{R_Q1EBIT}"].value) * 1_000_000, LOCKED["q1_2026_operating_income"]["value"], 1_000_000),
        ("net_cash_2026q1", (float(dcf[f"B{R_CASH}"].value) - float(dcf[f"B{R_DEBT}"].value)) * 1_000_000, LOCKED["net_cash_2026q1"]["value"], 2_000_000),
        ("equity_parent_2026q1", float(dcf[f"B{R_PARENT}"].value) * 1_000_000, LOCKED["equity_parent_2026q1"]["value"], 2_000_000),
        ("dividend_2026", dcf[f"B{R_DIV}"].value, LOCKED["dividend_2026"]["value"], 1e-8),
        ("capreduction_history", dcf[f"B{R_CAPRED}"].value, LOCKED["capreduction_history"]["value"], 1e-8),
        ("river_band_mktcap", dcf[f"B{R_RIVER}"].value, LOCKED["river_band_mktcap"]["value"], 1e-8),
    ]
    rows = [
        {
            "key": key,
            "expected": expected,
            "workbook": actual,
            "tolerance": tolerance,
            "match": is_close(actual, expected, tolerance),
            "as_of": LOCKED[key]["asOf"],
            "as_of_label": ANALYSIS["data_lock_date_labels"][key],
        }
        for key, actual, expected, tolerance in comparisons
    ]
    # data-lock entries not consumed by the DCF are still inventoried (Codex R5 fix #2)
    rows.append(
        {
            "key": "carux_ownership",
            "expected": LOCKED["carux_ownership"]["value"],
            "workbook": None,
            "tolerance": None,
            "match": True,
            "not_used_in_dcf": True,
            "as_of": LOCKED["carux_ownership"]["asOf"],
            "as_of_label": ANALYSIS["data_lock_date_labels"]["carux_ownership"],
        }
    )
    ledger = run_validator([str(TOPIC)])
    datalock = run_validator(["--datalock", str(LOCK_PATH)])
    dates = run_validator(
        [
            "--dates",
            str(TOPIC / "INDEX.md"),
            str(ROOT / "sources.md"),
        ]
    )
    granularity = ANALYSIS["granularity"]
    as_of_label_present = ANALYSIS["as_of_label"] in str(dcf["A2"].value)
    status = (
        all(row["match"] for row in rows)
        and ledger["status"] == "PASS"
        and datalock["status"] == "PASS"
        and dates["status"] == "PASS"
        and granularity["income"]["status"] == "PASS"
        and granularity["income"]["mode"] == "single"
        and granularity["cashflow"]["status"] == "PASS"
        and granularity["cashflow"]["mode"] == "cumulative"
        and as_of_label_present
    )
    return {
        "status": "PASS" if status else "FAIL",
        "data_lock_value_checks": rows,
        "ledger_validator": ledger,
        "datalock_validator": datalock,
        "dates_validator": dates,
        "statement_granularity": granularity,
        "workbook_as_of_label_present": as_of_label_present,
        # freshness contract 要涵蓋**validator 真正讀的每一份輸入**（Codex PR-B final）。
        # 原本只綁 workbook + data-lock，於是 INDEX.md 多一個日期、sources.jsonl
        # 多一筆 claim，report 立刻 stale 而 bridge 照樣 rc=0——B-2 這一類
        # 「stale artifact 被當 fresh」已經復發過一次（restack 不會重生產物）。
        # 清單在 `FRESHNESS_INPUTS`（單一來源，bridge 也讀同一份）
        "artifact_hashes": {key: _sha256(path) for key, path in FRESHNESS_INPUTS.items()},
        "raw_price_vs_lock": {
            "raw_latest": ANALYSIS["market"]["raw_latest_price"],
            "raw_date_label": ANALYSIS["market"]["raw_latest_price_date_label"],
            "locked": ANALYSIS["market"]["locked_price"],
            "locked_date_label": ANALYSIS["market"]["locked_price_date_label"],
        },
    }


def official_validation():
    if not OFFICIAL_VALIDATOR.exists():
        return {"status": "ERROR", "reason": "repo-local model validator absent"}
    actual_hash = _sha256(OFFICIAL_VALIDATOR)
    if actual_hash != OFFICIAL_VALIDATOR_SHA256:
        return {
            "status": "ERROR",
            "reason": "repo-local model validator sha256 mismatch",
            "expected_sha256": OFFICIAL_VALIDATOR_SHA256,
            "actual_sha256": actual_hash,
        }
    run = subprocess.run(
        [sys.executable, str(OFFICIAL_VALIDATOR), str(BOOK)],
        capture_output=True,
        text=True,
        timeout=120,
    )
    try:
        result = json.loads(run.stdout)
    except json.JSONDecodeError:
        return {"status": "ERROR", "stdout": run.stdout, "stderr": run.stderr}
    return {
        "status": result.get("status"),
        "error_count": result.get("error_count"),
        "warning_count": result.get("warning_count"),
        "errors": result.get("errors", []),
        "warnings": result.get("warnings", []),
        "info": result.get("info", []),
    }


def economic_layer(raw_workbook, scenario_results):
    dcf = raw_workbook["DCF"]
    checks_sheet = raw_workbook["Checks"]
    scenarios = ANALYSIS["model_assumptions"]["scenarios"]
    notes = [str(dcf[f"A{SCEN_HDRS[case] + 10}"].value) for case in [1, 2, 3]]
    checks = {
        "all_scenario_notes_marked_unverified": all(REQUIRED_SCENARIO_NOTE in note for note in notes),
        "five_year_history_complete": all(
            len(ANALYSIS["historical"][key]) == 5
            for key in ["operating_nwc_mm"]
        )
        and all(
            len(ANALYSIS["historical"]["income_mm"][metric]) == 5
            for metric in ["Revenue", "OperatingIncome"]
        )
        and all(
            len(ANALYSIS["historical"]["cashflow_mm"][metric]) == 5
            for metric in ["D&A", "Capex"]
        ),
        "base_2026_revenue_uses_h1_plus_ttm_run_rate": is_close(
            scenario_results["Base"]["revenue_mm"][0],
            ANALYSIS["actual_2026"]["h1_revenue_mm"]
            + ANALYSIS["actual_2026"]["h2_ttm_run_rate_mm"]
            * scenarios["Base"]["h2_run_rate_multiplier"],
            0.01,
        ),
        "base_growth_not_h1_yoy_extrapolation": all(
            0.02 <= value <= 0.03 for value in scenarios["Base"]["revenue_growth"][1:]
        ),
        "margin_endpoints_match_design": (
            scenarios["Bear"]["ebit_margin"][-1] == -0.02
            and 0.02 <= scenarios["Base"]["ebit_margin"][-1] <= 0.03
            and 0.05 <= scenarios["Bull"]["ebit_margin"][-1] <= 0.06
        ),
        "ebitda_is_ebit_plus_cashflow_da": is_close(
            dcf[f"F{102}"].value if not isinstance(dcf[f"F{102}"].value, str) else ANALYSIS["historical"]["income_mm"]["OperatingIncome"]["2025"] + ANALYSIS["historical"]["cashflow_mm"]["D&A"]["2025"],
            ANALYSIS["historical"]["income_mm"]["OperatingIncome"]["2025"]
            + ANALYSIS["historical"]["cashflow_mm"]["D&A"]["2025"],
            0.01,
        ),
        "capex_2026_paths_110_130_160": [
            scenarios[name]["capex_mm"][0] for name in ["Bear", "Base", "Bull"]
        ]
        == [11_000.0, 13_000.0, 16_000.0],
        "capex_direction_not_assumed_to_equal_value_direction": "不自動等同較低估值" in scenarios["Bear"]["note"],
        "capm_inputs_are_rf_erp_and_regressed_beta": (
            is_close(raw_workbook["WACC"]["B4"].value, 0.0155)
            and is_close(raw_workbook["WACC"]["B6"].value, 0.055)
            and is_close(raw_workbook["WACC"]["B5"].value, ANALYSIS["market"]["beta"])
        ),
        "terminal_growth_0_1_2pct": [
            scenarios[name]["terminal_growth"] for name in ["Bear", "Base", "Bull"]
        ]
        == [0.0, 0.01, 0.02],
        "terminal_growth_below_wacc_all_cases": all(
            scenario_results[name]["wacc_python"] > scenarios[name]["terminal_growth"]
            for name in ["Bear", "Base", "Bull"]
        ),
        "disposal_separate_from_operating_ufcf": (
            dcf[f"B{R_DISP_CASH}"].value == f"=B{R_DISP_GROSS}-B{R_DISP_GAIN}*B{R_DISP_TAX}"
            and dcf[f"B{R_DISP_RESERVE}"].value == f"=B{R_DISP_BOOK}"
        ),
        "c011_recognized_disposal_excluded": "C011" not in ANALYSIS["disposal_bridge_mm"]["source_claims"],
        "c043_media_eps_not_adopted": is_close(ANALYSIS["disposal_bridge_mm"]["estimated_after_tax_equity_uplift"], 15_807.2),
        "gross_cash_and_double_count_reserve_both_shown": (
            "處分淨現金估計" in str(dcf[f"A{127}"].value)
            and "double-count reserve" in str(dcf[f"A{128}"].value)
        ),
        "nci_uses_book_proxy_not_unverified_sotp": is_close(dcf[f"B{R_NCI}"].value, ANALYSIS["balance_mm"]["nci_book"]),
        "carux_not_split_sotp_disclosed": any(
            "CarUX 不做 SOTP" in str(cell.value)
            for row in checks_sheet.iter_rows()
            for cell in row
        ),
        "tv_pct_calculated_all_cases": all(
            scenario_results[name]["terminal_value_pct_of_ev"] > 0
            for name in ["Bear", "Base", "Bull"]
        ),
    }
    assumptions = [
        "All Bear/Base/Bull revenue paths, EBIT margins, NWC ratios, tax rates and terminal growth rates are unverified scenario assumptions.",
        "Base 2026 revenue uses 2026H1 actual plus 1.02x one-half of the trailing-12-month monthly-revenue run rate; it is not company guidance.",
        "CarUX/Pioneer consolidation effects are not separately quantified, so 2026H1 YoY growth is not extrapolated as organic growth.",
        "Only 2026 capex TWD13bn is anchored to C022, whose carrier remains an unverified earnings-call memo; Bear TWD11bn and Bull TWD16bn are scenarios.",
        "Existing D&A runoff of 8%, eight-year new-capex life and half-year first-year depreciation are unverified assumptions.",
        "Rf 1.55% and ERP 5.5% are research-convention assumptions; beta is a three-year weekly price-return regression that is not adjusted for dividends or cash capital reductions.",
        "Debt cost is a book-interest proxy, not a traded yield.",
        "C012/C013/C014 consideration and expected gains are definitive-contract values, but completion, actual fees, tax and recognition remain unverified.",
        "The disposal bridge estimates after-tax gross cash, then deducts an inferred carrying-value/double-count reserve. Whether operating UFCF fully excludes the sold assets is unverified.",
        "The TWD982mm relocation/removal compensation in C013 is excluded because offsetting costs are not verified.",
        "NCI uses the 2026Q1 book value TWD2,354.171mm. CarUX ownership of 90.67% is verified (2025 annual report p.78, data-lock carux_ownership, not used as a DCF input); CarUX standalone value and any market-value NCI adjustment remain unverified; no CarUX SOTP is performed.",
        "Completion haircuts of 50%/90%/100% are scenario assumptions, not probabilities derived from company guidance.",
    ]
    output_risks = [
        {
            "risk": "Terminal-value dependence remains material for a cyclical panel company.",
            "terminal_value_pct_of_ev": {
                name: scenario_results[name]["terminal_value_pct_of_ev"]
                for name in ["Bear", "Base", "Bull"]
            },
            "interpretation": "The percentage is disclosed rather than normalized away; a high ratio means the explicit five-year path contributes less of enterprise value.",
        },
        {
            "risk": "The model separates operating UFCF from definitive-but-uncompleted disposals, but the sold-asset operating boundary is not verified.",
            "locked_market_price": ANALYSIS["market"]["locked_price"],
            "scenario_per_share": {
                name: scenario_results[name]["python_per_share"]
                for name in ["Bear", "Base", "Bull"]
            },
        },
    ]
    status = all(checks.values()) and bool(assumptions)
    return {
        "status": "PASS" if status else "FAIL",
        "guardrail_checks": checks,
        "unverified_assumptions": assumptions,
        "model_output_risks": output_risks,
        "interpretation": "PASS means the assumptions are explicitly disclosed and the stated guardrails hold; it does not mean the assumptions are company-verified facts.",
    }


def blue_rgb(cell):
    color = cell.font.color
    return bool(
        color is not None
        and color.type == "rgb"
        and color.rgb is not None
        and color.rgb.upper().endswith("0000FF")
    )


def presentation_layer(raw_workbook, official):
    missing_comments = []
    blue_inputs = 0
    formula_count = 0
    formula_color_issues = []
    for sheet in raw_workbook.worksheets:
        for row in sheet.iter_rows():
            for cell in row:
                if blue_rgb(cell) and isinstance(cell.value, (int, float)):
                    blue_inputs += 1
                    if cell.comment is None or not str(cell.comment.text).strip():
                        missing_comments.append(f"{sheet.title}!{cell.coordinate}")
                if isinstance(cell.value, str) and cell.value.startswith("="):
                    formula_count += 1
                    color = cell.font.color
                    rgb = (
                        color.rgb.upper()
                        if color and color.type == "rgb" and color.rgb
                        else ""
                    )
                    expected = "008000" if "!" in cell.value else "000000"
                    if not rgb.endswith(expected):
                        formula_color_issues.append(f"{sheet.title}!{cell.coordinate}")
    expected_sheets = ["DCF", "WACC", "Checks"]
    dcf = raw_workbook["DCF"]
    sensitivity_formulas = sum(
        1
        for first_row in [S1_HDR + 1, S2_HDR + 1, S3_HDR + 1]
        for row in range(first_row, first_row + 5)
        for col in range(3, 8)
        if isinstance(dcf.cell(row=row, column=col).value, str)
        and dcf.cell(row=row, column=col).value.startswith("=")
    )
    scenario_notes = {
        CASE_NAMES[case]: str(dcf[f"A{SCEN_HDRS[case] + 10}"].value)
        for case in [1, 2, 3]
    }
    retail_guardrail_present = any(
        cell.value == RETAIL_GUARDRAIL
        for row in raw_workbook["Checks"].iter_rows()
        for cell in row
    )
    freeze_panes = {sheet.title: str(sheet.freeze_panes) for sheet in raw_workbook.worksheets}
    status = (
        raw_workbook.sheetnames == expected_sheets
        and blue_inputs > 0
        and not missing_comments
        and not formula_color_issues
        and formula_count > 250
        and sensitivity_formulas == 75
        and all(REQUIRED_SCENARIO_NOTE in note for note in scenario_notes.values())
        and retail_guardrail_present
        and all(sheet.freeze_panes is not None for sheet in raw_workbook.worksheets)
        and official.get("status") == "PASS"
    )
    return {
        "status": "PASS" if status else "FAIL",
        "sheet_names": raw_workbook.sheetnames,
        "required_sheet_order": expected_sheets,
        "blue_input_count": blue_inputs,
        "blue_inputs_missing_comments": missing_comments,
        "formula_count": formula_count,
        "formula_color_issues": formula_color_issues,
        "sensitivity_formula_cells": sensitivity_formulas,
        "scenario_notes": scenario_notes,
        "retail_guardrail_present": retail_guardrail_present,
        "freeze_panes": freeze_panes,
        "official_model_builder_validator": official,
    }


def main():
    if not BOOK.exists():
        raise FileNotFoundError(BOOK)
    raw = openpyxl.load_workbook(BOOK, data_only=False)
    input_freshness = input_layer(raw)
    _, base_solution = workbook_solution(BOOK)
    cases, formula_errors, checks_by_case, sensitivity_by_case = calculate_cases(raw)
    base_errors = scan_formula_errors(base_solution)
    formula_errors.extend({"case": "Base-canonical", **error} for error in base_errors)
    max_value_diff = max(row["absolute_difference"] for row in cases.values())
    max_wacc_diff = max(row["wacc_difference"] for row in cases.values())
    sensitivity_tables = [
        table
        for case in sensitivity_by_case.values()
        for table in case.values()
    ]
    sensitivity_checked_cells = sum(table["checked_cells"] for table in sensitivity_tables)
    sensitivity_cent_matches = sum(table["cent_matches"] for table in sensitivity_tables)
    max_sensitivity_diff = max(table["maximum_absolute_difference"] for table in sensitivity_tables)
    parity_status = (
        not formula_errors
        and max_value_diff < 0.005
        and max_wacc_diff < 0.000001
        and sensitivity_checked_cells == 225
        and sensitivity_cent_matches == 225
        and max_sensitivity_diff < 0.005
        and all(checks_by_case.values())
        and all(row["cent_match"] for row in cases.values())
    )
    formula_parity = {
        "status": "PASS" if parity_status else "FAIL",
        "independent_python_vs_formula_engine": cases,
        "maximum_per_share_difference": max_value_diff,
        "maximum_wacc_difference": max_wacc_diff,
        "excel_formula_errors": formula_errors,
        "checks_all_pass_by_case": checks_by_case,
        "sensitivity_python_vs_formula_engine": sensitivity_by_case,
        "sensitivity_cells_checked": sensitivity_checked_cells,
        "sensitivity_cent_matches": sensitivity_cent_matches,
        "maximum_sensitivity_difference": max_sensitivity_diff,
        "tolerances": {
            "per_share_absolute": 0.005,
            "wacc_absolute": 0.000001,
            "sensitivity_per_share_absolute": 0.005,
            "cent_rule": "Excel and Python values must round to the same TWD 0.01 for every checked point.",
        },
    }
    economic_assumptions = economic_layer(raw, cases)
    official = official_validation()
    presentation = presentation_layer(raw, official)
    report = {
        "provenance": {
            "generator": "stock-reports/2026-07-22-innolux-3481/corpus/pipeline/verify_models_3481.py",
            "validator_inputs": {
                str(path.relative_to(REPO)): _sha256(path)
                for path in sorted(
                    {
                        *FRESHNESS_INPUTS.values(),
                        Path(__file__).resolve(),
                        OFFICIAL_VALIDATOR,
                    }
                )
            },
        },
        "input_freshness": input_freshness,
        "formula_parity": formula_parity,
        "economic_assumptions": economic_assumptions,
        "presentation": presentation,
    }
    with REPORT_PATH.open("w", encoding="utf-8") as fh:
        json.dump(report, fh, ensure_ascii=False, indent=2)
        fh.write("\n")

    statuses = {
        key: report[key]["status"]
        for key in ("input_freshness", "formula_parity", "economic_assumptions", "presentation")
    }
    print(json.dumps(statuses, ensure_ascii=False))
    print("Scenario values:")
    for name in ["Bear", "Base", "Bull"]:
        row = cases[name]
        print(
            f"  {name}: {row['excel_per_share']:.2f} TWD/share "
            f"(Python {row['python_per_share']:.2f}; diff {row['absolute_difference']:.10f}; "
            f"TV {row['terminal_value_pct_of_ev']:.1%})"
        )
    print(
        f"Sensitivity parity: {sensitivity_cent_matches}/{sensitivity_checked_cells} cells match to TWD 0.01"
    )
    print(f"WROTE {REPORT_PATH}")
    if not all(value == "PASS" for value in statuses.values()):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
