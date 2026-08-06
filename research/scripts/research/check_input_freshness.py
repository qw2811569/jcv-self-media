#!/usr/bin/env python3
"""發布出去的產出物，它宣稱用的輸入必須就是現在版控裡的那些。純 python，零第三方相依。

## 為什麼要有第二道 gate

`check_publication_seam.py` 守的是 **provenance**：這份產出物是不是當前這份 code
經過 `publish_or_refuse` 寫出來的。它綁的是 producer 的 **import 閉包**。

但 producer 真正的主要輸入不是 import 進來的：

    stock-reports/2026-07-20-ase-3711/corpus/dcf/*.xlsx    openpyxl 在執行時開的
    data-lock.json / analysis.json       open() 在執行時讀的
    verify_report.json                   同上

**照定義就不在 import 閉包裡。** Qwen 第七輪實播：把 `data-lock.json` 的價格
`597` 改成 `9999`、不重跑 producer——publication seam gate rc=0、整條
`npm run test:research-python` rc=0，而已發布的 artifact 還印著 597.0。

Codex 第七輪的原則講得更一般：「dependency 改了、舊 artifact 仍被接受 ＝ gate 失敗」。
那條原則對**資料** dependency 一樣成立，而 provenance gate 結構上守不到它。

一道 gate 守兩個不變式，是這道檢查改了五版還一直有洞的根因。所以拆成兩道：

    check_publication_seam.py   provenance：artifact ← 當前 code（經 seam）
    check_input_freshness.py    freshness ：artifact ← 當前 data inputs（本檔）

## 這道 gate 怎麼驗

`verify_models.py` 產生 `verify_report.json` 時，會把它讀到的每一份輸入的 sha256
記進 `provenance`；`build_premium_bridge.py` 在**執行時**核對過那些值
（`build_premium_bridge.py` 的 `assert_provenance(...)`）——但那是 producer 跑起來才驗，
而 CI 不跑 producer。

所以這裡把同一份核對搬到 CI：拿 `verify_report.json` 記的 hash，對真檔重算——
**包含 `provenance.validator_inputs` 那批**（dates／ledger validator 讀的 topic `.md`
與 `sources.jsonl`，當前 10 份）。第一版只列了四個 scalar ＋ workbook，Codex 第八輪
實播：改 `company-deep-dive.md` 一個 byte，gate 照樣 rc=0 印「ALL PASS (6)」，
而這段還寫著「每一份輸入」——那句當時是假的。

manifest 本身完不完整，由 `_expected_validator_inputs()` 獨立 re-glob 比對：
**不採信受驗的一方自己宣告的集合**（拔一項兩邊一起少 ＝ common-mode，沒東西會紅）。
不需要 openpyxl——`.xlsx` 只是拿它的 bytes 算 sha256，不解析。

同時驗鏈的另一節：`premium_bridge.json` 記的 `verify_report_sha256` 必須等於
`verify_report.json` 現在的 hash。否則「bridge ← report ← inputs」這條鏈中間會斷。

## 這道 gate **不**能證明什麼（誠實邊界）

它證明「輸入沒被改過」，**不證明「拿這些輸入現在重算會得到同一份 output」**。
中間那段計算是否忠實，要靠真的重算再 byte-compare——那需要把 payload construction
抽成 CI 跑得動的 deterministic core（Codex 第五~七輪一直在指的方向），
是獨立的下一步，不在這道 gate 的射程內。

跑法：python3 research/scripts/research/check_input_freshness.py
"""

import hashlib
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]

# (report 路徑, 產出物路徑, {provenance 欄位: 相對 report 目錄的檔案路徑})
GUARDED = [
    {
        "report": "stock-reports/2026-07-20-ase-3711/corpus/pipeline/verify_report.json",
        "artifact": "stock-reports/2026-07-20-ase-3711/corpus/pipeline/premium_bridge.json",
        "inputs": {
            "generator_sha256": "verify_models.py",
            "data_lock_sha256": "data-lock.json",
            "build_models_sha256": "build_models.py",
            "analysis_sha256": "analysis.json",
        },
        # workbook 的路徑記在 report 自己裡面（欄位名 → provenance 裡的路徑欄位）。
        "workbook_field": "workbook_sha256",
        "workbook_glob": "stock-reports/2026-07-20-ase-3711/corpus/dcf/*.xlsx",
        # 產出物裡記著 report 的 hash，鏈的另一節。
        "artifact_report_field": "verify_report_sha256",
    },
]


def _sha256_of(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _reject_duplicate_keys(pairs):
    seen = {}
    for key, value in pairs:
        if key in seen:
            raise ValueError(f"重複的 JSON key：{key!r}")
        seen[key] = value
    return seen


def _load(path):
    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=_reject_duplicate_keys)


def _expected_validator_inputs(spec):
    """獨立重新推導一次 validator 該讀哪些檔（repo-relative path 的集合）。

    刻意**不**採信 report 宣告的集合——那是受驗的一方。`verify_models.py` 的
    `_validator_input_manifest()` 用同一套 glob 規則自己推導一次；這裡是第三次，
    任何一邊漏掉都會對不上而 fail closed。

    規則要跟 producer 一致：topic 目錄與 `pipeline/` 底下的 `*.md`（排除
    `reviews.md`——那是 review 過程記錄，不是 validator 的輸入），加上
    `pipeline/sources.jsonl`（存在才算）。
    """
    topic = (REPO / spec["report"]).parent.parent
    files = [
        path
        for path in [*topic.glob("*.md"), *(topic / "pipeline").glob("*.md")]
        if path.name != "reviews.md"
    ]
    ledger = topic / "pipeline" / "sources.jsonl"
    if ledger.exists():
        files.append(ledger)
    return {str(path.relative_to(REPO)) for path in files}


def check_one(spec, failures):
    report_path = REPO / spec["report"]
    artifact_path = REPO / spec["artifact"]

    if not report_path.exists():
        failures.append(f"{spec['report']}：不存在（不是通過，是沒東西可驗）")
        return
    if not artifact_path.exists():
        failures.append(f"{spec['artifact']}：不存在（不是通過，是沒東西可驗）")
        return

    try:
        report = _load(report_path)
        artifact = _load(artifact_path)
    except ValueError as error:
        failures.append(f"{spec['report']} 或 {spec['artifact']}：{error}")
        return

    provenance = report.get("provenance")
    if not isinstance(provenance, dict):
        failures.append(
            f"{spec['report']}：沒有 provenance 區塊 —— 沒有它就無從知道這份 report"
            "宣稱用了哪些輸入，不能當成「沒問題」"
        )
        return

    base = report_path.parent
    checked = 0

    for field, relative in spec["inputs"].items():
        recorded = provenance.get(field)
        if recorded is None:
            failures.append(f"{spec['report']}：provenance 少了 {field}")
            continue
        target = base / relative
        if not target.exists():
            failures.append(f"{relative}：provenance 記了它，但檔案不在")
            continue
        actual = _sha256_of(target)
        checked += 1
        if actual != recorded:
            failures.append(
                f"{relative} 改過了（report 記 {recorded[:16]}… / 現在 {actual[:16]}…）"
                " —— 輸入變了而產出物沒重生，發布出去的數字是舊的"
            )

    # validator_inputs：dates／ledger validator 真正讀的 topic `.md` 與 sources.jsonl。
    #
    # 這批**不能 hardcode**——`verify_models.py` 是 re-glob 出來的，數量會變。
    # 第一版只列了四個 scalar，Codex 第八輪實播：當前 manifest 有 10 項，
    # 他改 `company-deep-dive.md` 一個 byte，gate 照樣 rc=0 印「ALL PASS (6)」。
    # 而 docstring 還寫著「每一份輸入／同一份核對搬到 CI」——那句當時是假的。
    #
    # 改成**照 report 自己宣告的 manifest 逐項驗**：宣告了幾份就驗幾份，
    # 少宣告會被下面的 `_expected_validator_inputs` 抓（那條獨立 re-glob）。
    validator_inputs = provenance.get("validator_inputs")
    if not isinstance(validator_inputs, dict):
        failures.append(
            f"{spec['report']}：provenance 沒有 validator_inputs —— "
            "dates／ledger validator 讀的那批檔案就完全沒人守"
        )
    else:
        for relative, recorded in sorted(validator_inputs.items()):
            target = REPO / relative
            if not target.exists():
                failures.append(f"{relative}：validator_inputs 記了它，但檔案不在")
                continue
            actual = _sha256_of(target)
            checked += 1
            if actual != recorded:
                failures.append(
                    f"{relative} 改過了（report 記 {recorded[:16]}… / 現在 {actual[:16]}…）"
                    " —— validator 讀的檔變了而 report 沒重跑，結論是舊的"
                )

        # manifest 本身完不完整：獨立 re-glob 一次，不採信 report 宣告的集合。
        # （Codex 第八輪新發現二：受驗的清單自己定義 oracle ＝ common-mode，
        #   拔一項兩邊一起少，沒有東西會紅。）
        expected = _expected_validator_inputs(spec)
        if expected is not None and set(validator_inputs) != expected:
            missing = sorted(expected - set(validator_inputs))
            extra = sorted(set(validator_inputs) - expected)
            failures.append(
                f"{spec['report']}：validator_inputs 的集合對不上獨立掃出來的"
                f"（少了 {missing or '無'}；多了 {extra or '無'}）"
                " —— 清單被縮減時不能靠清單自己發現"
            )

    # workbook：路徑用 glob 找，因為檔名含中文且可能換。找到多份就是有歧義，要紅。
    books = sorted(REPO.glob(spec["workbook_glob"]))
    if len(books) != 1:
        failures.append(
            f"{spec['workbook_glob']}：找到 {len(books)} 份 workbook（要求剛好 1 份）"
            " —— 有歧義時不能猜是哪一份簽的"
        )
    else:
        recorded = provenance.get(spec["workbook_field"])
        actual = _sha256_of(books[0])
        checked += 1
        if recorded != actual:
            failures.append(
                f"{books[0].relative_to(REPO)} 改過了"
                f"（report 記 {str(recorded)[:16]}… / 現在 {actual[:16]}…）"
                " —— 模型換了而產出物沒重生"
            )

    # 鏈的另一節：artifact 記的 report hash 必須等於 report 現在的 hash。
    recorded_report = artifact.get(spec["artifact_report_field"])
    actual_report = _sha256_of(report_path)
    checked += 1
    if recorded_report != actual_report:
        failures.append(
            f"{spec['artifact']} 記的 {spec['artifact_report_field']} 對不上"
            f"（記 {str(recorded_report)[:16]}… / 現在 {actual_report[:16]}…）"
            " —— 「產出物 ← report ← 輸入」這條鏈在中間斷了"
        )

    if checked == 0:
        failures.append(f"{spec['report']}：一個輸入都沒檢查到（fail-closed）")

    return checked


def main():
    failures = []
    total = 0

    for spec in GUARDED:
        result = check_one(spec, failures)
        if result:
            total += result

    if total == 0 and not failures:
        print("FAIL 一個輸入都沒檢查到（fail-closed）")
        return 1

    for line in failures:
        print(f"FAIL {line}")
    if failures:
        return 1

    print(f"ALL PASS ({total} 份輸入的 hash 都對得上 report 記的值)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
