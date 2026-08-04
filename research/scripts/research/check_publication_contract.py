#!/usr/bin/env python3
"""Gate：發布端呼叫檢查函式時，門檻不得由被檢查的資料提供。

為什麼需要（Codex review R9 · 2026-07-30（星期四））：
`report_guard` 的 40 條 mutation test 守的是 **helper 本體**，不守 **callsite**。
`assert_matches_recomputed(published, recomputed, tolerance, where)` 的簽名
擋不住呼叫端寫

    assert_matches_recomputed(bull["python_per_share"], recomputed,
                              verify_report["formula_parity"]["tolerances"]["per_share"], ...)

——那正是 Codex R7 打出來的原始 fail-open：**讓被檢查的一方自己決定檢查有多嚴**。
把容差設 1e9、數字設 9999，三個 hash 全真、四層全 PASS，照樣發布。
改掉那一行之後，沒有任何 gate 會在有人改回去時變紅。

所以這支只驗一件事：容差引數必須是**數值字面值或 module 層常數**，
不能是從別的資料結構取出來的東西（Subscript／Attribute／Call）。

零第三方相依，系統 python 就跑得動。
掃 `stock-reports/*/corpus/pipeline/*.py` 與 `research/scripts/research/*.py`。
"""

from __future__ import annotations

import ast
import subprocess
import sys
from pathlib import Path

# 函式名 -> 哪一個位置引數是門檻
THRESHOLD_ARG = {"assert_matches_recomputed": 2, "assert_parameters_match": 2}
# 同一個門檻引數的 keyword 名稱
THRESHOLD_KEYWORD = {
    "assert_matches_recomputed": "tolerance",
    "assert_parameters_match": "tolerance",
}
# 每個檢查函式的容差量級上限（Codex review R11）。
# 「是數值字面值」不等於「是合理的門檻」——`PARAM_TOLERANCE = 1e9` 完全合法，
# 但它讓那道檢查恆真。實際用量：per-share 0.01、TV 1e-6、參數 1e-9、B 的 5e-4。
# 上限刻意留一到兩個數量級的餘裕，只擋荒謬值。
# 與 report_guard 的執行期上限同值（Codex review R13）。
# 兩邊不同步的話，靜態放行、執行期拒發，開發者會看到「本機過、CI 紅」的謎題。
THRESHOLD_MAX = {"assert_matches_recomputed": 0.01, "assert_parameters_match": 1e-9}


def _callee_name(node: ast.Call):
    func = node.func
    if isinstance(func, ast.Name):
        return func.id
    if isinstance(func, ast.Attribute):
        return func.attr
    return None


def _is_numeric_literal(node) -> bool:
    if isinstance(node, ast.Constant):
        return isinstance(node.value, (int, float)) and not isinstance(node.value, bool)
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        return _is_numeric_literal(node.operand)
    return False


def _literal_value(node):
    """數值字面值的實際值（含 unary minus），不是就回 None。"""
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
        return float(node.value)
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        inner = _literal_value(node.operand)
        return None if inner is None else -inner
    return None


def _module_level_nodes(tree: ast.Module):
    """module 層的節點，**不進 function／class／lambda body**。

    原本兩支收集函式都用 `ast.walk(tree)`，於是 function local 的賦值會被
    當成 module 常數（Codex review R18）：

        TOL = report["tol"]      # 危險：門檻取自被檢查的資料
        def helper():
            TOL = 0.01           # local，卻把上面那個洗成「合法常數」
        assert_matches_recomputed(a, b, TOL, "x")   # ← 原本不報

    走訪順序保持 document order——`_module_constants` 的
    reassignment-shadowing 判斷（最後一次賦值為準）靠的就是順序。
    """

    deferred = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)

    def descend(node, definite):
        for child in ast.iter_child_nodes(node):
            yield child, definite
            # 節點本身要 yield（它可能就是 module 層的一句），但**不往裡面走**
            if isinstance(child, deferred):
                continue
            yield from descend(child, definite)

    for statement in tree.body:
        # 直接寫在 module body 上的那一句才是「一定會執行」；
        # `if` / `for` / `while` / `try` / `with` 的 body 內是條件式的
        # ——`if False: TOL = 0.01` 不該把危險門檻洗白（Codex review R19）。
        yield statement, True
        if isinstance(statement, deferred):
            continue
        yield from descend(statement, isinstance(statement, ast.Assign))


def _apply_constant_value(node, definite, values):
    """把一個 Assign 對「常數名 -> 值」表的效果套上去。"""
    if not isinstance(node, ast.Assign):
        return
    for target in node.targets:
        if isinstance(target, ast.Name):
            literal = _literal_value(node.value) if definite else None
            if literal is None:
                values.pop(target.id, None)
            else:
                values[target.id] = literal
        elif isinstance(target, (ast.Tuple, ast.List)) and isinstance(node.value, (ast.Tuple, ast.List)):
            for slot, element in zip(target.elts, node.value.elts):
                if isinstance(slot, ast.Name):
                    literal = _literal_value(element) if definite else None
                    if literal is None:
                        values.pop(slot.id, None)
                    else:
                        values[slot.id] = literal


def _apply_constant(node, definite, constants):
    """把一個 Assign／ImportFrom 對「算不算本檔自己定的門檻」的效果套上去。

    兩個修正（Qwen review R10，兩條都 probe 實證過）：

    1. **reassignment shadowing**：原本只要看到任何一次 `TOL = 0.01` 就把 `TOL`
       加進 set，於是
           TOL = 0.01                          # 給 gate 看的
           TOL = verify_report["..."]["tol"]   # 真正生效的
       完全通過。改成逐一累積，**非字面值的賦值會把名字從 set 拿掉**。
    2. **tuple unpack**：`TOL, OTHER = 0.01, 0.02` 的 value 是 Tuple 不是 Constant，
       原本整條略過。改成按位置對應。

    `definite=False`（條件式分支裡）只會**拿掉**、不會加入——可能不執行的
    賦值不得把危險門檻洗白（Codex review R19）。

    `from x import TOL` 也算——把容差集中到 constants 模組是正常工程實踐，
    而 import 進來的值靜態驗不了。擋掉它會逼人把容差抄回每個檔案，那更糟。
    """
    if isinstance(node, ast.ImportFrom):
        if definite:
            for alias in node.names:
                constants.add(alias.asname or alias.name)
        return
    if not isinstance(node, ast.Assign):
        return
    for target in node.targets:
        if isinstance(target, ast.Name):
            promote = definite and _is_numeric_literal(node.value)
            (constants.add if promote else constants.discard)(target.id)
        elif isinstance(target, (ast.Tuple, ast.List)) and isinstance(node.value, (ast.Tuple, ast.List)):
            for slot, element in zip(target.elts, node.value.elts):
                if isinstance(slot, ast.Name):
                    promote = definite and _is_numeric_literal(element)
                    (constants.add if promote else constants.discard)(slot.id)
        elif isinstance(target, (ast.Tuple, ast.List)):
            # 右邊不是字面值序列（例如 `A, B = compute()`）——一律不算常數
            for slot in target.elts:
                if isinstance(slot, ast.Name):
                    constants.discard(slot.id)


def bad_threshold_sources(source: str):
    """回 [(函式名, 行號, 原因)]。

    **常數狀態是「呼叫發生當下」的狀態，不是全檔最終狀態**（Codex review R19）：
    原本先收齊整份檔案的常數再掃呼叫，於是在危險呼叫**後面**補一句
    `TOL = 0.01` 就能把它洗白。改成 document order 單次 pass。
    """
    tree = ast.parse(source)
    constants: set[str] = set()
    constant_values: dict = {}
    findings = []
    for node, definite in _module_level_nodes(tree):
        _apply_constant(node, definite, constants)
        _apply_constant_value(node, definite, constant_values)
        if not isinstance(node, ast.Call):
            continue
        name = _callee_name(node)
        index = THRESHOLD_ARG.get(name)
        if index is None:
            continue
        # keyword 呼叫也要查（Qwen review R10 · BYPASS-1，probe 實證）：
        # 簽名沒有 `*`，所以 `assert_matches_recomputed(a, b, tolerance=report["tol"], ...)`
        # 完全合法，而原本只看 `node.args[index]`，keyword 走 `node.keywords`——
        # `len(node.args)` 是 2、不大於 index 2，整條被跳過。
        arg = None
        if len(node.args) > index:
            arg = node.args[index]
        else:
            for keyword in node.keywords:
                if keyword.arg == THRESHOLD_KEYWORD.get(name):
                    arg = keyword.value
                    break
        if arg is None:
            continue
        # 量級也要管（Codex review R11）：`1e9` 是合法數值字面值，
        # 但它讓檢查恆真——「有給門檻」與「門檻有意義」是兩件事。
        limit = THRESHOLD_MAX.get(name)
        literal_value = _literal_value(arg)
        if literal_value is None and isinstance(arg, ast.Name):
            literal_value = constant_values.get(arg.id)
        if literal_value is not None:
            if limit is not None and abs(literal_value) > limit:
                findings.append((name, node.lineno, f"門檻 {literal_value!r} 超過上限 {limit!r}——這麼寬的容差等於沒有檢查"))
            continue
        if isinstance(arg, ast.Name) and arg.id in constants:
            continue
        if isinstance(arg, ast.Subscript):
            reason = "門檻取自資料結構——被檢查的一方不得決定檢查有多嚴"
        elif isinstance(arg, ast.Call):
            reason = "門檻由呼叫算出——無法在靜態檢查時確認來源"
        elif isinstance(arg, ast.Attribute):
            reason = "門檻取自物件屬性——無法在靜態檢查時確認來源"
        elif isinstance(arg, ast.Name):
            reason = f"門檻用了名字 `{arg.id}`，但它不是 module 層的數值常數"
        else:
            reason = "門檻不是數值字面值也不是 module 層常數"
        findings.append((name, node.lineno, reason))
    return findings


_GATE_NAME = "check_publication_contract"

# 掃描範圍不得被後置過濾（Codex review R13）。
#
# 上一版把這件事寫成 JS 測試對 source 做 substring 比對，於是在
# `tracked_targets()` 的 return 加一個 filter 就能把 target 縮到只剩 checker 自己：
# 兩個 glob 字串仍在、sealed inventory 不動、main 仍 exit 0，
# 而真正的 research pipeline 不再被掃。
#
# 「兩個 family 都要非空」也不行——framework 單獨存在時（還沒有任何研究目錄）
# `stock-reports/*/corpus/pipeline/` 本來就是空的，那會變成誤擋。
# 2026-08-05 搬家：pathspec 從產品 repo 的 docs/research/ 改指本 repo 結構。
#
# 所以驗的是**有沒有被動手腳**：斷言自己用同一份 pathspec 獨立重跑一次 git，
# 比對集合。要繞過就得同時改兩處，而那在 diff 上藏不住。
TARGET_PATHSPEC = ("research/scripts/research/*.py", "stock-reports/*/corpus/pipeline/*.py")


def _git_ls_files(pathspec):
    result = subprocess.run(
        ["git", "ls-files", "-z", *pathspec], capture_output=True, text=True, check=True
    )
    return {p for p in result.stdout.split("\0") if p}


def assert_not_narrowed(targets):
    expected = _git_ls_files(TARGET_PATHSPEC)
    dropped = sorted(expected - set(targets))
    if dropped:
        raise SystemExit(
            f"check_publication_contract：掃描範圍被縮小了，這些檔案沒被掃到：{dropped}。"
            "縮小掃描範圍等於讓 gate 不再守它——這條路要堵死。"
        )


def tracked_targets():
    result = subprocess.run(
        ["git", "ls-files", "-z", "research/scripts/research/*.py", "stock-reports/*/corpus/pipeline/*.py"],
        capture_output=True,
        text=True,
        check=True,
    )
    return sorted({p for p in result.stdout.split("\0") if p})


def invoke_analyzer(analyzer, target, scanned):
    """呼叫 analyzer，並在**呼叫發生之後**才記帳（Codex review R15）。

    上一版把 `scanned.append(target)` 寫在迴圈頂端，於是同一行 filter 往下移
    一行就重開了 bypass——witness 證明的是「走到迴圈頂端」，不是「送進 analyzer」。
    SyntaxError 也算呼叫過，所以走 finally。
    """
    source = Path(target).read_text(encoding="utf-8")
    try:
        return analyzer(source)
    finally:
        scanned.append(target)


def main(analyzer=bad_threshold_sources):
    targets = tracked_targets()
    if not targets:
        print("check_publication_contract: git 找不到任何 research .py —— 拒絕給綠燈", file=sys.stderr)
        return 1

    assert_not_narrowed(targets)
    scanned = []

    bad = 0
    for target in targets:
        try:
            findings = invoke_analyzer(analyzer, target, scanned)
        except SyntaxError as error:
            print(f"check_publication_contract: {target} parse fail: {error}", file=sys.stderr)
            bad += 1
            continue
        if not findings:
            continue
        bad += 1
        print(f"check_publication_contract: {target}", file=sys.stderr)
        for name, lineno, reason in findings:
            print(f"  ✗ :{lineno}  {name}() 的門檻引數 — {reason}", file=sys.stderr)

    # 驗**實際送進 analyzer 的集合**，不是進 loop 前的清單（Codex review R14）。
    # 上一版只在 loop 之前 `assert_not_narrowed(targets)`，於是在 `for target` 後
    # 加一行 `if ...: continue` 就能讓實際只掃 2/14——assert 仍看到完整 14 檔、
    # 仍印「14 支乾淨」、rc=0。**驗清單不等於驗掃了什麼。**
    #
    # 記帳點在 `invoke_analyzer` 的 finally（Codex review R15）：filter 放在
    # 迴圈裡的任何位置都擋不掉——放在呼叫前就漏帳，放在呼叫後 analyzer 已經跑過了。
    if len(scanned) != len(targets):
        skipped = sorted(set(targets) - set(scanned))
        raise SystemExit(
            f"{_GATE_NAME}: 探索到 {len(targets)} 個 target，實際只掃了 {len(scanned)} 個。"
            f"漏掉：{skipped}。loop 內被過濾等於 gate 不再守它們。"
        )

    if bad:
        print(f"\n{bad}/{len(targets)} 支有問題。", file=sys.stderr)
        return 1
    print(f"check_publication_contract: {len(targets)} 支 research .py 的門檻都由呼叫端自己定")
    return 0


if __name__ == "__main__":
    sys.exit(main())
