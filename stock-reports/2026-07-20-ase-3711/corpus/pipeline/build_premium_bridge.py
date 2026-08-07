#!/usr/bin/env python3
"""Recompute the Phase 5 one-at-a-time premium bridge from the locked DCF."""

from __future__ import annotations

import hashlib
import json
import sys
import math
from copy import deepcopy
from pathlib import Path

import openpyxl

from build_models import SCENARIOS


ROOT = Path(__file__).resolve().parent


def _find_repo(path: Path) -> Path:
    """往上找到 self-media repo root。

    共用的 report_guard 住在 research/scripts/research/，而本檔埋在 stock-reports/<report>/corpus/
    底下——相對層數會隨 repo 佈局改變，寫死就是下一個 tiandi_bands.mjs
    （2026-07-30（星期四）：歸檔讓路徑深兩層，specifier 沒重算，parse 得過但跑不起來）。
    """
    for candidate in [path, *path.parents]:
        if (candidate / "package.json").exists() and (candidate / "stock-reports").is_dir():
            return candidate
    raise SystemExit("REFUSE: 找不到 self-media repo root")


REPO = _find_repo(ROOT)
BOOK = ROOT.parent / "dcf" / "3711-日月光投控-DCF.xlsx"
OUTPUT = ROOT / "premium_bridge.json"
ANALYSIS = json.loads((ROOT / "analysis.json").read_text())
PC = list("GHIJK")


def value_case(overrides: dict | None = None) -> dict:
    """Hold every non-overridden Base input fixed and rebuild the DCF in Python."""
    workbook = openpyxl.load_workbook(BOOK, data_only=False)
    dcf = workbook["DCF"]
    wacc_sheet = workbook["WACC"]
    case = deepcopy(SCENARIOS["Base"])
    for key, value in (overrides or {}).items():
        case[key] = value

    price = float(dcf["B8"].value)
    issued = float(dcf["B9"].value)
    treasury = float(dcf["B10"].value)
    shares = issued - treasury
    debt = float(dcf["B14"].value)
    cash = float(dcf["B13"].value)
    net_debt = debt - cash
    fx = float(dcf["B18"].value)
    nci = float(dcf["B19"].value)
    runoff = float(dcf["B24"].value)
    life = float(dcf["B25"].value)
    h1_actual = float(dcf["B26"].value)
    q2_actual = float(dcf["B27"].value)
    base_da = float(dcf["F88"].value)
    base_revenue = float(dcf["F76"].value)

    market_cap = price * shares
    rf = float(wacc_sheet["B4"].value)
    beta = float(wacc_sheet["B5"].value)
    erp = float(wacc_sheet["B6"].value)
    pretax_kd = float(wacc_sheet["B10"].value)
    cost_equity = rf + beta * erp
    equity_weight = market_cap / (market_cap + debt)
    debt_weight = debt / (market_cap + debt)
    wacc = equity_weight * cost_equity + debt_weight * pretax_kd * (1 - case["tax"])

    leap_twd = [value * fx * 1000 for value in case["leap"]]
    revenue = [h1_actual + 2 * q2_actual * case["h2_mult"]]
    traditional = [revenue[0] - leap_twd[0]]
    for index in range(1, 5):
        traditional.append(traditional[index - 1] * (1 + case["trad_g"][index]))
        revenue.append(traditional[index] + leap_twd[index])

    capex = [value * fx * 1000 for value in case["capex_usd"]]
    depreciation = []
    for year in range(5):
        existing = base_da * (1 - runoff) ** (year + 1)
        cohorts = sum(
            capex[cohort] / life * (0.5 if cohort == year else 1.0)
            for cohort in range(year + 1)
        )
        depreciation.append(existing + cohorts)

    fcf = []
    previous_revenue = base_revenue
    for year in range(5):
        ebitda = revenue[year] * case["ebitda_m"][year]
        operating_income = ebitda - depreciation[year]
        tax = max(operating_income * case["tax"], 0.0)
        nopat = operating_income - tax
        delta_nwc = (revenue[year] - previous_revenue) * case["nwc"]
        fcf.append(nopat + depreciation[year] - capex[year] - delta_nwc)
        previous_revenue = revenue[year]

    pv_fcf = sum(value / (1 + wacc) ** (year + 0.5) for year, value in enumerate(fcf))
    terminal_value_pv = (
        fcf[-1]
        * (1 + case["tg"])
        / (wacc - case["tg"])
        / (1 + wacc) ** 4.5
    )
    enterprise_value = pv_fcf + terminal_value_pv
    parent_equity = (enterprise_value - net_debt) * (1 - nci)
    return {
        "per_share": parent_equity / shares,
        "terminal_value_pct_of_ev": terminal_value_pv / enterprise_value,
        "fcf_mm": fcf,
    }


def rounded_case(result: dict) -> dict:
    return {
        "per_share": round(result["per_share"], 6),
        "terminal_value_pct_of_ev": round(result["terminal_value_pct_of_ev"], 6),
        "fcf_mm": [round(value, 3) for value in result["fcf_mm"]],
    }


base = value_case()

leap_path = deepcopy(SCENARIOS["Base"]["leap"])
leap_path[1] = SCENARIOS["Bull"]["leap"][1]
leap_2027 = value_case({"leap": leap_path})

margin_path = deepcopy(SCENARIOS["Bull"]["ebitda_m"])
margin_proxy = value_case({"ebitda_m": margin_path})
combined = value_case({"leap": leap_path, "ebitda_m": margin_path})

leap_increment = leap_2027["per_share"] - base["per_share"]
margin_increment = margin_proxy["per_share"] - base["per_share"]
combined_increment = combined["per_share"] - base["per_share"]
interaction = combined_increment - leap_increment - margin_increment

REPORT_PATH = ROOT / "verify_report.json"
_report_bytes = REPORT_PATH.read_bytes()
verify_report = json.loads(_report_bytes)

# 發布前先驗這份 report 自己有沒有過（Codex review C-5 · 2026-07-30）。
# 原本直接取值就發布：Codex 實測把四層 status 全改 FAIL、Bull per-share 改成
# 9999，這支仍 exit 0、印 PASS，並把 9999 發到 bridge output。
# 被竄改或 stale 的 report 可以直接污染對外估值——而且 output 上還印著 PASS。


def _statuses(node, path=""):
    """遞迴收出所有 status 欄位，不只看頂層——巢狀的 sub-check 失敗一樣算失敗。

    list 也要走（Qwen review R6）：第一版只遞迴 dict，
    `{"layers": [{"status": "FAIL"}]}` 這種形狀完全看不到，是潛伏的 false negative。
    report 現在沒有 list-of-checks，但「現在的資料剛好沒有」不是 gate 的正確性依據。
    """
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "status":
                yield (path or "(root)", value)
            else:
                yield from _statuses(value, f"{path}.{key}" if path else key)
    elif isinstance(node, list):
        for index, item in enumerate(node):
            yield from _statuses(item, f"{path}[{index}]")


# 四層檢查／provenance／finite 全部走共用的 report_guard
# （PR A 的 scripts/research/report_guard.py）。原本 B、C 各寫一遍同一組不變式，
# 實測只有 C 被硬化過（Qwen review R8）——同一件事寫兩遍，遲早只有一遍被修。
sys.path.insert(0, str(REPO / "research" / "scripts" / "research"))
from report_guard import (  # noqa: E402
    ReportRejected,
    assert_all_finite,
    assert_all_pass,
    assert_matches_recomputed,
    assert_parameters_match,
    finite as _finite,
    assert_provenance,
    assert_required_layers,
)


def _sha256_of(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


# 容差由**本檔**定義，不從 report 讀（Codex review R7，已在有 venv 的環境重現）：
# 讓被檢查的一方決定檢查有多嚴，等於沒有檢查。
BULL_TOLERANCE = 0.01
TV_TOLERANCE = 1e-6

try:
    assert_required_layers(verify_report)
    assert_all_pass(verify_report)
    assert_provenance(
        verify_report,
        {
            "generator_sha256": _sha256_of(ROOT / "verify_models.py"),
            "workbook_sha256": _sha256_of(BOOK),
            "data_lock_sha256": _sha256_of(ROOT / "data-lock.json"),
            "build_models_sha256": _sha256_of(ROOT / "build_models.py"),
            "analysis_sha256": _sha256_of(ROOT / "analysis.json"),
        },
    )
except ReportRejected as error:
    raise SystemExit(f"REFUSE: {error}")

# validator 讀的那批檔案也要對（Codex PR-B final 同型）：provenance 原本只鎖
# workbook／data-lock／兩支 generator／analysis，而 dates 與 ledger validator
# 讀的是 topic 下的 .md 與 sources.jsonl。它們改了 report 就已經 stale，
# 而 bridge 看不出來——B（#918）就是這樣把 dates=6 的舊 report 收下去的。
#
# 這裡**獨立重新 glob 一次**，不從 report 讀清單：從被檢查的一方讀清單，
# 等於讓它決定要被檢查哪些檔案。
_TOPIC_DIR = ROOT.parent
_dates_like = [
    *_TOPIC_DIR.glob("*.md"),
    *(_TOPIC_DIR / "pipeline").glob("*.md"),
]
_validator_inputs = [c for c in _dates_like if c.name != "reviews.md"]
_ledger_path = _TOPIC_DIR / "pipeline" / "sources.jsonl"
if _ledger_path.exists():
    _validator_inputs.append(_ledger_path)
_current_validator_inputs = {
    str(path.relative_to(REPO)): _sha256_of(path) for path in sorted(set(_validator_inputs))
}
_reported_validator_inputs = verify_report.get("provenance", {}).get("validator_inputs")
if _reported_validator_inputs is None:
    raise SystemExit(
        "REFUSE: verify report 的 provenance 沒有 validator_inputs。"
        "請用當前的 verifier 重跑——舊格式的 report 無法證明 validator 讀的檔案沒變。"
    )
if _reported_validator_inputs != _current_validator_inputs:
    _added = sorted(set(_current_validator_inputs) - set(_reported_validator_inputs))
    _removed = sorted(set(_reported_validator_inputs) - set(_current_validator_inputs))
    _changed = sorted(
        name
        for name in set(_current_validator_inputs) & set(_reported_validator_inputs)
        if _current_validator_inputs[name] != _reported_validator_inputs[name]
    )
    raise SystemExit(
        "REFUSE: stale verify_report —— validator 讀的檔案已經變了。"
        f" 新增 {_added}；移除 {_removed}；內容改動 {_changed}。請重跑 verify_models.py。"
    )

_report_digest = hashlib.sha256(_report_bytes).hexdigest()

bull = verify_report["formula_parity"]["independent_python_vs_formula_engine"]["Bull"]
# 這一行在 2026-07-30（星期四）的共用-guard 重構裡被連帶刪掉，output 有三處讀它
# → NameError，整支 bridge 跑不起來（Qwen R9 與 Codex R9 各自獨立抓到）。
# fail-open 是放過壞數，這個是完全不能跑。溜進來的原因：重構 diff 裡混了一行
# 不屬於 guard 邏輯的資料賦值，而這支 pipeline 沒有任何 gate 跑得動
# （需要 openpyxl/formulas），`py_compile` 只驗語法、抓不到未定義名稱。
#
# 但**只把舊行補回來還不夠**（Codex R9）：`analysis.json` 的 `locked_price`
# 沒有任何東西在驗，改成 9999 配一份自相矛盾的 PASS report 照樣發布。
# 所以改成以 **data-lock 為準**——那份有 `validate_ledger.py --datalock` 驗過、
# 也在 provenance 的 hash 裡；`analysis.json` 只當第二來源交叉核對，兩邊不合就拒發。
_LOCK = json.loads((ROOT / "data-lock.json").read_text())
_locked_price_entries = [e for e in _LOCK.get("entries", []) if e.get("key") == "price:3711:close"]
if len(_locked_price_entries) != 1:
    raise SystemExit(
        f"REFUSE: data-lock 的 price:3711:close 應恰有一筆，實得 {len(_locked_price_entries)}。"
    )
current_price = _finite(_locked_price_entries[0]["value"], "data-lock 的 price:3711:close")
_analysis_price = _finite(ANALYSIS["market"]["locked_price"], "analysis.json 的 locked_price")
if current_price != _analysis_price:
    raise SystemExit(
        f"REFUSE: 價格兩處不一致——data-lock={current_price!r} "
        f"analysis.json={_analysis_price!r}。對外數字不得有兩個真相。"
    )

# 不信任 report 印出來的 Bull，自己重算一次（Codex review R6-5 的第四個 mutation）。
# 前面幾關擋的是「report 說它沒過」與「report 對不上輸入」；但四層都留 PASS、
# 只把 Bull per-share 改成 9999 的 report，hash 對得上（provenance 鎖的是輸入不是
# report 內容），照樣會被發布。唯一能擋的是不採信那個數字。
#
# 本檔本來就有完整的 Python DCF（value_case），重算 Bull 幾乎零額外成本。
# 差距超過 report 自己宣告的 per_share tolerance 就拒發。
# 容差由**本檔**定義，不從 report 讀（Codex review R7，已在有 venv 的環境重現）。
# 上一版寫 `verify_report["formula_parity"]["tolerances"]["per_share"]`——
# 那是讓被檢查的一方自己決定檢查有多嚴：把 tolerance 改成 1e9、Bull 改成 9999，
# 三個 hash 全真、四層全 PASS，照樣發布。檢查者的門檻不能由被檢查者提供。
BULL_TOLERANCE = 0.01  # 兩支都是同一組 IEEE 754 運算，差異理應為 0；這個值只吸收 report 存檔的 round(…, 6)
_bull_tolerance = BULL_TOLERANCE
# deepcopy：value_case 內部從 Base deepcopy 後只做 `case[key] = value`（不改 list
# 內容），所以直接傳 SCENARIOS["Bull"] 今天是安全的。但同檔上方建 component 情境時
# 就有 deepcopy——風格不一致，而且哪天有人在 value_case 裡寫
# `case["leap"][0] = ...` 就會就地污染全域 SCENARIOS（Qwen review R7）。
# **每一個被發布的情境都要對回 report，不只 Bull**（Codex review R8）。
# 上一版只交叉核對 Bull，於是：把 build_models.py 裡 Base 的 nwc 從 0.16 改成 0.99，
#   - verifier 從 **workbook** 讀參數 → Base 仍是 250.25 → 四層全 PASS
#   - bridge 從 **SCENARIOS**（build_models.py）讀 → Base 變 127.74
#   - 五個 provenance hash 全對（它們鎖的是「當前檔案」，改完就是當前）
#   - Bull 的 nwc 沒動 → 我的 Bull 檢查放行
# 結果 verifier 認證的 250.25 被靜默換成 127.74 發布。
# hash 只能證明「錯得很新鮮」，證明不了兩邊參數同源。
# ---------------------------------------------------------------------------
# 參數同源檢查（Codex review R10 · 最嚴重那條）
#
# 前幾輪一直在加「再多對一個發布數字」——Base、Bull、TV。Codex 示範那條路走不通：
# **精確調整 Bull 的三個參數可以讓 per-share 與 TV 幾乎不動**（兩道 guard 都過），
# 但 margin／combined／FCF 已經漂掉，所有 gate 仍綠。
#
# 根因是驗證邊界選錯：bridge 從 `build_models.py` 的 SCENARIOS 讀參數，
# verifier 從 workbook 讀，兩邊各算各的，然後只比少數幾個 scalar。
# 補洞的方向不是再比更多 scalar，是**直接鎖參數本身**——
# 兩邊的參數逐一相同，下游所有數字才談得上同源。
#
# workbook 的 cell 佈局與 verify_models.py 的 `independent_dcf` 一致
# （SCEN_HDRS + PC 欄），這裡刻意重寫一次而不 import：
# import 進來就變成「兩邊用同一份讀法」，那就驗不到讀法本身寫錯。
_SCEN_ROWS = {"Bear": 30, "Base": 41, "Bull": 52}
_PARAM_ROW_OFFSET = {"h2_mult": 2, "leap": 3, "trad_g": 4, "ebitda_m": 5,
                     "capex_usd": 6, "nwc": 7, "tax": 8, "tg": 9}
_SCALAR_PARAMS = {"h2_mult", "tg"}          # 只放在 G 欄
_PER_YEAR_PARAMS = {"leap", "trad_g", "ebitda_m", "capex_usd"}
_BROADCAST_PARAMS = {"nwc", "tax"}          # 同一個值寫進五個年度欄
PARAM_TOLERANCE = 1e-9
# `required_keys` 在 A（#917）的 report_guard 裡是必填（Codex review R12）：
# 少了它，「兩邊同時漏掉同一個參數」會靜默通過——那正是 parameter contract
# 要擋的東西。這裡寫死八個參數而不是傳 `_PARAM_ROW_OFFSET.keys()`：
# 從同一份資料推導的「必要清單」，資料被改的時候會跟著改，那不是 witness。
REQUIRED_SCENARIO_PARAMS = frozenset(
    {"h2_mult", "leap", "trad_g", "ebitda_m", "capex_usd", "nwc", "tax", "tg"}
)

_wb_for_params = openpyxl.load_workbook(BOOK, data_only=False)["DCF"]
for _case, _row in _SCEN_ROWS.items():
    _scenario = SCENARIOS[_case]
    _from_workbook = {}
    _from_code = {}
    for _param, _offset in _PARAM_ROW_OFFSET.items():
        _line = _row + _offset
        if _param in _SCALAR_PARAMS:
            _from_workbook[_param] = [_wb_for_params[f"G{_line}"].value]
            _from_code[_param] = [_scenario[_param]]
        elif _param in _BROADCAST_PARAMS:
            # build_models 把同一個 scalar 寫進五個年度欄；任何一欄不同就是被手改過
            _from_workbook[_param] = [_wb_for_params[f"{c}{_line}"].value for c in PC]
            _from_code[_param] = [_scenario[_param]] * len(PC)
        else:
            _from_workbook[_param] = [_wb_for_params[f"{c}{_line}"].value for c in PC]
            _from_code[_param] = list(_scenario[_param])
    try:
        assert_parameters_match(
            _from_workbook,
            _from_code,
            PARAM_TOLERANCE,
            f"{_case} scenario 參數",
            REQUIRED_SCENARIO_PARAMS,
        )
    except ReportRejected as error:
        raise SystemExit(f"REFUSE: {error}")

_parity = verify_report["formula_parity"]["independent_python_vs_formula_engine"]
try:
    assert_matches_recomputed(
        _parity["Base"]["python_per_share"], base["per_share"], BULL_TOLERANCE, "Base per-share"
    )
except ReportRejected as error:
    raise SystemExit(f"REFUSE: {error}")

_bull_case = value_case(deepcopy(SCENARIOS["Bull"]))
try:
    assert_matches_recomputed(
        bull["python_per_share"], _bull_case["per_share"], BULL_TOLERANCE, "Bull per-share"
    )
    assert_matches_recomputed(
        bull["terminal_value_pct_of_ev"],
        _bull_case["terminal_value_pct_of_ev"],
        TV_TOLERANCE,
        "Bull terminal_value_pct_of_ev",
    )
except ReportRejected as error:
    raise SystemExit(f"REFUSE: {error}")

output = {
    "generator": "stock-reports/2026-07-20-ase-3711/corpus/pipeline/build_premium_bridge.py",
    "methodology": (
        "Base-relative one-at-a-time bridge. Only the named parameter path changes; "
        "all other Base inputs remain fixed. This is not a fair-value conclusion."
    ),
    "base": rounded_case(base),
    "components": {
        "leap_2026_target_3_5bn": {
            "model_mapping": "Base already assumes 2026 LEAP US$3.5bn",
            "increment_per_share": 0.0,
        },
        "leap_2027_6_5bn_vs_base_5_6bn": {
            "model_mapping": "LEAP 2027 only; 6.5 vs 5.6 US$bn",
            "case": rounded_case(leap_2027),
            "increment_per_share": round(leap_increment, 6),
        },
        "cow_within_leap": {
            "model_mapping": "Internal source of total LEAP; no separate DCF parameter",
            "increment_per_share": 0.0,
        },
        "pricing_margin_proxy": {
            "model_mapping": "EBITDA margin path only; Bull margins on otherwise Base case",
            "warning": "Proxy also captures mix/operating leverage; it is not isolated pricing revenue.",
            "case": rounded_case(margin_proxy),
            "increment_per_share": round(margin_increment, 6),
        },
        "foplp": {
            "model_mapping": "No independently disclosed revenue, margin, capex or timing bridge",
            "increment_per_share": None,
            "status": "defer-not-added",
        },
        "sotp_equity_method_and_property": {
            "model_mapping": "Operating DCF contains no completed asset/FCF mapping",
            "increment_per_share": None,
            "status": "defer-not-added",
        },
    },
    "combined_quantified_components": {
        "case": rounded_case(combined),
        "increment_vs_base_per_share": round(combined_increment, 6),
        "interaction_per_share": round(interaction, 6),
        "gap_to_current_price_per_share": round(current_price - combined["per_share"], 6),
    },
    "published_bull_reference": {
        "per_share": bull["python_per_share"],
        "terminal_value_pct_of_ev": bull["terminal_value_pct_of_ev"],
        "gap_to_current_price_per_share": round(current_price - bull["python_per_share"], 6),
        "warning": (
            "Bull changes h2 run-rate, LEAP, traditional growth, margin, capex, NWC, tax and "
            "terminal growth together; it is not the sum of Phase 5 components."
        ),
    },
    "current_price": current_price,
    # 把來源 report 的指紋一起發出去：output 說「我是根據哪一份 report 算的」，
    # 事後可對帳。沒有這個欄位的話，output 與 report 的對應關係只能靠時間戳猜。
    "verify_report_sha256": _report_digest,
}

# 發布前掃整份 output；allow_nan=False 讓 json 遇到 NaN/Infinity 直接拋。
try:
    assert_all_finite(output)
except ReportRejected as error:
    raise SystemExit(f"REFUSE: {error}")

# output sink 對帳（Codex review R11）：把 `"current_price": current_price`
# 直接改成 `"current_price": 9999`，前面每一道都過——9999 是有限數、
# provenance 沒變、參數沒變、Base/Bull 重算沒變。**最後一哩沒有人看。**
#
# 所以發布前再對一次：output 裡每個數字必須等於前面算出來的那個變數。
# 這擋不住「同時改變數與 output」的協調修改，但那在 diff 上藏不住；
# 現在擋的是「只動 output 一個 literal」這種一行就成立的攻擊。
_SINK = [
    (("current_price",), current_price),
    (("base", "per_share"), round(base["per_share"], 6)),
    (("combined_quantified_components", "case", "per_share"), round(combined["per_share"], 6)),
    (("combined_quantified_components", "increment_vs_base_per_share"), round(combined_increment, 6)),
    (("combined_quantified_components", "interaction_per_share"), round(interaction, 6)),
    (("components", "leap_2027_6_5bn_vs_base_5_6bn", "increment_per_share"), round(leap_increment, 6)),
    (("components", "pricing_margin_proxy", "increment_per_share"), round(margin_increment, 6)),
    (("published_bull_reference", "per_share"), bull["python_per_share"]),
    # 下面五個是覆蓋率檢查上線時抓出來、原本沒人對帳的
    # （Codex review #920 F5 改的正是 published_bull_reference.terminal_value_pct_of_ev，
    #   當時 producer 印 PASS 並寫檔）。
    (("published_bull_reference", "terminal_value_pct_of_ev"), bull["terminal_value_pct_of_ev"]),
    (
        ("published_bull_reference", "gap_to_current_price_per_share"),
        round(current_price - bull["python_per_share"], 6),
    ),
    (
        ("combined_quantified_components", "gap_to_current_price_per_share"),
        round(current_price - combined["per_share"], 6),
    ),
    # 這兩個是刻意的 0.0：沒有獨立的 DCF 參數可以拆出來（見同節的 model_mapping）。
    # 列進來不是為了對帳一個算式，是為了「它不能被悄悄改成別的數字」。
    (("components", "leap_2026_target_3_5bn", "increment_per_share"), 0.0),
    (("components", "cow_within_leap", "increment_per_share"), 0.0),
]
# 上面那份 `_SINK` 是**手列的**（當初 8 條，後來加到現在這些——這裡不再寫死
# 數量，Codex 第六輪 P3：寫死的計數加一條就過期）。Codex 複驗把已發布的
# Bull TV/EV 改成 9999，
# `assert_all_finite`、provenance、參數與 `_SINK` 全過，producer 印 PASS 並寫檔
# ——「發布前每個 output number 都對帳」這句宣稱在手列清單下不成立，
# 而且新增一個數字時沒有任何東西會提醒你把它加進來。
#
# 所以先列舉 output 裡**每一個**數字葉子，再要求每一個都被 `_SINK` 或
# `_SINK_DERIVED` 覆蓋。漏一個就拒絕發布。
# 這段邏輯搬到 `scripts/research/output_sink.py`：本檔在 module 層
# `import openpyxl` / `formulas`，CI 沒有那些套件，於是整段對帳在 CI 上
# **零執行**（Qwen 第二輪 B3：`grep -rn 'build_premium_bridge' tests/`
# 只命中一個 fixture 字串）。抽出去之後純 python 就驗得動。
sys.path.insert(0, str(REPO / "research" / "scripts" / "research"))
import output_sink  # noqa: E402
from output_sink import publish_or_refuse  # noqa: E402


# 由 scenario dict 整份原樣搬進 output 的數字：它們不是在 output 這一層算的，
# 而是 `scenario()` 的回傳值直接放進去。對帳方式是比整個 dict，不是逐個 leaf。
_SINK_DERIVED = [
    (("base",), rounded_case(base)),
    (("components", "leap_2027_6_5bn_vs_base_5_6bn", "case"), rounded_case(leap_2027)),
    (("components", "pricing_margin_proxy", "case"), rounded_case(margin_proxy)),
    (("combined_quantified_components", "case"), rounded_case(combined)),
]

# 對帳＋拒絕＋寫檔整段搬進 `scripts/research/output_sink.py` 的 `publish_or_refuse`。
# 上一版只抽了 `uncovered_numbers`，拒絕分支還留在這裡——把 `if _uncovered` 改成
# 恆假，helper 照樣算得出漏項、helper 的測試照樣全綠，但發布不再被擋
# （Codex #920 F5）。連寫檔一起搬過去之後，繞過 seam ＝ 產出物根本沒被寫出來，
# 那是可觀察的行為差異，不是要靠讀原始碼才看得出來的 source pattern。
publish_or_refuse(
    output,
    _SINK,
    _SINK_DERIVED,
    OUTPUT,
    source_files=output_sink.local_import_closure(
        Path(__file__), [REPO / "research" / "scripts" / "research"]
    ),
    repo_root=REPO,
)
print(
    "PASS "
    f"base={base['per_share']:.6f} "
    f"leap_increment={leap_increment:.6f} "
    f"margin_increment={margin_increment:.6f} "
    f"combined={combined['per_share']:.6f} "
    f"interaction={interaction:.6f}"
)
print(f"WROTE {OUTPUT}")
