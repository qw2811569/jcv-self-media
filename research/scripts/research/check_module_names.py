#!/usr/bin/env python3
"""Gate：research pipeline 的 .py 在 module 層有沒有讀到從未綁定的名稱。

為什麼需要（2026-07-30（星期四）實證）：
共用-guard 重構時把 `current_price = ANALYSIS["market"]["locked_price"]` 一併刪掉，
而 output 有三處讀它 → `NameError`，整支 bridge 跑不起來。

它溜進來是因為**沒有任何 gate 跑得動那支檔案**：
  - `py_compile` 只驗語法。未定義名稱是執行期錯誤，語法完全合法。
  - 那支 pipeline 需要 `openpyxl` + `formulas`，CI 裝不起（也不該為了 lint 裝）。
  - 40 條 mutation test 守的是 `report_guard` 本體，不是 caller。

所以這支只做一件很窄但抓得到的事：用 `ast` 掃 module 層的 Name load，
比對 module 層的所有綁定。零第三方相依，系統 python 就跑得動。

**刻意不做的事**（避免誤報把 gate 弄到被關掉）：
  - 不進 function／class body：那裡的名稱在呼叫時才解析，合法地可以引用
    後面才定義的 module 變數。
  - **同一個 statement 之內**的求值順序不判：`x = x + 1`（真 NameError）
    會放行。要判準它得逐節點建 evaluation-order 模型——`box[x] = (x := 0)`
    合法而 `y = q + (q := 1)` 不合法，兩者只差求值次序。R15 拿行號、
    R16 拿 (行, 欄) 當 proxy，兩次都被邊界打穿（Codex review R16/R17）。
    劃出去換到的是**零誤報**；漏掉的形狀由
    `test_module_names_differential.py` 的 `KNOWN_FALSE_NEGATIVES` 釘住。
  - compound flow 的 **body** 不判順序：要判「哪個分支一定跑到」需要
    definitely-bound 推論。但 **header 判**——`for` 的 iterable、`with` 的
    context_expr、`if` / `while` 的 test 都一定先於 body 求值，
    所以 `for x in x:` 是 NameError 而不是「需要 CFG」（Codex review R17）。
  - 不管 `del`、不管條件式 import 的分支覆蓋。

跨 statement 的順序用**頂層 statement 序號**判——那不是位置的近似，
是執行順序本身。class header／class body／def 的 decorator／default／
annotation 同樣看順序。

掃描範圍：`research/scripts/research/*.py` 與 `stock-reports/*/corpus/pipeline/*.py`。
"""

from __future__ import annotations

import ast
import builtins
import subprocess
import sys
from pathlib import Path

BUILTINS = set(dir(builtins)) | {"__file__", "__name__", "__doc__", "__package__", "__spec__"}


def _module_level_bindings(tree: ast.Module):
    """module 層綁定過的名字 -> 最早綁定它的**頂層 statement 序號**。

    為什麼是序號而不是行號／(行, 欄)：位置只是求值順序的 proxy，
    R15 的 `lineno + 1` 與 R16 的 `(行, 欄)` 都被 proxy 的邊界打穿
    （`a = b; b = 1`、`box[x] = (x := 0)`）。**同一個 statement 內部的求值順序
    整類劃出範圍**（見 `_self_bound`），剩下的跨 statement 順序用序號就是精確的
    ——序號不是近似值，它就是執行順序本身（Codex review R17）。
    """
    bound: dict = {}
    for index, statement in enumerate(tree.body):
        _collect(statement, bound, index)
    return bound


# 3.10 的 match 與 3.12 的 `type X = ...` 在舊版沒有對應 AST 節點。
# 用 getattr 取，缺的就給一個永遠不會 isinstance 命中的哨兵——
# 這樣同一份 code 在 3.9 到 3.13 都跑得動。
class _Never:  # pragma: no cover - 只當哨兵用
    pass


MATCH_CAPTURE = tuple(
    getattr(ast, name, _Never) for name in ("MatchAs", "MatchStar", "MatchMapping")
)
TYPE_ALIAS = getattr(ast, "TypeAlias", _Never)


def _collect(node, bound, index):
    """把 `node` 這棵子樹在 module 層綁到的名字記進 `bound`，值是 `index`。"""

    def bind_target(target):
        if isinstance(target, ast.Name):
            bound.setdefault(target.id, index)
        elif isinstance(target, (ast.Tuple, ast.List)):
            for element in target.elts:
                bind_target(element)
        elif isinstance(target, ast.Starred):
            bind_target(target.value)

    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
        bound.setdefault(node.name, index)
        return  # 不進 body
    if isinstance(node, ast.Assign):
        for target in node.targets:
            bind_target(target)
    elif isinstance(node, ast.AnnAssign):
        # `x: int`（無 value）只登記 annotation，**不綁定**（Codex review R14）
        if node.value is not None:
            bind_target(node.target)
    elif isinstance(node, ast.AugAssign):
        # `x += 1` 是 read-before-write，不是新綁定
        pass
    elif isinstance(node, (ast.Import, ast.ImportFrom)):
        for alias in node.names:
            bound.setdefault(alias.asname or alias.name.split(".")[0], index)
    elif isinstance(node, (ast.For, ast.AsyncFor)):
        bind_target(node.target)
    elif isinstance(node, (ast.With, ast.AsyncWith)):
        for item in node.items:
            if item.optional_vars is not None:
                bind_target(item.optional_vars)
    elif isinstance(node, ast.NamedExpr):
        bind_target(node.target)
    elif isinstance(node, MATCH_CAPTURE):
        # `case [a, b]` / `case int() as n` / `case {"k": v, **rest}`：
        # capture 的名字是**字串屬性**不是 AST 子節點，`iter_child_nodes`
        # 走不到，所以要自己綁（Qwen review R10 · FP-1，3.10+ 才會踩到）。
        captured = getattr(node, "name", None) or getattr(node, "rest", None)
        if isinstance(captured, str):
            bound.setdefault(captured, index)
    elif isinstance(node, TYPE_ALIAS):
        # PEP 695 `type Vector = list[float]`（3.12+）
        bind_target(node.name)

    # 條件式／延後求值的子樹裡看得到的名字**不算一定綁到**（Codex review R18）：
    #   False and (q := 1)          → q 沒綁，下一句 print(q) 是 NameError
    #   q if True else (q := 1)     → 同上
    #   f = lambda: (q := 1)        → body 延後求值
    # 原本一律往下收，等於把「語法上出現過」當成「執行時一定綁好」。
    live = _live_branches(node, unknown_takes_all=False)
    if live is not None:
        for branch in live:
            _collect(branch, bound, index)
        return

    # 複合語句要往下走（if / try / for / while 的 body 仍是 module 層）
    for child in ast.iter_child_nodes(node):
        if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            bound.setdefault(child.name, index)
            continue
        if isinstance(child, ast.ExceptHandler) and child.name:
            bound.setdefault(child.name, index)
        _collect(child, bound, index)


def _self_bound(node) -> set:
    """`node` 這一句自己會綁到的名字。

    這些名字在**同一句之內**的讀取一律不判順序——同句內的求值順序
    （`box[x] = (x := 0)` 合法、`x = x + 1` 不合法）要逐節點建 evaluation-order
    模型才判得準，那是這支刻意不做的部分（Codex review R17）。
    劃出去換到的是「零誤報」：同句內不報，跨句用序號精確判。
    """
    # 這裡刻意用**寬鬆**的收集（連條件式／lambda 裡的都算）：
    # 同一句之內一律不判，寬鬆只會漏報、不會誤報。
    # `_collect` 的嚴格版是給「跨 statement 的 definitely-bound」用的，兩者用途相反。
    collected: dict = {}
    _collect(node, collected, 0)

    def visit(sub):
        if isinstance(sub, ast.NamedExpr) and isinstance(sub.target, ast.Name):
            collected.setdefault(sub.target.id, 0)
        live = _live_branches(sub, unknown_takes_all=True)
        for child in live if live is not None else ast.iter_child_nodes(sub):
            visit(child)

    visit(node)
    return set(collected)


def _static_truth(node):
    """運算式的靜態真值；判不出來回 None。

    `q if True else (q := 1)` 的 test 是常數——**知道哪一邊會跑**就該直接選，
    不需要保守到兩邊都不算（Codex review R19）。
    """
    if isinstance(node, ast.Constant):
        return bool(node.value)
    return None


def _live_branches(node, *, unknown_takes_all):
    """回 `node` 底下**會執行到**的子運算式。

    `unknown_takes_all` 是 must-bind 與 may-bind 的唯一差別：
    判不出來時，must-bind 兩邊都不算，may-bind 兩邊都算。
    """
    if isinstance(node, ast.Lambda):
        # body 延後求值；default 是 eager
        return [*node.args.defaults, *(d for d in node.args.kw_defaults if d)]
    if isinstance(node, ast.IfExp):
        truth = _static_truth(node.test)
        if truth is True:
            return [node.test, node.body]
        if truth is False:
            return [node.test, node.orelse]
        return [node.test, node.body, node.orelse] if unknown_takes_all else [node.test]
    if isinstance(node, ast.BoolOp):
        if not node.values:
            return []
        first = node.values[0]
        truth = _static_truth(first)
        short_circuits = (isinstance(node.op, ast.And) and truth is False) or (
            isinstance(node.op, ast.Or) and truth is True
        )
        if short_circuits:
            return [first]
        if truth is not None or unknown_takes_all:
            return list(node.values)
        return [first]
    if isinstance(node, COMPREHENSIONS):
        # 迴圈可能一圈都不跑（`[(q := 1) for _ in []]`）；只有最外層 iterable 一定求值。
        # 這裡不縮到只有 iter 是刻意的——縮了會讓 items 非空的常見寫法變誤報，
        # 那個交換不划算。漏掉的空 comprehension 列在 KNOWN_FALSE_NEGATIVES。
        return None
    return None


def _target_names(target) -> set:
    """assignment target 綁到的名字（含 tuple／list／starred 巢狀）。"""
    names = set()
    if isinstance(target, ast.Name):
        names.add(target.id)
    elif isinstance(target, (ast.Tuple, ast.List)):
        for element in target.elts:
            names |= _target_names(element)
    elif isinstance(target, ast.Starred):
        names |= _target_names(target.value)
    return names


def _walrus_bound(node, *, may=False) -> set:
    """`node` 這棵**運算式**裡**一定會執行到**的 walrus 綁到的名字；`may=True` 連不一定會跑到的也算。

    三種不算（Codex review R18）：
      - lambda body：延後求值（`f = lambda: (q := 1)` 不綁 q）
      - BoolOp 的第二個之後的運算元：短路（`False and (q := 1)`）
      - IfExp 的兩個分支：只有一邊會跑（`q if c else (q := 1)`）
    """
    names = set()

    def visit(sub):
        if isinstance(sub, ast.NamedExpr) and isinstance(sub.target, ast.Name):
            names.add(sub.target.id)
        live = _live_branches(sub, unknown_takes_all=may)
        for child in live if live is not None else ast.iter_child_nodes(sub):
            visit(child)

    visit(node)
    return names


COMPREHENSIONS = (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)


def _comprehension_targets(node):
    """comprehension 的迴圈變數。Python 3 的 comprehension 有自己的 scope，
    `[y for y in range(3)]` 的 `y` 不是 module 層的名字，也不該被當成未定義。"""
    names = set()

    def bind(target):
        if isinstance(target, ast.Name):
            names.add(target.id)
        elif isinstance(target, (ast.Tuple, ast.List)):
            for element in target.elts:
                bind(element)
        elif isinstance(target, ast.Starred):
            bind(target.value)

    for generator in node.generators:
        bind(generator.target)
    return names


def _statement_bindings(statement) -> set:
    """單一 statement 綁定的名字。逐 statement 累積才對得上執行順序。"""
    names = set()
    if isinstance(statement, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
        names.add(statement.name)
    elif isinstance(statement, ast.Assign):
        # tuple／list／starred 巢狀都要拆——`class C: a, b = 1, 2` 原本一個都沒綁，
        # 於是下一行 `c = a + b` 被誤報（Codex review R18）。
        for target in statement.targets:
            names |= _target_names(target)
    elif isinstance(statement, ast.AnnAssign):
        # `x: int`（沒有 value）**不綁定**——它只登記 annotation。
        # 之後 `y = x` 是 NameError（Codex review R13）。
        if statement.value is not None:
            names |= _target_names(statement.target)
    elif isinstance(statement, ast.AugAssign):
        # `x += 1` 是 read-before-write：讀不到就 NameError，不算新綁定。
        pass
    elif isinstance(statement, (ast.Import, ast.ImportFrom)):
        for alias in statement.names:
            names.add(alias.asname or alias.name.split(".")[0])
    if isinstance(statement, ORDERED_MODULE_STATEMENTS):
        # class body 裡的 walrus 綁在 class 自己的 namespace（issue #47）：
        # `class C: a = (q := 1); b = q` 合法，原本被誤報。
        names |= _walrus_bound(statement)
    return names


def _type_params(node) -> set:
    """PEP 695 的型別參數名（3.12+ 才有這個欄位）。只在這個 def／class／type 自己的 annotation 裡看得到。"""
    return {param.name for param in getattr(node, "type_params", [])}


# module body 裡**求值時機明確**的簡單 statement：沒有自己的 body、
# 執行到那一行就整句求值完。這幾類套順序判斷不需要 flow-sensitive 分析
# （Codex review R15）。compound flow（`if` / `for` / `while` / `with` / `try`
# / `match`）不在內——那才是需要 definitely-bound 推論的部分。
ORDERED_MODULE_STATEMENTS = (
    ast.Assign,
    ast.AnnAssign,
    ast.AugAssign,
    ast.Expr,
    ast.Delete,
    ast.Assert,
    ast.Raise,
)


# 這支 gate 的判斷跟 runtime 的 annotation 語義綁在一起（見 `ANNOTATIONS_ALWAYS_LAZY`），
# 所以支援版本要明列。3.9-3.14 是實測過的區間（CI／VM 是 3.10.12）；
# 沒驗過的版本 fail closed——語義又變一次時，寧可紅在「沒驗過」也不要靜默誤判
# （Codex review R20）。只鎖 minor，不鎖 patch。
SUPPORTED_PYTHON = ((3, 9), (3, 14))


def assert_supported_python(version=None):
    version = version or sys.version_info[:2]
    low, high = SUPPORTED_PYTHON
    if not (low <= tuple(version) <= high):
        raise SystemExit(
            f"check_module_names: Python {version[0]}.{version[1]} 沒驗過"
            f"（支援 {low[0]}.{low[1]}-{high[0]}.{high[1]}）。"
            "annotation／walrus 的求值語義跨版本改過，未驗版本一律 fail closed。"
        )


# PEP 649／749：3.14 起 annotation **預設**就是延後求值，不需要 future import。
# 在 3.14 上跑時，`x: Later = None` 寫在 `class Later` 前面是合法的
# ——沿用舊行為就會在 3.14 誤報（Codex review R19 在 3.14.5 實測到 rc=1）。
ANNOTATIONS_ALWAYS_LAZY = sys.version_info >= (3, 14)


def _lazy_annotations(tree: ast.Module) -> bool:
    """annotation 是不是延後求值。

    兩個來源：跑在 3.14+（預設延後），或原始碼有
    `from __future__ import annotations`。延後的話 annotation 不求值——
    `x: Later = None` 寫在 `class Later` 前面完全合法，掃它就是誤報。
    """
    if ANNOTATIONS_ALWAYS_LAZY:
        return True
    for statement in tree.body:
        if isinstance(statement, ast.ImportFrom) and statement.module == "__future__":
            if any(alias.name == "annotations" for alias in statement.names):
                return True
    return False


def _module_level_loads(tree: ast.Module, lazy_annotations: bool = False):
    """module 層讀取的名字，附行號。不進 function／class body。"""
    loads: list[tuple[str, int]] = []

    def walk(node, scoped, must_bind_before=None, enclosing_class_locals=frozenset()):
        for child in ast.iter_child_nodes(node):
            child_before = must_bind_before
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                # def／class 的 header 求值時機明確，body 的規則寫在 `walk_expr`
                # 的對應分支——兩處各留一份會漂，所以這裡直接委派。
                walk_expr(child, scoped, child_before, enclosing_class_locals)
                continue
            if isinstance(child, ast.AnnAssign) and lazy_annotations:
                # annotation 不求值，只掃 target 與 value
                walk_expr(child.target, scoped, child_before, enclosing_class_locals)
                if child.value is not None:
                    walk_expr(child.value, scoped, child_before, enclosing_class_locals)
                continue
            if isinstance(child, (ast.Lambda, TYPE_ALIAS)):
                continue
            if isinstance(child, COMPREHENSIONS):
                # comprehension 的 inner scope **看不到 class locals**
                # （Codex review R13）：`class C: token = 1; xs = [token for _ in r]`
                # 是 NameError。只有最外層的 iterable 在外層 scope 求值。
                inner = (scoped - enclosing_class_locals) | _comprehension_targets(child)
                if child.generators:
                    walk_expr(child.generators[0].iter, scoped, child_before, enclosing_class_locals)
                walk(child, inner, child_before, enclosing_class_locals)
                continue
            if isinstance(child, ast.AugAssign) and isinstance(child.target, ast.Name):
                walk_expr(child, scoped, child_before, enclosing_class_locals)
                continue
            if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Load):
                if child.id not in scoped:
                    loads.append((child.id, child.lineno, child_before))
            walk(child, scoped, child_before, enclosing_class_locals)

    def walk_expr(node, scoped, must_bind_before=None, enclosing_class_locals=frozenset()):
        if isinstance(node, TYPE_ALIAS):
            return  # PEP 695 `type X = …` 的右邊延後求值，module 層不會爆
        if isinstance(node, ast.ClassDef):
            # nested class 走同一套：fresh scope（不繼承外層 class locals）+ 逐 statement。
            # 沒有這一段的話，`walk_expr` 會直接掉進 `walk`，而 ClassDef 的處理
            # 寫在 `walk` 的 child 迴圈裡，nested 的那層就整個繞過了（Codex review R13）。
            for decorator in node.decorator_list:
                walk_expr(decorator, scoped, must_bind_before, enclosing_class_locals)
            generic = set(scoped) | _type_params(node)
            for base in node.bases:
                walk_expr(base, generic, must_bind_before, enclosing_class_locals)
            for keyword in node.keywords:
                walk_expr(keyword.value, generic, must_bind_before, enclosing_class_locals)
            inner_scope = (set(scoped) - set(enclosing_class_locals)) | _type_params(node)
            inner_own = set()
            for statement in node.body:
                # 同一句裡 walrus 綁的名字不判順序（跟 module 層一樣）；`x = x + 1` 這種照舊要報。
                own = _walrus_bound(statement, may=True) if isinstance(statement, ORDERED_MODULE_STATEMENTS) else set()
                walk_expr(statement, inner_scope | own, must_bind_before, inner_own | own)
                bound_here = _statement_bindings(statement)
                inner_scope |= bound_here
                inner_own |= bound_here
            return
        if isinstance(node, ast.AnnAssign) and lazy_annotations:
            walk_expr(node.target, scoped, must_bind_before, enclosing_class_locals)
            if node.value is not None:
                walk_expr(node.value, scoped, must_bind_before, enclosing_class_locals)
            return
        if isinstance(node, ast.AugAssign) and isinstance(node.target, ast.Name):
            # `x += 1` 先讀再寫——target 是 Store ctx，一般走訪看不到那次讀取。
            if node.target.id not in scoped:
                loads.append((node.target.id, node.target.lineno, must_bind_before))
            walk_expr(node.value, scoped, must_bind_before, enclosing_class_locals)
            return
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            # function 的 body 延後求值，但 decorator／default／annotation
            # 在 `def` 執行的當下就求值（Codex review R12）。
            for decorator in node.decorator_list:
                walk_expr(decorator, scoped, must_bind_before, enclosing_class_locals)
            for default in [*node.args.defaults, *(d for d in node.args.kw_defaults if d)]:
                walk_expr(default, scoped, must_bind_before, enclosing_class_locals)
            if not lazy_annotations:
                generic = set(scoped) | _type_params(node)
                for annotation in [
                    a.annotation for a in ast.walk(node.args) if isinstance(a, ast.arg) and a.annotation
                ]:
                    walk_expr(annotation, generic, must_bind_before, enclosing_class_locals)
                if node.returns is not None:
                    walk_expr(node.returns, generic, must_bind_before, enclosing_class_locals)
            return
        if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Load):
            if node.id not in scoped:
                loads.append((node.id, node.lineno, must_bind_before))
        walk(node, scoped, must_bind_before, enclosing_class_locals)

    def visit_top_level(statement, index):
        """把一句頂層 statement 拆成「一定會先求值的部分」與「其餘」。

        門檻 = 這句的序號：綁定必須發生在**更前面的 statement**。
        其餘部分傳 `None`（不判順序）——compound flow 的 body 要判「哪個分支
        一定跑到」需要 definitely-bound 推論，是這支刻意不做的部分。

        eager 部分內部自己綁的名字加進 `scoped` 一律不報（`_self_bound` /
        `_walrus_bound`）：同一句之內的求值順序整類劃出範圍，換到零誤報。
        """
        if isinstance(statement, ORDERED_MODULE_STATEMENTS):
            # 整句 eager 求值
            walk_expr(statement, frozenset(_self_bound(statement)), index)
            return
        if isinstance(statement, (ast.For, ast.AsyncFor)):
            # iterable 先求值，**再**綁 target——所以 `for x in x:` 是 NameError
            # 而不是「需要 CFG」（Codex review R17 指出我這條界線畫錯了：
            # 要 CFG 的是 body，不是一定先求值的 iterable）。
            walk_expr(statement.iter, frozenset(_walrus_bound(statement.iter)), index)
            walk_expr(statement.target, frozenset(), None)
            for inner in [*statement.body, *statement.orelse]:
                walk_expr(inner, frozenset(), None)
            return
        if isinstance(statement, (ast.With, ast.AsyncWith)):
            # 多個 item 是**由左到右**：先求第一個 context、enter、綁好 `as q`，
            # 才求第二個。前一個 item 綁的名字要帶進下一個 context，否則
            # `with a() as q, b(q) as r:` 會誤報 q（Codex review R18）。
            carried: set = set()
            for item in statement.items:
                walk_expr(
                    item.context_expr,
                    frozenset(carried | _walrus_bound(item.context_expr)),
                    index,
                )
                carried |= _walrus_bound(item.context_expr)
                if item.optional_vars is not None:
                    # `as box[q]` 在進 body 前就求值，所以跟 context 一樣判順序；
                    # 同一個 target 自己綁的名字（`as (q, box[q])`）不判。
                    carried |= _target_names(item.optional_vars)
                    walk_expr(item.optional_vars, frozenset(carried), index)
            for inner in statement.body:
                walk_expr(inner, frozenset(), None)
            return
        if isinstance(statement, (ast.If, ast.While)):
            walk_expr(statement.test, frozenset(_walrus_bound(statement.test)), index)
            for inner in [*statement.body, *statement.orelse]:
                walk_expr(inner, frozenset(), None)
            return
        if isinstance(statement, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            walk_expr(statement, frozenset(), index)
            return
        # try / match / 其餘：整句不判順序
        walk_expr(statement, frozenset(), None)

    for index, statement in enumerate(tree.body):
        visit_top_level(statement, index)
    return loads


def undefined_module_names(source: str):
    """回 [(名字, 行號)]，module 層讀到但從未在 module 層綁定的。"""
    tree = ast.parse(source)
    bound = _module_level_bindings(tree)
    seen = set()
    out = []
    for name, lineno, must_bind_before in _module_level_loads(tree, _lazy_annotations(tree)):
        if name in BUILTINS or (name, lineno) in seen:
            continue
        where = bound.get(name)
        if where is not None:
            # 綁定必須在這個求值點**之前**。module 層與 class body 同規則
            # （Codex review R14：上一版只對 class body 套，module 層放行）。
            if must_bind_before is None or where < must_bind_before:
                continue
        seen.add((name, lineno))
        out.append((name, lineno))
    return out


_GATE_NAME = "check_module_names"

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
            f"check_module_names：掃描範圍被縮小了，這些檔案沒被掃到：{dropped}。"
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

    上一版把 `scanned.append(target)` 寫在迴圈頂端，於是同一行 filter 只要
    往下移一行就重開了原本的 bypass：

        for target in targets:
            scanned.append(target)
            if not Path(target).name.startswith("check_"):
                continue            # ← analyzer 只跑 2/14，witness 仍記 14，rc=0

    witness 證明的是「走到迴圈頂端」，不是「真的送進 analyzer」。
    改成 `finally` 記帳之後，沒呼叫過 analyzer 就不可能記到帳
    （SyntaxError 也算呼叫過，所以走 finally 而不是 return 之後）。
    """
    source = Path(target).read_text(encoding="utf-8")
    try:
        return analyzer(source)
    finally:
        scanned.append(target)


def main(analyzer=undefined_module_names):
    assert_supported_python()
    targets = tracked_targets()
    if not targets:
        # 掃 0 個檔跟「全部乾淨」不能給同一種結果。
        print("check_module_names: git 找不到任何 research .py —— 拒絕給綠燈", file=sys.stderr)
        return 1

    assert_not_narrowed(targets)
    scanned = []

    bad = 0
    for target in targets:
        try:
            findings = invoke_analyzer(analyzer, target, scanned)
        except SyntaxError as error:
            print(f"check_module_names: {target} parse fail: {error}", file=sys.stderr)
            bad += 1
            continue
        if not findings:
            continue
        bad += 1
        print(f"check_module_names: {target}", file=sys.stderr)
        for name, lineno in findings:
            print(f"  ✗ :{lineno}  module 層讀到未綁定的名稱 `{name}`", file=sys.stderr)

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
    print(f"check_module_names: {len(targets)} 支 research .py 的 module 層名稱都綁定得到")
    return 0


if __name__ == "__main__":
    sys.exit(main())
