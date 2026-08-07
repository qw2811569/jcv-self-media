#!/usr/bin/env python3
"""`check_publication_seam` 這道 gate 自己的 fixtures。純 python，零第三方相依。

跑法：python3 research/scripts/research/test_publication_seam_checker.py

## 這支存在的理由

前四版的 gate 全是被打穿之後才改的，而每一次「打穿」都是 reviewer 手動重播 vector。
手動重播不會留下來——下一個人重構 gate 時，那些 vector 不會自己再跑一次。

所以四層檢查各留一顆 fixture。這支測的是 **checker 的行為**（給它這樣的 producer／
artifact，它該不該紅），不是 checker 的原始碼長什麼樣。
"""

import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import check_publication_seam as gate  # noqa: E402

# 真的 artifact 路徑從 gate 自己的清單拿，不要在測試裡再寫死一次。
GATE_ARTIFACT_RELATIVE = gate.GUARDED[0]["artifact"]
from output_sink import RECEIPT_KEY, build_receipt  # noqa: E402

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


GOOD_PRODUCER = '''
from output_sink import publish_or_refuse
OUTPUT = "x"
publish_or_refuse(output, _SINK, _SINK_DERIVED, OUTPUT, source_files=())
'''

PAYLOAD = {"value": 1}


def run_gate(producer_source, artifact_text=None, receipt_sources=None):
    """把 producer／artifact 寫進 temp，跑 checker 的兩個檢查，回 failures。"""
    with tempfile.TemporaryDirectory() as tmp:
        producer = Path(tmp) / "producer.py"
        producer.write_text(producer_source, encoding="utf-8")
        artifact = Path(tmp) / "out.json"

        if artifact_text is None:
            document = dict(PAYLOAD)
            sources = (
                receipt_sources
                if receipt_sources is not None
                else gate.local_import_closure(producer, gate.IMPORT_ROOTS)
            )
            document[RECEIPT_KEY] = build_receipt(document, sources, gate.REPO)
            artifact_text = json.dumps(document, ensure_ascii=False, indent=2)
        artifact.write_text(artifact_text, encoding="utf-8")

        failures = []
        gate.check_artifact(artifact, producer, "out.json", failures)
        spec = {"seam": "publish_or_refuse", "destination_name": "OUTPUT"}
        gate.check_producer(producer, "producer.py", spec, failures)
        return failures


def only(failures, needle):
    """failures 裡有沒有一條提到 needle。"""
    return any(needle in line for line in failures)


# --- 基準：正確的 producer ＋ 正確的收據 → 不該紅 -------------------------
check("正確的 producer ＋ 收據 → 沒有 failure", run_gate(GOOD_PRODUCER), [])

# --- L1 開收據之後改內容 ---------------------------------------------------
with tempfile.TemporaryDirectory() as _t:
    _p = Path(_t) / "producer.py"
    _p.write_text(GOOD_PRODUCER, encoding="utf-8")
    _doc = dict(PAYLOAD)
    _doc[RECEIPT_KEY] = build_receipt(_doc, gate.local_import_closure(_p, gate.IMPORT_ROOTS), gate.REPO)
    _doc["value"] = 9999  # 開完收據才改
    _tampered = json.dumps(_doc, ensure_ascii=False)
check("L1 開收據後改內容 → payload_sha256 對不上", only(run_gate(GOOD_PRODUCER, _tampered), "payload_sha256 對不上"), True)

# --- L2 producer 改了、產出物沿用舊收據 ------------------------------------
# 這是 Codex 第五輪 vector 1／2 的共同結構，也是 v3 的核心。
with tempfile.TemporaryDirectory() as _t:
    _other = Path(_t) / "producer.py"
    _other.write_text("# 不一樣的 producer\n", encoding="utf-8")
    _stale = dict(PAYLOAD)
    _stale[RECEIPT_KEY] = build_receipt(_stale, gate.local_import_closure(_other, gate.IMPORT_ROOTS), gate.REPO)
    _stale_text = json.dumps(_stale, ensure_ascii=False)
check(
    "L2 producer 改過 → 收據綁的原始碼對不上（舊產出物失效）",
    only(run_gate(GOOD_PRODUCER, _stale_text), "收據綁的原始碼跟現在的對不上"),
    True,
)

# --- L3 duplicate JSON key -------------------------------------------------
# python last-wins：同一個 dict、不同 raw bytes。Codex 第五輪拿這個讓收據照樣對得上。
with tempfile.TemporaryDirectory() as _t:
    _p = Path(_t) / "producer.py"
    _p.write_text(GOOD_PRODUCER, encoding="utf-8")
    _doc = dict(PAYLOAD)
    _doc[RECEIPT_KEY] = build_receipt(_doc, gate.local_import_closure(_p, gate.IMPORT_ROOTS), gate.REPO)
    _dup = json.dumps(_doc, ensure_ascii=False).replace('{"value": 1', '{"value": 9999, "value": 1', 1)
check("L3 duplicate JSON key → 拒絕", only(run_gate(GOOD_PRODUCER, _dup), "重複的 JSON key"), True)

# --- L3 收據不見了 ---------------------------------------------------------
check(
    "收據整個不見 → 紅（不是「沒收據所以沒東西可比」）",
    only(run_gate(GOOD_PRODUCER, json.dumps(PAYLOAD)), f"沒有 {RECEIPT_KEY}"),
    True,
)

# --- L4 寫檔動詞（不看 receiver）-------------------------------------------
for name, snippet in [
    ("write_text", 'Path(OUTPUT).write_text("x")'),
    ("open()", 'with OUTPUT.open("w") as h:\n    print("x", file=h)'),
    ("bare open()", 'h = open(OUTPUT, "w")'),
    ("json.dump", "json.dump(output, handle)"),
]:
    check(
        f"L4 producer 自己 {name} → 紅",
        only(run_gate(GOOD_PRODUCER + "\n" + snippet + "\n"), "出現寫檔動作"),
        True,
    )

# --- L4 可達性（三種死分支）-----------------------------------------------
DEAD = {
    "if False:": "if False:\n    publish_or_refuse(output, _SINK, _SINK_DERIVED, OUTPUT)\n",
    "while False:": "while False:\n    publish_or_refuse(output, _SINK, _SINK_DERIVED, OUTPUT)\n",
    "if True: pass / else:": "if True:\n    pass\nelse:\n    publish_or_refuse(output, _SINK, _SINK_DERIVED, OUTPUT)\n",
}
for name, snippet in DEAD.items():
    source = 'from output_sink import publish_or_refuse\nOUTPUT = "x"\n' + snippet
    check(f"L4 seam 藏在 {name} 死分支 → 算 0 個可達呼叫", only(run_gate(source), "有 0 個"), True)

# `if False: ... else: seam(...)` 的 else 才是會跑的那邊——不該誤報。
check(
    "L4 `if False: pass / else: seam(...)` 是可達的，不該誤報",
    run_gate(
        'from output_sink import publish_or_refuse\nOUTPUT = "x"\n'
        "if False:\n    pass\nelse:\n    publish_or_refuse(output, _SINK, _SINK_DERIVED, OUTPUT)\n"
    ),
    [],
)

# --- L4 恰好一次 -----------------------------------------------------------
check(
    "L4 呼叫兩次 → 紅（寫了不只一次）",
    only(
        run_gate(GOOD_PRODUCER + "publish_or_refuse(output, _SINK, _SINK_DERIVED, OUTPUT)\n"),
        "有 2 個",
    ),
    True,
)

# --- L4 destination 引數 ---------------------------------------------------
check(
    "L4 destination 寫成別的路徑 → 紅",
    only(
        run_gate(
            'from output_sink import publish_or_refuse\nOUTPUT = "x"\nROOT = "y"\n'
            'publish_or_refuse(output, _SINK, _SINK_DERIVED, ROOT / "wrong.json")\n'
        ),
        "destination 不是",
    ),
    True,
)
check(
    "L4 引數不足 → 紅（不是「沒有第四個引數所以跳過」）",
    only(
        run_gate('from output_sink import publish_or_refuse\nOUTPUT = "x"\npublish_or_refuse(output)\n'),
        "destination 不是",
    ),
    True,
)

# --- production wiring：真的跑 CLI ----------------------------------------
# Codex 第六輪 P1：上面每一條都直接呼叫 `check_artifact()`／`check_producer()`，
# 完全不走 `main()`。他實播刪掉檔尾的 `sys.exit(main())`，再插一個 duplicate key
# 進真的 artifact —— **CLI rc=0，而上面 16 條全綠**。一行普通的 wiring regression
# 會同時拔掉 L1／L2／L3，而留下來的 fixtures 不會紅。
#
# 所以這一段用 subprocess 跑真的 script，對**真的 artifact** 驗 rc。
import subprocess  # noqa: E402

SCRIPT = Path(__file__).resolve().parent / "check_publication_seam.py"
REAL_ARTIFACT = Path(__file__).resolve().parents[3] / GATE_ARTIFACT_RELATIVE


def run_cli():
    result = subprocess.run(
        [sys.executable, str(SCRIPT)], capture_output=True, text=True
    )
    return result.returncode, result.stdout + result.stderr


rc, out = run_cli()
check("CLI 對現況 rc=0", rc, 0)
check("CLI 有印出通過訊息（不是靜靜結束）", "ALL PASS" in out, True)

# 動真的 artifact，CLI 必須紅 —— 這條同時證明 main() 有把檢查接上去。
_backup = REAL_ARTIFACT.read_text(encoding="utf-8")
try:
    REAL_ARTIFACT.write_text(
        _backup.replace('"current_price"', '"current_price": 9999.0,\n  "current_price"', 1),
        encoding="utf-8",
    )
    rc, out = run_cli()
    check("CLI 對 duplicate key 的真 artifact rc=1（main() 真的接上 L3）", rc, 1)
    check("CLI 有講出是哪個 key", "重複的 JSON key" in out, True)
finally:
    REAL_ARTIFACT.write_text(_backup, encoding="utf-8")

# 上面那條只走 `check_artifact()` 那半。`main()` 有**兩條** production wiring，
# 拔掉 `check_producer(...)` 那條，L4 就整個消失而 CLI 照樣 rc=0
# （Codex 第六輪、Qwen 第八輪都點名）。所以動真的 producer，CLI 也必須紅。
REAL_PRODUCER = Path(__file__).resolve().parents[3] / gate.GUARDED[0]["producer"]
_producer_backup = REAL_PRODUCER.read_text(encoding="utf-8")
try:
    # 加一行 producer 自己寫檔 —— 只有 L4（check_producer）看得到，
    # L1/L2/L3 完全不受影響（artifact 沒動、收據沒動）。
    REAL_PRODUCER.write_text(
        _producer_backup + '\nOUTPUT.write_text("bypass")\n', encoding="utf-8"
    )
    rc, out = run_cli()
    check("CLI 對「producer 自己寫檔」rc=1（main() 真的接上 L4）", rc, 1)
    check("而且是 L4 的訊息，不是 artifact 那半", "出現寫檔動作" in out, True)
finally:
    REAL_PRODUCER.write_text(_producer_backup, encoding="utf-8")

rc, _ = run_cli()
check("還原後 CLI 復綠（上面兩條都不是恆紅）", rc, 0)

print()
if failed:
    print(f"FAILURES: {failed} ({executed} executed)")
    sys.exit(1)
print(f"ALL PASS ({executed} executed)")
