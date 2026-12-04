"""FinMind 每週日 00:00–07:00（Asia/Taipei）維護窗：P5 手動研究抓取共用的看鐘閘。

- 判別一律換成台北時間；台灣 1979 年後沒有日光節約，固定 UTC+8 即 Asia/Taipei，不依賴 tzdata。
- `Guard` 在 urllib 的 `OpenerDirector.open` 這個真出網邊界逐次檢查：首次請求、每次重試、
  以及標準庫在同一次呼叫裡自動跟送的 redirect 都會經過。只看 FinMind API 主機，其他來源原樣放行。
- 窗外送出、回來時已入窗的失敗，以失敗當下的台北時間重判，改報「維護中」而不是一般錯誤。
- 窗內以 `FinMindMaintenance`（`SystemExit` 子類，exit 75＝EX_TEMPFAIL）停手：
  穿過腳本裡的 `except Exception`，不會被寫成錯誤檔或回空資料冒充成功；不睡到 07:00。
- 只在 `with Guard():` 範圍內生效，離開就還原，不留全程序狀態。
"""

from __future__ import annotations

import datetime as dt
import sys
import threading
import urllib.parse
import urllib.request

TAIPEI = dt.timezone(dt.timedelta(hours=8), "Asia/Taipei")
FINMIND_HOSTS = frozenset({"api.finmindtrade.com", "api.web.finmindtrade.com"})
EXIT_CODE = 75  # EX_TEMPFAIL：維護中，不是成功，也不是資料或程式錯誤


def taipei_now() -> dt.datetime:
    return dt.datetime.now(TAIPEI)


def maintenance_until(now: dt.datetime):
    """窗內回傳最早可再跑的台北時間（當天 07:00），窗外回 None。"""
    if now.tzinfo is None:
        raise ValueError("maintenance_until 需要帶時區的時間")
    local = now.astimezone(TAIPEI)
    if local.weekday() == 6 and local.hour < 7:
        return local.replace(hour=7, minute=0, second=0, microsecond=0)
    return None


class FinMindMaintenance(SystemExit):
    def __init__(self, until: dt.datetime, what: str):
        super().__init__(EXIT_CODE)
        self.until = until
        self.message = (
            f"FinMind 維護中（每週日 00:00–07:00 台北）：{what} 未完成；"
            f"最早 {until:%Y-%m-%d %H:%M}（台北）後再手動重跑"
        )

    def __str__(self):
        return self.message


def is_finmind(url) -> bool:
    target = url.full_url if isinstance(url, urllib.request.Request) else str(url)
    return urllib.parse.urlsplit(target).hostname in FINMIND_HOSTS


def check(clock=None, what="FinMind 請求"):
    """窗內就丟 FinMindMaintenance；窗外什麼都不做。"""
    until = maintenance_until((clock or taipei_now)())
    if until is not None:
        raise FinMindMaintenance(until, what)


class Guard:
    """範圍內攔截 FinMind 出網。可巢狀；離開時只還原自己裝的那一層。"""

    def __init__(self, clock=None, stream=None, announce=True):
        self.clock = clock
        self.stream = stream
        self.announce = announce
        self._original = None
        self._announced = False
        self._lock = threading.Lock()

    def _now(self):
        return (self.clock or taipei_now)()

    def _stop(self, until, what):
        error = FinMindMaintenance(until, what)
        error.__suppress_context__ = True  # 原錯誤可能帶網址；不串進來
        with self._lock:
            if self.announce and not self._announced:
                self._announced = True
                print(error.message, file=self.stream or sys.stderr, flush=True)
        raise error

    def __enter__(self):
        original = urllib.request.OpenerDirector.open
        guard = self

        def guarded_open(opener, fullurl, *args, **kwargs):
            if not is_finmind(fullurl):
                return original(opener, fullurl, *args, **kwargs)
            until = maintenance_until(guard._now())
            if until is not None:
                guard._stop(until, "FinMind 請求")  # 首次、重試或 redirect 跟送都不送
            try:
                return original(opener, fullurl, *args, **kwargs)
            except FinMindMaintenance:
                raise
            except Exception:
                until = maintenance_until(guard._now())
                if until is None:
                    raise  # 窗外失敗保留原錯誤與原重試
                guard._stop(until, "FinMind 請求（送出後才進維護窗）")

        self._original = original
        urllib.request.OpenerDirector.open = guarded_open
        return self

    def __exit__(self, *exc):
        urllib.request.OpenerDirector.open = self._original
        self._original = None
        return False
