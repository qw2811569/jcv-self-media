#!/usr/bin/env python3
"""已提交的產出物，必須等於**現在拿釘住的輸入重算**會得到的東西。純 python，零第三方相依。

## 這是三道 gate 裡唯一直接證明 output equivalence 的一道

    check_publication_seam.py   provenance ：artifact ← 當前 code（經 seam 寫的）
    check_input_freshness.py    freshness  ：artifact ← 當前 data inputs（沒被改過）
    check_recompute_parity.py   equivalence：artifact ＝ 拿這些輸入重算的結果 ← 本檔

前兩道都是**代理量**：它們證明「該有的東西都沒被動過」，但證明不了
「中間那段計算真的產生了這份 output」。Codex 從第五輪起指了三輪，
我用「CI 裝不了 openpyxl」擋了三輪——後來自己查證，那個理由是假的：

    build_premium_bridge.py   openpyxl 只用來讀 17 個儲存格
                              之後全部是純算術

所以把純算術抽進 `ase3711_core.py`（零第三方相依），把 17 個儲存格釘成
`cells.json`，CI 就能真的重算。

## 為什麼這道 gate 咬得住前兩道咬不住的東西

前兩道守的是「輸入」與「來源」。這道守的是**中間那段**：

    有人改了 `ase3711_core.py` 的計算式但沒重生產出物  → 這裡紅（重算結果不同）
    有人手改了 `premium_bridge.json` 的某個數字        → 這裡紅
    有人改了 `cells.json` 但沒重生                     → 這裡紅

第二條前一道 gate 也擋得到（payload_sha256），但**理由不同**：那道說
「檔案被動過」，這道說「這個數字不是算出來的」。後者才是讀報告的人真正在乎的。

## 誠實邊界

- 這道**不**證明 `cells.json` 忠實反映 workbook——那要 openpyxl，只有本機跑得到。
  workbook 沒被換掉由 `check_input_freshness.py` 的 `workbook_sha256` 守。
- producer 裡的 provenance／parity guard 不在重算路徑上（它們是 guard 不餵 payload），
  所以這道 gate 不覆蓋它們；它們的原始碼由 publication receipt 綁住。

跑法：python3 research/scripts/research/check_recompute_parity.py
"""

import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(Path(__file__).resolve().parent))

from ase3711_core import build_payload  # noqa: E402
from ase3711_scenarios import SCENARIOS  # noqa: E402
from output_sink import RECEIPT_KEY  # noqa: E402

GUARDED = [
    {
        "cells": "stock-reports/2026-07-20-ase-3711/corpus/pipeline/cells.json",
        "artifact": "stock-reports/2026-07-20-ase-3711/corpus/pipeline/premium_bridge.json",
        "report": "stock-reports/2026-07-20-ase-3711/corpus/pipeline/verify_report.json",
        # current_price 的權威來源。**不能從被驗的 artifact 回餵**——
        # 那樣這道 gate 只證明「相信 artifact 自己報的價格之後，artifact 自洽」。
        "data_lock": "stock-reports/2026-07-20-ase-3711/corpus/pipeline/data-lock.json",
        "price_key": "price:3711:close",
        # producer 的 name→(sheet,cell) mapping 契約。獨立於 producer 存在。
        "address_contract": "stock-reports/2026-07-20-ase-3711/corpus/pipeline/cell-address-contract.json",
        "producer": "stock-reports/2026-07-20-ase-3711/corpus/pipeline/build_premium_bridge.py",
    },
]


def _reject_duplicate_keys(pairs):
    seen = {}
    for key, value in pairs:
        if key in seen:
            raise ValueError(f"重複的 JSON key：{key!r}")
        seen[key] = value
    return seen


def _load(path):
    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=_reject_duplicate_keys)


def _canonical(payload):
    """跟收據同一套正規化：排序 key、固定 separators。

    比對用正規化形式而不是原始 bytes——否則這道 gate 會變成排版檢查
    （prettier 動過縮排就紅，而那跟數字對不對無關）。
    """
    body = {key: value for key, value in payload.items() if key != RECEIPT_KEY}
    return json.dumps(body, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _producer_cell_mapping(producer_path):
    """從 producer 的 `WORKBOOK_CELLS` 字面值抽出 name → [sheet, cell]。

    用 AST 讀字面值，不 import producer（那需要 openpyxl）。
    """
    import ast

    tree = ast.parse(producer_path.read_text(encoding="utf-8"))
    for node in tree.body:
        if not isinstance(node, ast.Assign):
            continue
        if not any(isinstance(t, ast.Name) and t.id == "WORKBOOK_CELLS" for t in node.targets):
            continue
        mapping = {}
        for key, value in zip(node.value.keys, node.value.values):
            mapping[key.value] = [element.value for element in value.elts]
        return mapping
    return None


def check_one(spec, failures):
    cells_path = REPO / spec["cells"]
    artifact_path = REPO / spec["artifact"]
    report_path = REPO / spec["report"]

    for label, path in (("cells", cells_path), ("artifact", artifact_path), ("report", report_path)):
        if not path.exists():
            failures.append(f"{spec[label]}：不存在（不是通過，是沒東西可重算）")
            return 0

    try:
        cells = _load(cells_path)
        artifact = _load(artifact_path)
    except ValueError as error:
        failures.append(f"{spec['cells']} 或 {spec['artifact']}：{error}")
        return 0

    if not cells:
        failures.append(f"{spec['cells']}：空的——空輸入不能算「重算過了」（fail-closed）")
        return 0

    # 產出物裡記著它用的兩個 provenance 純量；重算要用**同一組**，
    # 否則比的是兩份不同輸入的結果，紅了也不知道紅在哪。
    import hashlib

    report_sha = hashlib.sha256(report_path.read_bytes()).hexdigest()
    # current_price 從 data-lock 獨立取（那份由 #943 的 freshness gate 守著），
    # **不從被驗的 artifact 回餵**。Codex 第十輪實播：把 artifact 的 price 改成
    # 8888、同步兩個 dependent gap 與收據，publication seam、parity、18 條
    # fixtures 全綠——因為 oracle 就是被驗的那份東西。
    lock_path = REPO / spec["data_lock"]
    if not lock_path.exists():
        failures.append(f"{spec['data_lock']}：不存在（沒有權威價格就不能重算）")
        return 0
    try:
        lock = _load(lock_path)
    except ValueError as error:
        failures.append(f"{spec['data_lock']}：{error}")
        return 0

    entries = lock.get("entries") or lock.get("data_lock", {}).get("entries") or []
    matched = [e for e in entries if e.get("key") == spec["price_key"]]
    if len(matched) != 1:
        failures.append(
            f"{spec['data_lock']}：`{spec['price_key']}` 找到 {len(matched)} 筆（要求恰好 1 筆）"
            " —— 有歧義時不能猜用哪一個價格"
        )
        return 0
    current_price = matched[0].get("value")
    if not isinstance(current_price, (int, float)) or isinstance(current_price, bool):
        failures.append(f"{spec['data_lock']}：`{spec['price_key']}` 的 value 不是數字")
        return 0
    current_price = float(current_price)

    # mapping 契約：producer 讀哪個 sheet 的哪一格，必須等於獨立釘住的那份。
    #
    # Codex 第十輪：`DCF!B24`（既有資產 D&A 年衰減）與 `DCF!J56`（傳統營收成長）
    # **恰好都是 0.05**。把 `runoff` 的 mapping 從 B24 改成 J56——workbook 沒變、
    # cells.json 的值沒變、payload 也沒變，但 `runoff` 已經讀錯概念。
    # #943 的 `workbook_sha256` 只守檔案身份，守不到 name→address 的對應關係。
    contract_path = REPO / spec["address_contract"]
    producer_path = REPO / spec["producer"]
    if not contract_path.exists() or not producer_path.exists():
        failures.append(f"{spec['address_contract']} 或 producer 不存在（沒有契約就不能驗 mapping）")
        return 0
    try:
        contract = _load(contract_path)["cells"]
    except (ValueError, KeyError) as error:
        failures.append(f"{spec['address_contract']}：讀不到 cells 區塊（{error}）")
        return 0

    actual_mapping = _producer_cell_mapping(producer_path)
    if actual_mapping is None:
        failures.append(f"{spec['producer']}：找不到 WORKBOOK_CELLS 字面值")
        return 0
    if actual_mapping != contract:
        changed = sorted(
            name
            for name in set(contract) | set(actual_mapping)
            if contract.get(name) != actual_mapping.get(name)
        )
        failures.append(
            f"{spec['producer']}：讀取位址跟契約對不上（{', '.join(changed)}）"
            " —— 改了讀哪一格而 workbook 沒變時，值可能碰巧相同但概念已經讀錯"
        )
        return 0
    if set(contract) != set(cells):
        failures.append(
            f"{spec['cells']}：欄位集合跟位址契約對不上"
            f"（契約 {len(contract)} 個 / 快照 {len(cells)} 個）"
        )
        return 0

    try:
        recomputed = build_payload(cells, SCENARIOS, report_sha, current_price)
    except Exception as error:  # noqa: BLE001 —— 重算炸掉本身就是 gate 該報的事
        failures.append(f"重算炸了：{type(error).__name__}: {error}")
        return 0

    expected = _canonical(recomputed)
    actual = _canonical(artifact)

    if expected != actual:
        # 點名差在哪一個 key，不要只說「不一樣」——讀的人要知道哪個數字是舊的。
        diffs = []
        for key in sorted(set(recomputed) | set(artifact)):
            if key == RECEIPT_KEY:
                continue
            if recomputed.get(key) != artifact.get(key):
                diffs.append(key)
        failures.append(
            f"{spec['artifact']}：重算結果跟已提交的不一樣（差在 {', '.join(diffs) or '結構'}）"
            " —— 這份產出物不是拿目前這些輸入、跑目前這段計算得出來的"
        )
        return 0

    return 1


def main():
    failures = []
    checked = 0
    for spec in GUARDED:
        checked += check_one(spec, failures)

    if checked == 0 and not failures:
        print("FAIL 一組都沒重算到（fail-closed）")
        return 1

    for line in failures:
        print(f"FAIL {line}")
    if failures:
        return 1

    print(f"ALL PASS ({checked} 份產出物 ＝ 拿釘住的輸入重算的結果)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
