#!/usr/bin/env python3
"""「誰先表態」常設掃描器。

規則版本：v2 2026-07-21（用戶拍板）。
合議出處：`.tmp/shorts-analysis/trio-review.md` 的「誰先表態機制修正」
三節（Codex 雙榜與分數、Qwen 標籤與退場、Claude 合議），以及
`.tmp/shorts-analysis/qwen-biaotai-out.md`。文件只引用本 docstring；規則以
本檔實作為唯一權威。

完整規則：

1. 資料與宇宙
   - 上市法人用 TWSE T86；上櫃法人用 TPEx insti/dailyTrade。外資、投信
     都由股換算為張，逐日保留後再算週合計與最後兩日合計。
   - 價量用 TWSE MI_INDEX、TPEx dailyQuotes；上市對加權 FMTQIK、上櫃
     對櫃買 tradingIndex。只收四碼普通股，收盤至少 5 元、週日均成交額
     至少新台幣 0.5 億元。
   - 除權息用上市 MI_INDEX 的 X 旗標加 t187ap45_L 金額、上櫃
     tpex_exright_prepost；金額無法核對即 corporate_action_verified=false，
     不得觸發。所有日期由 YYYY-MM-DD 經 datetime 轉換，禁止手算時間戳。

2. 純訊號入榜（節目是否講過不參與 eligibility）
   - F>=500 張、T>=500 張、q=min(F/ADV,T/ADV)>=0.02，且最後兩個交易日
     recent2_F>0、recent2_T>0；ADV 是本週日均成交張數。
   - 每個市場用自己的基準自動判斷 regime：基準週跌幅 < -3% 是修正週，
     否則是正常週。修正週價格 gate 為 excess > -2pp（上市）或 > -6pp
     （上櫃）；正常週為 raw price return <= +2%（真埋伏）或 excess > +5pp
     （相對強勢）。

3. 雙格與分數
   - 價格階段看 raw price return（除息總報酬不能冒充「價已噴」）：R_raw<=3%
     為 latent；3%<R_raw<=8% 為 building；R_raw>8% 為 expressed。
     building 同時計兩分，放入分數較高的格，最終只輸出「埋伏主榜」與
     「已發動榜」，不做誤導性的單一總榜。
   - 分數沿用合議公式的還原總報酬 R_adj：C=clamp(q/0.25)、
     A=clamp((alpha-2)/8)、U=clamp((8-R_adj)/8)、M=clamp(R_adj/8)；
     latent_score=100*C*A*U，
     expressed_score=100*C*A*M。raw score 不受節目歷史影響。
   - display_score=raw_lane_score*0.85^(min(N,3)-1)。埋伏榜最多 3 檔、
     已發動榜最多 2 檔；兩榜合計同產業最多 2 席。所有未展示的有效訊號
     留在 overflow，並明列 same_industry_cap 或 lane_capacity；另輸出卡面小字
     overflow_display，最多 3 檔且只含代號、status pill 與「席次讓位」。

4. 標籤與開獎連結
   - 上一個歷史週窗未觸發、本週觸發：新訊號。
   - 連續觸發：續訊號・第 N 週（非加碼建議），顯示 N 上限為 3；實際
     streak 另存數字。
   - 續訊號本週 F+T 小於上週 F+T 的 50%：續訊號・衰退，並保留前週
     買量供卡面比較。最後一日任一方轉賣另標 last_day_fading，不得寫
     「持續買」。
   - history.json 的 called_in 是編輯／開獎 metadata，不是資格條件。命中時
     產生「EPxx 已點名開獎・本週 +/-x%」連結；已點名且 excess>15pp、仍在
     已發動格，該 label 直接加「已表態完・追高別上」。

5. 退場四條（只要命中即不占榜位，完整 evidence 仍保留）
   1) 外資投信雙買訊號翻轉或失效：任一方週淨賣，或 v2 籌碼確認 gate
      不再成立。
   2) 前週已發動，本週跌回埋伏格且收盤低於前週收盤：表態失敗。
   3) 連續第 3 週未創前週新高：強制衰退；第 4 週仍未創高：退場。
      標籤顯示永遠 N<=3。
   4) 既有訊號收盤跌破 20 個交易日簡單移動平均（月線）：硬退，不等籌碼
      翻轉。新訊號首週只揭露月線位置，不用退場規則倒推取消首次觸發。

6. 歷史與輸出
   - 每次成功執行在 `biaotai-history.json` 以 episode+週窗 upsert 本週完整
     訊號摘要；重跑同一週不製造重複週。called_in 只由人工編輯，不由掃描
     器自行猜測或刪除。
   - 輸出 `ep<N>/biaotai-scan.json`、`biaotai-scan.md`，包含埋伏主榜、
     已發動榜、overflow_display、完整 overflow、退場名單、雙市場計數、逐檔
     evidence、來源 URL 與完整西元日期／星期。官方回應日期不符、任一市場
     缺正式交易日資料，或目標交易日未涵蓋時直接 ABORT，禁止拿錯年份／
     舊日資料補敘事。
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
import tempfile
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Callable, Iterable
from zoneinfo import ZoneInfo


RULE_VERSION = "v2-2026-07-21"
USER_AGENT = {"User-Agent": "Mozilla/5.0 (biaotai-v2; official-market-data)"}
WEEKDAY_EN = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
WEEKDAY_ZH = ("一", "二", "三", "四", "五", "六", "日")
INDUSTRY_NAMES = {
    "01": "水泥", "02": "食品", "03": "塑膠", "04": "紡織纖維",
    "05": "電機機械", "06": "電器電纜", "08": "玻璃陶瓷", "09": "造紙",
    "10": "鋼鐵", "11": "橡膠", "12": "汽車", "14": "建材營造",
    "15": "航運", "16": "觀光餐旅", "17": "金融保險", "18": "貿易百貨",
    "19": "綜合", "20": "其他", "21": "化學", "22": "生技醫療",
    "23": "油電燃氣", "24": "半導體", "25": "電腦及週邊設備", "26": "光電",
    "27": "通信網路", "28": "電子零組件", "29": "電子通路", "30": "資訊服務",
    "31": "其他電子", "32": "文化創意", "33": "農業科技", "34": "電子商務",
    "35": "綠能環保", "36": "數位雲端", "37": "運動休閒", "38": "居家生活",
}


class DataAbort(RuntimeError):
    """官方資料日期、內容或覆蓋不符合規則時立即中止。"""


def parse_iso_date(value: str) -> date:
    try:
        parsed = date.fromisoformat(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"日期必須是 YYYY-MM-DD：{value}") from exc
    if parsed.year < 2000:
        raise argparse.ArgumentTypeError(f"拒絕可疑年份：{value}")
    return parsed


def compact(day: date) -> str:
    return day.strftime("%Y%m%d")


def slash(day: date) -> str:
    return day.strftime("%Y/%m/%d")


def date_label(day: date) -> str:
    return f"{day.isoformat()}({WEEKDAY_EN[day.weekday()]})"


def date_label_zh(day: date) -> str:
    return f"{day.isoformat()}（星期{WEEKDAY_ZH[day.weekday()]}）"


def roc_slash_to_iso(value: Any) -> str | None:
    match = re.fullmatch(r"\s*(\d{3})/(\d{2})/(\d{2})\s*", str(value or ""))
    if not match:
        return None
    return f"{int(match.group(1)) + 1911:04d}-{match.group(2)}-{match.group(3)}"


def roc_compact_to_iso(value: Any) -> str | None:
    digits = re.sub(r"\D", "", str(value or ""))
    if len(digits) != 7:
        return None
    return f"{int(digits[:3]) + 1911:04d}-{digits[3:5]}-{digits[5:7]}"


def strip_html(value: Any) -> str:
    return re.sub(r"<[^>]+>", "", str(value if value is not None else "")).strip()


def number(value: Any) -> float | None:
    raw = strip_html(value).replace(",", "").strip()
    if raw in {"", "--", "---", "X", "+", "-", "尚未公告"}:
        return None
    try:
        parsed = float(raw)
    except ValueError:
        return None
    return parsed if math.isfinite(parsed) else None


def is_common_stock(stock_id: str) -> bool:
    return bool(re.fullmatch(r"[1-9]\d{3}", stock_id))


def clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def rounded(value: float | None, digits: int = 4) -> float | None:
    return None if value is None else round(value, digits)


def atomic_write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
        temporary = Path(handle.name)
    temporary.chmod(0o644)
    temporary.replace(path)


def atomic_write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        handle.write(text)
        temporary = Path(handle.name)
    temporary.chmod(0o644)
    temporary.replace(path)


def find_table(body: dict[str, Any], title_fragment: str) -> dict[str, Any] | None:
    return next(
        (table for table in body.get("tables", []) if title_fragment in str(table.get("title", ""))),
        None,
    )


def response_date(body: dict[str, Any]) -> str | None:
    raw = re.sub(r"\D", "", str(body.get("date", "")))
    return raw if len(raw) == 8 else None


class OfficialFetcher:
    def __init__(self, cache_dir: Path, refresh: bool = False) -> None:
        self.cache_dir = cache_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.refresh = refresh
        self.sources: dict[str, dict[str, Any]] = {}

    def json(
        self,
        source: str,
        url: str,
        cache_name: str,
        validator: Callable[[Any], None] | None = None,
        max_age_seconds: int | None = None,
    ) -> Any:
        cache_path = self.cache_dir / cache_name
        cache_is_fresh = bool(
            cache_path.exists()
            and (
                max_age_seconds is None
                or time.time() - cache_path.stat().st_mtime <= max_age_seconds
            )
        )
        cache_hit = cache_is_fresh and not self.refresh
        if cache_hit:
            with cache_path.open(encoding="utf-8") as handle:
                body = json.load(handle)
            if validator:
                validator(body)
        else:
            last_error: Exception | None = None
            for attempt in range(1, 5):
                try:
                    request = urllib.request.Request(url, headers=USER_AGENT)
                    with urllib.request.urlopen(request, timeout=90) as response:
                        body = json.load(response)
                    if validator:
                        validator(body)
                    atomic_write_json(cache_path, body)
                    break
                except Exception as exc:  # urllib has several disjoint error classes
                    last_error = exc
                    if attempt == 4:
                        raise DataAbort(f"{source} 抓取／驗證失敗：{exc}") from exc
                    time.sleep(attempt * 1.5)
            else:  # pragma: no cover - defensive; loop either breaks or raises
                raise DataAbort(f"{source} 抓取失敗：{last_error}")

        self.sources[cache_name] = {
            "source": source,
            "url": url,
            "cache": str(cache_path),
            "cache_hit": cache_hit,
        }
        return body


def validate_exact_date(body: dict[str, Any], expected: date, source: str) -> None:
    actual = response_date(body)
    if actual != compact(expected):
        raise DataAbort(
            f"{source} 日期不符：期待 {date_label(expected)}，回傳 {actual or 'missing'}"
        )


def parse_twse_prices(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    table = find_table(body, "每日收盤行情")
    result: dict[str, dict[str, Any]] = {}
    for row in (table or {}).get("data", []):
        stock_id = str(row[0]).strip()
        if not is_common_stock(stock_id):
            continue
        close = number(row[8])
        if close is None:
            continue
        result[stock_id] = {
            "name": str(row[1]).strip(),
            "close": close,
            "high": number(row[6]),
            "shares": number(row[2]),
            "turnover": number(row[4]),
            "exdiv_marker": "X" in strip_html(row[9]),
        }
    return result


def parse_tpex_prices(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    table = find_table(body, "上櫃股票行情")
    result: dict[str, dict[str, Any]] = {}
    for row in (table or {}).get("data", []):
        stock_id = str(row[0]).strip()
        if not is_common_stock(stock_id):
            continue
        close = number(row[2])
        if close is None:
            continue
        result[stock_id] = {
            "name": str(row[1]).strip(),
            "close": close,
            "high": number(row[5]),
            "shares": number(row[8]),
            "turnover": number(row[9]),
            "exdiv_marker": False,
        }
    return result


def parse_twse_flows(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    for row in body.get("data", []):
        stock_id = str(row[0]).strip()
        if not is_common_stock(stock_id):
            continue
        result[stock_id] = {
            "name": str(row[1]).strip(),
            "foreign_lots": (number(row[4]) or 0.0) / 1000.0,
            "trust_lots": (number(row[10]) or 0.0) / 1000.0,
        }
    return result


def parse_tpex_flows(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    table = find_table(body, "三大法人買賣明細")
    result: dict[str, dict[str, Any]] = {}
    for row in (table or {}).get("data", []):
        stock_id = str(row[0]).strip()
        if not is_common_stock(stock_id):
            continue
        # TPEx group headings are flattened; old EP38 scanner verified idx4/idx13.
        result[stock_id] = {
            "name": str(row[1]).strip(),
            "foreign_lots": (number(row[4]) or 0.0) / 1000.0,
            "trust_lots": (number(row[13]) or 0.0) / 1000.0,
        }
    return result


def fetch_price_day(fetcher: OfficialFetcher, day: date) -> dict[str, dict[str, dict[str, Any]]] | None:
    compact_day = compact(day)
    twse_url = (
        "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX"
        f"?date={compact_day}&type=ALLBUT0999&response=json"
    )
    tpex_url = (
        "https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes"
        f"?date={urllib.parse.quote(slash(day))}&response=json"
    )
    twse = fetcher.json("TWSE MI_INDEX", twse_url, f"mi_{compact_day}.json")
    tpex = fetcher.json("TPEx dailyQuotes", tpex_url, f"tpexq_{compact_day}.json")
    twse_rows = parse_twse_prices(twse)
    tpex_rows = parse_tpex_prices(tpex)
    if not twse_rows and not tpex_rows:
        return None
    if not twse_rows or not tpex_rows:
        raise DataAbort(f"{date_label(day)} 只有單一市場行情，拒絕不完整雙市場掃描")
    validate_exact_date(twse, day, "TWSE MI_INDEX")
    validate_exact_date(tpex, day, "TPEx dailyQuotes")
    return {"上市": twse_rows, "上櫃": tpex_rows}


def fetch_flow_day(
    fetcher: OfficialFetcher, day: date
) -> dict[str, dict[str, dict[str, Any]]]:
    compact_day = compact(day)
    twse_url = (
        "https://www.twse.com.tw/rwd/zh/fund/T86"
        f"?date={compact_day}&selectType=ALLBUT0999&response=json"
    )
    tpex_url = (
        "https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade"
        f"?date={urllib.parse.quote(slash(day))}&type=Daily&response=json"
    )
    twse = fetcher.json("TWSE T86", twse_url, f"t86_{compact_day}.json")
    tpex = fetcher.json("TPEx insti/dailyTrade", tpex_url, f"tpexinsti_{compact_day}.json")
    validate_exact_date(twse, day, "TWSE T86")
    validate_exact_date(tpex, day, "TPEx insti/dailyTrade")
    twse_rows = parse_twse_flows(twse)
    tpex_rows = parse_tpex_flows(tpex)
    if not twse_rows or not tpex_rows:
        raise DataAbort(f"{date_label(day)} 法人資料未完整涵蓋上市與上櫃")
    return {"上市": twse_rows, "上櫃": tpex_rows}


def fetch_price_history(
    fetcher: OfficialFetcher,
    end: date,
    required_dates: Iterable[date],
    minimum_sessions: int = 20,
) -> dict[date, dict[str, dict[str, dict[str, Any]]]]:
    sessions: dict[date, dict[str, dict[str, dict[str, Any]]]] = {}
    cursor = end
    for _ in range(75):
        if cursor.weekday() < 5:
            data = fetch_price_day(fetcher, cursor)
            if data:
                sessions[cursor] = data
                if len(sessions) >= minimum_sessions and all(day in sessions for day in required_dates):
                    break
        cursor -= timedelta(days=1)
    missing = [date_label(day) for day in required_dates if day not in sessions]
    if missing:
        raise DataAbort(f"價格窗缺目標交易日：{', '.join(missing)}")
    if len(sessions) < minimum_sessions:
        raise DataAbort(f"月線需要 {minimum_sessions} 個交易日，實得 {len(sessions)}")
    return dict(sorted(sessions.items()))


def fetch_benchmarks(
    fetcher: OfficialFetcher, price_start: date, week_end: date
) -> dict[str, dict[str, float]]:
    months = sorted({price_start.strftime("%Y%m"), week_end.strftime("%Y%m")})
    twse_points: dict[str, float] = {}
    tpex_points: dict[str, float] = {}
    for month in months:
        query_day = week_end if month == week_end.strftime("%Y%m") else price_start
        fmt_url = (
            "https://www.twse.com.tw/exchangeReport/FMTQIK"
            f"?response=json&date={compact(query_day)}"
        )
        fmt = fetcher.json(
            "TWSE FMTQIK",
            fmt_url,
            f"fmtqik_{month}_asof_{compact(query_day)}.json",
        )
        if (response_date(fmt) or "")[:6] != month:
            raise DataAbort(f"TWSE FMTQIK 月份不符：期待 {month}，回傳 {fmt.get('date')}")
        for row in fmt.get("data", []):
            iso = roc_slash_to_iso(row[0])
            index = number(row[4])
            if iso and index is not None:
                twse_points[iso] = index

        tpex_url = (
            "https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingIndex"
            f"?date={urllib.parse.quote(slash(query_day))}&response=json"
        )
        tpex = fetcher.json(
            "TPEx tradingIndex",
            tpex_url,
            f"tpexindex_{month}_asof_{compact(query_day)}.json",
        )
        if (response_date(tpex) or "")[:6] != month:
            raise DataAbort(f"TPEx tradingIndex 月份不符：期待 {month}，回傳 {tpex.get('date')}")
        table = find_table(tpex, "日成交量值指數")
        for row in (table or {}).get("data", []):
            iso = roc_slash_to_iso(row[0])
            index = number(row[4])
            if iso and index is not None:
                tpex_points[iso] = index

    start_key, end_key = price_start.isoformat(), week_end.isoformat()
    if start_key not in twse_points or end_key not in twse_points:
        raise DataAbort(f"FMTQIK 未同時涵蓋 {date_label(price_start)} 與 {date_label(week_end)}")
    if start_key not in tpex_points or end_key not in tpex_points:
        raise DataAbort(f"TPEx 指數未同時涵蓋 {date_label(price_start)} 與 {date_label(week_end)}")
    return {
        "上市": {
            "start": twse_points[start_key],
            "end": twse_points[end_key],
            "return_pct": (twse_points[end_key] / twse_points[start_key] - 1) * 100,
        },
        "上櫃": {
            "start": tpex_points[start_key],
            "end": tpex_points[end_key],
            "return_pct": (tpex_points[end_key] / tpex_points[start_key] - 1) * 100,
        },
    }


def fetch_company_maps(fetcher: OfficialFetcher) -> dict[str, dict[str, dict[str, str]]]:
    twse_url = "https://openapi.twse.com.tw/v1/opendata/t187ap03_L"
    tpex_url = "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O"
    twse = fetcher.json(
        "TWSE company profile", twse_url, "twse_ind.json", max_age_seconds=21_600
    )
    tpex = fetcher.json(
        "TPEx company profile", tpex_url, "tpex_ind.json", max_age_seconds=21_600
    )
    return {
        "上市": {
            str(row.get("公司代號", "")).strip(): {
                "name": str(row.get("公司簡稱", "")).strip(),
                "industry_code": str(row.get("產業別", "")).strip(),
            }
            for row in twse
            if is_common_stock(str(row.get("公司代號", "")).strip())
        },
        "上櫃": {
            str(row.get("SecuritiesCompanyCode", "")).strip(): {
                "name": str(row.get("CompanyAbbreviation") or row.get("CompanyName") or "").strip(),
                "industry_code": str(row.get("SecuritiesIndustryCode", "")).strip(),
            }
            for row in tpex
            if is_common_stock(str(row.get("SecuritiesCompanyCode", "")).strip())
        },
    }


def fetch_corporate_actions(
    fetcher: OfficialFetcher, price_start: date, week_end: date
) -> tuple[dict[str, tuple[float, float]], dict[str, list[dict[str, Any]]]]:
    twse_url = "https://openapi.twse.com.tw/v1/opendata/t187ap45_L"
    tpex_url = "https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost"
    listed_rows = fetcher.json(
        "TWSE dividend allocation", twse_url, "twse_div.json", max_age_seconds=21_600
    )
    tpex_rows = fetcher.json(
        "TPEx ex-right/ex-dividend", tpex_url, "tpex_prepost.json", max_age_seconds=21_600
    )
    listed_amounts: dict[str, tuple[float, float]] = {}
    for row in listed_rows:
        stock_id = str(row.get("公司代號", "")).strip()
        if not is_common_stock(stock_id):
            continue
        cash = sum(
            number(row.get(field)) or 0.0
            for field in (
                "股東配發-盈餘分配之現金股利(元/股)",
                "股東配發-法定盈餘公積發放之現金(元/股)",
                "股東配發-資本公積發放之現金(元/股)",
            )
        )
        stock_ratio = sum(
            number(row.get(field)) or 0.0
            for field in (
                "股東配發-盈餘轉增資配股(元/股)",
                "股東配發-法定盈餘公積轉增資配股(元/股)",
                "股東配發-資本公積轉增資配股(元/股)",
            )
        ) / 10.0
        if cash > 0 or stock_ratio > 0:
            listed_amounts[stock_id] = (cash, stock_ratio)

    tpex_events: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in tpex_rows:
        iso = roc_compact_to_iso(row.get("ExRrightsExDividendDate"))
        if not iso:
            continue
        event_day = date.fromisoformat(iso)
        if not (price_start < event_day <= week_end):
            continue
        stock_id = str(row.get("SecuritiesCompanyCode", "")).strip()
        if not is_common_stock(stock_id):
            continue
        tpex_events[stock_id].append({
            "date": date_label(event_day),
            "cash_dividend": number(row.get("CashDividend")) or 0.0,
            "stock_dividend_ratio": number(row.get("StockDividendRatio")) or 0.0,
            "source": "TPEx tpex_exright_prepost",
        })
    return listed_amounts, dict(tpex_events)


def load_history(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {
            "schema_version": 1,
            "rule_version": RULE_VERSION,
            "called_in": {},
            "weeks": [],
        }
    with path.open(encoding="utf-8") as handle:
        history = json.load(handle)
    if not isinstance(history.get("called_in", {}), dict) or not isinstance(history.get("weeks", []), list):
        raise DataAbort(f"history schema 不合法：{path}")
    return history


def latest_history_week(history: dict[str, Any], week_end: date) -> dict[str, Any] | None:
    prior = [
        week for week in history.get("weeks", [])
        if str(week.get("week_end", "")) < week_end.isoformat()
    ]
    return max(prior, key=lambda week: str(week.get("week_end", "")), default=None)


def called_entries(history: dict[str, Any], stock_id: str) -> list[dict[str, Any]]:
    raw = history.get("called_in", {}).get(stock_id, [])
    if isinstance(raw, dict):
        raw = [raw]
    return [entry for entry in raw if isinstance(entry, dict)]


def sign_streak(values: list[float]) -> int:
    if not values or values[-1] == 0:
        return 0
    positive = values[-1] > 0
    count = 0
    for value in reversed(values):
        if value == 0 or (value > 0) != positive:
            break
        count += 1
    return count if positive else -count


def md_signed(value: float | None, digits: int = 1, suffix: str = "") -> str:
    if value is None:
        return "n/a"
    sign = "+" if value > 0 else ("−" if value < 0 else "")
    return f"{sign}{abs(value):,.{digits}f}{suffix}"


def ranking_view(evidence: dict[str, Any]) -> dict[str, Any]:
    metrics = evidence["metrics"]
    status = evidence["status"]
    return {
        "stock_id": evidence["stock_id"],
        "name": evidence["name"],
        "market": evidence["market"],
        "industry": evidence["industry"],
        "status": status["label"],
        "called_in_status": status["called_in_status"],
        "called_in_label": status["called_in_label"],
        "price_state": metrics["price_state"],
        "display_bucket": metrics["display_bucket"],
        "foreign_lots": metrics["foreign_lots"],
        "trust_lots": metrics["trust_lots"],
        "previous_total_buy_lots": status["previous_total_buy_lots"],
        "adjusted_return_pct": metrics["adjusted_return_pct"],
        "excess_pct_points": metrics["excess_pct_points"],
        "raw_lane_score": metrics["raw_lane_score"],
        "display_score": metrics["display_score"],
        "trigger_streak_weeks": status["trigger_streak_weeks"],
        "last_day_fading": status["last_day_fading"],
    }


def build_markdown(result: dict[str, Any]) -> str:
    metadata = result["metadata"]
    lines = [
        f"# EP{metadata['episode']} 誰先表態 v2 掃描",
        "",
        f"> 法人窗：{metadata['week_start_zh']}–{metadata['week_end_zh']}；"
        f"價格窗：{metadata['price_start_zh']}→{metadata['week_end_zh']}。",
        f"> 規則唯一權威：`{metadata['rule_source']}` docstring（{metadata['rule_version']}）。",
        "",
        "## 市場 regime",
        "",
        "| 市場 | 基準報酬 | regime | 普通股 evidence | 觸發數 |",
        "|---|---:|---|---:|---:|",
    ]
    for market in ("上市", "上櫃"):
        market_result = result["market_summary"][market]
        lines.append(
            f"| {market} | {md_signed(market_result['benchmark_return_pct'], 2, '%')} | "
            f"{market_result['regime']} | {market_result['evidence_count']} | "
            f"{market_result['trigger_count']} |"
        )

    def ranking_section(title: str, entries: list[dict[str, Any]]) -> None:
        lines.extend([
            "", f"## {title}", "",
            "| 股 | 標籤 | 外資／投信（張） | R／excess | 分數 | 開獎連結 |",
            "|---|---|---:|---:|---:|---|",
        ])
        if not entries:
            lines.append("| — | 本格無合格股 | — | — | — | — |")
            return
        for row in entries:
            called = row["called_in_label"] or "—"
            lines.append(
                f"| {row['name']} {row['stock_id']} | {row['status']} | "
                f"{md_signed(row['foreign_lots'], 0)}／{md_signed(row['trust_lots'], 0)} | "
                f"{md_signed(row['adjusted_return_pct'], 2, '%')}／"
                f"{md_signed(row['excess_pct_points'], 2, 'pp')} | "
                f"{row['display_score']:.2f} | {called} |"
            )

    ranking_section("埋伏主榜", result["main_ranking"])
    ranking_section("已發動榜", result["expressed_ranking"])

    lines.extend([
        "", "## Overflow 卡面小字區", "",
        "| 代號 | status pill | 原因 |",
        "|---|---|---|",
    ])
    if result["overflow_display"]:
        for row in result["overflow_display"]:
            lines.append(
                f"| {row['stock_id']} | {row['status_pill']} | {row['reason']} |"
            )
    else:
        lines.append("| — | — | 無 |")

    lines.extend([
        "", "## Overflow 完整明細", "",
        "| 股 | 原格 | 原因 | display score |",
        "|---|---|---|---:|",
    ])
    if result["overflow"]:
        for row in result["overflow"]:
            lines.append(
                f"| {row['name']} {row['stock_id']} | {row['display_bucket']} | "
                f"{row['overflow_reason']} | {row['display_score']:.2f} |"
            )
    else:
        lines.append("| — | — | 無 | — |")

    lines.extend([
        "", "## 退場名單", "",
        "| 股 | 退場規則 | 本週外資／投信 | 收盤／月線 |",
        "|---|---|---:|---:|",
    ])
    if result["exits"]:
        for row in result["exits"]:
            reason = "；".join(item["label"] for item in row["exit_reasons"])
            lines.append(
                f"| {row['name']} {row['stock_id']} | {reason} | "
                f"{md_signed(row['foreign_lots'], 0)}／{md_signed(row['trust_lots'], 0)} | "
                f"{md_signed(row['end_close'], 2)}／{md_signed(row['ma20'], 2)} |"
            )
    else:
        lines.append("| — | 無退場 | — | — |")

    lines.extend([
        "", "## 誠實邊界", "",
        "- 法人資料只能證明官方淨買賣超，不能識別主動選股、ETF 配置、卡息或避險動機。",
        "- 完整逐檔 gate、日別買量、價量、月線、除權息與來源 URL 均在同目錄 `biaotai-scan.json`。",
        "- `called_in` 只建立開獎連結，不參與 eligibility、raw score 或續週判定。",
        "",
    ])
    return "\n".join(lines)


def parse_args() -> argparse.Namespace:
    repo_root = Path(__file__).resolve().parents[4]
    parser = argparse.ArgumentParser(description="誰先表態 v2 雙市場常設掃描器")
    parser.add_argument("--episode", type=int, required=True, help="輸出 episode 編號，例如 38")
    parser.add_argument("--week-start", type=parse_iso_date, required=True, help="法人週窗起日 YYYY-MM-DD")
    parser.add_argument("--week-end", type=parse_iso_date, required=True, help="法人週窗末日 YYYY-MM-DD")
    parser.add_argument("--price-start", type=parse_iso_date, required=True, help="週報酬基期交易日 YYYY-MM-DD")
    parser.add_argument(
        "--history",
        type=Path,
        default=Path(__file__).resolve().with_name("biaotai-history.json"),
        help="歷史榜單 JSON",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        help="預設 docs/self-media/podcast/ep<N>",
    )
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=repo_root / ".tmp" / "biaotai-cache",
        help="官方 JSON cache 目錄",
    )
    parser.add_argument("--refresh", action="store_true", help="忽略 cache，重抓官方資料")
    parser.add_argument("--no-history-write", action="store_true", help="驗證用：不更新 history")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if args.episode <= 0:
        raise DataAbort("episode 必須是正整數")
    if not (args.price_start < args.week_start <= args.week_end):
        raise DataAbort("日期必須滿足 price-start < week-start <= week-end")
    output_dir = args.output_dir or Path(__file__).resolve().parent.parent / f"ep{args.episode}"
    fetcher = OfficialFetcher(args.cache_dir.resolve(), refresh=args.refresh)
    history_path = args.history.resolve()
    history = load_history(history_path)

    required_price_dates = {args.price_start, args.week_end}
    price_history = fetch_price_history(fetcher, args.week_end, required_price_dates)
    trading_days = [
        day for day in price_history
        if args.week_start <= day <= args.week_end
    ]
    if not trading_days or trading_days[-1] != args.week_end:
        raise DataAbort(f"法人窗未涵蓋目標末日 {date_label(args.week_end)}")
    flow_by_day = {day: fetch_flow_day(fetcher, day) for day in trading_days}
    benchmarks = fetch_benchmarks(fetcher, args.price_start, args.week_end)
    companies = fetch_company_maps(fetcher)
    listed_dividends, tpex_events = fetch_corporate_actions(
        fetcher, args.price_start, args.week_end
    )

    previous_week = latest_history_week(history, args.week_end)
    previous_signals = {
        row["stock_id"]: row
        for row in (previous_week or {}).get("signals", [])
        if row.get("trigger") and not row.get("exited")
    }

    end_prices = price_history[args.week_end]
    start_prices = price_history[args.price_start]
    evidence: list[dict[str, Any]] = []
    market_summary = {
        market: {
            "benchmark_start": rounded(benchmarks[market]["start"], 2),
            "benchmark_end": rounded(benchmarks[market]["end"], 2),
            "benchmark_return_pct": rounded(benchmarks[market]["return_pct"], 6),
            "regime": "修正週" if benchmarks[market]["return_pct"] < -3 else "正常週",
            "regime_rule": "對應市場基準週跌幅 < -3%",
            "evidence_count": 0,
            "trigger_count": 0,
        }
        for market in ("上市", "上櫃")
    }

    for market in ("上市", "上櫃"):
        stock_ids = sorted(end_prices[market])
        for stock_id in stock_ids:
            end_row = end_prices[market][stock_id]
            start_row = start_prices[market].get(stock_id)
            if not start_row:
                continue
            company = companies[market].get(stock_id, {})
            industry_code = company.get("industry_code") or "unknown"
            industry = INDUSTRY_NAMES.get(industry_code, f"產業代碼 {industry_code}")

            daily_flows = []
            foreign_values: list[float] = []
            trust_values: list[float] = []
            week_price_rows = []
            for day in trading_days:
                price_row = price_history[day][market].get(stock_id)
                flow_row = flow_by_day[day][market].get(stock_id, {})
                foreign = float(flow_row.get("foreign_lots", 0.0))
                trust = float(flow_row.get("trust_lots", 0.0))
                foreign_values.append(foreign)
                trust_values.append(trust)
                daily_flows.append({
                    "date": date_label(day),
                    "foreign_lots": rounded(foreign, 3),
                    "trust_lots": rounded(trust, 3),
                })
                if price_row:
                    week_price_rows.append((day, price_row))

            foreign_lots = sum(foreign_values)
            trust_lots = sum(trust_values)
            total_buy_lots = foreign_lots + trust_lots
            recent2_foreign = sum(foreign_values[-2:])
            recent2_trust = sum(trust_values[-2:])
            avg_daily_volume_lots = sum(
                (row.get("shares") or 0.0) / 1000.0 for _, row in week_price_rows
            ) / len(trading_days)
            avg_daily_turnover = sum(
                row.get("turnover") or 0.0 for _, row in week_price_rows
            ) / len(trading_days)
            q = (
                min(foreign_lots / avg_daily_volume_lots, trust_lots / avg_daily_volume_lots)
                if avg_daily_volume_lots > 0
                else None
            )

            corporate_actions: list[dict[str, Any]] = []
            corporate_action_verified = True
            if market == "上市":
                marked_days = [
                    day for day, row in week_price_rows if row.get("exdiv_marker")
                ]
                if marked_days:
                    amount = listed_dividends.get(stock_id)
                    if amount is None:
                        corporate_action_verified = False
                        for marked_day in marked_days:
                            corporate_actions.append({
                                "date": date_label(marked_day),
                                "source": "TWSE MI_INDEX X",
                                "amount_status": "missing",
                            })
                    else:
                        cash, stock_ratio = amount
                        for marked_day in marked_days:
                            corporate_actions.append({
                                "date": date_label(marked_day),
                                "cash_dividend": cash,
                                "stock_dividend_ratio": stock_ratio,
                                "source": "TWSE MI_INDEX X + t187ap45_L",
                            })
            else:
                corporate_actions.extend(tpex_events.get(stock_id, []))

            cash_total = sum(float(item.get("cash_dividend", 0.0)) for item in corporate_actions)
            stock_ratio_total = sum(
                float(item.get("stock_dividend_ratio", 0.0)) for item in corporate_actions
            )
            start_close = float(start_row["close"])
            end_close = float(end_row["close"])
            raw_return = (end_close / start_close - 1) * 100
            adjusted_return = (
                (end_close * (1 + stock_ratio_total) + cash_total) / start_close - 1
            ) * 100
            benchmark_return = float(benchmarks[market]["return_pct"])
            alpha = adjusted_return - benchmark_return
            regime = market_summary[market]["regime"]

            flow_abs_pass = foreign_lots >= 500 and trust_lots >= 500
            q_pass = q is not None and q >= 0.02
            recent2_pass = recent2_foreign > 0 and recent2_trust > 0
            liquidity_pass = avg_daily_turnover >= 50_000_000
            price_floor_pass = end_close >= 5
            if regime == "修正週":
                threshold = -6.0 if market == "上櫃" else -2.0
                price_gate_pass = alpha > threshold
                price_gate_detail = f"excess>{threshold:+.0f}pp"
            else:
                price_gate_pass = raw_return <= 2.0 or alpha > 5.0
                price_gate_detail = "raw R<=+2% or excess>+5pp"

            base_trigger = all((
                flow_abs_pass,
                q_pass,
                recent2_pass,
                liquidity_pass,
                price_floor_pass,
                corporate_action_verified,
                price_gate_pass,
            ))
            c_score = clamp((q or 0.0) / 0.25)
            a_score = clamp((alpha - 2.0) / 8.0)
            u_score = clamp((8.0 - adjusted_return) / 8.0)
            m_score = clamp(adjusted_return / 8.0)
            latent_score = 100 * c_score * a_score * u_score
            expressed_score = 100 * c_score * a_score * m_score
            if raw_return <= 3:
                price_state = "latent"
                display_bucket = "latent"
            elif raw_return <= 8:
                price_state = "building"
                display_bucket = "latent" if latent_score >= expressed_score else "expressed"
            else:
                price_state = "expressed"
                display_bucket = "expressed"
            raw_lane_score = latent_score if display_bucket == "latent" else expressed_score

            closes = [
                (day, price_history[day][market][stock_id]["close"])
                for day in price_history
                if stock_id in price_history[day][market]
            ]
            closes = closes[-20:]
            # MA20 必須用除權息還原價（2026-07-25 修）。原本直接平均 raw close，
            # 若窗內有除息，除息前那幾天的價格含股息、月線被墊高 → 假跌破 → exit_4 誤殺。
            # 實證：遠東新 1402（7/14 除息 1.25）raw MA20 27.8625 但還原後 27.175，
            # 收盤 27.35 其實在月線上，卻被判破月線硬退。
            ma20_dividends: list[dict[str, Any]] = []
            window_labels = {date_label(day) for day, _ in closes}
            if market == "上市":
                # 上市靠 MI_INDEX 的 X 旗標逐日標記
                for day, _ in closes:
                    row = price_history[day][market].get(stock_id) or {}
                    if not row.get("exdiv_marker"):
                        continue
                    amount = listed_dividends.get(stock_id)
                    ma20_dividends.append(
                        {
                            "date": date_label(day),
                            "cash": float(amount[0]) if amount is not None else None,
                        }
                    )
            else:
                # 上櫃沒有 X 旗標（exdiv_marker 恆 False），改用 tpex_exright_prepost 的日期比對
                for ev in tpex_events.get(stock_id, []):
                    if ev.get("date") in window_labels:
                        ma20_dividends.append(
                            {"date": ev["date"], "cash": float(ev.get("cash_dividend", 0.0))}
                        )
            ma20_adjust_verified = all(x["cash"] is not None for x in ma20_dividends)
            if closes and len(closes) == 20:
                adjusted_closes = []
                for day, value in closes:
                    label = date_label(day)
                    # 該日之後（含）才發生的除息，要從當日價格扣掉
                    later_cash = sum(
                        x["cash"] or 0.0 for x in ma20_dividends if x["date"] > label
                    )
                    adjusted_closes.append(value - later_cash)
                ma20 = sum(adjusted_closes) / 20
            else:
                ma20 = None
            week_high = max(
                (row.get("high") or row["close"] for _, row in week_price_rows),
                default=end_close,
            )

            previous = previous_signals.get(stock_id)
            previous_streak = int((previous or {}).get("trigger_streak_weeks", 0))
            attempted_streak = previous_streak + 1 if previous else 1
            no_new_week_high = bool(
                previous
                and previous.get("week_high") is not None
                and week_high <= float(previous["week_high"])
            )
            exit_reasons: list[dict[str, str]] = []
            if previous:
                if foreign_lots < 0 or trust_lots < 0 or not (flow_abs_pass and q_pass and recent2_pass):
                    exit_reasons.append({
                        "rule": "exit_1_signal_reversed_or_failed",
                        "label": "外資投信雙買訊號翻轉／失效",
                    })
                if (
                    previous.get("price_state") == "expressed"
                    and price_state == "latent"
                    and previous.get("end_close") is not None
                    and end_close < float(previous["end_close"])
                ):
                    exit_reasons.append({
                        "rule": "exit_2_expressed_back_to_latent",
                        "label": "已發動跌回埋伏格（表態失敗）",
                    })
                if attempted_streak >= 4 and no_new_week_high:
                    exit_reasons.append({
                        "rule": "exit_3_week4_no_new_high",
                        "label": "第4週仍未創高",
                    })
                if ma20 is not None and end_close < ma20:
                    exit_reasons.append({
                        "rule": "exit_4_below_ma20",
                        "label": "破月線硬退",
                    })
                if not base_trigger and not exit_reasons:
                    exit_reasons.append({
                        "rule": "exit_1_signal_reversed_or_failed",
                        "label": "入榜訊號失效",
                    })

            exited = bool(exit_reasons)
            trigger = base_trigger and not exited
            previous_total_buy = (
                float(previous.get("total_buy_lots", 0.0)) if previous else None
            )
            buy_decay = bool(
                previous
                and previous_total_buy is not None
                and previous_total_buy > 0
                and total_buy_lots < previous_total_buy * 0.5
            )
            week3_no_high_decay = bool(previous and attempted_streak >= 3 and no_new_week_high)
            if trigger and previous and (buy_decay or week3_no_high_decay):
                status_label = "續訊號・衰退（非加碼建議）"
            elif trigger and previous:
                status_label = f"續訊號・第 {min(attempted_streak, 3)} 週（非加碼建議）"
            elif trigger:
                status_label = "新訊號"
            elif exited:
                status_label = "退場"
            else:
                status_label = "未觸發"

            display_weeks = min(attempted_streak, 3) if previous else 1
            display_score = raw_lane_score * (0.85 ** (display_weeks - 1))
            prior_calls = called_entries(history, stock_id)
            latest_call = max(prior_calls, key=lambda item: int(item.get("episode", 0)), default=None)
            called_in_status = "已點名開獎" if latest_call else None
            chase_warning = bool(latest_call and price_state == "expressed" and alpha > 15)
            called_in_label = None
            if latest_call:
                realized = " 兌現" if chase_warning else ""
                warning = "・已表態完・追高別上" if chase_warning else ""
                called_in_label = (
                    f"EP{latest_call.get('episode')} 已點名開獎・本週 "
                    f"{adjusted_return:+.1f}%{realized}{warning}"
                )
            last_day_fading = foreign_values[-1] < 0 or trust_values[-1] < 0

            row = {
                "stock_id": stock_id,
                "name": company.get("name") or end_row.get("name") or stock_id,
                "market": market,
                "industry_code": industry_code,
                "industry": industry,
                "source_dates": {
                    "price_start": date_label(args.price_start),
                    "week_start": date_label(args.week_start),
                    "week_end": date_label(args.week_end),
                    "trading_days": [date_label(day) for day in trading_days],
                },
                "daily_institutional": daily_flows,
                "price": {
                    "start_close": rounded(start_close, 4),
                    "end_close": rounded(end_close, 4),
                    "week_high": rounded(week_high, 4),
                    "ma20": rounded(ma20, 4),
                    "ma20_basis": "除權息還原",
                    "ma20_dividends_in_window": ma20_dividends,
                    "ma20_adjust_verified": ma20_adjust_verified,
                    "ma20_dates": [date_label(day) for day, _ in closes],
                    "below_ma20": bool(ma20 is not None and end_close < ma20),
                    "raw_return_pct": rounded(raw_return, 6),
                    "adjusted_return_pct": rounded(adjusted_return, 6),
                    "corporate_actions": corporate_actions,
                    "corporate_action_verified": corporate_action_verified,
                },
                "benchmark": {
                    "name": "加權價指數 FMTQIK" if market == "上市" else "櫃買價指數 tradingIndex",
                    "return_pct": rounded(benchmark_return, 6),
                    "regime": regime,
                },
                "metrics": {
                    "foreign_lots": rounded(foreign_lots, 3),
                    "trust_lots": rounded(trust_lots, 3),
                    "total_buy_lots": rounded(total_buy_lots, 3),
                    "foreign_streak_days": sign_streak(foreign_values),
                    "trust_streak_days": sign_streak(trust_values),
                    "recent2_foreign_lots": rounded(recent2_foreign, 3),
                    "recent2_trust_lots": rounded(recent2_trust, 3),
                    "avg_daily_volume_lots": rounded(avg_daily_volume_lots, 3),
                    "avg_daily_turnover_ntd": rounded(avg_daily_turnover, 0),
                    "q_weaker_side_over_adv": rounded(q, 6),
                    "raw_return_pct": rounded(raw_return, 6),
                    "adjusted_return_pct": rounded(adjusted_return, 6),
                    "excess_pct_points": rounded(alpha, 6),
                    "C": rounded(c_score, 6),
                    "A": rounded(a_score, 6),
                    "U": rounded(u_score, 6),
                    "M": rounded(m_score, 6),
                    "latent_score": rounded(latent_score, 4),
                    "expressed_score": rounded(expressed_score, 4),
                    "raw_lane_score": rounded(raw_lane_score, 4),
                    "display_score": rounded(display_score, 4),
                    "price_state": price_state,
                    "display_bucket": display_bucket,
                },
                "gates": {
                    "foreign_at_least_500": foreign_lots >= 500,
                    "trust_at_least_500": trust_lots >= 500,
                    "q_at_least_0_02": q_pass,
                    "recent2_both_positive": recent2_pass,
                    "liquidity_at_least_50m": liquidity_pass,
                    "close_at_least_5": price_floor_pass,
                    "corporate_action_verified": corporate_action_verified,
                    "regime_price_gate": price_gate_pass,
                    "regime_price_gate_detail": price_gate_detail,
                    "base_trigger": base_trigger,
                },
                "history": {
                    "previous_week_end": (previous_week or {}).get("week_end"),
                    "previous_signal": previous,
                    "called_in": prior_calls,
                },
                "status": {
                    "trigger": trigger,
                    "label": status_label,
                    "trigger_streak_weeks": attempted_streak if trigger else 0,
                    "display_week_number": display_weeks if trigger else None,
                    "buy_decay_below_50pct": buy_decay,
                    "week3_no_new_high_decay": week3_no_high_decay,
                    "previous_total_buy_lots": rounded(previous_total_buy, 3),
                    "last_day_fading": last_day_fading,
                    "called_in_status": called_in_status,
                    "called_in_label": called_in_label,
                    "chase_warning": "已表態完・追高別上" if chase_warning else None,
                    "exit_reasons": exit_reasons,
                },
            }
            evidence.append(row)
            market_summary[market]["evidence_count"] += 1
            if trigger:
                market_summary[market]["trigger_count"] += 1

    candidates = [row for row in evidence if row["status"]["trigger"]]
    latent_candidates = sorted(
        (row for row in candidates if row["metrics"]["display_bucket"] == "latent"),
        key=lambda row: (-row["metrics"]["display_score"], -row["metrics"]["raw_lane_score"], row["stock_id"]),
    )
    expressed_candidates = sorted(
        (row for row in candidates if row["metrics"]["display_bucket"] == "expressed"),
        key=lambda row: (-row["metrics"]["display_score"], -row["metrics"]["raw_lane_score"], row["stock_id"]),
    )
    sector_counts: dict[str, int] = defaultdict(int)
    selected: dict[str, list[dict[str, Any]]] = {"latent": [], "expressed": []}
    overflow: list[dict[str, Any]] = []
    for bucket, rows, capacity in (
        ("latent", latent_candidates, 3),
        ("expressed", expressed_candidates, 2),
    ):
        for row in rows:
            projection = ranking_view(row)
            sector_key = row["industry_code"]
            if sector_counts[sector_key] >= 2:
                projection["overflow_reason"] = "same_industry_cap"
                overflow.append(projection)
            elif len(selected[bucket]) >= capacity:
                projection["overflow_reason"] = "lane_capacity"
                overflow.append(projection)
            else:
                sector_counts[sector_key] += 1
                selected[bucket].append(projection)

    exits = []
    for row in evidence:
        if not row["status"]["exit_reasons"]:
            continue
        exits.append({
            "stock_id": row["stock_id"],
            "name": row["name"],
            "market": row["market"],
            "foreign_lots": row["metrics"]["foreign_lots"],
            "trust_lots": row["metrics"]["trust_lots"],
            "end_close": row["price"]["end_close"],
            "ma20": row["price"]["ma20"],
            "exit_reasons": row["status"]["exit_reasons"],
        })

    overflow_display = [
        {
            "stock_id": row["stock_id"],
            "status_pill": row["status"],
            "reason": "席次讓位",
        }
        for row in overflow[:3]
    ]

    generated_at = datetime.now(ZoneInfo("Asia/Taipei")).isoformat(timespec="seconds")
    regression_checks: list[dict[str, Any]] = []
    if (
        args.episode == 38
        and args.week_start == date(2026, 7, 13)
        and args.week_end == date(2026, 7, 17)
        and args.price_start == date(2026, 7, 9)
    ):
        by_id = {row["stock_id"]: row for row in evidence}
        fixture_checks = (
            (
                "6505_expressed_called_in",
                "6505 trigger=true、display_bucket=expressed、已點名開獎並顯示追高別上",
                bool(
                    by_id.get("6505", {}).get("status", {}).get("trigger")
                    and by_id.get("6505", {}).get("metrics", {}).get("display_bucket") == "expressed"
                    and by_id.get("6505", {}).get("status", {}).get("called_in_status") == "已點名開獎"
                    and "已表態完・追高別上"
                    in (by_id.get("6505", {}).get("status", {}).get("called_in_label") or "")
                ),
            ),
            (
                "2892_latent_continuation_week2",
                "2892 trigger=true、display_bucket=latent、續訊號第2週（非加碼建議）",
                bool(
                    by_id.get("2892", {}).get("status", {}).get("trigger")
                    and by_id.get("2892", {}).get("metrics", {}).get("display_bucket") == "latent"
                    and by_id.get("2892", {}).get("status", {}).get("trigger_streak_weeks") == 2
                    and by_id.get("2892", {}).get("status", {}).get("label")
                    == "續訊號・第 2 週（非加碼建議）"
                ),
            ),
            (
                "2892_overflow_display_visible",
                "2892 位於最多3檔的 overflow_display，且只列代號、status pill、席次讓位",
                bool(
                    len(overflow_display) <= 3
                    and any(
                        row == {
                            "stock_id": "2892",
                            "status_pill": "續訊號・第 2 週（非加碼建議）",
                            "reason": "席次讓位",
                        }
                        for row in overflow_display
                    )
                ),
            ),
        )
        regression_checks = [
            {"id": check_id, "expected": expected, "result": "PASS" if passed else "FAIL"}
            for check_id, expected, passed in fixture_checks
        ]
        failures = [check["id"] for check in regression_checks if check["result"] != "PASS"]
        if failures:
            raise DataAbort(f"EP38 v2 regression failed：{', '.join(failures)}")

    result = {
        "schema_version": 1,
        "metadata": {
            "episode": args.episode,
            "rule_version": RULE_VERSION,
            "rule_source": "docs/self-media/podcast/tools/scan_biaotai.py",
            "generated_at_asia_taipei": generated_at,
            "week_start": date_label(args.week_start),
            "week_end": date_label(args.week_end),
            "price_start": date_label(args.price_start),
            "week_start_zh": date_label_zh(args.week_start),
            "week_end_zh": date_label_zh(args.week_end),
            "price_start_zh": date_label_zh(args.price_start),
            "trading_days": [date_label(day) for day in trading_days],
            "history_path": str(history_path),
            "history_previous_week_end": (previous_week or {}).get("week_end"),
        },
        "market_summary": market_summary,
        "main_ranking": selected["latent"],
        "expressed_ranking": selected["expressed"],
        "overflow_display": overflow_display,
        "overflow": overflow,
        "exits": exits,
        "evidence": evidence,
        "sources": sorted(fetcher.sources.values(), key=lambda item: item["cache"]),
        "validation": {
            "official_date_gate": "PASS",
            "target_year": args.week_end.year,
            "dual_market_price": "PASS",
            "dual_market_institutional": "PASS",
            "ma20_sessions": 20,
            "history_operation": "skipped" if args.no_history_write else "upsert",
            "regression_fixture": "EP38-v2" if regression_checks else None,
            "regression_checks": regression_checks,
        },
    }

    output_json = output_dir.resolve() / "biaotai-scan.json"
    output_markdown = output_dir.resolve() / "biaotai-scan.md"
    atomic_write_json(output_json, result)
    atomic_write_text(output_markdown, build_markdown(result))

    if not args.no_history_write:
        signal_rows = []
        for row in evidence:
            if not row["gates"]["base_trigger"] and not row["status"]["exit_reasons"]:
                continue
            signal_rows.append({
                "stock_id": row["stock_id"],
                "name": row["name"],
                "market": row["market"],
                "industry_code": row["industry_code"],
                "trigger": row["status"]["trigger"],
                "exited": bool(row["status"]["exit_reasons"]),
                "exit_reasons": row["status"]["exit_reasons"],
                "foreign_lots": row["metrics"]["foreign_lots"],
                "trust_lots": row["metrics"]["trust_lots"],
                "total_buy_lots": row["metrics"]["total_buy_lots"],
                "adjusted_return_pct": row["metrics"]["adjusted_return_pct"],
                "excess_pct_points": row["metrics"]["excess_pct_points"],
                "price_state": row["metrics"]["price_state"],
                "display_bucket": row["metrics"]["display_bucket"],
                "raw_lane_score": row["metrics"]["raw_lane_score"],
                "display_score": row["metrics"]["display_score"],
                "status_label": row["status"]["label"],
                "trigger_streak_weeks": row["status"]["trigger_streak_weeks"],
                "week_high": row["price"]["week_high"],
                "end_close": row["price"]["end_close"],
                "ma20": row["price"]["ma20"],
                "called_in_status": row["status"]["called_in_status"],
                "called_in_label": row["status"]["called_in_label"],
            })
        week_record = {
            "episode": args.episode,
            "rule_version": RULE_VERSION,
            "week_start": args.week_start.isoformat(),
            "week_start_label": date_label(args.week_start),
            "week_end": args.week_end.isoformat(),
            "week_end_label": date_label(args.week_end),
            "price_start": args.price_start.isoformat(),
            "price_start_label": date_label(args.price_start),
            "generated_at_asia_taipei": generated_at,
            "main_ranking": [row["stock_id"] for row in selected["latent"]],
            "expressed_ranking": [row["stock_id"] for row in selected["expressed"]],
            "overflow": [row["stock_id"] for row in overflow],
            "signals": signal_rows,
            "output_json": str(output_json),
        }
        history["schema_version"] = 1
        history["rule_version"] = RULE_VERSION
        history.setdefault("called_in", {})
        weeks = [
            week for week in history.get("weeks", [])
            if not (
                int(week.get("episode", -1)) == args.episode
                and week.get("week_start") == args.week_start.isoformat()
                and week.get("week_end") == args.week_end.isoformat()
            )
        ]
        weeks.append(week_record)
        history["weeks"] = sorted(weeks, key=lambda week: (week.get("week_end", ""), week.get("episode", 0)))
        atomic_write_json(history_path, history)

    print(f"[PASS] {RULE_VERSION} {date_label(args.week_start)}..{date_label(args.week_end)}")
    print(f"[saved] {output_json}")
    print(f"[saved] {output_markdown}")
    if not args.no_history_write:
        print(f"[history upsert] {history_path}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except DataAbort as exc:
        print(f"ABORT: {exc}", file=sys.stderr)
        raise SystemExit(2)
