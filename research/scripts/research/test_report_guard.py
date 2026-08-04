#!/usr/bin/env python3
"""report_guard 的 mutation fixtures。純 python，零第三方相依。

跑法：python3 scripts/research/test_report_guard.py

每條對應一個**實際被 review 打出來的 fail-open**。歷輪紀錄：
  Codex R6-5：status keys 全刪 → 發布 Bull 9999
  Codex R6-5：FAIL 藏在 list 裡 → 發布 Bull 9999
  Codex R6-4：verifier 改了但 report 是舊產物 → 照舊發布
  Codex R7  ：容差從 report 讀，設 1e9 + Bull 9999 → 發布
  Codex R7  ::Bull=NaN → `abs(nan - x) > tol` 是 False → 發布
  Qwen  R8  ：tuple/set 裡的非有限數不被掃到
  Qwen  R9  ：frozenset 同上——列舉型別的白名單一定會漏，改判 Iterable

每條都配反向 fixture（合法輸入不得被誤擋）——只驗「壞的被擋」會被一個
「恆擋」的實作騙過去，那是另一種假綠。
"""

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from report_guard import (  # noqa: E402
    ReportRejected,
    assert_parameters_match,
    assert_all_finite,
    assert_all_pass,
    assert_matches_recomputed,
    assert_provenance,
    assert_required_layers,
    finite,
    iter_statuses,
)

executed = 0
failed = []


def check(label, condition):
    global executed
    executed += 1
    if condition:
        print(f"PASS {label}")
    else:
        failed.append(label)
        print(f"FAIL {label}")


def rejects(fn, *args, **kwargs):
    try:
        fn(*args, **kwargs)
    except ReportRejected:
        return True
    return False


def accepts(fn, *args, **kwargs):
    try:
        fn(*args, **kwargs)
    except ReportRejected as error:
        print(f"     （誤擋：{error}）")
        return False
    return True


GOOD_REPORT = {
    "provenance": {"generator_sha256": "aaa", "workbook_sha256": "bbb"},
    "input_freshness": {"status": "PASS", "sub": {"status": "PASS"}},
    "formula_parity": {"status": "PASS"},
    "economic_assumptions": {"status": "PASS"},
    "presentation": {"status": "PASS"},
}
GOOD_HASHES = {"generator_sha256": "aaa", "workbook_sha256": "bbb"}


def deep(report, **overrides):
    import copy

    clone = copy.deepcopy(report)
    clone.update(overrides)
    return clone


# --- 必要層 ---------------------------------------------------------------
check("必要層齊全 → 放行", accepts(assert_required_layers, GOOD_REPORT))

stripped = {k: (dict(v) if isinstance(v, dict) else v) for k, v in GOOD_REPORT.items()}
for layer in ("input_freshness", "formula_parity", "economic_assumptions", "presentation"):
    stripped[layer].pop("status", None)
check("status keys 全刪 → 拒發（all([]) 是 True 的 vacuous pass）", rejects(assert_required_layers, stripped))
check("刪掉整層 → 拒發", rejects(assert_required_layers, {k: v for k, v in GOOD_REPORT.items() if k != "presentation"}))

# --- status 全 PASS -------------------------------------------------------
check("全 PASS → 放行", accepts(assert_all_pass, GOOD_REPORT))
check("巢狀 dict 裡 FAIL → 拒發", rejects(assert_all_pass, deep(GOOD_REPORT, formula_parity={"status": "FAIL"})))
check("FAIL 藏在 list 裡 → 拒發", rejects(assert_all_pass, deep(GOOD_REPORT, layers=[{"status": "FAIL"}])))
check("FAIL 藏在巢狀 list-of-list → 拒發", rejects(assert_all_pass, deep(GOOD_REPORT, layers=[[{"status": "FAIL"}]])))
check("FAIL 藏在 tuple 裡 → 拒發", rejects(assert_all_pass, deep(GOOD_REPORT, layers=({"status": "FAIL"},))))
check("FAIL 藏在巢狀 tuple-of-tuple → 拒發", rejects(assert_all_pass, deep(GOOD_REPORT, layers=(({"status": "FAIL"},),))))
check(
    "iter_statuses 走得到 list 內的 status",
    ("layers[0]", "FAIL") in list(iter_statuses({"layers": [{"status": "FAIL"}]})),
)

# --- provenance -----------------------------------------------------------
check("hash 全對 → 放行", accepts(assert_provenance, GOOD_REPORT, GOOD_HASHES))
check("沒有 provenance 區塊 → 拒發", rejects(assert_provenance, {k: v for k, v in GOOD_REPORT.items() if k != "provenance"}, GOOD_HASHES))
check("provenance 不是 dict → 拒發", rejects(assert_provenance, deep(GOOD_REPORT, provenance="whatever"), GOOD_HASHES))
check("其中一個 hash 對不上 → 拒發", rejects(assert_provenance, GOOD_REPORT, {"generator_sha256": "aaa", "workbook_sha256": "CHANGED"}))
check("report 少了某個 hash 欄位 → 拒發", rejects(assert_provenance, deep(GOOD_REPORT, provenance={"generator_sha256": "aaa"}), GOOD_HASHES))

# --- finite ---------------------------------------------------------------
check("正常數字 → 放行", accepts(finite, 373.192323, "x"))
check("0 → 放行（falsy 但合法）", accepts(finite, 0, "x"))
check("負數 → 放行", accepts(finite, -1.5, "x"))
check("數值字串 → 放行", accepts(finite, "373.19", "x"))
check("NaN → 拒發", rejects(finite, float("nan"), "x"))
check("Infinity → 拒發", rejects(finite, float("inf"), "x"))
check("-Infinity → 拒發", rejects(finite, float("-inf"), "x"))
check("bool → 拒發（float(True) 是 1.0，會安靜變成數值）", rejects(finite, True, "x"))
check("None → 拒發", rejects(finite, None, "x"))
check("非數值字串 → 拒發", rejects(finite, "九千九百九十九", "x"))
check("list → 拒發", rejects(finite, [1], "x"))

# --- assert_all_finite ----------------------------------------------------
check("乾淨 output → 放行", accepts(assert_all_finite, {"a": 1.0, "b": [2, {"c": 3.5}]}))
check("dict 裡的 NaN → 拒發", rejects(assert_all_finite, {"a": float("nan")}))
check("list 裡的 Infinity → 拒發", rejects(assert_all_finite, {"a": [1, float("inf")]}))
check("tuple 裡的 NaN → 拒發（json.load 不會產生，但程式組得出來）", rejects(assert_all_finite, {"a": (1, float("nan"))}))
check("set 裡的 NaN → 拒發", rejects(assert_all_finite, {"a": {float("nan")}}))
check("frozenset 裡的 NaN → 拒發（Qwen R9：列舉型別的白名單一定會漏）", rejects(assert_all_finite, {"a": frozenset([float("nan")])}))
check("字串不逐字元遞迴", accepts(assert_all_finite, {"a": "nan"}))
check("bytes 不逐 byte 遞迴", accepts(assert_all_finite, {"a": b"xy"}))

# --- 重算比對 --------------------------------------------------------------
check("重算一致 → 放行", accepts(assert_matches_recomputed, 373.192323, 373.192323, 0.01, "Bull"))
check("容差內的 rounding 差 → 放行", accepts(assert_matches_recomputed, 373.192323, 373.1923235, 0.01, "Bull"))
check("report 值被改成 9999 → 拒發", rejects(assert_matches_recomputed, 9999, 373.192323, 0.01, "Bull"))
check(
    "report 值 9999 + 呼叫端仍用自己的容差 → 拒發（容差不從 report 讀）",
    rejects(assert_matches_recomputed, 9999, 373.192323, 0.01, "Bull"),
)
check("report 值 NaN → 拒發（abs(nan - x) > tol 是 False）", rejects(assert_matches_recomputed, float("nan"), 373.19, 0.01, "Bull"))
check("重算值 NaN → 拒發", rejects(assert_matches_recomputed, 373.19, float("nan"), 0.01, "Bull"))
check("容差是 NaN → 拒發", rejects(assert_matches_recomputed, 9999, 373.19, float("nan"), "Bull"))
check("容差是 Infinity → 拒發（否則等於沒有檢查）", rejects(assert_matches_recomputed, 9999, 373.19, float("inf"), "Bull"))
check("容差是負數 → 拒發", rejects(assert_matches_recomputed, 373.19, 373.19, -1, "Bull"))
check("容差是 bool → 拒發", rejects(assert_matches_recomputed, 373.19, 373.19, True, "Bull"))
check("容差是字串 → 拒發", rejects(assert_matches_recomputed, 373.19, 373.19, "1e9", "Bull"))
# Codex review R11：靜態 gate 擋得住 `1e9` 字面值，擋不住別處算出來的荒謬門檻。
# 用相對量級判——容差不小於被比較的量，那個比較恆真。
check("容差 1e9 對上 per-share 373 → 拒發（恆真＝沒檢查）", rejects(assert_matches_recomputed, 9999, 373.19, 1e9, "Bull"))
check("容差等於被比較的量 → 拒發", rejects(assert_matches_recomputed, 373.19, 373.19, 373.19, "Bull"))
# 這條原本寫「相對判不是硬上限」——Codex R12 之後**有**硬上限了（MAX_VALUE_TOLERANCE=1.0），
# 所以 373.0 現在拒發。相對判仍在，但只在絕對上限之內才輪得到它。
check("容差 373 雖小於被比較的量，仍超過絕對上限 → 拒發", rejects(assert_matches_recomputed, 373.19, 373.19, 373.0, "Bull"))
# Codex review R13：上一版這條寫 `0.5` 放行——**第三次有 fixture 把洞鎖成合法行為**
# （前兩次：class body、required_keys 可選）。per-share 373 上容差 0.5 是 0.13% 的
# 靜默偏差，而實際用量最大只有 0.01。上限收到實際值之後這條該拒發。
check("容差 0.5 超過實際用量上限 0.01 → 拒發", rejects(assert_matches_recomputed, 373.19, 373.19, 0.5, "Bull"))
check("實際在用的 0.01 → 放行", accepts(assert_matches_recomputed, 373.19, 373.19, 0.01, "Bull"))
check("B 在用的 5e-4 → 放行", accepts(assert_matches_recomputed, 373.19, 373.19, 5e-4, "B"))
check("TV 在用的 1e-6 → 放行", accepts(assert_matches_recomputed, 0.967, 0.967, 1e-6, "TV"))
# R13 的三發反例
check("per-share 差 1.00、容差 1.0 → 拒發", rejects(assert_matches_recomputed, 374.19, 373.19, 1.0, "Bull"))
check(
    "參數差 0.0009、容差 1e-3 → 拒發（實際用量 1e-9，寬了一百萬倍）",
    rejects(assert_parameters_match, {"nwc": [0.16]}, {"nwc": [0.1609]}, 1e-3, "p", ("nwc",)),
)
check(
    "near-zero：錨取兩側較小，錯的一側不能自己灌大 scale",
    rejects(assert_matches_recomputed, 1.000001, 0.000001, 1.0, "near-zero"),
)
check("被比較的量是 0 時不套相對判", accepts(assert_matches_recomputed, 0.0, 0.0, 0.01, "zero"))

# --- parameter contract（Codex review R10）-----------------------------------
WB = {"h2_mult": [1.05], "leap": [3.5, 5.6], "nwc": [0.16, 0.16], "tg": [0.02]}
CODE_OK = {"h2_mult": [1.05], "leap": [3.5, 5.6], "nwc": [0.16, 0.16], "tg": [0.02]}

REQ = tuple(WB)
check("參數逐一相同 → 放行", accepts(assert_parameters_match, WB, CODE_OK, 1e-9, "p", REQ))
check(
    "Codex 的攻擊：只改 code 側某個參數 → 拒發",
    rejects(assert_parameters_match, WB, {**CODE_OK, "nwc": [0.99, 0.99]}, 1e-9, "p", REQ),
)
check("code 少一個參數 → 拒發（少比＝沒比）", rejects(assert_parameters_match, WB, {k: v for k, v in CODE_OK.items() if k != "tg"}, 1e-9, "p", REQ))
check("code 多一個參數 → 拒發", rejects(assert_parameters_match, WB, {**CODE_OK, "extra": [1]}, 1e-9, "p", REQ))
check("同名但長度不同 → 拒發", rejects(assert_parameters_match, WB, {**CODE_OK, "leap": [3.5]}, 1e-9, "p", REQ))
check("空序列 → 拒發（零比較不是通過）", rejects(assert_parameters_match, {"a": []}, {"a": []}, 1e-9, "p", ("a",)))
check("workbook 側 NaN → 拒發", rejects(assert_parameters_match, {**WB, "tg": [float("nan")]}, CODE_OK, 1e-9, "p", REQ))
check("code 側 Infinity → 拒發", rejects(assert_parameters_match, WB, {**CODE_OK, "tg": [float("inf")]}, 1e-9, "p", REQ))
check("容差 Infinity → 拒發（否則等於沒檢查）", rejects(assert_parameters_match, WB, {**CODE_OK, "nwc": [9, 9]}, float("inf"), "p", REQ))
check("參數容差 1e9 → 拒發（恆真）", rejects(assert_parameters_match, WB, {**CODE_OK, "nwc": [0.99, 0.99]}, 1e9, "p", REQ))
check("容差負數 → 拒發", rejects(assert_parameters_match, WB, CODE_OK, -1, "p", REQ))
check("容差內的浮點誤差 → 放行", accepts(assert_parameters_match, WB, {**CODE_OK, "tg": [0.02 + 1e-12]}, 1e-9, "p", REQ))
# Codex review R11：把要比的東西整段刪掉，這個檢查就恆真。
check("兩邊 inventory 都空 → 拒發（vacuous）", rejects(assert_parameters_match, {}, {}, 1e-9, "p", REQ))
check("workbook 側空 → 拒發", rejects(assert_parameters_match, {}, CODE_OK, 1e-9, "p", REQ))
_SHORT = {k: v for k, v in WB.items() if k != "nwc"}
check(
    "兩邊同時漏同一個 key + required_keys → 拒發",
    rejects(assert_parameters_match, _SHORT, dict(_SHORT), 1e-9, "p", tuple(WB)),
)
check(
    "required_keys 全部在 → 放行",
    accepts(assert_parameters_match, WB, CODE_OK, 1e-9, "p", tuple(WB)),
)
# Codex review R12：上一版把「沒傳 required_keys 就放行」鎖成 PASS——
# **又一條 fixture 把 false negative 當成預期行為**（第一次是 class body）。
# 可省略的鎖不是鎖，所以 required_keys 改成必填。
check("required_keys 傳空 tuple → 拒發", rejects(assert_parameters_match, _SHORT, dict(_SHORT), 1e-9, "p", ()))
check(
    "兩邊都多一個未宣告的 key → 拒發（subset 不夠，要 exact）",
    rejects(assert_parameters_match, {**WB, "unexpected": [1]}, {**CODE_OK, "unexpected": [1]}, 1e-9, "p", REQ),
)
# Codex R12 的三條 tolerance 路徑——共同解是把上限放進執行期本體
check("容差 300 對上 per-share 373 → 拒發（絕對上限）", rejects(assert_matches_recomputed, 600, 373, 300, "Bull"))
check("recomputed=0 時容差 1.0 → 拒發（零值不再豁免）", rejects(assert_matches_recomputed, 0.5, 0, 1.0, "zero"))
check("recomputed=0 時小容差 → 放行", accepts(assert_matches_recomputed, 0.0, 0, 0.01, "zero"))
check(
    "相對錨取兩側較小——任一側接近 0 都讓門檻收緊",
    rejects(assert_parameters_match, {"nwc": [0.16]}, {"nwc": [0.99]}, 0.9, "p", ("nwc",)),
)

print()
if failed:
    print(f"FAILURES: {failed} ({executed} executed)")
    sys.exit(1)
print(f"ALL PASS ({executed} executed)")
