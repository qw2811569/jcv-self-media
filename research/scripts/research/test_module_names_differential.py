#!/usr/bin/env python3
"""check_module_names 的 differential test：拿 Python 自己當 oracle。

跑法：python3 scripts/research/test_module_names_differential.py

## 為什麼加這一支

R15 → R16 → R17 連三輪都是同一個形狀：Codex 點名一個假綠／誤報，我修，
修完自己或下一輪又撞到相鄰的形狀（`lineno + 1` → `a = b; b = 1` →
`(行, 欄)` → `box[x] = (x := 0)`）。逐個補 fixture 收斂不了，因為問題不是
少了哪幾條，是**拿位置當求值順序的 proxy** 這件事本身。

Codex R17 給的方向：受控 grammar 的 property-based differential testing，
只放一個候選名稱，用 `NameError.name` 對帳。這支就是那個。

## oracle

`exec()` 真的跑一遍生成的 module。runtime 對候選名稱 `q` 丟 NameError
⟺ gate 應該回報 `q`。其他例外（TypeError 之類）代表名字已經解析成功，
算 clean。

## 兩種失敗的權重不同

**誤報（gate 報了但 runtime clean）一律 FAIL。** 會叫狼的 gate 下一輪就會
被人加 skip 清單或直接關掉——那是比漏報更糟的失效模式。

**漏報只有列在 `KNOWN_FALSE_NEGATIVES` 的類別可以放行。** 那一類是
「同一句之內的求值順序」，`check_module_names` 的 docstring 明講不做。
出現清單外的新漏報類別 = FAIL，這樣邊界縮小時會被逼著更新文件。
"""

import contextlib
import io
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from check_module_names import undefined_module_names  # noqa: E402

CANDIDATE = "q"

# 讀取候選名稱的幾種形狀。刻意只用**對任何值都不會另外爆炸**的寫法——
# `q + 1` 之類碰到 module 物件會丟 TypeError，那會讓 oracle 變糊。
READS = [
    ("print(q)", "call-arg"),
    ("y = q", "assign-rhs"),
    ("y = [q]", "list-element"),
    ("y = (q,)", "tuple-element"),
    ("assert q is not None", "assert"),
]

# 綁定候選名稱的幾種形狀，附「是不是 compound flow」。
BINDINGS = [
    ("q = 1", "assign"),
    ("q, _unused = (1, 2)", "tuple-unpack"),
    ("q: int = 1", "annassign"),
    ("import os as q", "import"),
    ("from os import sep as q", "from-import"),
    ("def q():\n    return 1", "def"),
    ("class q:\n    pass", "class"),
    ("for q in [1]:\n    pass", "for-target"),
    ("if True:\n    q = 1", "if-body"),
    ("while True:\n    q = 1\n    break", "while-body"),
    ("try:\n    q = 1\nexcept Exception:\n    pass", "try-body"),
    ("with memoryview(b'') as q:\n    pass", "with-as"),
]

# 同一句之內的求值順序——`check_module_names` 明講不做的部分。
# 這裡列出來不是為了放它們過，是為了**釘住邊界**：清單外的新漏報要變紅。
INTRA_STATEMENT = [
    ("q = q + 1\n", "intra:self-reference"),
    ("y = q + (q := 1)\n", "intra:walrus-read-then-bind"),
    ("box = {}\nbox[q] = (q := 0)\n", "intra:walrus-bind-then-subscript-read"),
    # 動態 test 的 IfExp 才保守（靜態常數 test 直接選分支，見 `_static_truth`）。
    ("import os\nresult = q if os.name else (q := 1)\n", "intra:ifexp-dynamic-test"),
    # comprehension 可能一圈都不跑。縮成「只有 iter 算」會讓 items 非空的
    # 常見寫法變誤報，那個交換不划算（Codex review R19 點名的清單外漏報）。
    ("_xs = [(q := 1) for _ in []]\nprint(q)\n", "intra:empty-comprehension-walrus"),
    ("_g = ((q := 1) for _ in [1])\nprint(q)\n", "intra:deferred-genexpr-walrus"),
    ("class C:\n    _a = q + (q := 1)\n", "intra:class-walrus-read-then-bind"),
]

# path-sensitive / deferred binding：語法上出現過 ≠ 執行時一定綁好。
# 這一組是 Codex R18 從 R17 原 40 案裡挑出來的 mismatch 形狀。
PATH_SENSITIVE = [
    ("False and (q := 1)\nprint(q)\n", "path:boolop-short-circuit"),
    ("(q := 1) and True\nprint(q)\n", "path:boolop-first-operand"),
    ("True or (q := 1)\nprint(q)\n", "path:boolop-or-skipped"),
    ("f = lambda: (q := 1)\nprint(q)\n", "path:lambda-body-deferred"),
    ("f = lambda _x=(q := 1): _x\nprint(q)\n", "path:lambda-default-eager"),
    ("(q := 1)\nprint(q)\n", "path:plain-walrus"),
    # 靜態常數 test：知道哪一邊會跑就直接選（Codex review R19）
    ("result = q if True else (q := 1)\n", "path:ifexp-static-true"),
    ("result = q if False else (q := 1)\nprint(result)\n", "path:ifexp-static-false"),
    ("True and (q := 1)\nprint(q)\n", "path:boolop-and-static-true"),
    ("False or (q := 1)\nprint(q)\n", "path:boolop-or-static-false"),
]

# 求值順序在 statement **內部**也有結構的地方。
STRUCTURAL = [
    (
        "from contextlib import nullcontext\nwith nullcontext(1) as q, nullcontext(q) as _r:\n    pass\n",
        "structural:multi-with-chain",
    ),
    ("class C:\n    q, _b = 1, 2\n    _c = q\n", "structural:class-tuple-unpack"),
    ("class C:\n    q, *_rest = [1, 2, 3]\n    _c = q\n", "structural:class-starred-unpack"),
]

# `from __future__ import annotations` 之後 annotation 是字串，不求值。
LAZY_ANNOTATION = [
    ("from __future__ import annotations\n_x: q = None\n\n\nclass q:\n    pass\n", "lazy-annotation:annassign"),
    (
        "from __future__ import annotations\n\n\ndef _f(_a: q) -> q:\n    pass\n\n\nclass q:\n    pass\n",
        "lazy-annotation:def-signature",
    ),
    ("_x: q = None\n\n\nclass q:\n    pass\n", "lazy-annotation:absent-still-eager"),
]

# issue #47 的 bounded 清單：class body 的 walrus、with 的綁定形狀、PEP 695 的 type 敘述。
CLASS_WALRUS = [
    ("class C:\n    _a = (q := 1)\n    _b = q\n", "class-walrus:bind-then-read"),
    ("class C:\n    _a = q\n    _b = (q := 1)\n", "class-walrus:read-before-bind"),
    ("class C:\n    _a = (q := 1)\nprint(q)\n", "class-walrus:not-a-module-name"),
    ("class C:\n    _a = [q := 1, q]\n", "class-walrus:same-statement"),
    ("class C:\n    _a = int(True) and (q := 1) and q\n", "class-walrus:same-statement-dynamic"),
    ("class C:\n    q = 1\n    _a = q + (q := 2)\n", "class-walrus:bound-before"),
    ("class C:\n    q = q + 1\n", "class-walrus:plain-self-reference"),
    ("class C:\n    _a = lambda: (q := 1)\n    _b = q\n", "class-walrus:deferred-lambda"),
    ("class C:\n    _a = False and (q := 1)\n    _b = q\n", "class-walrus:short-circuit"),
    ("class C:\n    _a = (q := 1)\n    _b = [q for _ in [1]]\n", "class-walrus:comprehension-cannot-see-it"),
]
WITH_BINDING = [
    ("from contextlib import nullcontext\nwith nullcontext(1) as q:\n    pass\nprint(q)\n", "with:as-then-read"),
    ("from contextlib import nullcontext\nprint(q)\nwith nullcontext(1) as q:\n    pass\n", "with:read-before-as"),
    ("from contextlib import nullcontext\nwith nullcontext((1, 2)) as (q, _r):\n    pass\nprint(q)\n", "with:tuple-target"),
    ("from contextlib import nullcontext\nwith nullcontext((1, 2)) as (q, *_r):\n    pass\nprint(q)\n", "with:starred-target"),
    ("from contextlib import nullcontext\nbox = {}\nwith nullcontext(1) as box[q]:\n    pass\nq = 1\n", "with:subscript-target-reads"),
    ("from contextlib import nullcontext\nwith nullcontext(q := 1) as _r:\n    pass\nprint(q)\n", "with:context-walrus"),
    ("from contextlib import nullcontext\nwith nullcontext(1) as q:\n    print(q)\n", "with:body-reads-target"),
    ("from contextlib import nullcontext\nwith nullcontext(1):\n    q = 1\nprint(q)\n", "with:body-bind-then-read"),
    ("from contextlib import nullcontext\nbox = {}\nwith nullcontext((1, 2)) as (q, box[q]):\n    pass\n", "with:target-reads-own-name"),
    ("from contextlib import nullcontext\nbox = {}\nwith nullcontext(q := 1) as box[q]:\n    pass\n", "with:target-reads-context-walrus"),
    ("from contextlib import nullcontext\nbox = {}\nq = 1\nwith nullcontext(1) as box[q]:\n    pass\n", "with:subscript-target-bound-before"),
]
# `type X = …` 的右邊延後求值：右邊提到後面才綁的名字不會在 module 層爆。3.12 才有這個語法。
TYPE_ALIAS = [] if sys.version_info < (3, 12) else [
    ("type q = int\nprint(q)\n", "type-alias:bind-then-read"),
    ("print(q)\ntype q = int\n", "type-alias:read-before-bind"),
    ("type _A = q\nq = 1\n", "type-alias:lazy-right-side"),
    ("type _A[q] = list[q]\n", "type-alias:own-type-param"),
    ("def _f[q](_a: q) -> q:\n    return _a\n", "type-param:function"),
    ("class _C[q]:\n    pass\n", "type-param:class"),
    ("class _C[q](list[q]):\n    _x: q\n", "type-param:class-base"),
    ("def _f[q](_a=q):\n    return _a\n", "type-param:default-is-outside"),
    ("def _f[q](_a: q):\n    return _a\nprint(q)\n", "type-param:not-a-module-name"),
]

KNOWN_FALSE_NEGATIVES = {label for _, label in INTRA_STATEMENT}

executed = 0
false_positives = []
unexpected_false_negatives = []
tolerated = []


def runtime_hits_nameerror(source: str) -> bool:
    """真的跑一遍。只有候選名稱的 NameError 算數。"""
    namespace = {"__name__": "generated", "__file__": __file__, "__builtins__": __builtins__}
    try:
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            exec(compile(source, "<generated>", "exec"), namespace)  # noqa: S102
    except NameError as error:
        # 3.10+ 有 `.name`；舊版從訊息裡挖（`name 'q' is not defined`）。
        name = getattr(error, "name", None)
        if name is None:
            name = str(error).split("'")[1] if "'" in str(error) else None
        return name == CANDIDATE
    except Exception:
        # 名字解析成功之後才爆的（TypeError 等）——對這支 gate 而言是 clean。
        return False
    return False


def gate_reports(source: str) -> bool:
    return any(name == CANDIDATE for name, _ in undefined_module_names(source))


def differential(source: str, label: str):
    global executed
    executed += 1
    runtime_bad = runtime_hits_nameerror(source)
    reported = gate_reports(source)
    if reported and not runtime_bad:
        false_positives.append((label, source))
        print(f"FAIL[誤報] {label}\n{source}")
        return
    if runtime_bad and not reported:
        if label in KNOWN_FALSE_NEGATIVES:
            tolerated.append(label)
            print(f"KNOWN-FN {label}")
            return
        unexpected_false_negatives.append((label, source))
        print(f"FAIL[漏報] {label}\n{source}")
        return
    print(f"PASS {label} · runtime={'NameError' if runtime_bad else 'clean'}")


# --- 生成：讀取 × 綁定 × 先後 ------------------------------------------------
for read_source, read_label in READS:
    for bind_source, bind_label in BINDINGS:
        differential(
            f"{read_source}\n{bind_source}\n",
            f"read-before-bind · {read_label} × {bind_label}",
        )
        differential(
            f"{bind_source}\n{read_source}\n",
            f"bind-before-read · {read_label} × {bind_label}",
        )

# --- compound header 讀自己、body 才綁 ----------------------------------------
# header 一定先於 body 求值，所以這些全是真 NameError。
# 少了這一組的話，「`for` 的 iterable 不判順序」這個 mutation 不會變紅
# ——2026-07-31 實測：改成不判，上面那 120 條一條都沒動。
for source, label in [
    ("for q in q:\n    pass\n", "header:for-iterable-self"),
    ("while q:\n    q = 1\n", "header:while-test-self"),
    ("if q:\n    q = 1\n", "header:if-test-self"),
    # body 裡要真的綁 q，否則走的是「從未綁定」那條路，
    # 順序門檻改成 None 也照樣會被抓到——那樣這條就驗不到 header 的順序。
    ("with q as _unused:\n    q = 1\n", "header:with-context-self"),
    ("for _row in [1]:\n    q = 1\nprint(q)\n", "header:for-body-bind-then-read"),
]:
    differential(source, label)

# --- path-sensitive / deferred / 結構性 / lazy annotation ---------------------
for source, label in [*PATH_SENSITIVE, *STRUCTURAL, *LAZY_ANNOTATION, *CLASS_WALRUS, *WITH_BINDING, *TYPE_ALIAS]:
    differential(source, label)

# --- 同一句之內 --------------------------------------------------------------
for source, label in INTRA_STATEMENT:
    differential(source, label)

print()
if false_positives or unexpected_false_negatives:
    print(f"誤報 {len(false_positives)}、清單外漏報 {len(unexpected_false_negatives)}（{executed} executed）")
    sys.exit(1)
print(f"ALL PASS ({executed} executed · 容許的已知漏報 {len(tolerated)} 條，全在 KNOWN_FALSE_NEGATIVES)")
