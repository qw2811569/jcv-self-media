#!/usr/bin/env python3
"""check_module_names 的 fixtures。純 python，零第三方相依。

跑法：python3 scripts/research/test_check_module_names.py

第一條是 2026-07-30（星期四）的真實事故形狀：共用-guard 重構把
`current_price = ANALYSIS["market"]["locked_price"]` 一併刪掉，output 有三處讀它。
`py_compile` 綠、40 條 guard mutation test 綠、整支 bridge NameError 跑不起來。

其餘全是**反向 fixture**——這支 gate 的最大風險不是漏報而是誤報：
一個會對合法 code 叫狼的 gate，下一輪就會被人加 skip 清單或直接關掉。
"""

import contextlib
import io
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from check_module_names import undefined_module_names  # noqa: E402

executed = 0
failed = []


def check(label, source, expected):
    global executed
    executed += 1
    got = [name for name, _ in undefined_module_names(source)]
    if got == expected:
        print(f"PASS {label}")
    else:
        failed.append(f"{label}（expected {expected}, got {got}）")
        print(f"FAIL {label} · expected {expected} got {got}")


# --- 真實事故 -------------------------------------------------------------
check(
    "重構刪掉賦值但三處還在讀（2026-07-30 實際事故）",
    'import json\n'
    'bull = json.loads("{}")\n'
    'output = {\n'
    '    "gap": current_price - 1,\n'
    '    "price": current_price,\n'
    '}\n',
    ["current_price", "current_price"],
)
check(
    "賦值補回來就乾淨",
    'import json\ncurrent_price = 1.0\noutput = {"price": current_price}\n',
    [],
)
check("行號有跟著回報", 'x = undefined_name\n', ["undefined_name"])
assert undefined_module_names("x = undefined_name\n")[0][1] == 1

# --- 反向 fixture：合法寫法一律不得誤報 --------------------------------------
check("function 內引用後面才定義的 global", "def f():\n    return LATER\n\n\nLATER = 1\n", [])
check("lambda 內同上", "f = lambda: LATER\nLATER = 1\n", [])
# Codex review R10 抓到這條原本是**錯的 oracle**：上一版預期 CLEAN，
# 但 class body 在 module 執行到 `class` 那行時就整段跑完，實測 NameError。
# 30/30 綠裡有一條把 false negative 鎖成 expected behavior——正是我自己在罵的假綠。
check("class body 引用後面才定義的名字要報（實測 NameError）", "class C:\n    x = SOMETHING\n\n\nSOMETHING = 1\n", ["SOMETHING"])
check("class body 引用前面定義的名字不報", "SOMETHING = 1\n\n\nclass C:\n    x = SOMETHING\n", [])
check("class body 內自己綁的名字不報", "class C:\n    a = 1\n    b = a + 1\n", [])
check("class body 內的 method body 仍不掃", "class C:\n    def m(self):\n        return LATER\n\n\nLATER = 1\n", [])

# Codex review R12：class body 內部**也是由上往下執行**。
# 上一版先收齊整個 class 的 assignment 再一次 union 進 scope，於是這三發
# 都回 [] 而 Python 實跑是 NameError。
check("class 內先用後綁要報", "class C:\n    before = later\n    later = 1\n", ["later"])
check("class 內先綁後用不報", "class C:\n    later = 1\n    after = later\n", [])
check("method decorator 在後面才賦值要報", "class C:\n    @deco\n    def m(self):\n        pass\n    deco = staticmethod\n", ["deco"])
check("method decorator 在前面賦值不報", "class C:\n    deco = staticmethod\n\n    @deco\n    def m(self):\n        pass\n", [])
check("method default 引用後面的 class attribute 要報", "class C:\n    def m(self, x=LATER):\n        pass\n    LATER = 1\n", ["LATER"])
check("method default 引用前面的不報", "class C:\n    LATER = 1\n\n    def m(self, x=LATER):\n        pass\n", [])
check("class base 未定義要報", "class C(UnknownBase):\n    pass\n", ["UnknownBase"])
check("for target", "for row in [1, 2]:\n    print(row)\n", [])
check("for tuple target", "for a, b in [(1, 2)]:\n    print(a, b)\n", [])
check("with as", 'with open("x") as fh:\n    print(fh)\n', [])
check("except as", "try:\n    pass\nexcept ValueError as error:\n    print(error)\n", [])
check("try/except import fallback", "try:\n    import ujson as J\nexcept ImportError:\n    import json as J\nprint(J)\n", [])
check("from import as", "from pathlib import Path as P\nprint(P)\n", [])
check("import 子模組", "import os.path\nprint(os.path)\n", [])
check("walrus", "if (n := 3) > 1:\n    print(n)\n", [])
check("augmented assign", "total = 0\ntotal += 1\nprint(total)\n", [])
check("annotated assign", "value: int = 3\nprint(value)\n", [])
check("starred unpack", "first, *rest = [1, 2, 3]\nprint(first, rest)\n", [])
check("builtins", "print(len([1]), isinstance(1, int))\n", [])
check("dunder", "print(__file__, __name__)\n", [])
check("class 名可用", "class C:\n    pass\n\n\nx = C()\n", [])
check("def 名可用", "def f():\n    return 1\n\n\nx = f()\n", [])

# --- comprehension scope --------------------------------------------------
check("list comp 變數不外洩也不報", "ys = [y for y in range(3)]\nprint(ys)\n", [])
check("dict comp", "d = {k: v for k, v in [(1, 2)]}\nprint(d)\n", [])
check("set comp", "s = {z for z in range(3)}\nprint(s)\n", [])
check("generator", "g = list((a + b) for a, b in [(1, 2)])\nprint(g)\n", [])
check("巢狀 comp", "zs = [[a for a in r] for r in [[1]]]\nprint(zs)\n", [])
check("comp 內引用未定義仍要報", "ys = [f(y) for y in range(3)]\n", ["f"])
check("comp 的 iterable 未定義仍要報", "ys = [y for y in SOURCE]\n", ["SOURCE"])

# --- decorator（Qwen review R10 · FN-1）--------------------------------------
check("@未綁定的 decorator 要報（def 當下就求值）", "@unbound_decorator\ndef f():\n    pass\n", ["unbound_decorator"])
check("@未綁定的 decorator on class 要報", "@unbound_deco\nclass C:\n    pass\n", ["unbound_deco"])
check("@decorator 帶呼叫也要報", "@unbound_deco(1)\ndef f():\n    pass\n", ["unbound_deco"])
check("@有 import 的 decorator 不報", "import functools\n\n\n@functools.wraps\ndef f():\n    pass\n", [])
check("@本檔定義的 decorator 不報", "def deco(f):\n    return f\n\n\n@deco\ndef g():\n    pass\n", [])
# Codex review R13：這條原本預期 [] ——**第四次有 fixture 把假綠鎖成規格**。
# `@deco` 寫在 `deco = 1` 前面實跑就是 NameError（decorator 在 def 當下求值）。
check("掃 decorator：後綁的 decorator 要報，body 仍不進", "@deco\ndef f():\n    return LATER\n\n\ndeco = 1\nLATER = 2\n", ["deco"])
check("先綁 decorator 再 def：不報，body 仍不進", "deco = 1\n\n\n@deco\ndef f():\n    return LATER\n\n\nLATER = 2\n", [])

# Codex review R13 的六個 class/eager 求值假綠
check("metaclass keyword 未定義要報", "class C(metaclass=MissingMeta):\n    pass\n", ["MissingMeta"])
check("metaclass 已定義不報", "class M(type):\n    pass\n\n\nclass C(metaclass=M):\n    pass\n", [])
check("class body 的 comprehension 看不到 class local", "class C:\n    token = 1\n    values = [token for _ in range(1)]\n", ["token"])
check("comprehension 最外層 iterable 看得到 module 名字", "R = range(1)\nxs = [i for i in R]\nprint(xs)\n", [])
check("nested class 看不到 outer class 的 local", "class Outer:\n    token = 1\n\n    class Inner:\n        value = token\n", ["token"])
check("nested class 自己的 local 可用", "class Outer:\n    class Inner:\n        a = 1\n        b = a\n", [])
check("module 層 def 的 default 後綁要報", "def f(x=LATER):\n    pass\n\n\nLATER = 1\n", ["LATER"])
check("module 層 def 的 default 前綁不報", "LATER = 1\n\n\ndef f(x=LATER):\n    pass\n", [])
check("annotation-only 不算 binding", "class C:\n    x: int\n    y = x\n", ["x"])
check("annotation 帶 value 算 binding", "class C:\n    x: int = 1\n    y = x\n", [])
check("class 內 AugAssign 是 read-before-write", "class C:\n    x += 1\n", ["x"])
check("module 層 AugAssign 先綁不報", "n = 0\nn += 1\nprint(n)\n", [])

# Codex review R14：module 層的 AnnAssign/AugAssign 與 class header 後綁
check("module 層 AnnAssign 無 value 不算 binding", "x: int\ny = x\n", ["x"])
check("module 層 AnnAssign 有 value 算 binding", "x: int = 1\ny = x\n", [])
check("module 層 AugAssign 先用要報", "x += 1\n", ["x"])
check("class base 後綁要報", "class C(Base):\n    pass\n\n\nBase = object\n", ["Base"])
check("class base 先綁不報", "Base = object\n\n\nclass C(Base):\n    pass\n", [])
check("class metaclass 後綁要報", "class C(metaclass=M):\n    pass\n\n\nclass M(type):\n    pass\n", ["M"])
check("class decorator 後綁要報", "@d\nclass C:\n    pass\n\n\nd = 1\n", ["d"])
# R15 起 module body 的簡單 statement 也看順序（原本這裡把 `print(X); X = 1`
# 鎖成 clean——那是第五次有 fixture 把假綠寫成規格）。搬到下面那一節。

# --- 條件式 module 層 --------------------------------------------------------
check("if body 仍是 module 層", "import os\nif os.name:\n    flag = 1\nprint(flag)\n", [])
check("while body 仍是 module 層", "n = 0\nwhile n < 1:\n    n = 1\nprint(n)\n", [])

# --- module body 的簡單 statement 也看順序（Codex review R15）------------------
# 上一版把整類 module 讀取放行，於是這個 runtime NameError 被鎖成 scanner clean：
#     print(X)
#     X = 1
# Codex 的判斷是對的：這不需要 flow-sensitive CFG，只有 compound body 才需要。
check("module 層簡單 statement 後綁要報", "print(X)\nX = 1\n", ["X"])
check("module 層簡單 statement 前綁不報", "X = 1\nprint(X)\n", [])
check("同一行先綁再讀不得誤報", "lock8 = {}; lock8[1] = 2\n", [])
# Codex review R16：R15 拿 `child.lineno + 1` 當門檻，同一行先讀後綁就假綠。
# 門檻改成「這次讀取自己的 (行, 欄)」，綁定位置改記在右側求值完之處。
check("同一行先讀後綁要報（Codex R16 反例）", "a = b; b = 1\n", ["b"])
check("walrus 先綁後讀不得誤報", "a = (b := 1) + b\nprint(a)\n", [])
check("有前置綁定的自我參照不報", "x = 1\nx = x + 1\nprint(x)\n", [])
# 同一句之內的求值順序：R17 起整類劃出範圍（見 check_module_names docstring）。
# R16 版本兩條期望「要報」，那是靠 (行, 欄) 硬猜求值順序——同一個機制也讓
# `box[x] = (x := 0)` 誤報。誤報比漏報更會殺掉 gate，所以換成零誤報的邊界。
# 這兩條的漏報由 test_module_names_differential.py 的 KNOWN_FALSE_NEGATIVES 釘住。
check("walrus 先讀後綁：同句內不判（已知漏報）", "a = b + (b := 1)\n", [])
check("自我參照賦值：同句內不判（已知漏報）", "x = x + 1\n", [])
check("同句內先綁後 subscript 讀不得誤報（Codex R17）", 'box = {}\nbox[x] = (x := 0)\n', [])
check("for 的 iterable 先求值，`for x in x` 要報（Codex R17）", "for x in x:\n    pass\n", ["x"])
check("讀在前、if body 才綁要報", "print(flag)\nif True:\n    flag = 1\n", ["flag"])
check("同一行綁 dict 再寫自己不報", 'cfg = {}\ncfg["a"] = cfg\n', [])
check("後定義的 function 被 module 層呼叫要報", "r = helper()\ndef helper():\n    return 1\n", ["helper"])
check("先定義的 function 被呼叫不報", "def helper():\n    return 1\n\n\nr = helper()\n", [])
check("跨行 statement 的前向引用要報", "value = dict(\n    a=HELPER,\n)\nHELPER = 1\n", ["HELPER"])
check("跨行 statement 的後向引用不報", "HELPER = 1\nvalue = dict(\n    a=HELPER,\n)\n", [])
# 已知限制縮到 compound body：definitely-bound 推論需要 CFG，不在範圍內。
check("for body 綁的名字之後才讀（已知限制·不報）", "for row in [1]:\n    t = row\nprint(t)\n", [])
check("with body 綁的名字之後才讀（已知限制·不報）", 'with open("x") as fh:\n    data = fh\nprint(data)\n', [])

# --- main 層：驗**實際送進 analyzer 的集合**（Codex review R15）-----------------
#
# R14 的 witness 記在迴圈頂端，於是同一行 filter 往下移一行就重開 bypass：
#     for target in targets:
#         scanned.append(target)
#         if not Path(target).name.startswith("check_"): continue
#     → targets=14, scanned=14, analyzer_calls=2, rc=0，還印「14 支乾淨」。
# 所以這裡不看 checker 自己印的數字，直接 monkeypatch analyzer 對 call 集合。
import check_module_names as gate  # noqa: E402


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

    只驗「有沒有送進 analyzer」不夠——2026-07-31 實測，把
    `if not ...: continue` 放在 `findings = invoke_analyzer(...)` 後面，
    14 支都真的跑過 analyzer，但 12 支的結果被丟掉，gate 仍 rc=0 印「乾淨」。

    這條的 oracle 是：analyzer 對每支都回報一個 finding 時，main 必須
    non-zero，而且 stderr 要點名到每一支。丟結果、吞 finding、漏加 bad
    三種改法都會在這裡變紅。
    """
    global executed
    executed += 1
    targets = gate.tracked_targets()

    def always_bad(_source):
        return [("planted_name", 1)]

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


def check_unsupported_python_fails_closed():
    """沒驗過的 Python 版本要拒跑，不能靜默用可能已經改掉的語義判斷。

    Codex review R19 在 3.14.5 打出 rc=1——PEP 649 把 annotation 改成預設延後，
    而我本機是 3.9.6，整輪 review 都不會踩到。語義下次再改時，
    fail closed 至少會講話（Codex review R20）。
    """
    global executed
    executed += 1
    outcomes = []
    for version, should_refuse in [((3, 8), True), ((3, 9), False), ((3, 14), False), ((3, 15), True)]:
        try:
            gate.assert_supported_python(version)
            refused = False
        except SystemExit:
            refused = True
        outcomes.append((version, refused, should_refuse))
    wrong = [(v, got, want) for v, got, want in outcomes if got != want]
    if wrong:
        failed.append(f"Python 版本 gate（{wrong}）")
        print(f"FAIL Python 版本 fail-closed · {wrong}")
    else:
        print("PASS 未驗過的 Python 版本會 fail closed（3.8／3.15 拒跑，3.9-3.14 放行）")


def check_main_calls_the_python_guard():
    """`main()` 真的會叫版本 gate（issue #47）：上面那條只驗函式本身，拿掉呼叫不會變紅。"""
    global executed
    executed += 1
    keep = gate.SUPPORTED_PYTHON
    gate.SUPPORTED_PYTHON = ((9, 0), (9, 0))
    try:
        gate.main(analyzer=lambda _source: [])
        refused = ""
    except SystemExit as error:
        refused = str(error)
    finally:
        gate.SUPPORTED_PYTHON = keep
    if "沒驗過" in refused:
        print("PASS main 會先過 Python 版本 gate")
    else:
        failed.append(f"main 沒有叫版本 gate（{refused!r}）")
        print(f"FAIL main 沒有叫版本 gate · {refused!r}")


check_main_scans_every_target()
check_main_reports_every_finding()
check_unsupported_python_fails_closed()
check_main_calls_the_python_guard()

print()
if failed:
    print(f"FAILURES: {failed} ({executed} executed)")
    sys.exit(1)
print(f"ALL PASS ({executed} executed)")
