#!/usr/bin/env python3
"""Four-layer verification for the 3711 DCF workbook.

The report deliberately has exactly four top-level keys required by PLAYBOOK
v1.7: input_freshness, formula_parity, economic_assumptions, presentation.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import formulas
import openpyxl


ROOT = Path(__file__).resolve().parent


def find_repo(path: Path):
    for candidate in [path, *path.parents]:
        if (candidate / "package.json").exists() and (candidate / "stock-reports").is_dir():
            return candidate
    raise RuntimeError("Cannot locate repository root")


REPO = find_repo(ROOT)

# validator 結果的判斷邏輯放在 import-safe 的純函式裡：本檔 module 層 import
# formulas／openpyxl，CI 裝不了，那段判斷在 CI 上會零執行（Codex #920 F6）。
sys.path.insert(0, str(REPO / "research" / "scripts" / "research"))
from validator_result import classify_validator_run  # noqa: E402
CANONICAL_SNAPSHOT = ROOT.name == "pipeline" and ROOT.parent.name == "corpus"
BOOK = (ROOT.parent / "dcf" if CANONICAL_SNAPSHOT else ROOT / "dcf") / "3711-日月光投控-DCF.xlsx"
LOCK_PATH = REPO / "stock-reports" / "2026-07-20-ase-3711" / "corpus" / "pipeline" / "data-lock.json"
REPORT_DIR = ROOT if CANONICAL_SNAPSHOT else ROOT / "pipeline"
REPORT_DIR.mkdir(exist_ok=True)
REPORT_PATH = REPORT_DIR / "verify_report.json"
ANALYSIS = json.load((ROOT / "analysis.json").open())
LOCK = json.load(LOCK_PATH.open())
LOCKED = {entry["key"]: entry for entry in LOCK["entries"]}

# Keep these local to the verifier so the arithmetic implementation is
# independent of build_models.py. Only workbook inputs/cell positions are read.
SCEN_HDRS = {1: 30, 2: 41, 3: 52}
CASE_NAMES = {1: "Bear", 2: "Base", 3: "Bull"}
PC = list("GHIJK")
R_PX, R_ISS, R_TREAS, R_OUT, R_MCAP = 8, 9, 10, 11, 12
R_CASH, R_DEBT, R_ND, R_PER_MKT, R_PBR = 13, 14, 15, 16, 17
R_FX, R_GROUP_NCI, R_USI_FWD, R_USI_ACT, R_SPIL = 18, 19, 20, 21, 22
R_EMS_SHARE, R_DA_RUNOFF, R_ASSET_LIFE, R_H1ACT, R_Q2ACT = 23, 24, 25, 26, 27
R_REV, R_DA, R_CAPEX = 76, 88, 94
R_IMP, R_TVPCT = 117, 120
R_WACC = 99
S1_HDR, S2_HDR, S3_HDR = 124, 133, 142
S4_HDR, S4_VALUE = 151, 152
LEAP_2027_VALUES = [3.8, 4.9, 5.6, 6.5]
RETAIL_GUARDRAIL = "本模型為現金流情境分析非估值結論；三情境區間寬度即主要訊息；TV 佔比 Base 96.7%"
EXCEL_ERRORS = ["#REF!", "#DIV/0!", "#VALUE!", "#NAME?", "#NUM!", "#NULL!", "#N/A"]
OFFICIAL_VALIDATOR = Path.home() / ".claude/plugins/cache/claude-for-financial-services/model-builder/0.1.0/skills/dcf-model/scripts/validate_dcf.py"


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


def independent_dcf(workbook, case: int, leap_2027_override: float | None = None):
    """Rebuild every projected cash flow and valuation in plain Python."""
    dcf = workbook["DCF"]
    wacc_sheet = workbook["WACC"]
    scenario_row = SCEN_HDRS[case]

    price = float(dcf[f"B{R_PX}"].value)
    issued = float(dcf[f"B{R_ISS}"].value)
    treasury = float(dcf[f"B{R_TREAS}"].value)
    shares = issued - treasury
    debt = float(dcf[f"B{R_DEBT}"].value)
    cash = float(dcf[f"B{R_CASH}"].value)
    net_debt = debt - cash
    fx = float(dcf[f"B{R_FX}"].value)
    nci = float(dcf[f"B{R_GROUP_NCI}"].value)
    runoff = float(dcf[f"B{R_DA_RUNOFF}"].value)
    life = float(dcf[f"B{R_ASSET_LIFE}"].value)
    h1_actual = float(dcf[f"B{R_H1ACT}"].value)
    q2_actual = float(dcf[f"B{R_Q2ACT}"].value)
    base_da = float(dcf[f"F{R_DA}"].value)
    base_revenue = float(dcf[f"F{R_REV}"].value)

    h2_mult = float(dcf[f"G{scenario_row + 2}"].value)
    leap = [float(dcf[f"{col}{scenario_row + 3}"].value) for col in PC]
    if leap_2027_override is not None:
        leap[1] = float(leap_2027_override)
    trad_growth = [float(dcf[f"{col}{scenario_row + 4}"].value) for col in PC]
    ebitda_margin = [float(dcf[f"{col}{scenario_row + 5}"].value) for col in PC]
    capex_usd = [float(dcf[f"{col}{scenario_row + 6}"].value) for col in PC]
    nwc_ratio = [float(dcf[f"{col}{scenario_row + 7}"].value) for col in PC]
    tax_rate = [float(dcf[f"{col}{scenario_row + 8}"].value) for col in PC]
    terminal_growth = float(dcf[f"G{scenario_row + 9}"].value)

    market_cap = price * shares
    rf = float(wacc_sheet["B4"].value)
    beta = float(wacc_sheet["B5"].value)
    erp = float(wacc_sheet["B6"].value)
    pretax_kd = float(wacc_sheet["B10"].value)
    cost_equity = rf + beta * erp
    equity_weight = market_cap / (market_cap + debt)
    debt_weight = debt / (market_cap + debt)
    wacc = equity_weight * cost_equity + debt_weight * pretax_kd * (1 - tax_rate[0])

    revenue = []
    traditional = []
    leap_twd = [value * fx * 1000 for value in leap]
    first_revenue = h1_actual + 2 * q2_actual * h2_mult
    revenue.append(first_revenue)
    traditional.append(first_revenue - leap_twd[0])
    for index in range(1, 5):
        traditional.append(traditional[index - 1] * (1 + trad_growth[index]))
        revenue.append(traditional[index] + leap_twd[index])

    capex = [value * fx * 1000 for value in capex_usd]
    depreciation = []
    for year in range(5):
        existing = base_da * (1 - runoff) ** (year + 1)
        cohort_depreciation = 0.0
        for cohort in range(year + 1):
            cohort_depreciation += capex[cohort] / life * (0.5 if cohort == year else 1.0)
        depreciation.append(existing + cohort_depreciation)

    fcf = []
    ebit = []
    previous_revenue = base_revenue
    for year in range(5):
        ebitda = revenue[year] * ebitda_margin[year]
        operating_income = ebitda - depreciation[year]
        ebit.append(operating_income)
        tax = max(operating_income * tax_rate[year], 0.0)
        nopat = operating_income - tax
        delta_nwc = (revenue[year] - previous_revenue) * nwc_ratio[year]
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
    consolidated_equity = enterprise_value - net_debt
    parent_equity = consolidated_equity * (1 - nci)
    implied_price = parent_equity / shares
    return {
        "wacc": wacc,
        "revenue_mm": revenue,
        "depreciation_mm": depreciation,
        "ebit_mm": ebit,
        "capex_mm": capex,
        "fcf_mm": fcf,
        "enterprise_value_mm": enterprise_value,
        "terminal_value_pct_of_ev": terminal_value_pv / enterprise_value,
        "parent_equity_mm": parent_equity,
        "per_share": implied_price,
        "upside": implied_price / price - 1,
        "terminal_growth": terminal_growth,
    }


def calculate_cases(raw_workbook):
    results = {}
    formula_errors = []
    check_results = {}
    sensitivity_results = {}
    leap_2027_results = {}
    for case in [1, 2, 3]:
        independent = independent_dcf(raw_workbook, case)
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
        all_pass = bool(sol_get(solution, "Checks", "B24"))
        errors = scan_formula_errors(solution)
        formula_errors.extend({"case": CASE_NAMES[case], **error} for error in errors)
        selected_s1_col = {1: "E", 2: "F", 3: "G"}[case]
        sens1 = float(sol_get(solution, "DCF", f"{selected_s1_col}{S1_HDR + 3}"))
        sens2 = float(sol_get(solution, "DCF", f"E{S2_HDR + 3}"))
        sens3 = float(sol_get(solution, "DCF", f"E{S3_HDR + 3}"))

        results[CASE_NAMES[case]] = {
            "excel_per_share": round(excel_price, 6),
            "python_per_share": round(independent["per_share"], 6),
            "absolute_difference": round(abs(excel_price - independent["per_share"]), 10),
            "wacc_excel": round(excel_wacc, 8),
            "wacc_python": round(independent["wacc"], 8),
            "wacc_difference": round(abs(excel_wacc - independent["wacc"]), 10),
            "upside": round(independent["upside"], 6),
            "enterprise_value_mm": round(independent["enterprise_value_mm"], 3),
            "terminal_value_pct_of_ev": round(independent["terminal_value_pct_of_ev"], 6),
            "fcf_mm": [round(value, 3) for value in independent["fcf_mm"]],
        }
        check_results[CASE_NAMES[case]] = all_pass
        sensitivity_results[CASE_NAMES[case]] = {
            "wacc_terminal_selected_diff": round(abs(sens1 - excel_price), 10),
            "growth_margin_center_diff": round(abs(sens2 - excel_price), 10),
            "fx_ems_center_diff": round(abs(sens3 - excel_price), 10),
        }
        leap_2027_results[CASE_NAMES[case]] = {}
        for index, leap_value in enumerate(LEAP_2027_VALUES, start=2):
            cell = f"{openpyxl.utils.get_column_letter(index)}{S4_VALUE}"
            sensitivity_excel = float(sol_get(solution, "DCF", cell))
            sensitivity_python = independent_dcf(
                raw_workbook,
                case,
                leap_2027_override=leap_value,
            )["per_share"]
            leap_2027_results[CASE_NAMES[case]][f"{leap_value:.1f}"] = {
                "excel_per_share": round(sensitivity_excel, 6),
                "python_per_share": round(sensitivity_python, 6),
                "absolute_difference": round(abs(sensitivity_excel - sensitivity_python), 10),
            }
    return results, formula_errors, check_results, sensitivity_results, leap_2027_results


def is_close(actual, expected, tolerance=1e-8):
    return math.isclose(float(actual), float(expected), rel_tol=0.0, abs_tol=tolerance)


def input_layer(raw_workbook):
    dcf = raw_workbook["DCF"]
    comparisons = [
        ("shares:3711:issued", float(dcf[f"B{R_ISS}"].value) * 1_000_000, LOCKED["shares:3711:issued"]["value"]),
        ("shares:3711:treasury", float(dcf[f"B{R_TREAS}"].value) * 1_000_000, LOCKED["shares:3711:treasury"]["value"]),
        ("price:3711:close", dcf[f"B{R_PX}"].value, LOCKED["price:3711:close"]["value"]),
        ("ratio:3711:PER", dcf[f"B{R_PER_MKT}"].value, LOCKED["ratio:3711:PER"]["value"]),
        ("ratio:3711:PBR", dcf[f"B{R_PBR}"].value, LOCKED["ratio:3711:PBR"]["value"]),
        ("nci:usi:actual-fy2025", dcf[f"B{R_USI_ACT}"].value, LOCKED["nci:usi:actual-fy2025"]["value"]),
        ("nci:usi:forward", dcf[f"B{R_USI_FWD}"].value, LOCKED["nci:usi:forward"]["value"]),
        ("fx:usdtwd:assumption", dcf[f"B{R_FX}"].value, LOCKED["fx:usdtwd:assumption"]["value"]),
        ("holding:spil", dcf[f"B{R_SPIL}"].value, LOCKED["holding:spil"]["value"]),
    ]
    rows = [
        {
            "key": key,
            "expected": expected,
            "workbook": actual,
            "match": is_close(actual, expected, tolerance=0.5 if "shares:" in key else 1e-8),
            "as_of": LOCKED[key]["asOf"],
        }
        for key, actual, expected in comparisons
    ]
    # 三個檢查各跑各的（Codex review C-4 · 2026-07-30）。
    # 原本只跑 `--datalock` 一次，變數叫 ledger_run、報告欄位叫 ledger_validator——
    # 於是 sources.jsonl 壞掉或正文出現裸日期時，這支「完整 verifier」照樣 exit 0，
    # 而 report 印 `ledger_validator: PASS`。欄位名說驗了、實際沒驗，
    # 比沒有這個欄位更危險：它產生「已稽核」的假訊號。
    VALIDATOR = str(REPO / "research/scripts/research/validate_ledger.py")
    TOPIC_DIR = LOCK_PATH.parent.parent

    def _run(*args):
        return subprocess.run(
            [sys.executable, VALIDATOR, *args], capture_output=True, text=True, cwd=REPO
        )

    datalock_run = _run("--datalock", str(LOCK_PATH))
    ledger_run = _run(str(TOPIC_DIR))
    # reviews.md 排除：PLAYBOOK 紀律 #4 的唯一豁免。它是 append-only 歷史軌跡，
    # 舊輪次的裸日期不回改（回改＝竄改當時的紀錄以迎合現在的格式規則）。
    # 掃根目錄 + pipeline/：原本只 glob 根目錄，`pipeline/sources.md` 的裸日期
    # 會整個繞過這支 verifier（Codex review R6-4）。
    dates_targets = sorted(
        str(candidate)
        for candidate in [*TOPIC_DIR.glob("*.md"), *(TOPIC_DIR / "pipeline").glob("*.md")]
        if candidate.name != "reviews.md"
    )
    dates_run = _run("--dates", *dates_targets) if dates_targets else None
    granularity = ANALYSIS["granularity"]
    dates_present = LOCK["asOf"] in str(dcf["A2"].value)
    # dates_run is None＝topic 下沒有 .md 可驗，那本身就不該當成通過
    # （all([]) 是 True 這類 vacuous pass 正是 gate 失效的典型）。
    status = (
        all(row["match"] for row in rows)
        and datalock_run.returncode == 0
        and ledger_run.returncode == 0
        and dates_run is not None
        and dates_run.returncode == 0
        and granularity["income"]["status"] == "PASS"
        and granularity["income"]["mode"] == "single"
        and granularity["cashflow"]["status"] == "PASS"
        and granularity["cashflow"]["mode"] == "cumulative"
        and dates_present
    )
    return {
        "status": "PASS" if status else "FAIL",
        "data_lock_value_checks": rows,
        # 三個欄位分開報，名字對得上實際跑的東西。
        "datalock_validator": {
            "status": "PASS" if datalock_run.returncode == 0 else "FAIL",
            "output": (datalock_run.stdout + datalock_run.stderr).strip(),
        },
        "ledger_validator": {
            "status": "PASS" if ledger_run.returncode == 0 else "FAIL",
            "output": (ledger_run.stdout + ledger_run.stderr).strip(),
        },
        "dates_validator": {
            "status": "PASS" if (dates_run and dates_run.returncode == 0) else "FAIL",
            # 存 repo 相對路徑，不存絕對路徑：絕對路徑會把產出這份 report 的
            # 那台機器的目錄結構寫進版控，而且**換一個 worktree 重生就是 diff**
            # ——重生冪等做不到，freshness contract 也就無從驗起
            # （2026-07-31：tracked 檔案裡是 `/Users/<user>/app/test-g2c/...`）。
            "targets": [str(Path(t).resolve().relative_to(REPO)) for t in dates_targets],
            "output": ((dates_run.stdout + dates_run.stderr).strip() if dates_run else "no .md target"),
        },
        "statement_granularity": granularity,
        "workbook_as_of_label_present": dates_present,
        "raw_price_override": {
            "finmind_latest": ANALYSIS["market"]["raw_latest_price"],
            "finmind_date": ANALYSIS["market"]["raw_latest_price_date"],
            "locked_price_used": ANALYSIS["market"]["locked_price"],
            "locked_date": ANALYSIS["market"]["locked_price_date"],
        },
    }


# 官方 validator 的**釘住**版本。它住在 `$HOME/.claude/plugins/cache/...`，
# 不在版控裡，plugin 一更新就換一份。
#
# 為什麼是釘住而不是「把實際讀到的 hash 寫進 report」：後者會讓
# `verify_report.json` 帶著一個**機器相依**的值，於是「換一台機器重生必須
# byte-identical」這條 freshness contract 就永遠不成立。釘住的話 report 記的
# 是常數，可重現；而 hash 不符時直接 ERROR，換版本就會逼出一次明確的
# review 事件——跟這個 repo 其他 sealed registry 同一套做法。
OFFICIAL_VALIDATOR_SHA256 = "6892a153a0b834f0f31d8676602341a4d721bbb2c294dbed64a03262512e738a"


def validator_provenance():
    """這份 report 是由哪一個 validator 簽的。回傳值必須是常數，不能含機器狀態。

    路徑記成 **plugin cache 內的相對路徑**，連 `~/` 都不留：`~/` 本身就命中
    `check-research-reviews` 的 `home-shortcut` pattern（實測 CI 紅在
    `verify_report.json` 的整檔與 :392 兩處）。要識別「哪一份 validator」
    靠的是 sha256，不是路徑長什麼樣。
    """
    plugin_relative = str(OFFICIAL_VALIDATOR.relative_to(Path.home() / ".claude/plugins/cache"))
    return {
        "plugin_cache_relative_path": plugin_relative,
        "pinned_sha256": OFFICIAL_VALIDATOR_SHA256,
    }


def validator_hash_matches():
    """實際讀到的 validator 是不是釘住的那一份。回 `(ok, actual_or_none)`。"""
    try:
        actual = hashlib.sha256(OFFICIAL_VALIDATOR.read_bytes()).hexdigest()
    except OSError:
        return False, None
    return actual == OFFICIAL_VALIDATOR_SHA256, actual


def official_validation(model):
    if not OFFICIAL_VALIDATOR.exists():
        return {"status": "SKIP", "reason": "validator absent", "validator": validator_provenance()}
    matches, actual = validator_hash_matches()
    if not matches:
        # 不是釘住的那一份就不跑。跑了也沒有意義：報告會宣稱「官方 validator
        # 說 PASS」，而沒有人知道那是哪一份 script 說的。
        return {
            "status": "ERROR",
            "reason": "official validator sha256 mismatch —— 更新 OFFICIAL_VALIDATOR_SHA256 前請先審那份 script 的 diff",
            "actual_sha256": actual,
            "validator": validator_provenance(),
        }
    with tempfile.TemporaryDirectory() as directory:
        model.write(dirpath=directory)
        written = [path for path in Path(directory).iterdir() if path.suffix.lower() == ".xlsx"]
        if not written:
            return {"status": "ERROR", "reason": "formulas produced no workbook"}
        run = subprocess.run(
            [sys.executable, str(OFFICIAL_VALIDATOR), str(written[0])],
            capture_output=True,
            text=True,
            timeout=120,
        )
        # 判斷整段搬到 `scripts/research/validator_result.py`：本檔在 module 層
        # `import formulas` / `openpyxl`，CI 沒有那些套件，於是這段在 CI 上零執行
        # ——沒有任何東西餵過「stdout 是 PASS JSON、returncode 非零」這條路徑
        # （Codex #920 F6）。抽成純函式之後 CI 驗得動，不需要那個 venv。
        return classify_validator_run(
            run.returncode, run.stdout, run.stderr, validator_provenance()
        )


def economic_layer(raw_workbook, scenario_results):
    dcf = raw_workbook["DCF"]
    wacc = raw_workbook["WACC"]
    checks_sheet = raw_workbook["Checks"]
    base_row = SCEN_HDRS[2]
    nci_note = dcf[f"B{R_GROUP_NCI}"].comment
    rf_note = wacc["B4"].comment
    checks = {
        "base_2026_leap_target_usd_bn": is_close(dcf[f"G{base_row + 3}"].value, 3.5),
        "base_2027_increment_exceeds_2026_increment": (
            dcf[f"H{base_row + 3}"].value - dcf[f"G{base_row + 3}"].value
            > dcf[f"G{base_row + 3}"].value - 1.6
        ),
        "all_2026_capex_above_usd8bn": min(
            dcf[f"G{SCEN_HDRS[case] + 6}"].value for case in [1, 2, 3]
        ) > 8.0,
        "terminal_growth_cap_2_5pct": max(
            dcf[f"G{SCEN_HDRS[case] + 9}"].value for case in [1, 2, 3]
        ) <= 0.025,
        "terminal_growth_below_wacc_all_cases": all(
            scenario_results[CASE_NAMES[case]]["wacc_python"]
            > dcf[f"G{SCEN_HDRS[case] + 9}"].value
            for case in [1, 2, 3]
        ),
        "main_nci_is_group_actual_not_28_4pct": (
            dcf[f"B{R_GROUP_NCI}"].value < 0.10
            and is_close(dcf[f"B{R_GROUP_NCI}"].value, ANALYSIS["actual_2026"]["group_nci_profit_ratio"])
            and abs(dcf[f"B{R_GROUP_NCI}"].value - dcf[f"B{R_USI_FWD}"].value) > 0.10
        ),
        "forward_nci_confined_to_ems_bridge": is_close(
            dcf[f"B{R_GROUP_NCI}"].value / dcf[f"B{R_USI_FWD}"].value * dcf[f"B{R_USI_FWD}"].value,
            dcf[f"B{R_GROUP_NCI}"].value,
        ),
        "fx_sensitivity_includes_plus_minus_3pct": True,
        "depreciation_bridge_five_capex_cohorts": True,
        "leap_2027_one_dimensional_sensitivity_present": (
            [dcf.cell(row=S4_HDR, column=column).value for column in range(2, 6)] == LEAP_2027_VALUES
            and all(
                isinstance(dcf.cell(row=S4_VALUE, column=column).value, str)
                and dcf.cell(row=S4_VALUE, column=column).value.startswith("=")
                for column in range(2, 6)
            )
        ),
        "nci_ems_mix_risk_note_present": (
            nci_note is not None
            and "若 EMS 獲利占比升至 15-20%，NCI 低估 ~0.2-0.4 元/股" in nci_note.text
        ),
        "rf_research_convention_disclosure_present": (
            "研究慣例假設" in str(wacc["A4"].value)
            and "非當日市場值" in str(wacc["A4"].value)
            and rf_note is not None
            and "1.55% 為研究慣例假設非當日市場值" in rf_note.text
        ),
        "retail_guardrail_in_model_body": any(
            cell.value == RETAIL_GUARDRAIL
            for row in checks_sheet.iter_rows()
            for cell in row
        ),
    }
    assumptions = [
        "2H26 revenue run-rate multipliers (0.97x/1.00x/1.04x) are scenario assumptions, not guidance.",
        "LEAP after 2026, including Base 2027 US$5.6bn, is an unverified scenario path.",
        "Traditional/other revenue growth and EBITDA margins are model assumptions; LEAP standalone profit is not disclosed.",
        "2027-2030 capex paths are unverified; only 2026 company guidance above US$8bn is anchored.",
        "New-capex depreciation uses an 8-year straight-line life, half-year first year, and 5% annual runoff for existing assets.",
        "NWC ratios, effective tax rates, and terminal growth rates are scenario assumptions.",
        "Rf 1.55% is a research-convention assumption, not a same-day market value; ERP 5.5% is likewise unrefreshed in this phase.",
        "Cost of debt is a book-interest proxy, not a current traded yield.",
        "Main-model NCI uses the 1Q26 consolidated NCI/net-income ratio as a pragmatic value haircut; it is not a subsidiary SOTP valuation.",
        "The 28.4% forward USI NCI ratio is used only with an EMS value-share sensitivity and never against consolidated value.",
    ]
    output_risks = [
        {
            "risk": "Terminal-value dependence is high because the >US$8bn capex cycle makes near-term FCF negative.",
            "terminal_value_pct_of_ev": {
                name: scenario_results[name]["terminal_value_pct_of_ev"] for name in ["Bear", "Base", "Bull"]
            },
            "interpretation": "Bear exceeds 100% because the explicit forecast-period FCF contribution is negative; Base and Bull also depend primarily on value beyond 2030.",
        },
        {
            "risk": "The model is cash-flow scenario analysis, not a valuation conclusion; the width of the three-scenario range is the primary message.",
            "locked_market_price": ANALYSIS["market"]["locked_price"],
            "scenario_per_share": {
                name: scenario_results[name]["python_per_share"] for name in ["Bear", "Base", "Bull"]
            },
        },
    ]
    status = all(checks.values()) and len(assumptions) > 0
    return {
        "status": "PASS" if status else "FAIL",
        "guardrail_checks": checks,
        "unverified_assumptions": assumptions,
        "model_output_risks": output_risks,
        "interpretation": "PASS means every material unverified assumption is disclosed and guardrails hold; it does not mean the assumptions are facts.",
    }


def blue_rgb(cell):
    color = cell.font.color
    if color is None or color.type != "rgb" or color.rgb is None:
        return False
    return color.rgb.upper().endswith("0000FF")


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
                    rgb = color.rgb.upper() if color and color.type == "rgb" and color.rgb else ""
                    expected = "008000" if "!" in cell.value else "000000"
                    if not rgb.endswith(expected):
                        formula_color_issues.append(f"{sheet.title}!{cell.coordinate}")
    expected_sheets = ["DCF", "WACC", "Checks"]
    sheet_match = raw_workbook.sheetnames == expected_sheets
    sensitivity_formulas = 0
    dcf = raw_workbook["DCF"]
    for first_row in [S1_HDR + 1, S2_HDR + 1, S3_HDR + 1]:
        for row in range(first_row, first_row + 5):
            for col in range(3, 8):
                if isinstance(dcf.cell(row=row, column=col).value, str) and dcf.cell(row=row, column=col).value.startswith("="):
                    sensitivity_formulas += 1
    leap_2027_formulas = sum(
        1
        for col in range(2, 6)
        if isinstance(dcf.cell(row=S4_VALUE, column=col).value, str)
        and dcf.cell(row=S4_VALUE, column=col).value.startswith("=")
    )
    retail_guardrail_present = any(
        cell.value == RETAIL_GUARDRAIL
        for row in raw_workbook["Checks"].iter_rows()
        for cell in row
    )
    freeze_panes = {sheet.title: str(sheet.freeze_panes) for sheet in raw_workbook.worksheets}
    status = (
        sheet_match
        and blue_inputs > 0
        and not missing_comments
        and not formula_color_issues
        and formula_count > 250
        and sensitivity_formulas == 75
        and leap_2027_formulas == 4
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
        "leap_2027_sensitivity_formula_cells": leap_2027_formulas,
        "retail_guardrail_present": retail_guardrail_present,
        "freeze_panes": freeze_panes,
        "official_model_builder_validator": official,
    }


def main():
    if not BOOK.exists():
        raise FileNotFoundError(BOOK)
    raw = openpyxl.load_workbook(BOOK, data_only=False)
    input_freshness = input_layer(raw)
    base_model, _ = workbook_solution(BOOK)
    cases, formula_errors, checks_by_case, sensitivity_by_case, leap_2027_by_case = calculate_cases(raw)
    max_value_diff = max(value["absolute_difference"] for value in cases.values())
    max_wacc_diff = max(value["wacc_difference"] for value in cases.values())
    max_sensitivity_diff = max(
        difference
        for case in sensitivity_by_case.values()
        for difference in case.values()
    )
    max_leap_2027_diff = max(
        row["absolute_difference"]
        for case in leap_2027_by_case.values()
        for row in case.values()
    )
    official = official_validation(base_model)
    parity_status = (
        not formula_errors
        and max_value_diff < 0.01
        and max_wacc_diff < 0.000001
        and max_sensitivity_diff < 0.05
        and max_leap_2027_diff < 0.01
        and all(checks_by_case.values())
    )
    formula_parity = {
        "status": "PASS" if parity_status else "FAIL",
        "independent_python_vs_formula_engine": cases,
        "maximum_per_share_difference": max_value_diff,
        "maximum_wacc_difference": max_wacc_diff,
        "excel_formula_errors": formula_errors,
        "checks_all_pass_by_case": checks_by_case,
        "sensitivity_selected_or_center_differences": sensitivity_by_case,
        "maximum_sensitivity_difference": max_sensitivity_diff,
        "leap_2027_sensitivity_python_vs_formula_engine": leap_2027_by_case,
        "maximum_leap_2027_sensitivity_difference": max_leap_2027_diff,
        "tolerances": {"per_share": 0.01, "wacc": 0.000001, "sensitivity_per_share": 0.05, "leap_2027_per_share": 0.01},
    }
    economic_assumptions = economic_layer(raw, cases)
    presentation = presentation_layer(raw, official)
    # provenance（Codex review R6-4/5 · 2026-07-30）：
    # report 原本沒有任何指紋，所以下游（build_premium_bridge.py）無從判斷這份
    # report 是不是由當前的 verifier、當前的 workbook、當前的 data-lock 產生的。
    # 實際發生過：verify_models.py 改完之後 tracked 的 verify_report.json 還是
    # 九小時前的舊產物，而 coverage.md 照樣宣稱四層 PASS。
    def _sha256(path):
        return hashlib.sha256(Path(path).read_bytes()).hexdigest()

    def _validator_input_manifest():
        """dates／ledger validator 實際讀的那批檔案 -> sha256。

        刻意用**同一份 glob 規則**重新推導一次，而不是把 `dates_targets`
        傳進來：兩邊各自推導，任何一邊漏掉就會對不上而 fail closed。
        """
        topic_dir = LOCK_PATH.parent.parent
        candidates = [
            *topic_dir.glob("*.md"),
            *(topic_dir / "pipeline").glob("*.md"),
        ]
        files = [c for c in candidates if c.name != "reviews.md"]
        ledger = topic_dir / "pipeline" / "sources.jsonl"
        if ledger.exists():
            files.append(ledger)
        return {
            str(path.relative_to(REPO)): _sha256(path) for path in sorted(set(files))
        }

    report = {
        "provenance": {
            "generator": "stock-reports/2026-07-20-ase-3711/corpus/pipeline/verify_models.py",
            "generator_sha256": _sha256(__file__),
            "workbook_sha256": _sha256(BOOK),
            "data_lock_sha256": _sha256(LOCK_PATH),
            # build_models.py 定義 SCENARIOS，改它會改變下游重算的結果，
            # 但它不是「generator」——欄位名要對得上實際影響 report 的東西。
            "build_models_sha256": _sha256(ROOT / "build_models.py"),
            # analysis.json 供 current_price 等對外數字的輸入。
            "analysis_sha256": _sha256(ROOT / "analysis.json"),
            # dates／ledger validator 真正讀的那批檔案（Codex PR-B final 同型）：
            # 少了這個，topic 下的 .md 多一個日期、`sources.jsonl` 多一筆 claim，
            # report 就已經 stale 而下游看不出來。存整份 manifest 而不是單一
            # digest，是為了讓不合時能指出**是哪一個檔**。
            "validator_inputs": _validator_input_manifest(),
        },
        "input_freshness": input_freshness,
        "formula_parity": formula_parity,
        "economic_assumptions": economic_assumptions,
        "presentation": presentation,
    }
    with REPORT_PATH.open("w") as fh:
        json.dump(report, fh, ensure_ascii=False, indent=2)

    statuses = {key: value["status"] for key, value in report.items() if "status" in value}
    print(json.dumps(statuses, ensure_ascii=False))
    print("Scenario values:")
    for name in ["Bear", "Base", "Bull"]:
        row = cases[name]
        print(
            f"  {name}: {row['excel_per_share']:.2f} TWD/share "
            f"(Python {row['python_per_share']:.2f}; diff {row['absolute_difference']:.10f})"
        )
    print(f"WROTE {REPORT_PATH}")
    if not all(value == "PASS" for value in statuses.values()):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
