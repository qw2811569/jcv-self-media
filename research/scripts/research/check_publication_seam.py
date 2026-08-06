#!/usr/bin/env python3
"""產出物必須是**當前這份 producer** 經過 `publish_or_refuse` 寫出來的。

## 演進史（每一版都是被打穿之後改的）

**v1** producer 不得 `OUTPUT.write_text`，且要呼叫 seam。
Codex 第四輪打穿：`if False: publish_or_refuse(...)` ＋ `Path(OUTPUT).write_text(...)`。
receiver 是 `Call` 不是 `Name` 所以看不見，死分支裡的呼叫也被算成「有接線」。

**v2** 產出物蓋 payload self-checksum；寫檔動詞不看 receiver；seam 呼叫要可達。
Codex 第五輪打穿三條，**都不需要重算印記**：

  1. `OUTPUT.open("w")` ＋ `print(..., file=handle)` —— 不在寫檔動詞清單裡，
     而已提交的 artifact 還帶著上一輪的合法印記，**producer 還沒被執行前 gate 全綠**。
     CI 的 research chain 不跑 producer，所以壞掉的 source 可以先合進來。
  2. seam 的 `destination` 參數改成別的路徑 —— 受守的檔案原封不動、印記照樣對。
     「refactor 時路徑寫錯」不需要任何惡意。
  3. duplicate JSON key（`"current_price": 9999.0` 插在真值前面）—— python last-wins
     讀到同一個 dict，印記不變，**raw bytes 已經改了**。這條直接打穿 v2 的
     「蓋印之後檔案又被改過」宣稱。

前兩條的共同結構是「**改了 producer，但沿用舊產出物**」。

**v3（本版）** 收據綁 producer 與 seam 的 source hash。**能靜態解析到的 code
閉包裡任何一支改動，都讓已提交的產出物失效**——不必列舉「還有哪些寫檔寫法」，因為改了 source 就得重生，
而重生只能經過 seam。這是讓「舊產出物」這個資源過期，不是追著 writer 列舉。

## 四層檢查

  L1 收據存在，且 `payload_sha256` 對得上（擋：開收據之後改內容）
  L2 收據的 `sources` 對得上**當前** producer／seam 的 sha256
     （擋：改 producer 沿用舊產出物 —— Codex v2 的 1 與 2）
  L3 raw bytes 不得有 duplicate JSON key（擋：Codex v2 的 3）
  L4 AST：producer 不得自己寫檔（動詞不看 receiver ＋ `open()`）、
     seam 呼叫必須頂層可達且**恰好一次**、`destination` 引數必須是宣告的那個名字

## 誠實的殘留

Codex 說最強形狀是「CI 在隔離 temp destination 真重算 payload，再與 tracked artifact
byte-compare」。**本 PR 沒做，而且我原本給的理由是假的。**

我寫過「做不到：producer 在 module 層 `import openpyxl` / `formulas`，CI 裝不了」。
去量之後：openpyxl **只用在讀 17 個純量**（`build_premium_bridge.py:42-70`），
`:71` 之後全部是純算術。所以把 payload construction 抽成 CI 跑得動的
deterministic core **是做得到的**——擋住我的不是技術限制，是我沒去查那個 blocker
存不存在（Codex R5-R7 指了三輪，我用那個假理由擋了三輪）。

正確的說法只能是：**目前 CI 沒有裝、而且本 PR 沒有抽 core**。那支 PR 疊在本 PR 之後
（DAG 上它只能排在 #920 之後——ase-3711 整個目錄是 #920 帶進來的）。

在那之前，這道 gate 證明的是 provenance，不是 output equivalence。別把它當後者用。

L4 仍擋不住 `subprocess` / `exec()` / 動態 `getattr` 寫檔——但那些改動會動到 producer
的 source，於是被 L2 擋下（收據失效、必須重生）。要同時躲過 L2 就得重跑 seam，
那就等於沒繞過。

### 閉包完整性：只解析單檔 module，其餘一律 REFUSE

`local_import_closure` 解析的是 **level-0 的 bare 單檔 module import**——
`import x` 與 `from x import y` 會去找 `x.py`。解析不了的三種**不是跳過，是拒絕**
（`SystemExit`）：

  - local package：`import pkg` / `from pkg import helper` / `from pkg.helper import X`
    ——走不進 `__init__.py` 與 submodule
  - relative import：`from .sibling import x`（`node.level != 0`）
  - dotted 名稱且 head 解析得到 local module

第三方套件（`openpyxl`、`os.path`、`concurrent.futures`……）不受影響：
head 在 search roots 底下找不到就是外部，放行不綁。

**這一段的歷史值得留著**：v1 對這三種是「靜默跳過」，我卻在 docstring 寫
「整個 local import 閉包」。Qwen R8 grep 出「限制沒寫下來」，Codex R9 把 dotted
做成可執行反例，R10 兩方又獨立同時命中 bare package root——**同一個 semantic class
被打了三次，每次我都只修被點名的那個拼法**。所以現在改成「不支援就拒絕」，
不再逐種列舉修補。

注意這跟「誠實的殘留」講的是**兩條不同的軸**：那邊是「少算 write verb」，
這邊是「少算 dependency」。

跑法：python3 research/scripts/research/check_publication_seam.py
"""

import ast
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(Path(__file__).resolve().parent))

from output_sink import (  # noqa: E402
    RECEIPT_KEY,
    local_import_closure,
    payload_digest,
    source_digests,
)

SEAM_MODULE = Path(__file__).resolve().parent / "output_sink.py"
# `local_import_closure` 解析 import 時的搜尋根目錄。必須跟 producer 傳給
# `publish_or_refuse` 的那組一致——兩邊呼叫同一支函式，差別只在這個參數。
IMPORT_ROOTS = [Path(__file__).resolve().parent]

GUARDED = [
    {
        "producer": "stock-reports/2026-07-20-ase-3711/corpus/pipeline/build_premium_bridge.py",
        "artifact": "stock-reports/2026-07-20-ase-3711/corpus/pipeline/premium_bridge.json",
        "seam": "publish_or_refuse",
        # seam 呼叫的第四個引數必須是這個名字（destination）。
        "destination_name": "OUTPUT",
        # producer 唯一被允許自己寫的東西：deterministic core 的輸入快照。
        # 它不是「對帳過的產出物」（那只能由 seam 寫），是 workbook 讀出來的
        # 17 個純量——CI 沒有 openpyxl，這份快照是它能重算的前提。
        # 例外用**變數名**釘死：只有 `CELLS_PATH.write_text` 放行，
        # 其他任何 receiver 照樣紅。
        # 例外要**同時**釘三件事，缺一就是後門（Codex R10 實播：
        # 只比 receiver 名字的話，把 `CELLS_PATH = OUTPUT` 一改、重生收據，
        # 就能在 guard 之前覆寫正式產出物，而三道 gate 全綠）。
        "allowed_write_target": "CELLS_PATH",
        "allowed_write_verb": "write_text",
        # 寫成 `ast.unparse` 的正規化形式（單引號），不是原始碼的寫法
        # ——否則這條會變成引號風格檢查。
        "allowed_write_assignment": "ROOT / 'cells.json'",
    },
]

# 寫檔動詞。**不看 receiver**——`OUTPUT.write_text` 與 `Path(OUTPUT).write_text`
# 是同一件事。`open` 也算：Codex 用 `OUTPUT.open("w")` ＋ `print(file=...)` 繞過 v2。
WRITE_ATTRS = frozenset(
    {
        "write_text",
        "write_bytes",
        "writelines",
        "write",
        "dump",
        "touch",
        "replace",
        "rename",
        "open",
    }
)
WRITE_CALLS = frozenset({"open"})


def _reject_duplicate_keys(pairs):
    """JSON 物件裡出現重複 key 就炸。

    `json.loads` 預設 last-wins，於是「同一個 dict、不同 raw bytes」可以並存——
    Codex 第五輪就是拿這個讓收據照樣對得上，而檔案裡藏了 9999.0。
    """
    seen = {}
    for key, value in pairs:
        if key in seen:
            raise ValueError(f"重複的 JSON key：{key!r}")
        seen[key] = value
    return seen


def _write_sites(tree):
    sites = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Attribute) and node.attr in WRITE_ATTRS:
            receiver = node.value.id if isinstance(node.value, ast.Name) else None
            sites.append((node.attr, node.lineno, receiver))
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            if node.func.id in WRITE_CALLS:
                sites.append((f"{node.func.id}()", node.lineno, None))
    return sites


def _literal_falsy(test):
    try:
        return not ast.literal_eval(test)
    except (ValueError, TypeError, SyntaxError):
        return False


def _literal_truthy(test):
    try:
        return bool(ast.literal_eval(test))
    except (ValueError, TypeError, SyntaxError):
        return False


def reachable_top_level_calls(tree):
    """module 頂層、**且不在死分支裡**的函式呼叫。

    死分支包含：`if False:` 的 body、`if True:` 的 orelse、`while False:` 的 body。
    v1 只處理第一種（Codex 第四輪打穿），Qwen 第五輪補了第三種，
    Codex 第五輪指出第二種也漏了——`if True: pass / else: seam(...)` 當時算可達。
    """
    calls = []

    def visit_body(body):
        for statement in body:
            if isinstance(statement, (ast.If, ast.While)):
                if _literal_falsy(statement.test):
                    visit_body(statement.orelse)  # `else` 才是會跑的那邊
                    continue
                if _literal_truthy(statement.test):
                    visit_body(statement.body)  # `else` 不可達
                    continue
                visit_body(statement.body)
                visit_body(statement.orelse)
                continue
            if isinstance(statement, (ast.Try, ast.With, ast.For)):
                visit_body(statement.body)
                continue
            if isinstance(statement, ast.Expr) and isinstance(statement.value, ast.Call):
                if isinstance(statement.value.func, ast.Name):
                    calls.append(statement.value)

    visit_body(tree.body)
    return calls


def check_artifact(artifact, producer_path, relative, failures):
    """L1／L2／L3。"""
    if not artifact.exists():
        failures.append(f"{relative}：產出物不存在（不是通過，是沒東西可驗）")
        return

    raw = artifact.read_text(encoding="utf-8")
    try:
        document = json.loads(raw, object_pairs_hook=_reject_duplicate_keys)  # L3
    except ValueError as error:
        failures.append(f"{relative}：{error}")
        return

    receipt = document.get(RECEIPT_KEY)
    if not isinstance(receipt, dict):
        failures.append(
            f"{relative}：沒有 {RECEIPT_KEY} —— 這份產出物不是 publish_or_refuse 寫的，"
            "也就是說它沒有經過發布前對帳"
        )
        return

    expected_payload = payload_digest(document)  # L1
    if receipt.get("payload_sha256") != expected_payload:
        failures.append(
            f"{relative}：payload_sha256 對不上"
            f"（收據 {str(receipt.get('payload_sha256'))[:16]}… / 重算 {expected_payload[:16]}…）"
            " —— 開了收據之後檔案又被改過"
        )

    # L2：綁的是 producer 的**整個 local import 閉包**，不是只有 entrypoint。
    # Codex 第六輪：`build_models.py` 的 `SCENARIOS["Base"]["h2_mult"]` 是
    # revenue 的輸入，改成 9999 沿用舊 artifact，連 verify:local:static 都 rc=0。
    # checker 與 seam 呼叫同一支 `local_import_closure`，所以「相依有哪些」
    # 由建構保證一致；新增 import 而沒重生，會在 key 集合上就對不上。
    closure = local_import_closure(producer_path, IMPORT_ROOTS)
    expected_sources = source_digests(closure, REPO)
    actual_sources = receipt.get("sources")
    if actual_sources != expected_sources:
        changed = sorted(
            name
            for name in set(expected_sources) | set(actual_sources or {})
            if (actual_sources or {}).get(name) != expected_sources.get(name)
        )
        failures.append(
            f"{relative}：收據綁的原始碼跟現在的對不上（{', '.join(changed) or '結構不同'}）"
            " —— producer 的相依改過了，這份產出物必須重生"
        )


def check_producer(producer_path, relative, spec, failures):
    """L4。"""
    tree = ast.parse(producer_path.read_text(encoding="utf-8"), filename=str(producer_path))
    seam = spec["seam"]

    allowed = spec.get("allowed_write_target")
    allowed_verb = spec.get("allowed_write_verb")
    if allowed:
        # 那個名字**必須恰好被賦值一次，且值就是宣告的那個運算式**。
        # 只比名字 = 誰都能把它指向別的檔案。
        bindings = [
            node
            for node in ast.walk(tree)
            if isinstance(node, ast.Assign)
            and any(isinstance(t, ast.Name) and t.id == allowed for t in node.targets)
        ]
        if len(bindings) != 1:
            failures.append(
                f"{relative}：`{allowed}` 被賦值 {len(bindings)} 次（要求恰好 1 次）"
                " —— rebind 之後那個寫檔例外就指向別的檔案了"
            )
        else:
            rendered = ast.unparse(bindings[0].value) if hasattr(ast, "unparse") else None
            expected = spec.get("allowed_write_assignment")
            if expected and rendered != expected:
                failures.append(
                    f"{relative}:{bindings[0].lineno} `{allowed}` 指向 `{rendered}`，"
                    f"宣告的是 `{expected}` —— 寫檔例外只對宣告的那個路徑成立"
                )

    for verb, lineno, receiver in _write_sites(tree):
        if allowed and receiver == allowed and verb == allowed_verb:
            continue
        failures.append(
            f"{relative}:{lineno} 出現寫檔動作 `{verb}` —— producer 不該自己寫任何東西，"
            f"產出物只能由 {seam}() 寫出去"
        )

    seam_calls = [call for call in reachable_top_level_calls(tree) if call.func.id == seam]
    if len(seam_calls) != 1:
        failures.append(
            f"{relative}：可達的頂層 {seam}() 呼叫有 {len(seam_calls)} 個（要求恰好 1 個）"
            " —— 0 個代表沒接線（藏在死分支不算），多個代表寫了不只一次"
        )
        return

    call = seam_calls[0]
    destination = call.args[3] if len(call.args) > 3 else None
    if not (isinstance(destination, ast.Name) and destination.id == spec["destination_name"]):
        rendered = ast.dump(destination) if destination is not None else "(沒有第四個引數)"
        failures.append(
            f"{relative}:{call.lineno} {seam}() 的 destination 不是 "
            f"`{spec['destination_name']}`（{rendered}）—— 寫去別的地方，"
            "受守的產出物就會沿用舊收據"
        )


def main():
    failures = []
    checked = 0

    for spec in GUARDED:
        producer = REPO / spec["producer"]
        artifact = REPO / spec["artifact"]
        if not producer.exists():
            failures.append(f"{spec['producer']}：producer 不存在（清單過期了，不是通過）")
            continue
        checked += 1
        check_artifact(artifact, producer, spec["artifact"], failures)
        check_producer(producer, spec["producer"], spec, failures)

    if not checked:
        print("FAIL 一個 producer 都沒檢查到（fail-closed）")
        return 1

    for line in failures:
        print(f"FAIL {line}")
    if failures:
        return 1

    print(f"ALL PASS ({checked} 組：收據對得上當前 producer，producer 自己不寫檔)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
