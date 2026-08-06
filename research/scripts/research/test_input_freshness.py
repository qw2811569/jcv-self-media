#!/usr/bin/env python3
"""`check_input_freshness` 這道 gate 自己的 fixtures。純 python，零第三方相依。

跑法：python3 research/scripts/research/test_input_freshness.py

## 這支存在的理由

前一道 gate（`check_publication_seam`）改了五版，每版都是被 reviewer 手動重播打穿
之後才改的——而手動重播不會留在 repo 裡。這道新 gate 從第一版就把 vector 寫成 fixture。

而且這裡刻意**跑真的 CLI**（`main()`），不是只呼叫內部函式：Codex 第六輪證明過，
只測函式的 fixtures 攔不住「一行 wiring regression 把檢查整個拔掉」。
"""

import hashlib
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import check_input_freshness as gate  # noqa: E402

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


SCRIPT = Path(__file__).resolve().parent / "check_input_freshness.py"
SPEC = gate.GUARDED[0]
REPORT = gate.REPO / SPEC["report"]
DATA_LOCK = REPORT.parent / SPEC["inputs"]["data_lock_sha256"]
ARTIFACT = gate.REPO / SPEC["artifact"]


def run_cli():
    result = subprocess.run([sys.executable, str(SCRIPT)], capture_output=True, text=True)
    return result.returncode, result.stdout + result.stderr


def with_temporarily_changed(path, mutate):
    """改檔 → 跑 CLI → 一定還原（用 bytes，不經 git）。"""
    backup = path.read_bytes()
    try:
        path.write_bytes(mutate(backup))
        return run_cli()
    finally:
        path.write_bytes(backup)


# --- 基準 -------------------------------------------------------------------
rc, out = run_cli()
check("現況 rc=0", rc, 0)
check("有印出通過訊息（不是靜靜結束）", "ALL PASS" in out, True)

# --- 資料輸入改了、產出物沒重生 -------------------------------------------
# Qwen 第七輪的實播：`data-lock.json` 的 597 改成 9999，provenance gate 與整條
# `test:research-python` 全綠，而 artifact 還印著 597.0。那是這道 gate 的存在理由。
rc, out = with_temporarily_changed(
    DATA_LOCK, lambda raw: raw.replace(b"597", b"9999", 1)
)
check("data-lock 改了 → rc=1", rc, 1)
check("要點名是哪一份輸入", "data-lock.json 改過了" in out, True)
check("要講出「產出物沒重生」而不是只說 hash 不同", "沒重生" in out, True)

# --- workbook 改了 ----------------------------------------------------------
BOOKS = sorted(gate.REPO.glob(SPEC["workbook_glob"]))
check("workbook 剛好找到 1 份", len(BOOKS), 1)
if BOOKS:
    rc, out = with_temporarily_changed(BOOKS[0], lambda raw: raw + b"\x00")
    check("workbook 改了 → rc=1", rc, 1)
    check("要點名 workbook", "模型換了" in out, True)

# --- 鏈的中間節：report 改了，artifact 記的 hash 就對不上 -------------------
rc, out = with_temporarily_changed(
    REPORT, lambda raw: raw.replace(b'"provenance"', b'"provenance"  ', 1)
)
check("report 改了 → rc=1（鏈斷在中間）", rc, 1)
check("要講出是哪一條鏈斷了", "這條鏈在中間斷了" in out, True)

# --- fail-closed：provenance 整個不見 ---------------------------------------
def strip_provenance(raw):
    document = json.loads(raw.decode("utf-8"))
    document.pop("provenance", None)
    return json.dumps(document, ensure_ascii=False).encode("utf-8")


rc, out = with_temporarily_changed(REPORT, strip_provenance)
check("provenance 整個不見 → rc=1（不是「沒東西可比所以過」）", rc, 1)

# --- duplicate JSON key（跟另一道 gate 同型，這裡也要擋）--------------------
def inject_duplicate_key(raw):
    """在第一個 key 前面插一份同名的。

    ⚠️ 別用 `raw.replace(b'{"', ...)` —— report 是 pretty-print 的，開頭是
    `{\\n  "`，那個 pattern 根本不匹配，replace 變成 no-op，然後測試會「紅在
    gate 沒抓到」而其實是 mutation 沒生效。這輪已經踩過一次。
    """
    text = raw.decode("utf-8")
    document = json.loads(text)
    first = next(iter(document))
    marker = f'"{first}"'
    index = text.index(marker)
    return (text[:index] + f'"{first}": "duplicate-probe", ' + text[index:]).encode("utf-8")


rc, out = with_temporarily_changed(REPORT, inject_duplicate_key)
check("report 有 duplicate key → rc=1", rc, 1)
check("要點名重複的 key", "重複的 JSON key" in out, True)

# --- 還原後復綠（上面每一條都不是恆紅）-------------------------------------
rc, _ = run_cli()
check("全部還原後 rc=0", rc, 0)

# --- 純函式面 ---------------------------------------------------------------
check(
    "_sha256_of 就是檔案 bytes 的 sha256（不是路徑或 mtime）",
    gate._sha256_of(DATA_LOCK),
    hashlib.sha256(DATA_LOCK.read_bytes()).hexdigest(),
)

# --- watch list 本身的完整性 ------------------------------------------------
# Qwen 第八輪 P2：gate 的邏輯對所有輸入通用（data-lock 那條證過），但**清單被縮減**
# 這個 regression 沒有牙。他實播：從 `GUARDED.inputs` 刪掉 `analysis_sha256` →
# gate 印「ALL PASS (5 份輸入…)」（連訊息都誠實地寫 5），15 條 fixture 全綠。
#
# `if checked == 0` 的 fail-closed 只擋「全空」，擋不住「少一支」。
# 所以把清單本身釘住——少守一支，這裡就紅。
check(
    "GUARDED 盯的欄位就是這四個（少一個要紅，不是靜默少守）",
    sorted(SPEC["inputs"]),
    ["analysis_sha256", "build_models_sha256", "data_lock_sha256", "generator_sha256"],
)

# --- validator_inputs（Codex 第八輪的 active hole）--------------------------
# 第一版只守四個 scalar ＋ workbook。但 `verify_report.json` 的
# `provenance.validator_inputs` 還記了 dates／ledger validator 真正讀的那批
# topic `.md` 與 sources.jsonl——當前 10 份。Codex 改 `company-deep-dive.md`
# 一個 byte，gate 照樣 rc=0 印「ALL PASS (6)」，而 docstring 還寫著
# 「每一份輸入／同一份核對搬到 CI」。那句當時是假的。
VALIDATOR_INPUT = REPORT.parent.parent / "company-deep-dive.md"

rc, out = with_temporarily_changed(VALIDATOR_INPUT, lambda raw: raw + b"\n")
check("validator 讀的 .md 改了 → rc=1", rc, 1)
check("要點名是哪一份", "company-deep-dive.md 改過了" in out, True)
check("要講出「report 沒重跑」", "report 沒重跑" in out, True)


def drop_one_validator_input(raw):
    """從 report 宣告的 manifest 拔掉一項（清單縮減，檔案本身沒動）。"""
    document = json.loads(raw.decode("utf-8"))
    manifest = document["provenance"]["validator_inputs"]
    del manifest[sorted(manifest)[2]]
    return (json.dumps(document, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


rc, out = with_temporarily_changed(REPORT, drop_one_validator_input)
check("manifest 被縮減 → rc=1（不能靠清單自己發現）", rc, 1)
check("要點名少了哪一份", "集合對不上獨立掃出來的" in out, True)


def strip_validator_inputs(raw):
    document = json.loads(raw.decode("utf-8"))
    document["provenance"].pop("validator_inputs", None)
    return (json.dumps(document, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


rc, out = with_temporarily_changed(REPORT, strip_validator_inputs)
check("validator_inputs 整個不見 → rc=1（fail-closed）", rc, 1)

check(
    "獨立 re-glob 掃出來的份數 ≥ 10（不是空集合當通過）",
    len(gate._expected_validator_inputs(SPEC)) >= 10,
    True,
)
check(
    "reviews.md 不算 validator 輸入（那是 review 過程記錄）",
    any(p.endswith("reviews.md") for p in gate._expected_validator_inputs(SPEC)),
    False,
)
check("workbook 那一欄有被盯", SPEC.get("workbook_field"), "workbook_sha256")
check("鏈的另一節有被盯", SPEC.get("artifact_report_field"), "verify_report_sha256")

# 真檔上實際檢查的份數：4 scalar ＋ workbook ＋ chain link ＋ 10 個 validator inputs。
# 這條跟上面互補——上面釘「宣告了什麼」，這條釘「真的跑了幾份」。
_failures = []
check("真檔上實際檢查 16 份（4 scalar ＋ workbook ＋ chain ＋ 10 validator inputs）", gate.check_one(SPEC, _failures), 16)
check("而且現況沒有 failure", _failures, [])

print()
if failed:
    print(f"FAILURES: {failed} ({executed} executed)")
    sys.exit(1)
print(f"ALL PASS ({executed} executed)")
