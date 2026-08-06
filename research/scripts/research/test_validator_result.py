#!/usr/bin/env python3
"""`validator_result` 的 fault fixtures。純 python，零第三方相依。

跑法：python3 research/scripts/research/test_validator_result.py

## 這支存在的理由

Codex #920 F6：`verify_models.py` 的 `official_validation()` 有一條
「stdout 印了 PASS JSON、之後才 non-zero exit」的路徑，而全 repo 沒有任何東西
餵過它——因為那支 producer 在 module 層 `import formulas` / `openpyxl`，
CI 裝不了，整段判斷在 CI 上零執行。

那正是最不能錯的地方：validator 住在 `$HOME` 底下的 plugin cache，
只 parse stdout 的話，report 會宣稱「官方 validator 說 PASS」，
而實際上那次執行是失敗的。
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from validator_result import TAIL, classify_validator_run  # noqa: E402

executed = 0
failed = []

PROV = {"plugin_cache_relative_path": "some/plugin/validate.py", "pinned_sha256": "abc123"}
PASS_JSON = json.dumps({"status": "PASS", "error_count": 0, "warning_count": 2, "errors": []})


def check(label, actual, expected):
    global executed
    executed += 1
    if actual == expected:
        print(f"PASS {label}")
    else:
        failed.append(label)
        print(f"FAIL {label} · expected {expected!r}, got {actual!r}")


# --- F6 本身：returncode 一定要看 ------------------------------------------
# 這一條就是 Codex #920 F6 點名的路徑。stdout 完全合法且說 PASS，
# 但那次執行是失敗的 —— 判成 PASS 就等於 report 替一次失敗的執行背書。
fault = classify_validator_run(1, PASS_JSON, "boom\n", PROV)
check("stdout 印 PASS JSON 但 returncode 非零 → ERROR（不是 PASS）", fault.get("status"), "ERROR")
check("要講出 exit code 幾", fault.get("reason"), "official validator exited 1")
check("ERROR 也要帶 provenance（出錯時更需要知道是誰報的）", fault.get("validator"), PROV)
check("原始 stdout 要留著給人看", fault.get("stdout"), PASS_JSON)
check("stderr 也要留著", fault.get("stderr"), "boom\n")

check(
    "負的 returncode（被訊號砍掉）一樣算失敗",
    classify_validator_run(-9, PASS_JSON, "", PROV)["status"],
    "ERROR",
)

# --- stdout 不是 JSON -------------------------------------------------------
broken = classify_validator_run(0, "Traceback (most recent call last):\n", "", PROV)
check("returncode 0 但 stdout 不是 JSON → ERROR", broken.get("status"), "ERROR")
check("JSON 壞掉時也要帶 provenance", broken.get("validator"), PROV)

# --- 正常路徑 ---------------------------------------------------------------
ok = classify_validator_run(0, PASS_JSON, "", PROV)
check("returncode 0 且 JSON 合法 → 照 validator 自己報的 status", ok.get("status"), "PASS")
check("error_count 帶出來", ok.get("error_count"), 0)
check("warning_count 帶出來", ok.get("warning_count"), 2)
check("errors 缺席時給空 list 不是 None", classify_validator_run(0, "{}", "", PROV)["errors"], [])
check("warnings 缺席時給空 list", classify_validator_run(0, "{}", "", PROV)["warnings"], [])
check("成功路徑一樣要帶 provenance", ok.get("validator"), PROV)

# validator 自己說 FAIL 就是 FAIL，不要被這支覆寫。
check(
    "validator 說 FAIL 就照報",
    classify_validator_run(0, json.dumps({"status": "FAIL", "error_count": 3}), "", PROV)["status"],
    "FAIL",
)

# --- 截尾 -------------------------------------------------------------------
huge = "x" * (TAIL + 500)
check(
    "超長 stdout 截尾到 TAIL（report 不該被灌爆）",
    len(classify_validator_run(1, huge, "", PROV)["stdout"]),
    TAIL,
)
check(
    "截的是尾巴不是開頭（錯誤訊息通常在最後）",
    classify_validator_run(1, "HEAD" + huge, "", PROV)["stdout"],
    ("HEAD" + huge)[-TAIL:],
)

print()
if failed:
    print(f"FAILURES: {failed} ({executed} executed)")
    sys.exit(1)
print(f"ALL PASS ({executed} executed)")
