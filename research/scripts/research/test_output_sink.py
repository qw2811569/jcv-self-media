#!/usr/bin/env python3
"""`output_sink` 的 fixtures。純 python，零第三方相依。

跑法：python3 research/scripts/research/test_output_sink.py

## 這支存在的理由

`build_premium_bridge.py` 的發布前對帳是這批研究產出物唯一擋得住
「只改 output 一個 literal」的東西。但那支 producer 在 module 層
`import openpyxl` / `formulas`，CI 沒有那些套件——於是那段邏輯
**在 CI 上零執行**（Qwen 第二輪 B3）。

把純函式抽進 `output_sink.py` 之後，這裡就驗得動，而且不需要那個 venv。
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from output_sink import (  # noqa: E402
    RECEIPT_KEY,
    build_receipt,
    numeric_leaves,
    payload_digest,
    publication_drift,
    publish_or_refuse,
    source_digests,
    uncovered_numbers,
)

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


# --- numeric_leaves ------------------------------------------------------
check(
    "巢狀 dict／list 的每個數字都列得到",
    sorted(".".join(str(p) for p in leaf) for leaf in numeric_leaves(
        {"a": 1, "b": {"c": 2.5, "d": [3, 4]}, "e": "字串不算"}
    )),
    ["a", "b.c", "b.d.0", "b.d.1"],
)

check(
    "bool 不算數字（否則每個 flag 都要進 _SINK，清單被雜訊淹沒）",
    list(numeric_leaves({"ok": True, "bad": False})),
    [],
)

check("空 output 沒有葉子", list(numeric_leaves({})), [])

# --- uncovered_numbers ---------------------------------------------------
OUTPUT = {
    "current_price": 100,
    "base": {"per_share": 1.5, "fcf_mm": [10, 20]},
    "extra": {"nested": {"deep": 7}},
}

check(
    "前綴覆蓋整棵子樹",
    uncovered_numbers(OUTPUT, [("current_price",), ("base",), ("extra",)]),
    [],
)

check(
    "少一條規則就點名漏掉的那些",
    uncovered_numbers(OUTPUT, [("current_price",), ("base",)]),
    ["extra.nested.deep"],
)

check(
    "**一條規則都沒有時每個數字都算沒覆蓋**（fail-closed，不是「沒規則所以都過」）",
    uncovered_numbers(OUTPUT, []),
    ["base.fcf_mm.0", "base.fcf_mm.1", "base.per_share", "current_price", "extra.nested.deep"],
)

check(
    "前綴只到中途也算覆蓋（_SINK_DERIVED 就是整份 scenario 比對）",
    uncovered_numbers({"a": {"b": {"c": 1}}}, [("a", "b")]),
    [],
)

check(
    "不相關的前綴不會誤蓋",
    uncovered_numbers({"a": 1, "ab": 2}, [("a",)]),
    ["ab"],
)

# --- 真的產出物 -----------------------------------------------------------
# 拿版控裡的 premium_bridge.json 當 fixture：producer 跑不動（缺 openpyxl），
# 但它的**產物**在版控裡，而「每個數字都被對帳」是對那份產物的宣稱。
BRIDGE = (
    Path(__file__).resolve().parents[3]
    / "stock-reports/2026-07-20-ase-3711/corpus/pipeline/premium_bridge.json"
)
if BRIDGE.exists():
    import json

    doc = json.loads(BRIDGE.read_text(encoding="utf-8"))
    leaves = list(numeric_leaves(doc))
    executed += 1
    if len(leaves) < 20:
        failed.append("真產出物的數字葉子數")
        print(f"FAIL 真產出物的數字葉子數 · 只有 {len(leaves)} 個，看起來沒讀到東西")
    else:
        print(f"PASS 真產出物列得出 {len(leaves)} 個數字葉子")
else:
    print("SKIP 真產出物（premium_bridge.json 不在版控裡）")

# --- 拒絕發布本身 --------------------------------------------------------
# Codex #920 F5：上面那些只證明「列舉」載重。真正該守的是**拒絕**——
# 把 producer 的 `if _uncovered` 改成恆假，上面每一條都照樣綠，發布卻不再被擋。
# 所以拒絕＋寫檔一起搬進 `publish_or_refuse`，這裡驗的是那個動作。
import json  # noqa: E402
import tempfile  # noqa: E402

OUT = {"a": 1, "b": {"c": 2}}
FULL_SINK = [(("a",), 1), (("b", "c"), 2)]


def publish_into(tmp, output, sink, sink_derived):
    """回傳 (raise 了什麼, 檔案存不存在)。"""
    destination = Path(tmp) / "out.json"
    try:
        publish_or_refuse(output, sink, sink_derived, destination)
        return None, destination.exists()
    except SystemExit as exit_error:
        return str(exit_error), destination.exists()


with tempfile.TemporaryDirectory() as tmp:
    error, exists = publish_into(tmp, OUT, FULL_SINK, [])
    check("對得起來就寫檔", (error, exists), (None, True))
    check(
        "寫出去的就是 output 本身（印記之外一個字都沒動）",
        {
            key: value
            for key, value in json.loads(
                (Path(tmp) / "out.json").read_text(encoding="utf-8")
            ).items()
            if key != RECEIPT_KEY
        },
        OUT,
    )

with tempfile.TemporaryDirectory() as tmp:
    # 少一條規則 ＝ 有數字沒被對帳。
    error, exists = publish_into(tmp, OUT, [(("a",), 1)], [])
    check("漏一個數字要拒絕", error is not None, True)
    check("**而且不留下產出物**（拒絕了卻寫檔＝拒絕是裝飾）", exists, False)
    check("拒絕訊息要點名漏掉的那個", "b.c" in (error or ""), True)

with tempfile.TemporaryDirectory() as tmp:
    # 值對不上（最後一哩被改過）。
    error, exists = publish_into(tmp, {"a": 9999, "b": {"c": 2}}, FULL_SINK, [])
    check("值對不上要拒絕", error is not None, True)
    check("值對不上時也不留下產出物", exists, False)
    check("訊息要印出實際值", "9999" in (error or ""), True)

with tempfile.TemporaryDirectory() as tmp:
    # 一條規則都沒有 ＝ 每個數字都沒覆蓋，不是「沒規則所以都過」。
    error, exists = publish_into(tmp, OUT, [], [])
    check("一條規則都沒有時 fail-closed", (error is not None, exists), (True, False))

check(
    "publication_drift 對得起來時回空 list",
    publication_drift(OUT, FULL_SINK, []),
    [],
)

# --- 印記 ------------------------------------------------------------------
# Codex 第四輪打穿了只靠 AST 的第一版：`if False: publish_or_refuse(...)` 加
# `Path(OUTPUT).write_text(...)`，所有 gate 全綠而 refusal 完全沒跑。
# 追著「還有哪些寫檔寫法」擴 allowlist 是輸的遊戲，所以主檢查換成產出物本身：
# 繞過 seam 的檔案**沒有這個欄位**，跟原始碼長什麼樣無關。
with tempfile.TemporaryDirectory() as tmp:
    destination = Path(tmp) / "stamped.json"
    publish_or_refuse(OUT, FULL_SINK, [], destination)
    written = json.loads(destination.read_text(encoding="utf-8"))

    check("寫出去的檔案帶著印記", RECEIPT_KEY in written, True)
    check(
        "收據裡的 payload_sha256 等於重算的值",
        written[RECEIPT_KEY]["payload_sha256"],
        payload_digest(written),
    )
    check(
        "印記以外的內容原樣保留",
        {k: v for k, v in written.items() if k != RECEIPT_KEY},
        OUT,
    )

    # 蓋印之後再改內容 → 印記對不上。這就是 gate 在檔案層抓到的東西。
    tampered = dict(written)
    tampered["a"] = 9999
    check("蓋印之後改內容，印記就對不上", tampered[RECEIPT_KEY]["payload_sha256"] == payload_digest(tampered), False)

check(
    "印記不受 key 順序影響（否則它變成排版檢查）",
    payload_digest({"a": 1, "b": 2}),
    payload_digest({"b": 2, "a": 1}),
)
check(
    "算 payload_sha256 時忽略收據自己（否則永遠算不出固定點）",
    payload_digest({"a": 1, RECEIPT_KEY: "whatever"}),
    payload_digest({"a": 1}),
)

# --- 收據綁 source（v3 的核心）--------------------------------------------
# Codex 第五輪打穿了只有 payload self-checksum 的版本，三條都不必重算印記：
# `OUTPUT.open('w')+print(file=)` 繞過 seam、destination 參數寫錯、duplicate JSON key。
# 前兩條的共同結構是「改了 producer，但沿用舊產出物」——把 producer 自己的
# source hash 綁進收據就一次關掉整個 class，不必列舉「還有哪些寫檔寫法」。
with tempfile.TemporaryDirectory() as tmp:
    fake_source = Path(tmp) / "producer.py"
    fake_source.write_text("# v1\n", encoding="utf-8")

    before = build_receipt(OUT, [fake_source])
    check("收據帶 sources", sorted(before["sources"]), ["producer.py"])

    fake_source.write_text("# v2 —— 改了一個字\n", encoding="utf-8")
    after = build_receipt(OUT, [fake_source])

    check(
        "**source 改了收據就對不上**（舊產出物因此失效，必須重生）",
        before["sources"] == after["sources"],
        False,
    )
    check(
        "payload 沒變時 payload_sha256 不受 source 影響",
        before["payload_sha256"],
        after["payload_sha256"],
    )
    check(
        "source_digests 用檔名當 key，不含絕對路徑（換機器不該讓收據失效）",
        list(source_digests([fake_source])),
        ["producer.py"],
    )

# --- 解析不了的 import 要吵，不能靜默漏（Codex R9）------------------------
# 他把 latent gap 做成可執行反例：`from pkg.helper import VALUE`，改
# `pkg/helper.py` 的值，closure 前後都只回 `producer.py`，收據完全不變。
#
# ⚠️ 我第一版的修法**沒生效**：先找 `<head>.py`，找不到就 `continue`，
# 於是 `pkg/`（目錄）這種情況在 dotted 檢查之前就被跳過了。判斷順序錯，
# 不是規則錯。重播他的反例才發現「修好了」是假的——所以這兩條要留成 fixture，
# 不能只靠當時手跑一次。
from output_sink import local_import_closure  # noqa: E402


def closure_refuses(source_text, layout=()):
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        for relative, body in layout:
            target = root / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(body, encoding="utf-8")
        entry = root / "entry.py"
        entry.write_text(source_text, encoding="utf-8")
        try:
            local_import_closure(entry, [root])
            return None
        except SystemExit as exit_error:
            return str(exit_error)


check(
    "dotted package submodule → REFUSE（走不進去就別假裝綁了）",
    # 訊息是「local package」不是「dotted module」——`pkg/` 存在時走的是
    # package 分支（Codex R10 的修法比 dotted 檢查更早命中）。兩條路都 REFUSE，
    # 這裡只驗「有拒絕」，不綁死是哪一條分支報的。
    closure_refuses("from pkg.helper import VALUE\n", [("pkg/helper.py", "VALUE = 1\n")]) is not None,
    True,
)
check(
    "bare `import pkg`（local package）→ REFUSE",
    "local package" in (closure_refuses("import pkg\n", [("pkg/__init__.py", "X = 1\n")]) or ""),
    True,
)
check(
    "`from pkg import helper`（local package）→ REFUSE",
    "local package"
    in (
        closure_refuses(
            "from pkg import helper\n",
            [("pkg/__init__.py", ""), ("pkg/helper.py", "Y = 1\n")],
        )
        or ""
    ),
    True,
)
check(
    "relative import → REFUSE",
    "relative import" in (closure_refuses("from .sibling import x\n") or ""),
    True,
)
check(
    "第三方 dotted 不誤傷（os.path／concurrent.futures 不是 local）",
    closure_refuses("import os.path\nfrom concurrent.futures import ThreadPoolExecutor\n"),
    None,
)
check(
    "bare absolute local import 照走（這條不是「什麼都 REFUSE」）",
    closure_refuses("import helper\n", [("helper.py", "X = 1\n")]),
    None,
)

with tempfile.TemporaryDirectory() as tmp:
    destination = Path(tmp) / "out.json"
    source = Path(tmp) / "producer.py"
    source.write_text("# whatever\n", encoding="utf-8")
    publish_or_refuse(OUT, FULL_SINK, [], destination, source_files=(source,))
    receipt = json.loads(destination.read_text(encoding="utf-8"))[RECEIPT_KEY]
    check(
        "publish_or_refuse 真的把 source_files 綁進去了",
        receipt["sources"],
        source_digests([source]),
    )

print()
if failed:
    print(f"FAILURES: {failed} ({executed} executed)")
    sys.exit(1)
print(f"ALL PASS ({executed} executed)")
