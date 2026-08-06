#!/usr/bin/env python3
"""`check_recompute_parity` 與 `ase3711_core` 的 fixtures。純 python，零第三方相依。

跑法：python3 research/scripts/research/test_recompute_parity.py

## 這支存在的理由

前兩道 gate（publication seam、input freshness）都是被 reviewer 手動重播打穿之後
才補 fixture 的——而手動重播不會留在 repo 裡。這支從第一版就把 vector 寫成 fixture，
而且**跑真的 CLI**（Codex 第六輪證過只測函式攔不住 wiring regression）。
"""

import hashlib
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import check_recompute_parity as gate  # noqa: E402
from ase3711_core import build_payload, value_case  # noqa: E402
from ase3711_scenarios import SCENARIOS  # noqa: E402

executed = 0
failed = []


def check(label, actual, expected):
    global executed
    executed += 1
    if actual == expected:
        print(f"PASS {label}")
    else:
        failed.append(label)
        print(f"FAIL {label} · expected {expected!r}, got {actual!r}")


SCRIPT = Path(__file__).resolve().parent / "check_recompute_parity.py"
SPEC = gate.GUARDED[0]
CELLS = gate.REPO / SPEC["cells"]
ARTIFACT = gate.REPO / SPEC["artifact"]
REPORT = gate.REPO / SPEC["report"]


def run_cli():
    result = subprocess.run([sys.executable, str(SCRIPT)], capture_output=True, text=True)
    return result.returncode, result.stdout + result.stderr


def with_temporarily_changed(path, mutate):
    backup = path.read_bytes()
    try:
        path.write_bytes(mutate(backup))
        return run_cli()
    finally:
        path.write_bytes(backup)


def edit_json(path, mutate):
    def apply(raw):
        document = json.loads(raw.decode("utf-8"))
        mutate(document)
        return (json.dumps(document, ensure_ascii=False, indent=2) + "\n").encode("utf-8")

    return with_temporarily_changed(path, apply)


# --- 基準 -------------------------------------------------------------------
rc, out = run_cli()
check("現況 rc=0", rc, 0)
check("有印出通過訊息（不是靜靜結束）", "ALL PASS" in out, True)

# --- 這道 gate 的存在理由：中間那段計算 -------------------------------------
# 前兩道守「輸入」與「來源」，都證明不了「這份 output 真的是算出來的」。
rc, out = edit_json(ARTIFACT, lambda d: d.__setitem__("current_price", 9999.0))
check("手改產出物一個數字 → rc=1", rc, 1)
check("要講出「不是算出來的」而不只是「檔案被動過」", "不是拿目前這些輸入" in out, True)
check("要點名差在哪個 key", "差在" in out, True)

rc, out = edit_json(CELLS, lambda d: d.__setitem__("price", 9999.0))
check("改 cells.json 沒重生 → rc=1", rc, 1)

# --- 核心計算式改了沒重生 ---------------------------------------------------
CORE = Path(__file__).resolve().parent / "ase3711_core.py"
rc, out = with_temporarily_changed(
    CORE, lambda raw: raw.replace(b"cost_equity = rf + beta * erp", b"cost_equity = rf + beta * erp * 1.01", 1)
)
check("改核心計算式沒重生 → rc=1", rc, 1)

# --- fail-closed ------------------------------------------------------------
rc, out = with_temporarily_changed(CELLS, lambda raw: b"{}\n")
check("cells.json 空的 → rc=1（不是「沒輸入所以沒東西可比」）", rc, 1)
check("要講明是 fail-closed", "fail-closed" in out, True)

rc, out = edit_json(ARTIFACT, lambda d: d.pop("current_price", None))
check("產出物少了 current_price → rc=1", rc, 1)

rc, out = with_temporarily_changed(
    CELLS, lambda raw: raw.replace(b'"price"', b'"price": 1.0,\n  "price"', 1)
)
check("cells.json 有 duplicate key → rc=1", rc, 1)
check("要點名重複的 key", "重複的 JSON key" in out, True)

# --- Codex 第十輪的三條 CRITICAL，各留一顆 fixture -------------------------
# 這三條的共同結構是**循環 oracle**：拿被驗的東西當驗證基準。

# 1. report 的 Bull 曾被當成重算 oracle。協調修改（report ＋ artifact 同步）
#    在第一版三道 gate 全綠，而真跑 producer 會 REFUSE。
def bull_and_artifact(raw):
    document = json.loads(raw.decode("utf-8"))
    document["formula_parity"]["independent_python_vs_formula_engine"]["Bull"][
        "python_per_share"
    ] = 9999.0
    return (json.dumps(document, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


rc, out = with_temporarily_changed(REPORT, bull_and_artifact)
check("report 的 Bull 被改 → rc=1（Bull 現在由 core 自算，不吃 report）", rc, 1)

# 2. current_price 曾從被驗的 artifact 回餵。現在從 data-lock 獨立取。
rc, out = edit_json(ARTIFACT, lambda d: d.__setitem__("current_price", 8888.0))
check("artifact 的 price 被改 → rc=1（權威來源是 data-lock 不是 artifact）", rc, 1)

# 3. mapping 錯格：`DCF!B24` 與 `DCF!J56` 恰好都是 0.05，改 mapping 而
#    workbook／cells／payload 全部不變——只有位址契約抓得到。
PRODUCER = gate.REPO / SPEC["producer"]
rc, out = with_temporarily_changed(
    PRODUCER, lambda raw: raw.replace(b'"runoff": ("DCF", "B24")', b'"runoff": ("DCF", "J56")', 1)
)
check("producer 改讀哪一格 → rc=1（值碰巧相同也要抓到）", rc, 1)
check("要點名是哪個欄位", "runoff" in out, True)

# --- 還原後復綠（上面每一條都不是恆紅）-------------------------------------
rc, _ = run_cli()
check("全部還原後 rc=0", rc, 0)

# --- core 是純函式（這是它能在 CI 跑的前提）---------------------------------
# ⚠️ 我第一版用 grep 列舉 `output` 的外部依賴，**漏了 `bull`**——重算直接 NameError。
# 列舉會漏，結構化分析不會。所以這條用 AST 驗，不是再列一次清單。
import ast  # noqa: E402

_tree = ast.parse(CORE.read_text(encoding="utf-8"))
_fn = next(n for n in _tree.body if isinstance(n, ast.FunctionDef) and n.name == "build_payload")
_assigned = {t.id for t in ast.walk(_fn) if isinstance(t, ast.Name) and isinstance(t.ctx, ast.Store)}
_params = {a.arg for a in _fn.args.args}
_module = {n.name for n in _tree.body if isinstance(n, ast.FunctionDef)} | {
    "SCENARIOS",
    "deepcopy",
    "round",
    "float",
    "str",
    "dict",
}
_free = sorted(
    {n.id for n in ast.walk(_fn) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load)}
    - _assigned
    - _params
    - _module
)
check("build_payload 沒有自由變數", _free, [])

# ⚠️ 上面那條**不足以**宣稱「純函式」。Codex 第十輪：我把 `SCENARIOS`
# 主動列進 `_module` 白名單，然後把空集合命名為「真純函式」——而它是
# mutable module global，同樣的顯式參數改它就換答案（250.249634 → 252.929553）。
# 所以另外驗**行為**：core 不得持有那個名字。
import ase3711_core as _core  # noqa: E402

check(
    "core module 層不得持有 SCENARIOS（mutable module state 是實際洩漏管道）",
    hasattr(_core, "SCENARIOS"),
    False,
)

check(
    "ase3711_core 不 import 任何第三方（CI 沒有那些套件）",
    [
        node.module or ""
        for node in ast.walk(_tree)
        if isinstance(node, ast.ImportFrom) and (node.module or "").split(".")[0] in {"openpyxl", "formulas"}
    ],
    [],
)

# --- value_case 對同一組輸入必須確定性 --------------------------------------
_cells = json.loads(CELLS.read_text(encoding="utf-8"))
check(
    "同一組 cells 跑兩次結果相同（沒有隱藏狀態）",
    value_case(_cells, SCENARIOS) == value_case(_cells, SCENARIOS),
    True,
)
check(
    "改一個 cell 就會得到不同結果（不是恆等）",
    value_case(_cells, SCENARIOS) == value_case({**_cells, "price": _cells["price"] + 1}, SCENARIOS),
    False,
)

# --- build_payload 跟已提交產出物一致（不經 CLI，直接比）--------------------
_artifact = json.loads(ARTIFACT.read_text(encoding="utf-8"))
_report_sha = hashlib.sha256(REPORT.read_bytes()).hexdigest()
_lock = json.loads((gate.REPO / SPEC["data_lock"]).read_text(encoding="utf-8"))
_entries = _lock.get("entries") or _lock.get("data_lock", {}).get("entries") or []
_price = float(next(e for e in _entries if e["key"] == SPEC["price_key"])["value"])
_recomputed = build_payload(_cells, SCENARIOS, _report_sha, _price)
check(
    "build_payload 的結果 ＝ 已提交產出物（扣掉收據）",
    gate._canonical(_recomputed),
    gate._canonical(_artifact),
)

print()
if failed:
    print(f"FAILURES: {failed} ({executed} executed)")
    sys.exit(1)
print(f"ALL PASS ({executed} executed)")
