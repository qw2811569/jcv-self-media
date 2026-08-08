#!/usr/bin/env python3
"""群創 3481 · Base-relative one-at-a-time premium bridge (PLAYBOOK v1.7 Phase 5).

Reuses the independent Python recompute core in verify_models_3481.py so every
bridge value shares the exact engine that passed 225/225 formula parity.
Components swap ONE Bull parameter group onto Base at a time; combined re-run
must reconcile to Bull with the interaction listed explicitly.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import importlib.util

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("verify_models_3481", ROOT / "verify_models_3481.py")
vm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vm)

WORKBOOK = vm.openpyxl.load_workbook(vm.BOOK)
CASES = {"Bear": 1, "Base": 2, "Bull": 3}


def compute(case_inputs):
    revenue = [case_inputs["h1_revenue"] + case_inputs["h2_run_rate"] * case_inputs["h2_multiplier"]]
    for year in range(1, 5):
        revenue.append(revenue[-1] * (1 + case_inputs["growth"][year]))
    depreciation = vm.depreciation_bridge(case_inputs, case_inputs["capex"])
    wacc = vm.calculate_wacc(WORKBOOK, case_inputs)
    return vm.value_from_components(
        case_inputs,
        revenue,
        depreciation,
        case_inputs["capex"],
        case_inputs["ebit_margin"],
        case_inputs["nwc_ratio"],
        case_inputs["tax_rate"],
        wacc,
        case_inputs["terminal_growth"],
        case_inputs["haircut"],
    )


base_inputs, base_result = vm.independent_dcf(WORKBOOK, CASES["Base"])
bull_inputs, bull_result = vm.independent_dcf(WORKBOOK, CASES["Bull"])
bear_inputs, bear_result = vm.independent_dcf(WORKBOOK, CASES["Bear"])

SWAPS = {
    "h2_2026": ["h2_multiplier"],
    "growth_2027_30": ["growth"],
    "ebit_margin_path": ["ebit_margin"],
    "capex_path": ["capex"],
    "nwc_ratio": ["nwc_ratio"],
    "disposal_completion_100": ["haircut"],
    "terminal_growth": ["terminal_growth"],
}

# key-set check（fail-closed）：Base 與 Bull 有差異的參數鍵必須 == SWAPS 覆蓋集，漏鍵直接炸
swap_keys = {key for keys in SWAPS.values() for key in keys}
diff_keys = {
    key for key in base_inputs
    if base_inputs[key] != bull_inputs[key]
}
if diff_keys != swap_keys:
    raise SystemExit(f"FAIL: scenario key-set mismatch — diff={sorted(diff_keys)} swaps={sorted(swap_keys)}")

components = {}
raw_deltas = {}
for name, keys in SWAPS.items():
    mixed = dict(base_inputs)
    for key in keys:
        mixed[key] = bull_inputs[key]
    result = compute(mixed)
    raw_deltas[name] = result["per_share"] - base_result["per_share"]
    components[name] = {
        "per_share": round(result["per_share"], 6),
        "delta_vs_base": round(raw_deltas[name], 6),
    }

all_on = dict(base_inputs)
for keys in SWAPS.values():
    for key in keys:
        all_on[key] = bull_inputs[key]
combined = compute(all_on)

# raw 全精度計算，輸出才 round（避免 rounding contamination 冒充交互）
additive_sum = base_result["per_share"] + sum(raw_deltas.values())
interaction = combined["per_share"] - additive_sum

# fail-closed parity：combined 必須逐分等於 Bull，否則 non-zero exit
if abs(combined["per_share"] - bull_result["per_share"]) >= 1e-6:
    raise SystemExit(
        f"FAIL: combined {combined['per_share']} != Bull {bull_result['per_share']}"
    )

from hashlib import sha256

def digest(path):
    return sha256(Path(path).read_bytes()).hexdigest()

# fail-closed verifier consistency check（Codex R5 fix #3 + R6 hash binding）：
# bridge 引用的 225/225 與四層 PASS 必須來自「與當前 workbook/data-lock 同一份輸入」的 verify_report——
# report 內含 artifact_hashes，builder 逐值比對，stale report 直接 exit 1
import os
DATALOCK_PATH = Path(os.environ.get("INNOLUX_BRIDGE_DATALOCK", ROOT / "data-lock.json"))
report_path = Path(os.environ.get("INNOLUX_BRIDGE_VERIFY_REPORT", ROOT / "verify_report.json"))
report = json.loads(report_path.read_text())
report_hashes = report.get("input_freshness", {}).get("artifact_hashes")
if not report_hashes:
    raise SystemExit("FAIL: verify_report lacks input_freshness.artifact_hashes — rerun verify_models_3481.py first")
from hashlib import sha256 as _h
def _digest(path):
    return _h(Path(path).read_bytes()).hexdigest()
# 清單從 verifier 的 `FRESHNESS_INPUTS` 讀，不在這裡再手寫一份。
# 兩份手寫清單一定會漂，而漂掉的方向永遠是「綁得比實際讀的少」——
# `analysis.json` 就是這樣兩邊同時漏掉的（Codex PR-B 複驗）。
#
# `DATALOCK_PATH` 可由環境變數覆蓋（fail-closed fixture 用），所以那一把
# 仍走覆蓋後的路徑，其餘直接用 verifier 宣告的。
current_hashes = {
    key: _digest(DATALOCK_PATH if key == "data_lock_sha256" else path)
    for key, path in vm.FRESHNESS_INPUTS.items()
}
for key, current in current_hashes.items():
    if report_hashes.get(key) != current:
        raise SystemExit(
            f"FAIL: stale verify_report — {key} mismatch (report {report_hashes.get(key)} vs current {current})"
        )
# 四層檢查改用共用的 report_guard（Qwen review R8：同一個不變式在 B、C 兩處
# 各寫一遍，實測只有 C 被硬化過，B 沒有）。
# 原本的 `report[name]["status"]` 缺欄位時是 KeyError——會擋，但訊息沒說是什麼問題；
# 而且只看頂層四個 status，巢狀在 list 裡的 FAIL 看不到。
sys.path.insert(0, str(vm.REPO / "research" / "scripts" / "research"))
from report_guard import (  # noqa: E402
    ReportRejected,
    assert_all_finite,
    assert_all_pass,
    assert_matches_recomputed,
    assert_required_layers,
)

try:
    assert_required_layers(report)
    assert_all_pass(report)
except ReportRejected as error:
    raise SystemExit(f"FAIL: {error}")
layer_status = {name: report[name]["status"] for name in
                ("input_freshness", "formula_parity", "economic_assumptions", "presentation")}
fp = report["formula_parity"]
if fp["sensitivity_cells_checked"] != 225 or fp["sensitivity_cent_matches"] != 225:
    raise SystemExit(
        f"FAIL: sensitivity parity {fp['sensitivity_cent_matches']}/{fp['sensitivity_cells_checked']} != 225/225"
    )
# 容差由**本檔**定義，不從 report 讀；非有限值一律拒發。
# 原本寫 `if abs(reported - expected) >= 5e-4: raise`——`reported` 是 NaN 時
# `abs(nan - x) >= 5e-4` 是 **False**，不 raise，直接放行（同 C 在 Codex R7
# 被打出來的那條，B 這邊當時沒被掃到）。
PER_SHARE_TOLERANCE = 5e-4
for case, expected in (("Bear", bear_result), ("Base", base_result), ("Bull", bull_result)):
    reported = fp["independent_python_vs_formula_engine"][case]["python_per_share"]
    try:
        assert_matches_recomputed(reported, expected["per_share"], PER_SHARE_TOLERANCE, f"{case} per-share")
    except ReportRejected as error:
        raise SystemExit(f"FAIL: {error}")

output = {
    "generator": "stock-reports/2026-07-22-innolux-3481/corpus/pipeline/build_premium_bridge_3481.py",
    "method": "one-at-a-time swap of each Bull parameter group onto Base, shared Python core with verify_models_3481.py; raw-precision deltas, fail-closed parity + key-set check",
    "input_manifest": {
        "workbook_sha256": digest(vm.BOOK),
        "data_lock_sha256": digest(ROOT / "data-lock.json"),
        "verify_report_sha256": digest(report_path),
        "verify_report_layers": layer_status,
        "verify_report_sensitivity": f"{fp['sensitivity_cent_matches']}/{fp['sensitivity_cells_checked']}",
    },
    "base_per_share": round(base_result["per_share"], 4),
    "bull_per_share": round(bull_result["per_share"], 4),
    "bear_per_share": round(bear_result["per_share"], 4),
    "components_vs_base": components,
    "combined_all_on_per_share": round(combined["per_share"], 6),
    "base_plus_deltas_sum": round(additive_sum, 6),
    "unresolved_higher_order_residual": round(interaction, 6),
    "display_precision_note": "sum 與 residual 均由 raw 全精度計算後各自 round(6)，self-consistent 至 1e-6",
    "residual_note": "combined−Base−Σ(one-at-a-time raw deltas)；混合所有高階交互（margin×growth×tg、capex×tg、growth×NWC…），未做 pairwise/Shapley 分解，不得命名為特定組合",
    "bull_parity_check": {
        "combined_minus_bull": round(combined["per_share"] - bull_result["per_share"], 6),
        "status": "PASS" if abs(combined["per_share"] - bull_result["per_share"]) < 1e-6 else "FAIL",
    },
    "notes": [
        "capex_path 是 Bull business case 的再投資成本抵減（reinvestment debit）：one-at-a-time −7.18、last-added（其餘全 Bull 後最後加入）實跑約 −8.09——兩口徑下都是成本抵減，不是價值 driver",
        "disposal_completion_100 只把 haircut 0.9→1.0，量級小；三數並列（完整 uplift ~1.98／Base 已含 ~1.78／Bull 邊際 +0.20）見 sources.md V010",
        "所有值屬情境敏感度非公允價值；未經公司驗證之情境假設",
    ],
}

out_path = ROOT / "premium_bridge_3481.json"
# 發布前掃整份 output；allow_nan=False 讓 json 遇到 NaN/Infinity 直接拋，
# 而不是寫出非標準 JSON 讓下游各自解讀。
try:
    assert_all_finite(output)
except ReportRejected as error:
    raise SystemExit(f"FAIL: {error}")
out_path.write_text(json.dumps(output, ensure_ascii=False, indent=1, allow_nan=False) + "\n")
print(json.dumps(output, ensure_ascii=False, indent=1))
