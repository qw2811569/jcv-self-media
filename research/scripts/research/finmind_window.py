"""FinMind 每週日 00:00–07:00（Asia/Taipei）維護窗：P5 手動研究抓取共用的看鐘閘。

- 判別一律換成台北時間；台灣 1979 年後沒有日光節約，固定 UTC+8 即 Asia/Taipei，不依賴 tzdata。
- `Guard` 在 urllib 的 `OpenerDirector.open` 這個真出網邊界逐次檢查：首次請求、每次重試、
  以及標準庫在同一次呼叫裡自動跟送的 redirect 都會經過。只看 FinMind API 主機，其他來源原樣放行。
- 窗外送出、回來時已入窗的失敗，以失敗當下的台北時間重判，改報「維護中」而不是一般錯誤：
  opener 拋錯、讀本文時拋錯，以及 FinMind 資料端點在窗內回非成功本文（API 失敗狀態、缺 data 欄、
  無法解析）都算；quota（/v2/user_info）以自己的結構判（status 200 即成功，不要求 data）。
  讀取照呼叫端的上限，不為分類先無上限讀完。成功的空陣列照常交給腳本；窗外的回應一律原樣交回，不倒填維護原因。
- 窗內以 `FinMindMaintenance`（`SystemExit` 子類，exit 75＝EX_TEMPFAIL）停手：
  穿過腳本裡的 `except Exception`，不會被寫成錯誤檔或回空資料冒充成功；不睡到 07:00。
- 只在 `with Guard():` 範圍內生效，離開就還原，不留全程序狀態。
"""

from __future__ import annotations

import datetime as dt
import io
import json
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


def _host(url):
    target = url.full_url if isinstance(url, urllib.request.Request) else str(url)
    host = urllib.parse.urlsplit(target).hostname or ""
    return host.rstrip("."), urllib.parse.urlsplit(target).path  # 尾點（FQDN 寫法）視同同一主機


def is_finmind(url) -> bool:
    return _host(url)[0] in FINMIND_HOSTS


def is_finmind_data(url) -> bool:
    host, path = _host(url)
    return host == "api.finmindtrade.com" and path.startswith("/api/v4/data")


def is_finmind_quota(url) -> bool:
    host, path = _host(url)
    return host == "api.web.finmindtrade.com" and path.startswith("/v2/user_info")


SUCCESS, EMPTY_SUCCESS, MISSING_DATA, API_FAILURE, MALFORMED = (
    "success", "empty_success", "missing_data", "api_failure", "malformed")
KIND_LABEL = {MISSING_DATA: "缺少 data 欄", API_FAILURE: "API 失敗狀態", MALFORMED: "無法解析的本文"}


def classify_payload(document):
    """FinMind v4 資料本文分五類；成功空陣列與缺 data、API 失敗狀態分開。"""
    if not isinstance(document, dict):
        return MALFORMED
    if document.get("status") != 200:
        return API_FAILURE if "status" in document else MALFORMED
    data = document.get("data")
    if not isinstance(data, list):
        return MISSING_DATA
    return SUCCESS if data else EMPTY_SUCCESS


def classify_quota(document):
    """quota（/v2/user_info）有自己的成功結構：status 200 即成功，不要求 data。"""
    if not isinstance(document, dict) or "status" not in document:
        return MALFORMED
    return SUCCESS if document.get("status") == 200 else API_FAILURE


def classify_body(raw: bytes, quota=False):
    try:
        document = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return MALFORMED
    return classify_quota(document) if quota else classify_payload(document)


def check(clock=None, what="FinMind 請求"):
    """窗內就丟 FinMindMaintenance；窗外什麼都不做。"""
    until = maintenance_until((clock or taipei_now)())
    if until is not None:
        raise FinMindMaintenance(until, what)


class _GuardedResponse:
    """包住 FinMind 回應：讀失敗或窗內非成功本文改報維護中。

    第一次讀照呼叫端給的上限向底層讀（不為了分類先無上限讀完）；只有確定讀到整份本文
    （沒給上限，或讀到的比上限少）才分類。超過上限的部分照樣交給呼叫端自己的大小檢查。
    """

    def __init__(self, guard, response, url):
        self._guard = guard
        self._response = response
        self._url = url
        self._buffer = None
        self._complete = False

    def _raw_read(self, amt=None):
        try:
            return self._response.read() if amt is None or amt < 0 else self._response.read(amt)
        except FinMindMaintenance:
            raise
        except Exception:
            self._guard._recheck("FinMind 回應（讀本文時已在維護窗）")
            raise

    def _load(self, amt=None):
        if self._buffer is None:
            limited = amt is not None and amt >= 0
            raw = self._raw_read(amt if limited else None)
            self._complete = not limited or len(raw) < amt
            if self._complete and (is_finmind_data(self._url) or is_finmind_quota(self._url)):
                kind = classify_body(raw, quota=is_finmind_quota(self._url))
                if kind not in (SUCCESS, EMPTY_SUCCESS):
                    self._guard._recheck(f"FinMind 回應（{KIND_LABEL[kind]}，回來時已在維護窗）")
            self._buffer = io.BytesIO(raw)
        return self._buffer

    def read(self, amt=None):
        buffer = self._load(amt)
        if amt is None or amt < 0:
            data = buffer.read()
            return data if self._complete else data + self._raw_read()
        data = buffer.read(amt)
        if len(data) < amt and not self._complete:
            data += self._raw_read(amt - len(data))
        return data

    def read1(self, amt=-1):
        return self.read(amt)

    def readinto(self, target):
        data = self.read(len(target))
        target[:len(data)] = data
        return len(data)

    def readline(self, size=-1):
        return self._load().readline(size)  # 逐行讀的呼叫端整份讀入

    def readlines(self, hint=-1):
        return self._load().readlines(hint)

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

    def _recheck(self, what):
        """失敗當下重判：窗內停手；窗外什麼都不做，呼叫端照原樣丟原錯誤。"""
        until = maintenance_until(self._now())
        if until is not None:
            self._stop(until, what)

    def __enter__(self):
        original = urllib.request.OpenerDirector.open
        guard = self

        def guarded_open(opener, fullurl, *args, **kwargs):
            if not is_finmind(fullurl):
                return original(opener, fullurl, *args, **kwargs)
            guard._recheck("FinMind 請求")  # 首次、重試或 redirect 跟送都不送
            try:
                response = original(opener, fullurl, *args, **kwargs)
            except FinMindMaintenance:
                raise
            except Exception:
                guard._recheck("FinMind 請求（送出後才進維護窗）")
                raise  # 窗外失敗保留原錯誤與原重試
            if isinstance(response, _GuardedResponse):
                return response  # redirect 內層已包過
            return _GuardedResponse(guard, response, getattr(response, "url", None) or fullurl)

        self._original = original
        urllib.request.OpenerDirector.open = guarded_open
        return self

    def __exit__(self, *exc):
        urllib.request.OpenerDirector.open = self._original
        self._original = None
        return False
