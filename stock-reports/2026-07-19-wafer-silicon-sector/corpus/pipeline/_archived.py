#!/usr/bin/env python3
"""矽晶圓 legacy pipeline 的統一守衛：預設 exit 2，明確 opt-in 才放行。

這些 producer 會覆寫 corpus 裡已進版控的凍結產物；因此直接執行、import、
或 ``python -m`` 都必須先經過同一個 module-level guard。
"""

import os
import sys

OPT_IN_ENV = "WAFER_ARCHIVE_RERUN"


def refuse_unless_opted_in(script_name):
    if os.environ.get(OPT_IN_ENV) == "1":
        return

    lines = [
        f"{script_name}: 這支腳本是 stock-reports/2026-07-19-wafer-silicon-sector/corpus/ 的 legacy fixture，預設不執行。",
        "",
        "原因：producer 會覆寫已進版控的凍結產物（prep_data.py → analysis.json；",
        "verify_models.py → verify_report.json；builder 會建立 out/）。",
        "參考結論可以；把這批舊 schema 當現行模板重跑不可以。",
        "",
        f"真的要重跑，明確 opt-in：{OPT_IN_ENV}=1 python3 {script_name}",
        "opt-in 後守衛不再保護檔案；請在隔離副本執行並自行確認依賴。",
        "原始 .tmp/model-builder-wafer/data 不隨本 repo 散佈。",
    ]
    print("\n".join(lines), file=sys.stderr)
    raise SystemExit(2)
