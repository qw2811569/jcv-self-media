#!/usr/bin/env python3
"""Fail-closed fixtures for build_premium_bridge_3481.py（Codex R6 最小收斂 #1）.

跑法：python3 \
#   （需依 research/requirements.lock.txt 建出的 Python 3.9.6 venv。
#    舊版寫死 .tmp/model-builder-wafer/venv 的 python，那是 gitignored 暫存區且屬別的 topic）
      stock-reports/2026-07-22-innolux-3481/corpus/pipeline/test_bridge_fail_closed.py

Fixture 1（clean）：未動任何輸入 → builder 必須 exit 0。
Fixture 2（stale-report mutation）：把 data-lock 的 carux_ownership 90.67→90.68
    存到 temp 檔、verify_report 保持舊份 → builder 必須 exit 1（hash binding 擋下）。
"""

import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PY = sys.executable
BUILDER = ROOT / "build_premium_bridge_3481.py"

executed = 0
failed = 0


def run(env_extra, label, expect_code, expect_text=None):
    """跑一次 bridge，驗 exit code；`expect_text` 給了就一併驗訊息內容。

    只驗 exit code 的話，任何一種 rc=1 的失敗（import 錯、路徑打錯、
    根本沒跑到那道檢查）都會被當成「gate 生效」——那是假綠的一種
    （Codex 第六份輸入複驗）。
    """
    global executed, failed
    import os
    env = dict(os.environ)
    env.update(env_extra)
    proc = subprocess.run([PY, str(BUILDER)], capture_output=True, text=True, env=env)
    output = (proc.stderr or "") + (proc.stdout or "")
    ok = proc.returncode == expect_code
    reason = ""
    if ok and expect_text is not None and expect_text not in output:
        ok = False
        reason = f" · 訊息沒有點名 {expect_text!r}"
    executed += 1
    if not ok:
        failed += 1
    tail = output.strip().splitlines()
    print(f"{'PASS' if ok else 'FAIL'} · {label} · exit={proc.returncode} (expect {expect_code})"
          + reason
          + (f" · {tail[-1][:120]}" if tail and not ok else ""))
    return ok


# Fixture 1：clean run → exit 0
run({}, "clean inputs", 0)

# Fixture 2：mutate non-model data-lock value, keep stale verify_report → exit 1
lock = json.loads((ROOT / "data-lock.json").read_text())
for entry in lock["entries"]:
    if entry["key"] == "carux_ownership":
        entry["value"] = 90.68
with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as handle:
    json.dump(lock, handle, ensure_ascii=False)
    mutated = handle.name
run({"INNOLUX_BRIDGE_DATALOCK": mutated}, "mutated data-lock + stale report", 1)
Path(mutated).unlink()

# Fixture 3+：freshness contract 的**每一份**輸入各驗一次。
#
# 為什麼逐份而不是驗一份代表全部（Codex PR-B 複驗）：清單本來是兩處手寫，
# 而 `analysis.json` **兩邊同時漏掉**——改它會讓 verifier rc=1／
# `input_freshness=FAIL`，bridge 卻 rc=0 收下舊的 PASS report。
# 只驗一份的話，下次再漏一份仍然沒有東西會紅。
#
# 清單直接從 verifier 的 `FRESHNESS_INPUTS` 讀，不在這裡再抄第三份。
sys.path.insert(0, str(ROOT))
import verify_models_3481 as _vm  # noqa: E402

# 先釘住清單本身。沒有這條，從 `FRESHNESS_INPUTS` 拿掉一份輸入，
# 下面的迴圈就少跑一輪而**仍然全過**——測試自己讀那份清單，
# 清單縮小＝測試縮小（2026-07-31 實測：拿掉 analysis.json → 8 條變 7 條、rc=0）。
# 所以這裡寫死預期的六個 key；改契約時要連這行一起改，那在 diff 上藏不住。
# 只固定 key 集合不夠（Codex 第六份輸入複驗）：把
# `analysis_json_sha256` 的 path 改綁到 `sources.md`，key 集合完全不變、
# 9/9 仍全綠，而 verifier rc=1／bridge rc=0 可重現——測試與 production
# 共用同一份錯誤 mapping，沒有獨立 oracle。所以這裡寫死**完整 mapping**。
_TOPIC_DIR = ROOT.parent
_EXPECTED_FRESHNESS_INPUTS = {
    "workbook_sha256": _TOPIC_DIR / "dcf" / "3481-群創-DCF.xlsx",
    "data_lock_sha256": ROOT / "data-lock.json",
    "index_md_sha256": _TOPIC_DIR / "INDEX.md",
    "sources_md_sha256": ROOT / "sources.md",
    "sources_jsonl_sha256": ROOT / "sources.jsonl",
    "analysis_json_sha256": ROOT / "analysis.json",
}

executed += 1
_actual = {k: Path(v).resolve() for k, v in _vm.FRESHNESS_INPUTS.items()}
_expected = {k: v.resolve() for k, v in _EXPECTED_FRESHNESS_INPUTS.items()}
if _actual != _expected:
    failed += 1
    _bad = sorted(
        f"{k}: {_actual.get(k)} != {_expected.get(k)}"
        for k in set(_actual) | set(_expected)
        if _actual.get(k) != _expected.get(k)
    )
    print(f"FAIL · freshness mapping 與宣告不符 · {_bad}")
else:
    print(f"PASS · freshness mapping 恰為宣告的 {len(_expected)} 組 key→path")

# 六份必須指向**互異**的檔案。少了這條，把兩個 key 綁到同一個檔仍會通過上面
# 的 mapping 比對（只要宣告也一起改），但實際上有一份輸入不再被守。
executed += 1
_resolved = list(_actual.values())
if len(set(_resolved)) != len(_resolved):
    failed += 1
    print(f"FAIL · freshness 有兩個 key 指向同一個檔案 · {_resolved}")
else:
    print(f"PASS · {len(_resolved)} 份 freshness 輸入互異")

for _key, _path in _EXPECTED_FRESHNESS_INPUTS.items():
    _target = Path(_path)
    _backup = _target.read_bytes()
    try:
        # 附加一個 byte 就足以改 sha256；內容語意不重要，這裡驗的是
        # 「report 綁不綁得住這份輸入」，不是這份輸入的內容對不對。
        _target.write_bytes(_backup + b"\n")
        # 不只驗 rc=1——要驗**訊息點名的就是這一把 key**。
        run({}, f"freshness: {_key} 改動後必須拒絕 stale report", 1, expect_text=f"{_key} mismatch")
    finally:
        _target.write_bytes(_backup)

print(f"executed={executed} failed={failed}")
sys.exit(1 if failed else 0)
