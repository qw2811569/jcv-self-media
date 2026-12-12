"""行情來源：本機檔（本 repo 既有的 FinMind 原始列格式）與 FinMind。只回事實，不補值。"""

from __future__ import annotations

import errno
from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import stat
from urllib import parse, request

from . import jsjson
from .common import TAIPEI, RelayError, is_iso_date, taipei_now

BENCHMARK = "TAIEX"
PRICE = re.compile(r"[0-9]+(\.[0-9]+)?\Z")
DEFAULT_FINMIND_ENV_REL = Path(".config") / "jcv-self-media" / "finmind.env"
FINMIND_ENV_FILE_VARS = ("RELAY_FINMIND_ENV_FILE", "FINMIND_ENV_FILE")
MAX_ENV_FILE_BYTES = 64 * 1024


def default_finmind_env_file() -> Path:
    return Path.home() / DEFAULT_FINMIND_ENV_REL


def read_finmind_env_file(path) -> str:
    """從獨立 0600 env 檔讀取 FINMIND_TOKEN；拒絕 symlink、過寬權限與多餘／空白值，錯誤不帶憑證值。"""
    if not path or not isinstance(path, (str, os.PathLike)):
        raise RelayError("finmind_env_file_invalid")
    text_path = os.fspath(path)
    if not text_path or "\x00" in text_path:
        raise RelayError("finmind_env_file_invalid")
    target = Path(os.path.expanduser(text_path))
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    try:
        fd = os.open(str(target), flags)
    except FileNotFoundError:
        raise RelayError("finmind_env_file_missing") from None
    except OSError as error:
        if error.errno == errno.ELOOP:
            raise RelayError("finmind_env_file_unsafe", "symlink") from None
        raise RelayError("finmind_env_file_unreadable") from None
    with os.fdopen(fd, "rb") as stream:
        st = os.fstat(stream.fileno())
        if not stat.S_ISREG(st.st_mode):
            raise RelayError("finmind_env_file_unsafe", "not_regular_file")
        if st.st_uid != os.geteuid():
            raise RelayError("finmind_env_file_unsafe", "wrong_owner")
        if st.st_mode & 0o077:
            raise RelayError("finmind_env_file_unsafe", "permissions_too_open")
        if st.st_size > MAX_ENV_FILE_BYTES:
            raise RelayError("finmind_env_file_invalid")
        raw = stream.read(MAX_ENV_FILE_BYTES + 1)
    if len(raw) > MAX_ENV_FILE_BYTES:
        raise RelayError("finmind_env_file_invalid")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        raise RelayError("finmind_env_file_invalid") from None
    found = None
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        exported = re.match(r"^export\s+(.+)$", line)
        if exported:
            line = exported.group(1).strip()
        if "=" not in line:
            raise RelayError("finmind_env_file_invalid")
        key, _, raw_val = line.partition("=")
        if key.strip() != "FINMIND_TOKEN":
            continue
        if found is not None:
            raise RelayError("finmind_env_file_invalid")
        val = raw_val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
            val = val[1:-1]
        if not val:
            raise RelayError("finmind_token_missing")
        if val != val.strip() or any(c.isspace() or ord(c) < 32 or ord(c) == 127 for c in val):
            raise RelayError("finmind_env_file_invalid")
        found = val
    if found is None:
        raise RelayError("finmind_token_missing")
    return found


def load_finmind_token(token=None, env_file=None) -> str:
    """依序從明確參數、指定／環境變數 0600 憑證檔、FINMIND_TOKEN 環境變數、預設 0600 憑證檔取得金鑰。"""
    if token:
        return token
    chosen = env_file
    if not chosen:
        for var in FINMIND_ENV_FILE_VARS:
            if os.environ.get(var):
                chosen = os.environ[var]
                break
    if chosen:
        return read_finmind_env_file(chosen)
    env_token = os.environ.get("FINMIND_TOKEN")
    if env_token:
        return env_token
    default = default_finmind_env_file()
    try:
        os.lstat(default)
    except FileNotFoundError:
        raise RelayError("finmind_token_missing") from None
    except OSError:
        raise RelayError("finmind_env_file_unreadable") from None
    return read_finmind_env_file(default)


def _close(value):
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return None
    text = str(value)
    return text if PRICE.match(text) and float(text) > 0 else None


def rows_to_series(rows, code):
    """{日期: 收盤字串}。同一天兩個不同值就拒絕，不挑一個。"""
    series = {}
    for row in rows:
        if not isinstance(row, dict) or str(row.get("stock_id")) != code or not is_iso_date(str(row.get("date"))[:10]):
            continue
        close = _close(row.get("close", row.get("Close")))
        if close is None:
            continue
        date = str(row["date"])[:10]
        if series.get(date, close) != close:
            raise RelayError("price_conflict")
        series[date] = close
    return series


class LocalPrices:
    """讀一個資料夾裡的 JSON 列檔；價格列認欄位，不認檔名。

    除權息檔一定要自己宣告查的是哪一檔、哪段期間：`{"dataset":"TaiwanStockDividendResult","stock_id","start","end","data"}`。
    沒宣告、或期間蓋不到，就當成沒查過（actions=None），不會把「沒資料」當成「沒除權息」。
    """

    name = "local-files"

    def __init__(self, directory):
        self.rows = []
        self.files = []
        self.actions = []
        directory = Path(directory)
        if not directory.is_dir():
            raise RelayError("price_dir")
        for path in sorted(directory.glob("*.json")):
            if path.is_symlink():
                continue
            raw = path.read_bytes()
            data = jsjson.loads(raw)
            self.files.append([path.name, jsjson.fingerprint(data)])
            if isinstance(data, dict):
                if data.get("dataset") == "TaiwanStockDividendResult":
                    if is_iso_date(data.get("start")) and is_iso_date(data.get("end")) and isinstance(data.get("data"), list):
                        self.actions.append(data)
                    continue
                data = data.get("data")
            if not isinstance(data, list):
                continue
            self.rows += [row for row in data if isinstance(row, dict)]
        self.fingerprint = jsjson.fingerprint(self.files)

    def series(self, code, start, end):
        mine = [row for row in self.rows if str(row.get("stock_id")) == code and start <= str(row.get("date"))[:10] <= end]
        actions = [] if code == BENCHMARK else None
        for item in self.actions:
            if str(item.get("stock_id")) == code and item["start"] <= start and end <= item["end"]:
                actions = sorted({str(row.get("date"))[:10] for row in item["data"] if isinstance(row, dict)})
        return {"rows": rows_to_series([row for row in mine if "before_price" not in row], code),
                "actions": actions, "source": self.name, "fingerprint": self.fingerprint}


def finmind_maintenance_until(now):
    """FinMind 每週日 00:00 至 07:00（Asia/Taipei）維護；窗內回當天 07:00（台北），窗外回 None。

    common.TAIPEI 是固定 UTC+8；台灣 1979 年後無日光節約，與 Asia/Taipei 相同。
    """
    if now.tzinfo is None:
        raise ValueError("finmind_maintenance_until 需要帶時區的時間")
    local = now.astimezone(TAIPEI)
    if local.weekday() == 6 and local.hour < 7:
        return local.replace(hour=7, minute=0, second=0, microsecond=0)
    return None


def maintenance_error(until):
    """維護窗的固定錯誤：代碼 finmind_maintenance，detail 與 retry_after 帶最早可再跑的台北時間。"""
    error = RelayError("finmind_maintenance", "維護中；" + until.isoformat(timespec="minutes") + " 後再跑")
    error.retry_after = until.isoformat(timespec="minutes")
    return error


def deferred(error):
    """resolve／trigger 對外共用的暫緩回傳：不是成功、不是失敗，07:00（台北）後再跑。"""
    return {"status": "deferred", "reason": error.code, "retry_after": error.retry_after,
            "message": "FinMind 維護中（每週日 00:00–07:00 台北），" + error.retry_after + " 後再跑"}


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class FinMindPrices:
    """FinMind v4。金鑰可從獨立 0600 憑證檔或環境變數拿、只放在 Authorization 標頭，不進網址也不進錯誤訊息。"""

    name = "finmind"
    url = "https://api.finmindtrade.com/api/v4/data"

    def __init__(self, token=None, opener=None, clock=None, env_file=None):
        self.clock = clock or taipei_now
        self.token = load_finmind_token(token=token, env_file=env_file)
        # 不跟轉址：urllib 會把 Authorization 一起帶去新網址。
        self.opener = opener or request.build_opener(NoRedirect()).open
        self.cache = {}

    def _maintenance_check(self):
        until = finmind_maintenance_until(self.clock())
        if until is not None:
            raise maintenance_error(until)

    def _get(self, dataset, code, start, end):
        key = (dataset, code, start, end)
        if key not in self.cache:
            # 快取命中不出網，不必看鐘；要出網才判維護窗。窗內不送、不寫快取；
            # 送出時在窗外、失敗時已入窗，也以失敗當下的台北時間改報維護中。
            self._maintenance_check()
            query = parse.urlencode({"dataset": dataset, "data_id": code, "start_date": start, "end_date": end})
            req = request.Request(self.url + "?" + query, headers={"Authorization": "Bearer " + self.token})
            try:
                with self.opener(req, timeout=60) as response:
                    body = json.loads(response.read().decode("utf-8"))
            except (OSError, HTTPException, ValueError):
                self._maintenance_check()
                raise RelayError("price_source_unavailable") from None
            if not isinstance(body, dict) or body.get("status") != 200 or not isinstance(body.get("data"), list):
                self._maintenance_check()
                raise RelayError("price_source_unavailable")
            self.cache[key] = body["data"]
        return self.cache[key]

    def series(self, code, start, end):
        prices = self._get("TaiwanStockPrice", code, start, end)
        actions = []
        if code != BENCHMARK:
            actions = [str(row.get("date"))[:10] for row in self._get("TaiwanStockDividendResult", code, start, end)]
        return {"rows": rows_to_series(prices, code), "actions": sorted(set(actions)), "source": self.name,
                "fingerprint": jsjson.fingerprint([prices, actions])}

    def dataset_rows(self, dataset, code, start, end):
        """Read a FinMind series using the existing auth, cache and maintenance gate."""
        return self._get(dataset, code, start, end)

    def us_rows(self, code, start, end):
        """美股只給觸發器看大漲跌，不拿來判預測。"""
        return self._get("USStockPrice", code, start, end)
