#!/usr/bin/env python3
"""矽晶圓 legacy pipeline 的統一守衛：預設 exit 2，明確 opt-in 才放行。

這些 producer 會覆寫 corpus 裡已進版控的凍結產物；因此直接執行、import、
或 ``python -m`` 都必須先經過同一個 module-level guard。
"""

import datetime
import io
import json
import os
import runpy
import sys
import threading
import time
import urllib.parse
import urllib.request

OPT_IN_ENV = "WAFER_ARCHIVE_RERUN"

# FinMind 每週日 00:00 至 07:00（Asia/Taipei）維護。fetch_finmind.py 的雜湊釘在
# MIGRATION-RECEIPT.json，不改它本身；改在 opt-in 放行時替它在 urllib 出網邊界
# （OpenerDirector.open，含標準庫自動跟送的 redirect、讀本文）與失敗後的等待加一道看鐘的閘。
# 台灣 1979 年後無日光節約，固定 UTC+8 即 Asia/Taipei。
TAIPEI = datetime.timezone(datetime.timedelta(hours=8), "Asia/Taipei")
FINMIND_HOSTS = {"api.finmindtrade.com", "api.web.finmindtrade.com"}
FINMIND_MAINTENANCE_EXIT = 75  # EX_TEMPFAIL：維護中，不是成功也不是資料錯誤
FINMIND_GUARDED_SCRIPTS = {"fetch_finmind.py"}
_RUNNING = set()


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


def _split(url):
    target = url.full_url if isinstance(url, urllib.request.Request) else str(url)
    parts = urllib.parse.urlsplit(target)
    return (parts.hostname or "").rstrip("."), parts.path  # 尾點（FQDN 寫法）視同同一主機


def _good_body(raw):
    """成功本文：status 200 且 data 是陣列（空陣列也算成功）。缺 data、API 失敗狀態、無法解析都不算。"""
    try:
        document = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return False
    return isinstance(document, dict) and document.get("status") == 200 and isinstance(document.get("data"), list)


class FinMindGuard:
    """opt-in 執行期間的維護閘；install／restore 成對，生命週期由呼叫端決定，不看執行緒堆疊。"""

    def __init__(self, script_name):
        self.script_name = script_name
        self.thread = threading.get_ident()
        self.open_original = None
        self.sleep_original = None

    def stop_if_window(self, what):
        until = finmind_maintenance_until(taipei_now())
        if until is None:
            return
        print(
            f"{self.script_name}: FinMind 維護中（每週日 00:00–07:00 台北），{what}；"
            f"最早 {until:%Y-%m-%d %H:%M}（台北）後再手動重跑。",
            file=sys.stderr,
        )
        stop = SystemExit(FINMIND_MAINTENANCE_EXIT)
        stop.__suppress_context__ = True
        raise stop

    def install(self):
        guard = self
        open_original = self.open_original = urllib.request.OpenerDirector.open
        sleep_original = self.sleep_original = time.sleep

        class Body:
            """FinMind 資料回應：讀失敗或窗內非成功本文就停手，成功內容原樣交回。"""

            def __init__(self, response, path):
                self._response, self._path, self._buffer = response, path, None

            def _load(self):
                if self._buffer is None:
                    try:
                        raw = self._response.read()
                    except Exception:
                        guard.stop_if_window("讀回應時已進維護窗")
                        raise
                    if self._path.startswith("/api/v4/data") and not _good_body(raw):
                        guard.stop_if_window("回應不是成功資料且已進維護窗")
                    self._buffer = io.BytesIO(raw)
                return self._buffer

            def read(self, amt=None):
                buffer = self._load()
                return buffer.read() if amt is None or amt < 0 else buffer.read(amt)

            def readline(self, size=-1):
                return self._load().readline(size)

            def __iter__(self):
                return iter(self._load())

            def close(self):
                self._response.close()

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                self.close()
                return False

            def __getattr__(self, name):
                return getattr(self._response, name)

        def guarded_open(opener, fullurl, *args, **kwargs):
            host, path = _split(fullurl)
            if host not in FINMIND_HOSTS:
                return open_original(opener, fullurl, *args, **kwargs)
            guard.stop_if_window("下一次請求未送出")
            try:
                response = open_original(opener, fullurl, *args, **kwargs)
            except Exception:
                guard.stop_if_window("請求送出後才進維護窗")
                raise
            return response if isinstance(response, Body) else Body(response, path)

        def guarded_sleep(seconds):
            # fetch_finmind.py 只在一次嘗試失敗後才 sleep：以失敗當下的台北時間重判，含最後一次。
            # 只管執行這支腳本的執行緒，其他執行緒的 sleep 照原樣。
            if threading.get_ident() == guard.thread:
                guard.stop_if_window("失敗時已在維護窗")
            return sleep_original(seconds)

        guarded_open.finmind_maintenance_guard = True
        urllib.request.OpenerDirector.open = guarded_open
        time.sleep = guarded_sleep
        self.guarded_open, self.guarded_sleep = guarded_open, guarded_sleep

    def restore(self):
        if urllib.request.OpenerDirector.open is getattr(self, "guarded_open", None):
            urllib.request.OpenerDirector.open = self.open_original
        if time.sleep is getattr(self, "guarded_sleep", None):
            time.sleep = self.sleep_original


def run_guarded(script_name, caller):
    """以 __main__ 執行（python fetch_finmind.py、python -m）：在閘內完整跑一次，結束必還原。

    外層這次執行在 guard 前就停下（以內層結果 SystemExit），所以腳本只跑一次。
    """
    path = os.path.abspath(caller.f_code.co_filename)
    guard = FinMindGuard(script_name)
    _RUNNING.add(path)
    guard.install()
    try:
        runpy.run_path(path, run_name="__main__")
    finally:
        guard.restore()
        _RUNNING.discard(path)
    raise SystemExit(0)


def refuse_opted_in_import(script_name):
    """opt-in 只支援直接執行（python3 fetch_finmind.py 或 python3 -m）。被 import 時沒有可掛的結束點，
    維護閘只能留在整個程序裡，會攔到程序內其他工作；所以明確拒絕，不出網、不裝任何攔截。"""
    print(
        f"{script_name}: opt-in 只支援直接執行（{OPT_IN_ENV}=1 python3 {script_name}）；"
        "不支援 import／共享程序模式，因為 FinMind 維護閘無法在 import 返回後安全移除。",
        file=sys.stderr,
    )
    raise SystemExit(2)


def refuse_unless_opted_in(script_name):
    if os.environ.get(OPT_IN_ENV) == "1":
        if script_name in FINMIND_GUARDED_SCRIPTS:
            caller = sys._getframe(1)
            if os.path.abspath(caller.f_code.co_filename) in _RUNNING:
                return  # run_guarded 內層那一次
            if caller.f_globals.get("__name__") == "__main__":
                run_guarded(script_name, caller)
            refuse_opted_in_import(script_name)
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
