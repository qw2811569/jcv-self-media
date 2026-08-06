#!/usr/bin/env python3
"""發布前的 output 對帳：**每一個數字葉子**都必須被某條規則覆蓋。純 python，零第三方相依。

## 為什麼獨立成一個模組

`build_premium_bridge.py` 原本把這段邏輯寫在 module 層的 inline 程式碼裡，
而那支 producer 在 module 層 `import openpyxl` / `formulas`。CI 沒有那些套件，
於是**整段對帳邏輯在 CI 上零執行**——`grep -rn 'build_premium_bridge' tests/`
只命中一個 fixture 字串（Qwen 第二輪 B3）。

一支「目的就是鎖東西」的 PR，它自己最關鍵的 producer 沒有 retained gate。

抽出來之後：producer 照樣 import 它用，而 CI 可以用純 python 直接餵資料驗
——不需要那個 venv。

## 這條不變式在守什麼

`_SINK` 原本是**手列的 8 條路徑**。Codex 把已發布的 Bull TV/EV 改成 9999，
`assert_all_finite`、provenance、參數與 `_SINK` 全過，producer 印 PASS 並寫檔。
「發布前每個 output number 都對帳」這句宣稱在手列清單下不成立，而且新增一個
數字時沒有任何東西會提醒你把它加進來。

覆蓋率檢查上線的當下就抓到 **5 個**沒對帳的數字，其中一個正是那條 mutation
改的那個。
"""


def numeric_leaves(node, prefix=()):
    """遞迴列舉所有數字葉子的路徑（tuple）。

    `bool` 是 `int` 的 subclass，但布林不是「發布出去的數字」，排除掉——
    否則每個 flag 都要進 `_SINK`，清單會被雜訊淹沒而失去意義。
    """
    if isinstance(node, bool):
        return
    if isinstance(node, (int, float)):
        yield prefix
        return
    if isinstance(node, list):
        for index, item in enumerate(node):
            yield from numeric_leaves(item, prefix + (index,))
        return
    if isinstance(node, dict):
        for key, item in node.items():
            yield from numeric_leaves(item, prefix + (key,))


def uncovered_numbers(output, covered_prefixes):
    """回傳 output 裡**沒有被任何一條規則覆蓋**的數字路徑（點分字串，已排序）。

    `covered_prefixes` 是一串 tuple；一個葉子只要以其中任一個為前綴就算被覆蓋
    （`_SINK` 是逐值比對、`_SINK_DERIVED` 是整份 scenario 比對，後者只給前綴）。

    空的 `covered_prefixes` 代表「一條規則都沒有」——那時**每個數字都算沒覆蓋**，
    而不是「沒有規則所以都通過」。fail-closed。
    """
    prefixes = [tuple(prefix) for prefix in covered_prefixes]
    uncovered = []
    for leaf in numeric_leaves(output):
        if not any(leaf[: len(prefix)] == prefix for prefix in prefixes):
            uncovered.append(".".join(str(part) for part in leaf))
    return sorted(uncovered)


# 蓋在產出物上的收據欄位。名字以底線開頭，跟真正的分析欄位分開。
RECEIPT_KEY = "_publication_receipt"


def _sha256_text(text):
    import hashlib

    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def payload_digest(payload):
    """整份文件（不含收據本身）的 sha256。

    用 `sort_keys` + 固定 separators，讓它不受 dict 插入順序與縮排影響——
    否則「同一份內容」會因為排版不同算出不同的值，檢查就變成排版檢查。
    """
    import json

    body = {key: value for key, value in payload.items() if key != RECEIPT_KEY}
    canonical = json.dumps(body, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return _sha256_text(canonical)


def local_import_closure(entry, search_roots):
    """從 `entry` 出發靜態走 local import，回傳整份相依檔清單（已排序、去重）。

    ## 為什麼不能只綁 entrypoint

    Codex 第六輪：`build_premium_bridge.py` 從 `build_models.py` 匯入 `SCENARIOS`，
    而 revenue 是拿 `SCENARIOS["Base"]["h2_mult"]` 算的。把那個參數從 `1.00` 改成
    `9999.00`、沿用舊 artifact —— publication gate、`test:research-python`、
    publication-contract、research-reviews、wiring、fidelity，連完整
    `npm run verify:local:static` 全部 rc=0。

    我上一版寫「任何 producer 改動都讓已提交的產出物失效」，那句只對綁進去的
    那兩支成立。綁的是一個 entrypoint，不是 producer 的 code closure。

    **精確的說法**（R9／R10 兩輪都指出前一版仍然宣稱大於實作）：綁的是**能靜態
    解析到的 bare 單檔 module import 閉包**。解析不了的三種——local package
    （`import pkg`／`from pkg import helper`／`from pkg.helper import X`）、
    relative import、dotted 名稱——都不是「漏掉」，是直接 `SystemExit` 拒絕。
    不支援就吵，不靜默通過。這條**不**涵蓋執行時讀的資料輸入（`.xlsx` / `data-lock.json` /
    `analysis.json`），那條軸由 `check_input_freshness.py` 守。

    靜態走而不是執行時收集（`sys.modules`）的理由：checker 跑不動 producer
    （module 層 `import openpyxl` / `formulas`，CI 沒有），必須有一個**兩邊都算得出來**
    的定義。seam 與 checker 呼叫同一支函式，所以它們對「相依有哪些」的認知
    由建構保證一致；新增一個 import 而沒重生產出物，會在 key 集合上就對不上。
    """
    from pathlib import Path

    roots = [Path(root).resolve() for root in search_roots]
    seen = {}
    pending = [Path(entry).resolve()]

    while pending:
        current = pending.pop()
        if current in seen or not current.is_file():
            continue
        text = current.read_text(encoding="utf-8")
        seen[current] = text

        import ast

        for node in ast.walk(ast.parse(text, filename=str(current))):
            names = []
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                # relative import（`from .sibling import x`）解析不了——不是「跳過」，
                # 是**吵**。第一版直接略過，於是「整個 local import 閉包」這句宣稱
                # 比實作大，而漏掉的相依改了收據不會變（Codex R9 實播）。
                if node.level != 0:
                    raise SystemExit(
                        f"REFUSE: {current} 有 relative import（level={node.level}）——"
                        "local_import_closure 解析不了它，繼續下去收據會靜默漏掉那支相依。"
                        "改成 absolute import，或改用 deterministic core 的 byte-compare。"
                    )
                if node.module:
                    names = [node.module]

            for name in names:
                head = name.split(".")[0]
                resolved = None
                is_local = False
                is_package = False
                for root in [current.parent, *roots]:
                    module = root / f"{head}.py"
                    package = root / head
                    if module.is_file():
                        resolved = module.resolve()
                        is_local = True
                        break
                    # ⚠️ `pkg/` 這種 package 目錄也算 local。只找 `<head>.py` 的話，
                    # `from pkg.helper import X` 會在這裡 `continue` 掉，dotted 的
                    # REFUSE 根本走不到——我第一版就是這樣，重播 Codex 的反例
                    # 才發現「修好了」是假的（判斷順序錯，不是規則錯）。
                    if (package / "__init__.py").is_file() or package.is_dir():
                        is_local = True
                        is_package = True
                        break

                # local package directory：`import pkg` 或 `from pkg import helper`。
                # 兩者都是 **bare absolute local import**，卻走不進 `pkg/__init__.py`
                # 與被匯入的 submodule——Codex／Qwen 第十輪獨立同時命中：
                # 兩條 closure 都只回 `entry.py`，改 `__init__.py` 收據不變。
                #
                # 不半吊子實作 package 語意（那要處理 `__init__` re-export、
                # `from pkg import x` 到底是 submodule 還是屬性、namespace package……
                # 每一種都是新的漏法）。**任何 local package 一律拒絕**，
                # 要用就改成單檔 module，或改用 deterministic core 的 byte-compare。
                if is_package:
                    raise SystemExit(
                        f"REFUSE: {current} 匯入 local package `{head}`——"
                        "local_import_closure 只解析單檔 module，走不進 package 的 "
                        "__init__.py 與 submodule，收據會靜默漏掉它們。"
                        "改成單檔 module，或改用 deterministic core 的 byte-compare。"
                    )

                if "." in name and is_local:
                    # `from pkg.helper import X`：我們只找得到 `pkg.py`，走不進
                    # `pkg/helper.py`。Codex R9 把它做成可執行反例——改
                    # `pkg/helper.py` 的值，closure 前後都只回 producer.py，
                    # 收據完全不變。這是現成的 fail-open，不是文件風險。
                    #
                    # 不支援就要**吵**。當前四支 producer 全是 bare absolute，
                    # 所以這條不會誤傷；未來誰做 package refactor，會在這裡停下來。
                    raise SystemExit(
                        f"REFUSE: {current} 匯入 dotted module `{name}`——"
                        "local_import_closure 只解析得到 "
                        f"`{head}.py`，走不進 package submodule，收據會靜默漏掉它。"
                        "改成 bare absolute import，或改用 deterministic core 的 byte-compare。"
                    )

                # 找不到 = 第三方套件（openpyxl／formulas／json…），不綁，正常。
                if resolved is not None:
                    pending.append(resolved)

    return sorted(seen)


def source_digests(source_files, repo_root=None):
    """把「誰產生了這份東西」也綁進收據：各來源檔的 sha256。

    ## 為什麼收據不能只有 payload 的 hash

    Codex 第五輪打穿了只有 payload self-checksum 的版本，三條都不需要重算印記：

      1. producer 改用 `OUTPUT.open('w')` ＋ `print(file=...)` 繞過 seam
         ——寫檔動詞的列舉裡沒有它，而已提交的 artifact 還帶著上一輪的合法印記，
         **在 producer 還沒被執行前 gate 全綠**，壞掉的 source 就這樣合進去了
      2. seam 的 destination 參數改成別的路徑——受守的檔案原封不動、印記照樣對得上
      3. duplicate JSON key（`"current_price": 9999.0` 插在真值前面）
         ——python last-wins 讀到同一個 dict，印記不變，raw bytes 已經改了

    前兩條的共同結構是「**改了 producer，但沿用舊產出物**」。把 producer 的
    source hash 綁進收據就一次關掉整個 class：改了就得重生，而重生只能經過 seam。
    這不是列舉寫檔寫法，是讓「舊產出物」這個資源本身過期。

    （第三條在 checker 那邊用 `object_pairs_hook` 拒絕重複 key。）

    ## key 用 repo-relative path，不是 basename

    Codex 第六輪 P2：用 `path.name` 的話，不同目錄的同名相依會互相覆蓋——
    而 `local_import_closure` 走出來的東西橫跨 `docs/research/*/pipeline/` 與
    `scripts/research/`，同名很容易發生。
    """
    from pathlib import Path

    root = Path(repo_root).resolve() if repo_root else None
    digests = {}
    for path in source_files:
        path = Path(path).resolve()
        try:
            key = str(path.relative_to(root)) if root else path.name
        except ValueError:
            key = path.name
        digests[key] = _sha256_text(path.read_text(encoding="utf-8"))
    return digests


def build_receipt(payload, source_files, repo_root=None):
    return {
        "payload_sha256": payload_digest(payload),
        "sources": source_digests(source_files, repo_root),
    }


def _at(output, path):
    node = output
    for key in path:
        node = node[key]
    return node


def publication_drift(output, sink, sink_derived):
    """回傳所有「output 跟算出來的對不上」的說明；空 list ＝ 可以發布。

    三段：逐值比對（`sink`）、整份 scenario 比對（`sink_derived`）、覆蓋率
    （每個數字葉子都要落在某條規則底下）。
    """
    drift = []

    for path, expected in sink:
        node = _at(output, path)
        if node != expected:
            drift.append(
                f"output[{']['.join(repr(k) for k in path)}] = {node!r} != 算出來的 {expected!r}"
            )

    for path, source in sink_derived:
        node = _at(output, path)
        for key, value in node.items():
            if key not in source:
                drift.append(
                    f"output[{']['.join(repr(k) for k in path)}]['{key}'] 不在算出來的 scenario 裡"
                )
            elif source[key] != value:
                drift.append(
                    f"output[{']['.join(repr(k) for k in path)}]['{key}'] = {value!r} "
                    f"!= 算出來的 {source[key]!r}"
                )

    covered = [tuple(path) for path, _ in sink] + [tuple(path) for path, _ in sink_derived]
    uncovered = uncovered_numbers(output, covered)
    if uncovered:
        drift.append(
            "這些數字沒有被任何一條 output 對帳規則覆蓋（新增數字時要同步加進 _SINK "
            f"或 _SINK_DERIVED）：{uncovered}"
        )

    return drift


def publish_or_refuse(output, sink, sink_derived, destination, source_files=(), repo_root=None):
    """對帳過了才寫檔；有 drift 就 `SystemExit`，而且**不留下產出物**。

    ## 為什麼「寫檔」也在這支裡

    Codex #920 F5：前一版只把 `uncovered_numbers` 抽出來，拒絕分支還留在
    `build_premium_bridge.py` 的 module 層。把那邊的 `if _uncovered` 改成恆假，
    helper 照樣算得出漏項、helper 的測試照樣全綠，但發布不再被擋——
    **測到的是列舉，不是拒絕**。

    seam 只抽判斷、寫檔留在 producer 的話，「producer 有沒有真的呼叫 seam」
    就只能靠讀原始碼來斷言，而那正是這一整輪一直在拆的形狀。
    讓 seam 自己擁有寫檔動作之後，繞過它就等於「產出物沒有被寫出來」，
    是可觀察的行為差異，不是 source pattern。

    對應的結構 gate 在 `check_publication_seam.py`：producer 不得自己
    `write_text` 產出物。
    """
    import json

    drift = publication_drift(output, sink, sink_derived)
    if drift:
        raise SystemExit(
            "REFUSE: output 裡的數字與算出來的對不上——最後一哩被改過：\n  "
            + "\n  ".join(drift)
        )

    # 對帳過了才開收據。收據綁兩件事：
    #   payload_sha256  這份 output 通過對帳之後沒再被動過
    #   sources         是**哪一份 code closure** 產生的（entry 的整個 local import
    #                   閉包，不是只有 entry 自己——見 `local_import_closure`）
    #
    # 第二項是關鍵：**code 閉包裡**任何一支改動都讓已提交的產出物失效，必須重生，
    # 而重生只能經過這裡。
    #
    # ⚠️ 這道收據守的是 **provenance**（產出物是不是當前這份 code 經 seam 寫的），
    # **不是 freshness**（產出物等不等於現在會算出來的東西）。兩者是不同的不變式：
    #
    #   `data-lock.json` / 那本 `.xlsx` / `analysis.json` / `verify_report.json`
    #   是 producer 在**執行時**用 `open()` 與 `openpyxl` 讀的主要輸入，
    #   不是 `import` 進來的，所以**照定義就不在這個閉包裡**。改掉
    #   `data-lock.json` 的價格而不重跑 producer，這道收據不會紅
    #   （Qwen 第七輪實播：597→9999，gate rc=0，artifact 仍 597.0）。
    #
    # freshness 那條軸需要另一道 gate（拿 `verify_report.json` 裡記的輸入 hash
    # 對真檔重算），**目前還沒有**，已登記為 follow-up。
    #
    # **別把這裡的宣稱擴大成「任何改動」**——它管不到資料輸入，寫成管得到
    # 就是假的誠實訊號，而假的誠實訊號比沒有訊號更危險。
    stamped = dict(output)
    stamped.pop(RECEIPT_KEY, None)
    stamped[RECEIPT_KEY] = build_receipt(stamped, source_files, repo_root)

    destination.write_text(
        json.dumps(stamped, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    )
    return destination
