"""行情來源：本機檔（本 repo 既有的 FinMind 原始列格式）與 FinMind。只回事實，不補值。"""

from __future__ import annotations

from http.client import HTTPException
import json
import os
from pathlib import Path
import re
from urllib import parse, request

from . import jsjson
from .common import RelayError, is_iso_date

BENCHMARK = "TAIEX"
PRICE = re.compile(r"[0-9]+(\.[0-9]+)?\Z")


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
    """讀一個資料夾裡的 JSON 列檔；價格列與除權息列都認欄位，不認檔名。"""

    name = "local-files"

    def __init__(self, directory):
        self.rows = []
        self.files = []
        self.action_codes = set()
        directory = Path(directory)
        if not directory.is_dir():
            raise RelayError("price_dir")
        for path in sorted(directory.glob("*.json")):
            if path.is_symlink():
                continue
            raw = path.read_bytes()
            data = jsjson.loads(raw)
            declared = data.get("stock_id") if isinstance(data, dict) else None
            if isinstance(data, dict):
                kind, data = data.get("dataset"), data.get("data")
                # 空的除權息檔也算「查過、沒有」，前提是檔內自己講明查的是哪一檔。
                if kind == "TaiwanStockDividendResult" and declared:
                    self.action_codes.add(str(declared))
            if not isinstance(data, list):
                continue
            self.files.append([path.name, jsjson.fingerprint(data)])
            self.rows += [row for row in data if isinstance(row, dict)]
        self.fingerprint = jsjson.fingerprint(self.files)

    def series(self, code, start, end):
        mine = [row for row in self.rows if str(row.get("stock_id")) == code and start <= str(row.get("date"))[:10] <= end]
        actions = [str(row["date"])[:10] for row in mine if "before_price" in row]
        known = code == BENCHMARK or code in self.action_codes or any("before_price" in row for row in self.rows
                                                                      if str(row.get("stock_id")) == code)
        return {"rows": rows_to_series([row for row in mine if "before_price" not in row], code),
                "actions": sorted(set(actions)) if known else None, "source": self.name, "fingerprint": self.fingerprint}


class FinMindPrices:
    """FinMind v4。金鑰只從環境變數拿、只放在 Authorization 標頭，不進網址也不進錯誤訊息。"""

    name = "finmind"
    url = "https://api.finmindtrade.com/api/v4/data"

    def __init__(self, token=None, opener=None):
        self.token = token or os.environ.get("FINMIND_TOKEN")
        if not self.token:
            raise RelayError("finmind_token_missing")
        self.opener = opener or request.urlopen
        self.cache = {}

    def _get(self, dataset, code, start, end):
        key = (dataset, code, start, end)
        if key not in self.cache:
            query = parse.urlencode({"dataset": dataset, "data_id": code, "start_date": start, "end_date": end})
            req = request.Request(self.url + "?" + query, headers={"Authorization": "Bearer " + self.token})
            try:
                with self.opener(req, timeout=60) as response:
                    body = json.loads(response.read().decode("utf-8"))
            except (OSError, HTTPException, ValueError):
                raise RelayError("price_source_unavailable") from None
            if not isinstance(body, dict) or body.get("status") != 200 or not isinstance(body.get("data"), list):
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

    def us_rows(self, code, start, end):
        """美股只給觸發器看大漲跌，不拿來判預測。"""
        return self._get("USStockPrice", code, start, end)
