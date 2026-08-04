#!/usr/bin/env python3
"""check_publication_contract 的 fixtures。純 python，零第三方相依。

跑法：python3 scripts/research/test_check_publication_contract.py

第一條是 Codex R7 打出來的原始 fail-open 形狀：容差從 report 讀。
那條被修掉之後，沒有任何 gate 會在有人改回去時變紅——這支就是那個 gate。
"""

import contextlib
import io
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from check_publication_contract import bad_threshold_sources  # noqa: E402

executed = 0
failed = []


def check(label, source, should_flag):
    global executed
    executed += 1
    findings = bad_threshold_sources(source)
    flagged = bool(findings)
    if flagged == should_flag:
        print(f"PASS {label}")
    else:
        failed.append(label)
        print(f"FAIL {label} · flagged={flagged} expected={should_flag} · {findings}")


# --- 要抓到的 -------------------------------------------------------------
check(
    "容差從 report 讀（Codex R7 的原始 fail-open）",
    'assert_matches_recomputed(a, b, verify_report["formula_parity"]["tolerances"]["per_share"], "Bull")\n',
    True,
)
check("容差從單層 dict 讀", 'assert_matches_recomputed(a, b, cfg["tol"], "x")\n', True)
check("容差由函式算出", 'assert_matches_recomputed(a, b, get_tolerance(), "x")\n', True)
check("容差取自屬性", 'assert_matches_recomputed(a, b, settings.tol, "x")\n', True)
check("容差用了非常數的名字", 'tol = compute()\nassert_matches_recomputed(a, b, tol, "x")\n', True)
check("容差是字串常數", 'assert_matches_recomputed(a, b, "1e9", "x")\n', True)
check("以 module.func 形式呼叫也要檢查", 'guard.assert_matches_recomputed(a, b, r["t"], "x")\n', True)

# --- 不得誤報 -------------------------------------------------------------
check("容差是數值字面值", 'assert_matches_recomputed(a, b, 0.01, "x")\n', False)
# 這兩條測的是「是不是字面值／常數」，示例值要落在上限內才驗得到那件事
# ——上限收到 0.01 之後（Codex R13），`1` 與 `-0.5` 會先被量級擋掉。
check("容差是整數字面值 0", 'assert_matches_recomputed(a, b, 0, "x")\n', False)
check("整數字面值超過上限仍要抓", 'assert_matches_recomputed(a, b, 1, "x")\n', True)
check(
    "容差是 module 層數值常數（本檔實際用法）",
    'BULL_TOLERANCE = 0.01\nassert_matches_recomputed(a, b, BULL_TOLERANCE, "Bull per-share")\n',
    False,
)
check("科學記號常數", 'TV_TOLERANCE = 1e-6\nassert_matches_recomputed(a, b, TV_TOLERANCE, "x")\n', False)
check("負數常數也算常數（範圍內）", 'T = -0.005\nassert_matches_recomputed(a, b, T, "x")\n', False)
check("負數常數超過上限仍要抓", 'T = -0.5\nassert_matches_recomputed(a, b, T, "x")\n', True)
check("沒呼叫這個函式的檔案不受影響", 'x = report["tolerances"]["per_share"]\nprint(x)\n', False)
check("引數不足時不誤報", 'assert_matches_recomputed(a, b)\n', False)
check("其他函式的第三個引數不管", 'some_other(a, b, report["tol"], "x")\n', False)

# --- Qwen review R10 的兩條 bypass 與兩條誤報 ---------------------------------
check(
    "keyword arg 傳 report 的容差要抓（BYPASS-1）",
    'assert_matches_recomputed(a, b, tolerance=verify_report["formula_parity"]["tolerances"]["per_share"], where="x")\n',
    True,
)
check("keyword arg 傳字面值不報", 'assert_matches_recomputed(a, b, tolerance=0.01, where="x")\n', False)
check(
    "reassignment shadowing 要抓（BYPASS-2）",
    'TOL = 0.01\nTOL = verify_report["tol"]\nassert_matches_recomputed(a, b, TOL, "x")\n',
    True,
)
check(
    "先非字面值後字面值仍算常數（最後一次賦值為準）",
    'TOL = verify_report["tol"]\nTOL = 0.01\nassert_matches_recomputed(a, b, TOL, "x")\n',
    False,
)
check("from config import TOL 不得誤報（FP-1）", 'from config import TOL\nassert_matches_recomputed(a, b, TOL, "x")\n', False)
check("tuple unpack 的字面值不得誤報（FP-2）", 'TOL, OTHER = 0.01, 0.02\nassert_matches_recomputed(a, b, TOL, "x")\n', False)
check("tuple unpack 非字面值要抓", 'TOL, OTHER = compute()\nassert_matches_recomputed(a, b, TOL, "x")\n', True)
check("TOL = True 不算數值常數", 'TOL = True\nassert_matches_recomputed(a, b, TOL, "x")\n', True)

# --- Codex review R11：量級也要管，而且新函式要進 THRESHOLD_ARG -----------------
check(
    "assert_parameters_match 的容差 1e9 要抓（gate 原本不認得這個函式）",
    'PARAM_TOLERANCE = 1e9\nassert_parameters_match(wb, code, PARAM_TOLERANCE, "x")\n',
    True,
)
check("assert_parameters_match 的 1e-9 不報", 'PARAM_TOLERANCE = 1e-9\nassert_parameters_match(wb, code, PARAM_TOLERANCE, "x")\n', False)
check("assert_matches_recomputed 的 1e9 要抓", 'TOL = 1e9\nassert_matches_recomputed(a, b, TOL, "x")\n', True)
check("直接寫死 1e9 也要抓", 'assert_matches_recomputed(a, b, 1e9, "x")\n', True)
check("keyword 傳 1e9 也要抓", 'assert_parameters_match(wb, code, tolerance=1e9, where="x")\n', True)
check("實際在用的 0.01 不報", 'TOL = 0.01\nassert_matches_recomputed(a, b, TOL, "x")\n', False)
check("實際在用的 5e-4 不報", 'T = 5e-4\nassert_matches_recomputed(a, b, T, "x")\n', False)
check("實際在用的 1e-6 不報", 'T = 1e-6\nassert_matches_recomputed(a, b, T, "x")\n', False)

# --- Codex review R18：常數只收 module 層，function/class/lambda local 不算 ------
# 原本用 `ast.walk(tree)`，於是 local 的 `TOL = 0.01` 會把 module 層由 report
# 取得的危險門檻洗成「合法常數」——正是這支 gate 要擋的東西反而被放行。
check(
    "function local 賦值不得把危險門檻洗白（Codex R18）",
    'TOL = report["tol"]\ndef helper():\n    TOL = 0.01\nassert_matches_recomputed(a, b, TOL, "x")\n',
    True,
)
check(
    "class local 賦值同樣不算",
    'TOL = report["tol"]\nclass C:\n    TOL = 0.01\nassert_matches_recomputed(a, b, TOL, "x")\n',
    True,
)
check(
    "lambda 內的賦值同樣不算",
    'TOL = report["t"]\nf = lambda: 0.01\nassert_matches_recomputed(a, b, TOL, "x")\n',
    True,
)

# --- Codex review R19：常數狀態是「呼叫當下」，不是全檔最終狀態 -----------------
# 原本先收齊整份檔案再掃呼叫，於是在危險呼叫**後面**補一句 `TOL = 0.01` 就洗白。
check(
    "呼叫之後才補常數不得洗白（Codex R19）",
    'TOL = report["tol"]\nassert_matches_recomputed(a, b, TOL, "x")\nTOL = 0.01\n',
    True,
)
# 條件式分支裡的賦值可能不執行，不得把危險門檻升格成合法常數。
# 注意這條的期望在 R19 從「不得誤報」翻成「要抓」——`if False:` / 空迴圈
# 都是同一個形狀，把它們一起放行等於留一個一行就能開的後門。
check(
    "if False 遮蔽要抓（Codex R19）",
    'if False:\n    TOL = 0.01\nassert_matches_recomputed(a, b, TOL, "x")\n',
    True,
)
check(
    "空迴圈遮蔽要抓",
    'for _ in []:\n    TOL = 0.01\nassert_matches_recomputed(a, b, TOL, "x")\n',
    True,
)
check(
    "條件式 body 內的賦值一律不升格",
    'import os\nif os.name:\n    TOL = 0.01\nassert_matches_recomputed(a, b, TOL, "x")\n',
    True,
)

# --- main 層：驗**實際送進 analyzer 的集合**（Codex review R15）-----------------
#
# R14 的 witness 記在迴圈頂端，於是同一行 filter 往下移一行就重開 bypass：
#     for target in targets:
#         scanned.append(target)
#         if not Path(target).name.startswith("check_"): continue
#     → targets=14, scanned=14, analyzer_calls=2, rc=0，還印「14 支乾淨」。
# 這裡不看 checker 自己印的數字，直接 monkeypatch analyzer 對 call 集合。
import check_publication_contract as gate  # noqa: E402


def check_main_scans_every_target():
    global executed
    executed += 1
    targets = gate.tracked_targets()
    by_source = {Path(t).read_text(encoding="utf-8"): t for t in targets}
    if len(by_source) != len(targets):
        failed.append("main 層 spy：有兩支 target 內容完全相同，無法由 source 反推檔名")
        print("FAIL main 層 spy · 內容重複")
        return

    seen = []

    def spy(source):
        seen.append(by_source.get(source, "<unknown>"))
        return []

    rc = gate.main(analyzer=spy)
    if rc == 0 and set(seen) == set(targets):
        print(f"PASS main 把全部 {len(targets)} 支都送進 analyzer")
    else:
        missing = sorted(set(targets) - set(seen))
        failed.append(f"main 層 spy（rc={rc}, 少送 {missing}）")
        print(f"FAIL main 層 spy · rc={rc} · 少送 {missing}")


def check_main_reports_every_finding():
    """把 filter 移到 analyzer 呼叫**之後**（結果丟掉）也要被抓到。

    只驗「有沒有送進 analyzer」不夠：filter 放在 `findings = ...` 後面時，
    14 支都真的跑過 analyzer，但結果被丟掉，gate 仍 rc=0 印「乾淨」。
    """
    global executed
    executed += 1
    targets = gate.tracked_targets()

    def always_bad(_source):
        return [("assert_matches_recomputed", 1, "planted")]

    stderr = io.StringIO()
    with contextlib.redirect_stderr(stderr), contextlib.redirect_stdout(io.StringIO()):
        rc = gate.main(analyzer=always_bad)
    reported = stderr.getvalue()
    missing = sorted(t for t in targets if t not in reported)
    if rc != 0 and not missing:
        print(f"PASS main 對全部 {len(targets)} 支的 finding 都有回報並 non-zero")
    else:
        failed.append(f"main 層 finding oracle（rc={rc}, 沒回報 {missing}）")
        print(f"FAIL main 層 finding oracle · rc={rc} · 沒回報 {missing}")


check_main_scans_every_target()
check_main_reports_every_finding()

print()
if failed:
    print(f"FAILURES: {failed} ({executed} executed)")
    sys.exit(1)
print(f"ALL PASS ({executed} executed)")
