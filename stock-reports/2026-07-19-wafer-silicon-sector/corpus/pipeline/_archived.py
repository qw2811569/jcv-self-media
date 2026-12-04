#!/usr/bin/env python3
"""矽晶圓 legacy pipeline 的統一守衛：預設 exit 2，明確 opt-in 才放行。

這些 producer 會覆寫 corpus 裡已進版控的凍結產物；因此直接執行、import、
或 ``python -m`` 都必須先經過同一個 module-level guard。
"""

import datetime
import os
import sys
import time
import urllib.parse
import urllib.request

OPT_IN_ENV = "WAFER_ARCHIVE_RERUN"

# FinMind 每週日 00:00 至 07:00（Asia/Taipei）維護。fetch_finmind.py 的雜湊釘在
# MIGRATION-RECEIPT.json，不改它本身；改在 opt-in 放行時替它在 urllib 出網邊界
# （OpenerDirector.open，含標準庫自動跟送的 redirect）與失敗後的等待加一道看鐘的閘。
# 台灣 1979 年後無日光節約，固定 UTC+8 即 Asia/Taipei。
TAIPEI = datetime.timezone(datetime.timedelta(hours=8), "Asia/Taipei")
FINMIND_HOSTS = {"api.finmindtrade.com", "api.web.finmindtrade.com"}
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


def _module_running(path):
    """這支腳本的 module 層程式是否還在這條執行緒的呼叫堆疊上。"""
    frame = sys._getframe(1)
    while frame is not None:
        if frame.f_code.co_name == "<module>" and os.path.abspath(frame.f_code.co_filename) == path:
            return True
        frame = frame.f_back
    return False


def guard_finmind_maintenance(script_name, script_path):
    """窗內遇到 FinMind 請求就以 exit 75 停手：不送、不寫檔、不讓 fetch 回空清單冒充成功。

    - 每次出網前看鐘（首次、等待後重試、redirect 跟送）；送出後才失敗、或失敗後要等待重試時，
      以當下的台北時間重判，窗內一樣停手（含最後一次嘗試）。
    - SystemExit 不是 Exception，fetch_finmind.py 的 ``except Exception`` 接不到；訊息不含網址（網址帶 token）。
    - 只在這支腳本的 module 層還在執行時生效；停手或腳本結束後第一次被呼叫就還原，
      非 FinMind 網址與其他程式的請求、等待都照原樣。
    """
    script_path = os.path.abspath(script_path)
    open_original = urllib.request.OpenerDirector.open
    sleep_original = time.sleep
    if getattr(open_original, "finmind_maintenance_guard", False):
        return

    def restore():
        if urllib.request.OpenerDirector.open is guarded_open:
            urllib.request.OpenerDirector.open = open_original
        if time.sleep is guarded_sleep:
            time.sleep = sleep_original

    def stop_if_window(what):
        until = finmind_maintenance_until(taipei_now())
        if until is None:
            return
        restore()
        print(
            f"{script_name}: FinMind 維護中（每週日 00:00–07:00 台北），{what}；"
            f"最早 {until:%Y-%m-%d %H:%M}（台北）後再手動重跑。",
            file=sys.stderr,
        )
        stop = SystemExit(FINMIND_MAINTENANCE_EXIT)
        stop.__suppress_context__ = True
        raise stop

    def guarded_open(opener, fullurl, *args, **kwargs):
        if not _module_running(script_path):
            restore()
            return open_original(opener, fullurl, *args, **kwargs)
        target = fullurl.full_url if isinstance(fullurl, urllib.request.Request) else str(fullurl)
        if urllib.parse.urlsplit(target).hostname not in FINMIND_HOSTS:
            return open_original(opener, fullurl, *args, **kwargs)
        stop_if_window("下一次請求未送出")
        try:
            return open_original(opener, fullurl, *args, **kwargs)
        except Exception:
            stop_if_window("請求送出後才進維護窗")
            raise

    def guarded_sleep(seconds):
        # fetch_finmind.py 只在一次嘗試失敗後才 sleep：以失敗當下的台北時間重判，含最後一次。
        if not _module_running(script_path):
            restore()
            return sleep_original(seconds)
        stop_if_window("失敗時已在維護窗")
        return sleep_original(seconds)

    guarded_open.finmind_maintenance_guard = True
    urllib.request.OpenerDirector.open = guarded_open
    time.sleep = guarded_sleep


def refuse_unless_opted_in(script_name):
    if os.environ.get(OPT_IN_ENV) == "1":
        if script_name in FINMIND_GUARDED_SCRIPTS:
            guard_finmind_maintenance(script_name, sys._getframe(1).f_code.co_filename)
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
