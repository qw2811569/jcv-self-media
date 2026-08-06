#!/usr/bin/env python3
"""ase-3711 的三情境假設。**純資料，零相依**（連 stdlib 都不 import）。

## 為什麼要從 build_models.py 搬出來

Codex 第五~九輪一直指的最強形狀是「CI 真重算 payload，再跟已提交的產出物
byte-compare」。我用「CI 裝不了 openpyxl」擋了三輪，後來自己查證那個理由是假的：
openpyxl 只用在讀 17 個儲存格，之後全是純算術。

但真的要動手才發現第二層：**`SCENARIOS` 住在 `build_models.py`，而那支 module 層
也 `from openpyxl import Workbook`**——

    $ python3 -c "import build_models"
    ModuleNotFoundError: No module named 'openpyxl'

payload 的兩個輸入（17 個儲存格、三情境假設）有一個卡在裝不了的模組裡，
CI 就重算不了。所以先把這份純資料搬出來。

`build_models.py` 改成 import 它，不再自己定義——**只有一份**，兩邊不會漂。
"""

SCENARIOS = {
    "Bear": {
        "h2_mult": 0.97,
        "leap": [3.0, 3.8, 4.3, 4.6, 4.8],
        "trad_g": [0.0, -0.01, 0.01, 0.015, 0.02],
        "ebitda_m": [0.20, 0.205, 0.21, 0.215, 0.22],
        "capex_usd": [8.1, 6.2, 4.8, 4.0, 3.6],
        "nwc": 0.18,
        "tax": 0.21,
        "tg": 0.015,
        "note": "Bear：傳統封裝 2027 續回落、LEAP 2026 僅 US$3.0bn，2027 ramp 偏弱；2026 capex 仍高於 US$8bn。未經公司驗證之情境假設。",
    },
    "Base": {
        "h2_mult": 1.00,
        "leap": [3.5, 5.6, 6.8, 7.6, 8.2],
        "trad_g": [0.0, 0.04, 0.04, 0.035, 0.03],
        "ebitda_m": [0.22, 0.24, 0.26, 0.27, 0.28],
        "capex_usd": [8.5, 7.0, 5.5, 4.5, 4.0],
        "nwc": 0.16,
        "tax": 0.20,
        "tg": 0.020,
        "note": "Base：2Q26 實績 run-rate 延續、LEAP 2026 達 US$3.5bn，2027 US$5.6bn 使增量高於 2026；2026 capex 採 US$8.5bn。未經公司驗證之情境假設。",
    },
    "Bull": {
        "h2_mult": 1.04,
        "leap": [3.8, 6.5, 8.2, 9.5, 10.5],
        "trad_g": [0.0, 0.07, 0.06, 0.05, 0.04],
        "ebitda_m": [0.23, 0.26, 0.29, 0.305, 0.315],
        "capex_usd": [9.0, 8.0, 6.8, 5.5, 4.8],
        "nwc": 0.14,
        "tax": 0.19,
        "tg": 0.025,
        "note": "Bull：2H26 高於 2Q26 run-rate、LEAP 2026 上修至 US$3.8bn，2027 US$6.5bn 且傳統封裝同步回升。未經公司驗證之情境假設。",
    },
}
