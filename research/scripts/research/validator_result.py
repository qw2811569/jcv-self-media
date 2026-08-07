#!/usr/bin/env python3
"""官方 validator 跑完之後怎麼判 —— 純函式，零第三方相依。

## 為什麼獨立成一個模組

`verify_models.py` 在 module 層 `import formulas` / `openpyxl`，CI 沒有那些套件。
於是 `official_validation()` 裡那段判斷在 CI 上**零執行**（Codex #920 F6）：
repo 裡沒有任何東西餵過「stdout 是 PASS JSON、returncode 非零」這條路徑。

那條路徑正是這份 report 最不能錯的地方。validator 住在 `$HOME` 底下的 plugin
cache，隨時可能被更新換掉；只 parse stdout 的話，「印了 PASS JSON、之後才
non-zero exit」會被當成通過，report 就會宣稱「官方 validator 說 PASS」。

抽出來之後：`verify_models.py` 照樣 import 它用，而 CI 用純 python 直接餵
(returncode, stdout, stderr) 驗結論——不需要那個 venv。
"""

import json

# stdout／stderr 進 report 前截尾的長度。原本散在四個 return 分支裡各寫一次。
TAIL = 2000


def classify_validator_run(returncode, stdout, stderr, provenance):
    """把 validator 的一次執行判成 report 要用的 dict。

    次序是有意的，**returncode 先看**：

      returncode != 0            → ERROR（不管 stdout 印了什麼）
      stdout 不是 JSON           → ERROR
      其餘                       → 照 validator 自己報的 status

    `provenance` 每一條路徑都要帶上——少了它，消費端無從判斷這份結論是哪一份
    script 簽的。「ERROR 就不用講是誰報的」是錯的：出錯時更需要知道是誰。
    """
    if returncode != 0:
        return {
            "status": "ERROR",
            "reason": f"official validator exited {returncode}",
            "stdout": stdout[-TAIL:],
            "stderr": stderr[-TAIL:],
            "validator": provenance,
        }

    try:
        result = json.loads(stdout)
    except json.JSONDecodeError:
        return {
            "status": "ERROR",
            "stdout": stdout[-TAIL:],
            "stderr": stderr[-TAIL:],
            "validator": provenance,
        }

    return {
        "status": result.get("status"),
        "error_count": result.get("error_count"),
        "warning_count": result.get("warning_count"),
        "errors": result.get("errors", []),
        "warnings": result.get("warnings", []),
        # 哪一份 validator 產生的這個結論。少了它，report 的消費端（bridge）
        # 無從判斷這份結果是誰簽的——那份 script 住在 `$HOME` 底下，
        # 隨時可能被 plugin 更新換掉。
        "validator": provenance,
    }
