#!/usr/bin/env python3
"""矽晶圓 legacy pipeline 的統一守衛：預設 exit 2，明確 opt-in 才放行。

這些 producer 會覆寫 corpus 裡已進版控的凍結產物；因此直接執行、import、
或 ``python -m`` 都必須先經過同一個 module-level guard。
"""

import datetime
import os
import sys
import urllib.parse
import urllib.request

OPT_IN_ENV = "WAFER_ARCHIVE_RERUN"

# FinMind 每週日 00:00 至 07:00（Asia/Taipei）維護。fetch_finmind.py 的雜湊釘在
# MIGRATION-RECEIPT.json，不改它本身；改在 opt-in 放行時替它的 urlopen 加一道看鐘的閘，
# 首次請求與每次重試都會經過。台灣 1979 年後無日光節約，固定 UTC+8 即 Asia/Taipei。
TAIPEI = datetime.timezone(datetime.timedelta(hours=8), "Asia/Taipei")
FINMIND_HOST = "api.finmindtrade.com"
FINMIND_MAINTENANCE_EXIT = 75  # EX_TEMPFAIL：維護中，不是成功也不是資料錯誤
FINMIND_GUARDED_SCRIPTS = {"fetch_finmind.py"}


def taipei_now():
    return datetime.datetime.now(TAIPEI)


def finmind_maintenance_until(now):
    """窗內回傳最早可再跑的台北時間（當天 07:00），窗外回 None。"""
    if now.tzinfo is None:
        raise ValueError("finmind_maintenance_until 需要帶時區的時間")
    local = now.astimezone(TAIPEI)
    if local.weekday() == 6 and local.hour < 7:
        return local.replace(hour=7, minute=0, second=0, microsecond=0)
    return None


def guard_finmind_maintenance(script_name):
    """窗內遇到 FinMind 請求就以 exit 75 停手：不送、不寫檔、不讓 fetch 回空清單冒充成功。

    SystemExit 不是 Exception，fetch_finmind.py 的 ``except Exception`` 接不到；
    訊息不含網址（網址帶 token）。非 FinMind 網址照原樣放行。
    """
    original = urllib.request.urlopen
    if getattr(original, "finmind_maintenance_guard", False):
        return

    def guarded(url, *args, **kwargs):
        target = url.full_url if isinstance(url, urllib.request.Request) else str(url)
        if urllib.parse.urlsplit(target).hostname == FINMIND_HOST:
            until = finmind_maintenance_until(taipei_now())
            if until is not None:
                print(
                    f"{script_name}: FinMind 維護中（每週日 00:00–07:00 台北），下一次請求未送出；"
                    f"最早 {until:%Y-%m-%d %H:%M}（台北）後再手動重跑。",
                    file=sys.stderr,
                )
                raise SystemExit(FINMIND_MAINTENANCE_EXIT)
        return original(url, *args, **kwargs)

    guarded.finmind_maintenance_guard = True
    urllib.request.urlopen = guarded


def refuse_unless_opted_in(script_name):
    if os.environ.get(OPT_IN_ENV) == "1":
        if script_name in FINMIND_GUARDED_SCRIPTS:
            guard_finmind_maintenance(script_name)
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
