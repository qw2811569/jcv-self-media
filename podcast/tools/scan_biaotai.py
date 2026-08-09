#!/usr/bin/env python3
"""「誰先表態」常設掃描器。

規則版本：v4 2026-08-09（Round 6 定案 + Round 7 主持人 ④ 席次裁定）。
①②、標籤與退場的合議出處：`.tmp/shorts-analysis/trio-review.md` 的
「誰先表態機制修正」三節，以及 `.tmp/shorts-analysis/qwen-biaotai-out.md`。
③④由主持人於 2026-08-09 定案。文件只引用本 docstring；規則以本檔實作為
唯一權威。

完整規則：

1. 資料與宇宙
   - 上市法人用 TWSE T86；上櫃法人用 TPEx insti/dailyTrade。外資、投信
     都由股換算為張，逐日保留後再算週合計與最後兩日合計。
   - 價量用 TWSE MI_INDEX、TPEx dailyQuotes；上市對加權 FMTQIK、上櫃
     對櫃買 tradingIndex。只收四碼普通股，收盤至少 5 元、週日均成交額
     至少新台幣 0.5 億元。
   - 除權息用上市 TWT49U/TWT49UDetail、上櫃 tpex_exright_prepost 逐事件還原；
     MI_INDEX 的 X 只是無比價記號，不得把停牌後恢復交易誤當除權息。
     所有日期由 YYYY-MM-DD 經 datetime 轉換，禁止手算時間戳。

2. ①②雙買訊號（節目是否講過不參與 eligibility）
   - ①（raw price stage <=3%）：弱側股本比 >=0.02%、弱側名目金額
     >=NT$1,000 萬，取代 F/T 各 500 張；q>=0.02 與最後兩個交易日
     recent2_F>0、recent2_T>0 不動。股本比只用 TWSE
     `已發行普通股數或TDR原股發行股數`／TPEx `IssueShares`，缺值 ABORT。
   - ②（raw price stage >3%）：F>=500 張、T>=500 張，完全不動。門檻依
     raw price stage 選，不依 building 最後落在哪個 display bucket 選。
   - 每個市場用自己的基準自動判斷 regime：基準週跌幅 < -3% 是修正週，
     否則是正常週。修正週價格 gate 為 excess > -2pp（上市）或 > -6pp
     （上櫃）；正常週為 raw price return <= +2%（真埋伏）或 excess > +5pp
     （相對強勢）。

3. 四格與分數
   - ①②沿用雙買與價格階段：價格階段看 raw price return（除息總報酬不能
     冒充「價已噴」）。R_raw<=3% 為 latent；3%<R_raw<=8% 為 building；
     R_raw>8% 為 expressed。building 同時計兩分，放入分數較高的格。
   - 分數沿用合議公式的還原總報酬 R_adj：C=clamp(q/0.25)、
     A=clamp((alpha-2)/8)、U=clamp((8-R_adj)/8)、M=clamp(R_adj/8)；
     latent_score=100*C*A*U，
     expressed_score=100*C*A*M。raw score 不受節目歷史影響。
   - ③「流出要避」：F<0、T<0；最後兩日 recent2_F<0、recent2_T<0；
     |excess|<=5pp；弱側股本比 >=0.10%，取代 500 張。無敘事均衡 gate。
   - ④「看戲別當佈局」：一買一賣；最後兩日兩邊各自延續本週方向；
     |R_raw|<=3%；弱側股本比 >=0.10%，取代雙側 1,000 張；並要求
     5*min(|F|,|T|)>=max(|F|,|T|)，只收兩側可比的對做。
   - ③④排序 B 純式都是 min(|F|,|T|)*1000/已發行普通股數；不乘均衡度、
     不乘貼近零。
   - display_score=raw_lane_score*0.85^(min(N,3)-1)。埋伏榜最多 3 檔、
     已發動榜最多 2 檔；兩榜合計同產業最多 2 席。③④各最多 2 檔，未入席
     者沿用 overflow 並標 lane_capacity。④ public capacity 與 shadow top-k
     由 hash-bound policy 控制，預設 public=2、shadow=2；④ 只有在 policy 宣告
     `q4_disclosure=required` 且歷史紀錄 payload 完整時才可發布。另輸出卡面小字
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
   - ③④在 B 排序後、席次前，會依正式 `ep*/published-calls.json` 的
     (stock_id, quadrant, selection_week_end) 做同股同格 8 個完整交易週
     cooldown；不同格不擋，且不看前次 verdict。原始排序、前次 call_id/verdict
     與完整 evidence 全保留。
   - 每個資料 gate 成功週在 policy ledger append 完整日期星期、policy/input hashes、
     raw pool、cooldown 後 pool與 shadow ranks；ABORT 週不計。
   - 輸出 `ep<N>/biaotai-scan.json`、`biaotai-scan.md`，包含埋伏主榜、
     已發動榜、流出要避榜、看戲別當佈局榜、overflow_display、完整 overflow、
     退場名單、雙市場計數、逐檔 evidence、來源 URL 與完整西元日期／星期。
     官方回應日期不符、任一市場
     缺正式交易日資料，或目標交易日未涵蓋時直接 ABORT，禁止拿錯年份／
     舊日資料補敘事。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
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


RULE_VERSION = "v4-round6-2026-08-09"
# 所有價格衍生指標中最長的回看窗（交易日）。公司行動的取數範圍必須 ≥ 這個數字。
# 目前最長的是 MA20；加 ma60／布林／RSI／年線時**必須同步調大**，
# 否則會重演 2026-07-26 的上櫃 178 檔漏還原（回看窗 20 天但只抓觀察窗 5 天）。
MAX_LOOKBACK_DAYS = 20
USER_AGENT = {"User-Agent": "Mozilla/5.0 (biaotai-v2; official-market-data)"}
WEEKDAY_EN = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
WEEKDAY_ZH = ("一", "二", "三", "四", "五", "六", "日")
_TAXONOMY_PATH = Path(__file__).resolve().parent.parent / "data" / "sector-taxonomy.json"
DEFAULT_POLICY_PATH = (
    Path(__file__).resolve().parent.parent
    / "data"
    / "biaotai-policy-q34-r6-2026-08-09.json"
)
ISSUED_SHARES_FIELDS = {
    "上市": "已發行普通股數或TDR原股發行股數",
    "上櫃": "IssueShares",
}
REQUIRED_POLICY_FIELDS = {
    "schema_version",
    "policy_version",
    "q1_share_floor",
    "q1_weak_ntd_floor",
    "q3_share_floor",
    "q4_share_floor",
    "q4_narrative_ratio",
    "ranking",
    "q4_public_capacity",
    "q4_shadow_top_k",
    "same_quadrant_cooldown_complete_weeks",
    "review_after_valid_complete_weeks",
    "shares_source",
}
try:
    with _TAXONOMY_PATH.open(encoding="utf-8") as _taxonomy_handle:
        INDUSTRY_NAMES = json.load(_taxonomy_handle)["official_industry_fallback"]["names"]
except (FileNotFoundError, KeyError) as _taxonomy_error:
    raise SystemExit(
        f"找不到官方產業 fallback {_TAXONOMY_PATH}；不得讓 JS/Python 各自維護一份 map"
    ) from _taxonomy_error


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


def roc_chinese_to_iso(value: Any) -> str | None:
    match = re.fullmatch(r"\s*(\d{3})年(\d{2})月(\d{2})日\s*", str(value or ""))
    if not match:
        return None
    return f"{int(match.group(1)) + 1911:04d}-{match.group(2)}-{match.group(3)}"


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


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def issued_common_shares(row: dict[str, Any], market: str) -> float:
    """Return the official issued-common-shares field; never derive a denominator.

    This is deliberately one small behavioral seam. The mutation gate replaces the
    marked assignment in a temporary copy with paid-in-capital/par and must turn red.
    """
    field = ISSUED_SHARES_FIELDS.get(market)
    if field is None:
        raise DataAbort(f"未知市場，無法選股數欄位：{market}")
    # ISSUED_SHARES_SOURCE: mutation gate anchors this exact direct-field read.
    value = number(row.get(field))
    if value is None or value <= 0:
        stock_id = str(
            row.get("公司代號") or row.get("SecuritiesCompanyCode") or "unknown"
        ).strip()
        raise DataAbort(
            f"{market} {stock_id} 專屬股數欄位 {field} 缺值／非正數；"
            "不得以實收資本額÷面額或 0 代替"
        )
    return value


def resolve_q4_disclosure(policy: dict[str, Any]) -> dict[str, Any] | None:
    """Return the card payload only when the required disclosure is complete."""
    if policy.get("q4_disclosure") != "required":
        return None
    payload = policy.get("q4_disclosure_payload")
    if not isinstance(payload, dict) or payload.get("requirement") != "required":
        return None

    historical = payload.get("historical_record")
    count_fields = (
        "published_count",
        "opened_count",
        "pending_count",
        "tie_count",
        "effective_denominator",
        "hit_count",
        "miss_count",
    )
    if not isinstance(historical, dict) or any(
        isinstance(historical.get(field), bool)
        or not isinstance(historical.get(field), int)
        or historical[field] < 0
        for field in count_fields
    ):
        return None
    if (
        historical["published_count"]
        != historical["opened_count"] + historical["pending_count"]
        or historical["opened_count"]
        != historical["tie_count"] + historical["effective_denominator"]
        or historical["effective_denominator"]
        != historical["hit_count"] + historical["miss_count"]
    ):
        return None

    if set(payload) != {
        "requirement",
        "record_source",
        "historical_record",
        "opened_pairs",
        "card_copy",
    }:
        return None
    source = payload.get("record_source")
    if (
        not isinstance(source, dict)
        or source.get("quadrant") != 4
        or source.get("join_key") != "call_id"
        or not isinstance(source.get("published_calls"), list)
        or not source["published_calls"]
        or not isinstance(source.get("verdicts"), list)
        or any(not isinstance(item, str) or not item for item in source["published_calls"] + source["verdicts"])
    ):
        return None

    pairs = payload.get("opened_pairs")
    if not isinstance(pairs, list):
        return None
    required_call_fields = {
        "call_id",
        "stock_id",
        "name",
        "excess_pp",
        "verdict",
    }
    calls: list[dict[str, Any]] = []
    for pair in pairs:
        if (
            not isinstance(pair, dict)
            or not str(pair.get("episode") or "").strip()
            or not isinstance(pair.get("calls"), list)
            or not pair["calls"]
        ):
            return None
        calls.extend(pair["calls"])
    if len(calls) != historical["opened_count"]:
        return None
    for call in calls:
        if (
            not isinstance(call, dict)
            or set(call) != required_call_fields
            or not str(call["call_id"]).strip()
            or not str(call["stock_id"]).strip()
            or not str(call["name"]).strip()
            or call["verdict"] not in {"大中", "中", "平手", "失準"}
            or isinstance(call["excess_pp"], bool)
            or not isinstance(call["excess_pp"], (int, float))
            or not math.isfinite(float(call["excess_pp"]))
        ):
            return None
    if len({str(call["call_id"]) for call in calls}) != len(calls):
        return None
    if sum(call["verdict"] in {"大中", "中"} for call in calls) != historical["hit_count"]:
        return None
    if sum(call["verdict"] == "平手" for call in calls) != historical["tie_count"]:
        return None
    if sum(call["verdict"] == "失準" for call in calls) != historical["miss_count"]:
        return None

    expected_copy = (
        f"④ 歷史發布 {historical['published_count']} 筆，其中 "
        f"{historical['pending_count']} 筆尚未開獎；已開獎 "
        f"{historical['opened_count']} 筆為 {historical['hit_count']} 中、"
        f"{historical['tie_count']} 平手、{historical['miss_count']} 失準。"
    )
    if payload.get("card_copy") != expected_copy:
        return None
    return payload


def load_policy(path: Path) -> tuple[dict[str, Any], str]:
    if not path.exists():
        raise DataAbort(f"找不到誰先表態 policy：{path}")
    try:
        policy = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise DataAbort(f"誰先表態 policy 無法解析：{path}：{exc}") from exc
    if not isinstance(policy, dict):
        raise DataAbort(f"誰先表態 policy 必須是 JSON object：{path}")
    missing = sorted(REQUIRED_POLICY_FIELDS - set(policy))
    if missing:
        raise DataAbort(f"誰先表態 policy 缺欄位：{', '.join(missing)}")
    if policy["schema_version"] != 1:
        raise DataAbort(f"不支援的 policy schema：{policy['schema_version']}")
    if policy["shares_source"] != "issued_common_shares_field":
        raise DataAbort("shares_source 只能是 issued_common_shares_field")
    if policy["ranking"] != "weak_share_ratio":
        raise DataAbort("ranking 只能是 weak_share_ratio")
    disclosure_mode = policy.get("q4_disclosure")
    if (
        disclosure_mode is not None
        and disclosure_mode is not False
        and disclosure_mode != "required"
    ):
        raise DataAbort("policy q4_disclosure 只能是 required、false 或未設")
    if disclosure_mode == "required" and resolve_q4_disclosure(policy) is None:
        raise DataAbort("policy q4_disclosure=required 但歷史揭露 payload 不完整")
    for key in ("q1_share_floor", "q3_share_floor", "q4_share_floor"):
        value = policy[key]
        if isinstance(value, bool) or not isinstance(value, (int, float)) or value <= 0:
            raise DataAbort(f"policy {key} 必須是正數")
    if (
        isinstance(policy["q1_weak_ntd_floor"], bool)
        or not isinstance(policy["q1_weak_ntd_floor"], (int, float))
        or policy["q1_weak_ntd_floor"] <= 0
    ):
        raise DataAbort("policy q1_weak_ntd_floor 必須是正數")
    if (
        isinstance(policy["q4_narrative_ratio"], bool)
        or not isinstance(policy["q4_narrative_ratio"], (int, float))
        or policy["q4_narrative_ratio"] <= 0
    ):
        raise DataAbort("policy q4_narrative_ratio 必須是正數")
    for key in (
        "q4_public_capacity",
        "q4_shadow_top_k",
        "same_quadrant_cooldown_complete_weeks",
        "review_after_valid_complete_weeks",
    ):
        value = policy[key]
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise DataAbort(f"policy {key} 必須是非負整數")
    return policy, sha256_file(path)


def first_number(value: Any) -> float | None:
    """取含單位字串中的第一個數字，例如 `0.12 元／股`。"""
    match = re.search(r"-?[\d,]+(?:\.\d+)?", strip_html(value))
    return number(match.group(0)) if match else None


def event_date(event: dict[str, Any]) -> date | None:
    raw = str(event.get("date", ""))[:10]
    try:
        return date.fromisoformat(raw)
    except ValueError:
        return None


def return_window_events(
    events: Iterable[dict[str, Any]], price_start: date, week_end: date
) -> list[dict[str, Any]]:
    """只留基期收盤之後、期末收盤之前（含）的公司行動。

    MA20 需要更長的 action window，但那個長窗不能直接拿來算本段報酬。
    EP41 重現：基期 2026-07-24(Fri)，若把 2026-07-20(Mon) 的配股也算進去，
    青雲 5386 會由 raw -15.91% 被假還原成 +26.72%。
    """
    return sorted(
        (
            event for event in events
            if (day := event_date(event)) is not None and price_start < day <= week_end
        ),
        key=lambda event: str(event["date"]),
    )


def adjusted_total_return_pct(
    start_close: float, end_close: float, events: Iterable[dict[str, Any]]
) -> float:
    """除權息還原總報酬；多事件依日期序累乘持股、累計現金流。

    單一純現金事件退化為 (P1 + cash) / P0 - 1；
    含配股退化為 (P1 * (1 + stock_ratio) + cash) / P0 - 1。
    現增假設按原持股比例參與：認購款列負現金流、取得的新股列入期末持股。
    """
    shares = 1.0
    cashflow = 0.0
    for event in sorted(events, key=lambda item: str(item.get("date", ""))):
        held_before = shares
        cash = float(event.get("cash_dividend", 0.0) or 0.0)
        stock_ratio = float(event.get("stock_dividend_ratio", 0.0) or 0.0)
        subscription_ratio = float(event.get("subscription_ratio", 0.0) or 0.0)
        subscription_price = float(event.get("subscription_price", 0.0) or 0.0)
        cashflow += held_before * cash
        cashflow -= held_before * subscription_ratio * subscription_price
        shares = held_before * (1.0 + stock_ratio + subscription_ratio)
    return ((end_close * shares + cashflow) / start_close - 1.0) * 100.0


# 普通股判定規則改讀共享宣告檔（R32 三方定案：規則檔＋parity gate＋canary）。
# 不在這裡手刻，也不被 JS subprocess 呼叫——兩邊各自實作但同讀這份，
# 等價性由 tools/check-predicate-parity.mjs 對當日完整母體機械證明。
_RULE_PATH = Path(__file__).resolve().parent.parent / "data" / "ordinary-share-rule.json"
try:
    with _RULE_PATH.open(encoding="utf-8") as _fh:
        ORDINARY_RULE = json.load(_fh)
except FileNotFoundError as _e:  # 規則檔是硬相依，缺了不得用預設值繼續
    raise SystemExit(f"找不到普通股規則檔 {_RULE_PATH}；不得用寫死的預設值繼續") from _e

ORDINARY_CODE_RE = re.compile(ORDINARY_RULE["conditions"]["code_pattern"])
EXCLUDED_INDUSTRY_CODES = set(ORDINARY_RULE["conditions"]["excluded_industry_codes"])
# 舊名保留給既有引用；值來自規則檔不再寫死
DEPOSITARY_RECEIPT_INDUSTRY = next(iter(EXCLUDED_INDUSTRY_CODES), "91")


def is_common_stock(stock_id: str) -> bool:
    """四碼數字。注意這只是**字形**判斷，擋不掉 TDR——TDR 也是四碼（91xx）。

    真正的證券類型判斷要配 `is_ordinary_share()`（需要官方公司基本資料的產業別）。
    """
    return bool(re.fullmatch(r"[1-9]\d{3}", stock_id))


def is_ordinary_share(stock_id: str, company: dict[str, Any] | None) -> bool:
    """普通股判斷：四碼字形 + 官方產業別不是存託憑證。

    company 來自 fetch_company_maps（TWSE t187ap03_L／TPEx mopsfin_t187ap03_O）。
    查不到公司基本資料就不算普通股——寧可漏收也不要把非普通股放進全市場排名。
    """
    if not ORDINARY_CODE_RE.fullmatch(stock_id):
        return False
    if ORDINARY_RULE["conditions"].get("must_exist_in_official_master") and not company:
        return False
    return str(company.get("industry_code", "")).strip() not in EXCLUDED_INDUSTRY_CODES


def clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def weak_share_ratio(
    foreign_lots: float, trust_lots: float, issued_shares: float
) -> float:
    if not math.isfinite(issued_shares) or issued_shares <= 0:
        raise DataAbort("已發行普通股數缺值／非正數；股本比不得降級成 0")
    return min(abs(foreign_lots), abs(trust_lots)) * 1000.0 / issued_shares


def evaluate_quadrants_1_2(
    *,
    foreign_lots: float,
    trust_lots: float,
    recent2_foreign_lots: float,
    recent2_trust_lots: float,
    q: float | None,
    raw_return_pct: float,
    end_close: float,
    issued_shares: float,
    liquidity_pass: bool,
    price_floor_pass: bool,
    corporate_action_verified: bool,
    regime_price_gate_pass: bool,
    policy: dict[str, Any],
) -> dict[str, Any]:
    """Evaluate ①/② while choosing the flow scale from raw price stage."""
    common_pass = all((
        liquidity_pass,
        price_floor_pass,
        corporate_action_verified,
    ))
    weekly_dual_buy = foreign_lots > 0 and trust_lots > 0
    q_pass = q is not None and q >= 0.02
    recent2_pass = recent2_foreign_lots > 0 and recent2_trust_lots > 0
    share_ratio = weak_share_ratio(foreign_lots, trust_lots, issued_shares)
    weak_ntd = min(abs(foreign_lots), abs(trust_lots)) * 1000.0 * end_close
    raw_price_stage = "q1" if raw_return_pct <= 3.0 else "q2"
    q1_scale_pass = (
        share_ratio >= float(policy["q1_share_floor"])
        and weak_ntd >= float(policy["q1_weak_ntd_floor"])
    )
    q2_scale_pass = foreign_lots >= 500 and trust_lots >= 500
    selected_scale_pass = q1_scale_pass if raw_price_stage == "q1" else q2_scale_pass
    trigger = all((
        weekly_dual_buy,
        q_pass,
        recent2_pass,
        selected_scale_pass,
        common_pass,
        regime_price_gate_pass,
    ))
    return {
        "trigger": trigger,
        "raw_price_stage": raw_price_stage,
        "weekly_dual_buy": weekly_dual_buy,
        "q_at_least_0_02": q_pass,
        "recent2_both_positive": recent2_pass,
        "common_pass": common_pass,
        "regime_price_gate": regime_price_gate_pass,
        "weak_share_ratio": share_ratio,
        "weak_ntd": weak_ntd,
        "q1_share_floor_pass": share_ratio >= float(policy["q1_share_floor"]),
        "q1_weak_ntd_floor_pass": weak_ntd >= float(policy["q1_weak_ntd_floor"]),
        "q1_scale_pass": q1_scale_pass,
        "q2_foreign_at_least_500": foreign_lots >= 500,
        "q2_trust_at_least_500": trust_lots >= 500,
        "q2_scale_pass": q2_scale_pass,
        "selected_scale_pass": selected_scale_pass,
    }


def evaluate_quadrants_3_4(
    *,
    foreign_lots: float,
    trust_lots: float,
    recent2_foreign_lots: float,
    recent2_trust_lots: float,
    issued_shares: float,
    raw_return_pct: float,
    excess_pct_points: float,
    liquidity_pass: bool,
    price_floor_pass: bool,
    corporate_action_verified: bool,
    policy: dict[str, Any],
) -> dict[str, Any]:
    """Evaluate the Round 6 quadrant ③/④ gates on one stock-week."""
    common_pass = all((
        liquidity_pass,
        price_floor_pass,
        corporate_action_verified,
    ))
    share_ratio = weak_share_ratio(foreign_lots, trust_lots, issued_shares)
    weak_lots = min(abs(foreign_lots), abs(trust_lots))
    strong_lots = max(abs(foreign_lots), abs(trust_lots))
    flow_out = {
        "weekly_dual_sell": foreign_lots < 0 and trust_lots < 0,
        "recent2_dual_sell": (
            recent2_foreign_lots < 0 and recent2_trust_lots < 0
        ),
        "near_market_before_drop": abs(excess_pct_points) <= 5.0,
        "common_pass": common_pass,
        "weak_share_at_least_floor": (
            share_ratio >= float(policy["q3_share_floor"])
        ),
    }
    flow_out["trigger"] = all(flow_out.values())
    divergence = {
        "weekly_opposite_sides": foreign_lots * trust_lots < 0,
        "recent2_preserves_sides": (
            recent2_foreign_lots * foreign_lots > 0
            and recent2_trust_lots * trust_lots > 0
        ),
        "price_stuck_within_3pct": abs(raw_return_pct) <= 3.0,
        "common_pass": common_pass,
        "weak_share_at_least_floor": (
            share_ratio >= float(policy["q4_share_floor"])
        ),
        "narrative_weak_side_comparable": (
            float(policy["q4_narrative_ratio"]) * weak_lots >= strong_lots
        ),
    }
    divergence["trigger"] = all(divergence.values())
    return {
        "bucket": (
            "flow_out" if flow_out["trigger"]
            else "divergence" if divergence["trigger"]
            else None
        ),
        "ranking_score": share_ratio,
        "weak_share_ratio": share_ratio,
        "weak_lots": weak_lots,
        "strong_lots": strong_lots,
        "flow_out": flow_out,
        "divergence": divergence,
    }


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
            "sha256": sha256_file(cache_path),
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


def fetch_company_maps(
    fetcher: OfficialFetcher, as_of: date
) -> dict[str, dict[str, dict[str, Any]]]:
    twse_url = "https://openapi.twse.com.tw/v1/opendata/t187ap03_L"
    tpex_url = "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O"
    recent_url = "https://www.twse.com.tw/rwd/zh/company/newlisting?response=json"
    twse = fetcher.json(
        "TWSE company profile", twse_url, "twse_ind.json", max_age_seconds=21_600
    )
    tpex = fetcher.json(
        "TPEx company profile", tpex_url, "tpex_ind.json", max_age_seconds=21_600
    )
    recent = fetcher.json(
        "TWSE recent listings", recent_url, "twse_newlisting.json", max_age_seconds=21_600
    )
    companies = {
        "上市": {
            str(row.get("公司代號", "")).strip(): {
                "name": str(row.get("公司簡稱", "")).strip(),
                "industry_code": str(row.get("產業別", "")).strip(),
                "issued_common_shares": issued_common_shares(row, "上市"),
                "issued_common_shares_field": ISSUED_SHARES_FIELDS["上市"],
            }
            for row in twse
            if is_common_stock(str(row.get("公司代號", "")).strip())
        },
        "上櫃": {
            str(row.get("SecuritiesCompanyCode", "")).strip(): {
                "name": str(row.get("CompanyAbbreviation") or row.get("CompanyName") or "").strip(),
                "industry_code": str(row.get("SecuritiesIndustryCode", "")).strip(),
                "issued_common_shares": issued_common_shares(row, "上櫃"),
                "issued_common_shares_field": ISSUED_SHARES_FIELDS["上櫃"],
            }
            for row in tpex
            if is_common_stock(str(row.get("SecuritiesCompanyCode", "")).strip())
        },
    }
    fields = recent.get("fields") or ((recent.get("tables") or [{}])[0].get("fields") or [])
    rows = recent.get("data") or ((recent.get("tables") or [{}])[0].get("data") or [])
    try:
        code_idx = fields.index("公司代號")
        name_idx = fields.index("公司簡稱")
        date_idx = fields.index("股票上市買賣日期")
    except ValueError as exc:
        raise DataAbort(f"TWSE recent listings 欄位不完整：{fields}") from exc
    for row in rows:
        stock_id = str(row[code_idx] or "").strip()
        match = re.fullmatch(r"(\d{3})[./](\d{2})[./](\d{2})", str(row[date_idx] or "").strip())
        listed_at = (
            date(int(match.group(1)) + 1911, int(match.group(2)), int(match.group(3)))
            if match else None
        )
        if (
            is_common_stock(stock_id)
            and listed_at
            and listed_at <= as_of
            and stock_id not in companies["上市"]
        ):
            companies["上市"][stock_id] = {
                "name": str(row[name_idx] or "").strip(),
                "industry_code": "",
                "master_source": "TWSE recent listings",
                "listed_at": listed_at.isoformat(),
                "issued_common_shares": None,
                "issued_common_shares_field": ISSUED_SHARES_FIELDS["上市"],
            }
    return companies


def fetch_corporate_actions(
    fetcher: OfficialFetcher, action_start: date, week_end: date
) -> tuple[dict[str, tuple[float, float]], dict[str, list[dict[str, Any]]], dict[str, Any]]:
    """公司行動取數。

    action_start 必須是**所有下游指標中最長回看窗的起點**，不是觀察窗起點。

    2026-07-26 教訓：這裡原本收 price_start（觀察窗前一日），但 MA20 回看 20 個交易日，
    所以上櫃股在觀察窗之外、回看窗之內的除息全部被濾掉。實測 EP40 有 178 檔上櫃漏還原、
    其中 21 檔「破月線」判定是假的（信驊 5274 月線被高估 517 元），而
    ma20_adjust_verified 因為 all([]) 的 vacuous truth 全部宣稱 true。

    第三個回傳值是來源自身的日期覆蓋範圍：TPEx openapi 只回溯約六週，
    蓋不滿回看窗時下游必須輸出 unknown，不得宣稱 verified。
    """
    twse_url = (
        "https://www.twse.com.tw/rwd/zh/exRight/TWT49U"
        f"?startDate={compact(action_start)}&endDate={compact(week_end)}&response=json"
    )
    tpex_url = "https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost"
    listed_body = fetcher.json(
        "TWSE historical ex-right/ex-dividend",
        twse_url,
        f"twse_exright_{compact(action_start)}_{compact(week_end)}.json",
    )
    tpex_rows = fetcher.json(
        "TPEx ex-right/ex-dividend", tpex_url, "tpex_prepost.json", max_age_seconds=21_600
    )
    listed_fields = listed_body.get("fields") or []
    required = (
        "資料日期",
        "股票代號",
        "權值+息值",
        "權/息",
        "詳細資料",
    )
    try:
        listed_idx = {name: listed_fields.index(name) for name in required}
    except ValueError as exc:
        raise DataAbort(f"TWSE TWT48U 欄位不完整：{listed_fields}") from exc
    listed_events: dict[str, list[dict[str, Any]]] = defaultdict(list)
    listed_source_days: list[date] = []
    for row in listed_body.get("data", []):
        iso = roc_chinese_to_iso(row[listed_idx["資料日期"]])
        if not iso:
            continue
        action_day = date.fromisoformat(iso)
        listed_source_days.append(action_day)
        if not (action_start <= action_day <= week_end):
            continue
        stock_id = str(row[listed_idx["股票代號"]] or "").strip()
        if not is_common_stock(stock_id):
            continue
        action_kind = str(row[listed_idx["權/息"]] or "").strip()
        cash = number(row[listed_idx["權值+息值"]]) or 0.0
        stock_ratio = 0.0
        subscription_ratio = 0.0
        subscription_price = 0.0
        if "權" in action_kind:
            detail_key = str(row[listed_idx["詳細資料"]] or "")
            detail_parts = re.sub(r"[^\w,.\-]", "", detail_key).split(",")
            if len(detail_parts) != 2:
                raise DataAbort(f"TWSE TWT49U 詳細資料 key 不合法：{detail_key}")
            detail_url = (
                "https://www.twse.com.tw/rwd/zh/exRight/TWT49UDetail"
                f"?STK_NO={detail_parts[0]}&T1={detail_parts[1]}&response=json"
            )
            detail = fetcher.json(
                f"TWSE ex-right detail {stock_id}",
                detail_url,
                f"twse_exright_detail_{detail_parts[0]}_{detail_parts[1]}.json",
            )
            detail_fields = detail.get("fields") or []
            detail_row = (detail.get("data") or [None])[0]
            if not detail_row:
                raise DataAbort(f"TWSE TWT49UDetail {stock_id} 無資料")
            detail_map = dict(zip(detail_fields, detail_row))
            cash = first_number(detail_map.get("(每股配發現金股利)除息")) or 0.0
            stock_per_thousand = first_number(
                detail_map.get("A. 按普通股股東持股比例每千股無償配股")
            ) or 0.0
            subscription_per_thousand = first_number(
                detail_map.get("按股東持股比例每千股認購")
            ) or 0.0
            stock_ratio = stock_per_thousand / 1000.0
            subscription_ratio = subscription_per_thousand / 1000.0
            subscription_price = first_number(detail_map.get("每股認購金額")) or 0.0
        listed_events[stock_id].append({
            "date": date_label(action_day),
            "cash_dividend": cash,
            "stock_dividend_ratio": stock_ratio,
            "subscription_ratio": subscription_ratio,
            "subscription_price": subscription_price,
            "source": "TWSE TWT49U/TWT49UDetail",
        })

    tpex_events: dict[str, list[dict[str, Any]]] = defaultdict(list)
    source_days: list[date] = []
    for row in tpex_rows:
        iso = roc_compact_to_iso(row.get("ExRrightsExDividendDate"))
        if not iso:
            continue
        event_day = date.fromisoformat(iso)
        source_days.append(event_day)
        if not (action_start <= event_day <= week_end):
            continue
        stock_id = str(row.get("SecuritiesCompanyCode", "")).strip()
        if not is_common_stock(stock_id):
            continue
        tpex_events[stock_id].append({
            "date": date_label(event_day),
            "cash_dividend": number(row.get("CashDividend")) or 0.0,
            "stock_dividend_ratio": number(row.get("StockDividendRatio")) or 0.0,
            "subscription_ratio": number(row.get("SubscriptionRatioToNewSharesIssued")) or 0.0,
            "subscription_price": number(row.get("SubscriptionPricePerShare")) or 0.0,
            "source": "TPEx tpex_exright_prepost",
        })
    # 單次抓取只有滾動視窗（實測 2026-07-26 當天最早只到 2026-07-15，但回看窗要 06-26）。
    # 累積帳本補歷史：每次抓取都併進去，覆蓋範圍隨時間長大。
    # 帳本工具：tools/build-corporate-action-ledger.mjs（--status 看覆蓋與缺口）
    ledger_path = Path(__file__).resolve().parent.parent / "data" / "tpex-corporate-actions.json"
    ledger_from = ledger_to = None
    if ledger_path.exists():
        with ledger_path.open(encoding="utf-8") as handle:
            ledger = json.load(handle)
        ledger_from, ledger_to = ledger.get("covered_from"), ledger.get("covered_to")
        for stock_id, events in (ledger.get("events") or {}).items():
            if not is_common_stock(stock_id):
                continue
            known = {e["date"] for e in tpex_events.get(stock_id, [])}
            for ev in events:
                iso = ev.get("date")
                if not iso:
                    continue
                event_day = date.fromisoformat(iso)
                if not (action_start <= event_day <= week_end):
                    continue
                label = date_label(event_day)
                if label in known:
                    continue
                tpex_events[stock_id].append({
                    "date": label,
                    "cash_dividend": float(ev.get("cash") or 0.0),
                    "stock_dividend_ratio": float(ev.get("stock_ratio") or 0.0),
                    "subscription_ratio": float(ev.get("sub_ratio") or 0.0),
                    "subscription_price": float(ev.get("sub_price") or 0.0),
                    "source": "TPEx 累積帳本",
                })

    live_from = min(source_days).isoformat() if source_days else None
    # 有效覆蓋起點 = 本次抓取與帳本兩者能一起蓋到的最早日
    effective_from = min([x for x in (live_from, ledger_from) if x], default=None)
    coverage = {
        "requested_from": action_start.isoformat(),
        "requested_to": week_end.isoformat(),
        "twse_live_from": min(listed_source_days).isoformat() if listed_source_days else None,
        "twse_live_to": max(listed_source_days).isoformat() if listed_source_days else None,
        "tpex_live_from": live_from,
        "tpex_live_to": max(source_days).isoformat() if source_days else None,
        "tpex_ledger_from": ledger_from,
        "tpex_ledger_to": ledger_to,
        "effective_from": effective_from,
        # 有效起點晚於我們要的起點 = 有一段回看窗沒有任何來源覆蓋，下游必須輸出 unknown
        "tpex_covers_window": bool(effective_from) and effective_from <= action_start.isoformat(),
    }
    return dict(listed_events), dict(tpex_events), coverage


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


def load_published_call_ledger(
    podcast_dir: Path,
) -> tuple[list[dict[str, Any]], dict[str, str]]:
    """Load actual frozen publications, never scan/history candidates.

    `issued_at` is the legacy selection-week end. New ledgers may state the same
    fact explicitly as `selection_week_end`; outcome/verdict is metadata only.
    """
    verdicts: dict[str, str | None] = {}
    input_hashes: dict[str, str] = {}
    for path in sorted(podcast_dir.glob("ep*/verdicts.computed.json")):
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise DataAbort(f"正式 verdict ledger 無法解析：{path}：{exc}") from exc
        input_hashes[str(path.relative_to(podcast_dir.parent))] = sha256_file(path)
        for row in payload.get("results", []):
            call_id = str(row.get("call_id") or "").strip()
            if call_id:
                verdicts[call_id] = row.get("verdict")

    calls: list[dict[str, Any]] = []
    for path in sorted(podcast_dir.glob("ep*/published-calls.json")):
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise DataAbort(f"正式 published call ledger 無法解析：{path}：{exc}") from exc
        input_hashes[str(path.relative_to(podcast_dir.parent))] = sha256_file(path)
        raw_selection_end = str(
            payload.get("selection_week_end") or payload.get("issued_at") or ""
        )[:10]
        try:
            selection_end = date.fromisoformat(raw_selection_end)
        except ValueError as exc:
            raise DataAbort(
                f"正式 published call ledger 缺 selection week end：{path}"
            ) from exc
        for row in payload.get("calls", []):
            quadrant = row.get("quadrant")
            stock_id = str(row.get("code") or row.get("stock_id") or "").strip()
            call_id = str(row.get("call_id") or "").strip()
            if row.get("card_role") != "quadrants" or quadrant not in (1, 2, 3, 4):
                continue
            if not stock_id or not call_id:
                raise DataAbort(f"正式 published call 缺 code/call_id：{path}")
            calls.append({
                "stock_id": stock_id,
                "quadrant": int(quadrant),
                "selection_week_end": selection_end.isoformat(),
                "selection_week_end_label": date_label(selection_end),
                "call_id": call_id,
                "episode": payload.get("episode"),
                "verdict": verdicts.get(call_id),
                "ledger_path": str(path.relative_to(podcast_dir.parent)),
            })
    return calls, input_hashes


def complete_week_distance(previous: date, current: date) -> int:
    previous_monday = previous - timedelta(days=previous.weekday())
    current_monday = current - timedelta(days=current.weekday())
    return (current_monday - previous_monday).days // 7


def latest_same_quadrant_call_in_cooldown(
    published_calls: list[dict[str, Any]],
    *,
    stock_id: str,
    quadrant: int,
    selection_week_end: date,
    complete_weeks: int,
) -> dict[str, Any] | None:
    prior: list[dict[str, Any]] = []
    for call in published_calls:
        if call.get("stock_id") != stock_id or call.get("quadrant") != quadrant:
            continue
        try:
            call_week_end = date.fromisoformat(str(call["selection_week_end"])[:10])
        except (KeyError, ValueError) as exc:
            raise DataAbort(f"published call selection_week_end 不合法：{call}") from exc
        distance = complete_week_distance(call_week_end, selection_week_end)
        if 1 <= distance <= complete_weeks:
            prior.append({**call, "complete_weeks_ago": distance})
    return max(
        prior,
        key=lambda call: (str(call["selection_week_end"]), str(call["call_id"])),
        default=None,
    )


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


def evaluate_evidence_quadrants_3_4(
    evidence: dict[str, Any], policy: dict[str, Any]
) -> dict[str, Any]:
    metrics = evidence["metrics"]
    gates = evidence["gates"]
    return evaluate_quadrants_3_4(
        foreign_lots=float(metrics["foreign_lots"]),
        trust_lots=float(metrics["trust_lots"]),
        recent2_foreign_lots=float(metrics["recent2_foreign_lots"]),
        recent2_trust_lots=float(metrics["recent2_trust_lots"]),
        issued_shares=float(metrics["issued_common_shares"]),
        raw_return_pct=float(metrics["raw_return_pct"]),
        excess_pct_points=float(metrics["excess_pct_points"]),
        liquidity_pass=bool(gates["liquidity_at_least_50m"]),
        price_floor_pass=bool(gates["close_at_least_5"]),
        corporate_action_verified=bool(gates["corporate_action_verified"]),
        policy=policy,
    )


def quadrant_34_ranking_view(
    evidence: dict[str, Any], evaluation: dict[str, Any]
) -> dict[str, Any]:
    metrics = evidence["metrics"]
    status = evidence["status"]
    bucket = evaluation["bucket"]
    labels = {
        "flow_out": (3, "流出要避"),
        "divergence": (4, "看戲別當佈局"),
    }
    quadrant, label = labels[bucket]
    score = rounded(float(evaluation["ranking_score"]), 6)
    return {
        "stock_id": evidence["stock_id"],
        "name": evidence["name"],
        "market": evidence["market"],
        "industry": evidence["industry"],
        "quadrant": quadrant,
        "status": label,
        "called_in_status": status.get("called_in_status"),
        "called_in_label": status.get("called_in_label"),
        "price_state": metrics["price_state"],
        "display_bucket": bucket,
        "foreign_lots": metrics["foreign_lots"],
        "trust_lots": metrics["trust_lots"],
        "previous_total_buy_lots": None,
        "raw_return_pct": metrics["raw_return_pct"],
        "adjusted_return_pct": metrics["adjusted_return_pct"],
        "excess_pct_points": metrics["excess_pct_points"],
        "issued_common_shares": metrics["issued_common_shares"],
        "weak_share_ratio": metrics["weak_share_ratio"],
        "ranking_score": score,
        "raw_lane_score": score,
        "display_score": score,
        "trigger_streak_weeks": 1,
        "last_day_fading": status.get("last_day_fading", False),
    }


def select_quadrants_1_2(evidence: list[dict[str, Any]]) -> tuple[
    dict[str, list[dict[str, Any]]],
    list[dict[str, Any]],
    dict[str, int],
]:
    """Run the published ①/② ranking and overflow rules unchanged."""
    candidates = [row for row in evidence if row["status"]["trigger"]]
    latent_candidates = sorted(
        (row for row in candidates if row["metrics"]["display_bucket"] == "latent"),
        key=lambda row: (
            -row["metrics"]["display_score"],
            -row["metrics"]["raw_lane_score"],
            row["stock_id"],
        ),
    )
    expressed_candidates = sorted(
        (
            row for row in candidates
            if row["metrics"]["display_bucket"] == "expressed"
        ),
        key=lambda row: (
            -row["metrics"]["display_score"],
            -row["metrics"]["raw_lane_score"],
            row["stock_id"],
        ),
    )
    sector_counts: dict[str, int] = defaultdict(int)
    selected: dict[str, list[dict[str, Any]]] = {
        "latent": [],
        "expressed": [],
    }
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
    return selected, overflow, sector_counts


def select_quadrants_3_4(
    evidence: list[dict[str, Any]],
    *,
    policy: dict[str, Any],
    published_calls: list[dict[str, Any]],
    selection_week_end: date,
) -> tuple[
    dict[str, list[dict[str, Any]]],
    list[dict[str, Any]],
    dict[str, Any],
]:
    """Rank ③/④, then apply published-call cooldown before public seats."""
    candidates: dict[str, list[tuple[dict[str, Any], dict[str, Any]]]] = {
        "flow_out": [],
        "divergence": [],
    }
    for row in evidence:
        evaluation = evaluate_evidence_quadrants_3_4(row, policy)
        bucket = evaluation["bucket"]
        if bucket:
            candidates[bucket].append((row, evaluation))

    for rows in candidates.values():
        rows.sort(
            key=lambda item: (
                -float(item[1]["ranking_score"]),
                item[0]["stock_id"],
            )
        )

    raw_rankings: dict[str, list[dict[str, Any]]] = {
        "flow_out": [],
        "divergence": [],
    }
    eligible_rankings: dict[str, list[dict[str, Any]]] = {
        "flow_out": [],
        "divergence": [],
    }
    cooldown_exclusions: list[dict[str, Any]] = []
    for bucket in ("flow_out", "divergence"):
        quadrant = 3 if bucket == "flow_out" else 4
        for raw_rank, (row, evaluation) in enumerate(candidates[bucket], 1):
            projection = quadrant_34_ranking_view(row, evaluation)
            projection["original_rank"] = raw_rank
            raw_rankings[bucket].append(projection)
            previous_call = latest_same_quadrant_call_in_cooldown(
                published_calls,
                stock_id=row["stock_id"],
                quadrant=quadrant,
                selection_week_end=selection_week_end,
                complete_weeks=int(policy["same_quadrant_cooldown_complete_weeks"]),
            )
            if previous_call:
                excluded = {
                    **projection,
                    "public_eligibility": "same_quadrant_cooldown",
                    "overflow_reason": "same_quadrant_cooldown",
                    "previous_published_call": previous_call,
                }
                cooldown_exclusions.append(excluded)
            else:
                projection["public_eligibility"] = "eligible"
                eligible_rankings[bucket].append(projection)

    q4_disclosure = resolve_q4_disclosure(policy)
    selected: dict[str, list[dict[str, Any]]] = {
        "flow_out": [],
        "divergence": [],
    }
    overflow: list[dict[str, Any]] = []
    for bucket in ("flow_out", "divergence"):
        if bucket == "flow_out":
            capacity = 2
        else:
            capacity = (
                int(policy["q4_public_capacity"])
                if q4_disclosure is not None
                else 0
            )
        for projection in eligible_rankings[bucket]:
            if len(selected[bucket]) >= capacity:
                projection = dict(projection)
                projection["overflow_reason"] = "lane_capacity"
                overflow.append(projection)
            else:
                selected[bucket].append(projection)

    shadow_rankings = {
        "flow_out": [],
        "divergence": [
            {**row, "shadow_rank": rank}
            for rank, row in enumerate(
                eligible_rankings["divergence"][: int(policy["q4_shadow_top_k"])],
                1,
            )
        ],
    }
    audit = {
        "raw_candidate_counts": {
            bucket: len(rows) for bucket, rows in candidates.items()
        },
        "public_eligible_counts": {
            bucket: len(rows) for bucket, rows in eligible_rankings.items()
        },
        "raw_rankings": raw_rankings,
        "eligible_rankings": eligible_rankings,
        "cooldown_exclusions": cooldown_exclusions,
        "shadow_rankings": shadow_rankings,
        "q4_disclosure": q4_disclosure,
    }
    return selected, overflow, audit


def canonical_payload_sha256(payload: Any) -> str:
    encoded = json.dumps(
        payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def validate_policy_week_record(record: dict[str, Any]) -> None:
    required = {
        "schema_version",
        "selection_week_start",
        "selection_week_start_label",
        "selection_week_end",
        "selection_week_end_label",
        "price_start",
        "price_start_label",
        "episode",
        "policy_version",
        "policy_sha256",
        "policy",
        "input_hashes",
        "raw_pool",
        "dedup_after_pool",
        "shadow_ranks",
        "public_ranks",
        "data_gate",
    }
    missing = sorted(required - set(record))
    if missing:
        raise DataAbort(f"policy week record 缺欄位：{', '.join(missing)}")
    if record["data_gate"] != "PASS":
        raise DataAbort("資料 gate 非 PASS 的週不得 append policy ledger")
    parsed_dates: dict[str, date] = {}
    for key in ("selection_week_start", "selection_week_end", "price_start"):
        try:
            parsed_dates[key] = date.fromisoformat(str(record[key]))
        except ValueError as exc:
            raise DataAbort(f"policy week record {key} 不是 YYYY-MM-DD") from exc
        expected_label = date_label(parsed_dates[key])
        if record[f"{key}_label"] != expected_label:
            raise DataAbort(
                f"policy week record {key}_label 必須是 {expected_label}"
            )
    if not (
        parsed_dates["price_start"] < parsed_dates["selection_week_start"]
        <= parsed_dates["selection_week_end"]
    ):
        raise DataAbort("policy week record 日期順序不合法")
    if not re.fullmatch(r"[0-9a-f]{64}", str(record["policy_sha256"])):
        raise DataAbort("policy week record policy_sha256 不合法")
    if not isinstance(record["policy"], dict):
        raise DataAbort("policy week record policy 必須是 object")
    if record["policy"].get("policy_version") != record["policy_version"]:
        raise DataAbort("policy week record policy_version 未綁定 policy payload")
    input_hashes = record["input_hashes"]
    if not isinstance(input_hashes, dict) or not input_hashes:
        raise DataAbort("policy week record input_hashes 必須是非空 object")
    for name, digest in input_hashes.items():
        if not name or not re.fullmatch(r"[0-9a-f]{64}", str(digest)):
            raise DataAbort(f"policy week record input hash 不合法：{name}")
    for key in ("raw_pool", "dedup_after_pool"):
        pool = record[key]
        if not isinstance(pool, dict) or set(pool) != {"q1", "q2", "q3", "q4"}:
            raise DataAbort(f"policy week record {key} 必須完整列 q1-q4")
        if any(not isinstance(rows, list) for rows in pool.values()):
            raise DataAbort(f"policy week record {key} 各格必須是 list")
    if not isinstance(record["shadow_ranks"].get("q4"), list):
        raise DataAbort("policy week record shadow_ranks.q4 必須是 list")


def load_policy_week_records(path: Path) -> list[dict[str, Any]]:
    existing: list[dict[str, Any]] = []
    if not path.exists():
        return existing
    for line_number, line in enumerate(
        path.read_text(encoding="utf-8").splitlines(), 1
    ):
        if not line.strip():
            continue
        try:
            row = json.loads(line)
        except json.JSONDecodeError as exc:
            raise DataAbort(
                f"policy ledger 第 {line_number} 行不是合法 JSON：{path}"
            ) from exc
        if not isinstance(row, dict):
            raise DataAbort(f"policy ledger 第 {line_number} 行不是 object：{path}")
        existing.append(row)
    return existing


def valid_policy_week_records(
    path: Path, policy_sha256: str | None = None
) -> list[dict[str, Any]]:
    """Return only latest, non-void weekly revisions for the 8-week review."""
    latest: dict[str, dict[str, Any]] = {}
    for row in load_policy_week_records(path):
        selection_week_end = str(row.get("selection_week_end") or "")
        if not selection_week_end:
            raise DataAbort(f"policy ledger record 缺 selection_week_end：{path}")
        latest[selection_week_end] = row
    return [
        latest[week]
        for week in sorted(latest)
        if latest[week].get("valid_for_review") is True
        and (
            policy_sha256 is None
            or latest[week].get("policy_sha256") == policy_sha256
        )
    ]


def append_policy_week_record(path: Path, record: dict[str, Any]) -> str:
    """Append one preregistration record; exact reruns are idempotent.

    A changed rerun cannot silently replace the record that existed before outcomes:
    it appends a superseding invalid revision, so that week does not count toward the
    eight valid complete weeks.
    """
    validate_policy_week_record(record)
    existing = load_policy_week_records(path)
    identity = record["selection_week_end"]
    prior = [
        row for row in existing
        if row.get("selection_week_end") == identity
    ]
    comparable = {
        key: value for key, value in record.items()
        if key not in {
            "run_id",
            "revision",
            "supersedes_run_id",
            "valid_for_review",
            "invalid_reason",
        }
    }
    content_sha = canonical_payload_sha256(comparable)
    if prior and prior[-1].get("content_sha256") == content_sha:
        return "already_recorded"

    revision = len(prior) + 1
    appended = {
        **record,
        "revision": revision,
        "content_sha256": content_sha,
        "valid_for_review": not prior,
        "invalid_reason": (
            None if not prior
            else "input_or_rank_changed_after_preregistration; week_void"
        ),
        "supersedes_run_id": prior[-1].get("run_id") if prior else None,
    }
    appended["run_id"] = canonical_payload_sha256(appended)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(appended, ensure_ascii=False, sort_keys=True))
        handle.write("\n")
        handle.flush()
        os.fsync(handle.fileno())
    return "appended_valid" if appended["valid_for_review"] else "appended_week_void"


def build_markdown(result: dict[str, Any]) -> str:
    metadata = result["metadata"]
    lines = [
        f"# EP{metadata['episode']} 誰先表態 v4 四格掃描",
        "",
        f"> 法人窗：{metadata['week_start_zh']}–{metadata['week_end_zh']}；"
        f"價格窗：{metadata['price_start_zh']}→{metadata['week_end_zh']}。",
        f"> 規則唯一權威：`{metadata['rule_source']}` docstring（{metadata['rule_version']}）。",
        f"> Policy：{metadata['policy_version']} · sha256 `{metadata['policy_sha256']}`。",
        "",
        "## 市場 regime",
        "",
        "| 市場 | 基準報酬 | regime | 普通股 evidence | ①②觸發數 |",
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
        "",
        f"> ③ 全市場候選 {result['quadrant_34_candidate_counts']['flow_out']} 檔；"
        f"④ 全市場候選 {result['quadrant_34_candidate_counts']['divergence']} 檔。",
    ])
    ranking_section("③ 流出要避", result["flow_out_ranking"])
    ranking_section("④ 看戲別當佈局", result["divergence_ranking"])
    ranking_section("④ shadow top-k（不發布）", result["divergence_shadow_ranking"])
    if result["same_quadrant_cooldown"]:
        lines.extend([
            "",
            "## Same-quadrant cooldown",
            "",
            "| 股 | 原始名次 | 前次 call | 前次 verdict |",
            "|---|---:|---|---|",
        ])
        for row in result["same_quadrant_cooldown"]:
            previous = row["previous_published_call"]
            lines.append(
                f"| {row['name']} {row['stock_id']} | {row['original_rank']} | "
                f"{previous['call_id']}（{previous['selection_week_end_label']}） | "
                f"{previous.get('verdict') or '尚未開獎'} |"
            )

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
    parser = argparse.ArgumentParser(description="誰先表態 v4 雙市場四格常設掃描器")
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
        "--policy",
        type=Path,
        default=DEFAULT_POLICY_PATH,
        help="versioned/hash-bound 四格 policy JSON",
    )
    parser.add_argument(
        "--policy-ledger",
        type=Path,
        default=Path(__file__).resolve().with_name("biaotai-policy-ledger.jsonl"),
        help="每週事前 shadow/policy append-only ledger",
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
    parser.add_argument(
        "--no-policy-ledger-write",
        action="store_true",
        help="驗證用：不 append policy ledger",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if args.episode <= 0:
        raise DataAbort("episode 必須是正整數")
    if not (args.price_start < args.week_start <= args.week_end):
        raise DataAbort("日期必須滿足 price-start < week-start <= week-end")
    output_dir = args.output_dir or Path(__file__).resolve().parent.parent / f"ep{args.episode}"
    policy_path = args.policy.resolve()
    policy, policy_sha256 = load_policy(policy_path)
    policy_ledger_path = args.policy_ledger.resolve()
    podcast_dir = Path(__file__).resolve().parent.parent
    published_calls, published_call_input_hashes = load_published_call_ledger(
        podcast_dir
    )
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

    # 完整交易週驗證（2026-07-26 新增）。原本只驗「起 < 迄」與末日存在，
    # 所以打錯參數餵一個三日窗也能跑完，還會產出自稱「本週」的法人累計與排名——
    # 聽眾看到的「一週雙買」其實只有三天。這裡驗「窗必須蓋滿它所屬那個 ISO 週的所有交易日」。
    iso_week = args.week_end.isocalendar()[:2]
    same_week_days = [d for d in price_history if d.isocalendar()[:2] == iso_week]
    if args.week_start.isocalendar()[:2] != iso_week:
        raise DataAbort(
            f"法人窗跨週：起日 {date_label(args.week_start)} 與末日 {date_label(args.week_end)} 不在同一 ISO 週"
        )
    missing_days = [d for d in same_week_days if not (args.week_start <= d <= args.week_end)]
    if missing_days:
        raise DataAbort(
            "法人窗不是完整交易週："
            f"{date_label(args.week_start)}~{date_label(args.week_end)} 漏掉同週的 "
            + "、".join(date_label(d) for d in missing_days)
            + "。餵不完整的窗會產出自稱「本週」但其實只有部分天數的法人累計。"
        )
    flow_by_day = {day: fetch_flow_day(fetcher, day) for day in trading_days}
    benchmarks = fetch_benchmarks(fetcher, args.price_start, args.week_end)
    companies = fetch_company_maps(fetcher, args.week_end)
    # 公司行動的取數範圍必須覆蓋所有下游指標中最長的回看窗，不是觀察窗。
    # MA20 是目前最長的（20 個交易日）；未來加 ma60／布林／RSI 要同步改 MAX_LOOKBACK_DAYS，
    # 否則會重演 2026-07-26 那次上櫃 178 檔漏還原。
    price_days_desc = sorted(price_history)
    action_start = price_days_desc[-MAX_LOOKBACK_DAYS] if len(price_days_desc) >= MAX_LOOKBACK_DAYS else price_days_desc[0]
    listed_events, tpex_events, action_coverage = fetch_corporate_actions(
        fetcher, action_start, args.week_end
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

    # 被排除的非普通股要留紀錄：靜默剔除等於「我們宣稱掃了全市場」但沒說掃了什麼
    excluded_non_ordinary: list[dict[str, Any]] = []
    for market in ("上市", "上櫃"):
        stock_ids = sorted(end_prices[market])
        for stock_id in stock_ids:
            end_row = end_prices[market][stock_id]
            start_row = start_prices[market].get(stock_id)
            if not start_row:
                continue
            company = companies[market].get(stock_id, {})
            # 母體只收普通股。四碼字形擋不掉 TDR（91xx 也是四碼），要看官方產業別。
            if not is_ordinary_share(stock_id, company):
                excluded_non_ordinary.append({
                    "stock_id": stock_id,
                    "market": market,
                    "name": company.get("name", ""),
                    "industry_code": company.get("industry_code", ""),
                    "reason": "存託憑證" if company.get("industry_code") == DEPOSITARY_RECEIPT_INDUSTRY else "查無官方公司基本資料",
                })
                continue
            issued_shares_value = company.get("issued_common_shares")
            if (
                isinstance(issued_shares_value, bool)
                or not isinstance(issued_shares_value, (int, float))
                or not math.isfinite(float(issued_shares_value))
                or float(issued_shares_value) <= 0
            ):
                raise DataAbort(
                    f"{market} {stock_id} 專屬股數欄位缺值／非正數；"
                    "不得以實收資本額÷面額或 0 代替"
                )
            issued_shares_value = float(issued_shares_value)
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
                corporate_actions.extend(return_window_events(
                    listed_events.get(stock_id, []), args.price_start, args.week_end
                ))
            else:
                corporate_actions.extend(return_window_events(
                    tpex_events.get(stock_id, []), args.price_start, args.week_end
                ))

            start_close = float(start_row["close"])
            end_close = float(end_row["close"])
            raw_return = (end_close / start_close - 1) * 100
            adjusted_return = adjusted_total_return_pct(
                start_close, end_close, corporate_actions
            )
            benchmark_return = float(benchmarks[market]["return_pct"])
            alpha = adjusted_return - benchmark_return
            regime = market_summary[market]["regime"]

            liquidity_pass = avg_daily_turnover >= 50_000_000
            price_floor_pass = end_close >= 5
            if regime == "修正週":
                threshold = -6.0 if market == "上櫃" else -2.0
                price_gate_pass = alpha > threshold
                price_gate_detail = f"excess>{threshold:+.0f}pp"
            else:
                price_gate_pass = raw_return <= 2.0 or alpha > 5.0
                price_gate_detail = "raw R<=+2% or excess>+5pp"

            quadrant_12 = evaluate_quadrants_1_2(
                foreign_lots=foreign_lots,
                trust_lots=trust_lots,
                recent2_foreign_lots=recent2_foreign,
                recent2_trust_lots=recent2_trust,
                q=q,
                raw_return_pct=raw_return,
                end_close=end_close,
                issued_shares=issued_shares_value,
                liquidity_pass=liquidity_pass,
                price_floor_pass=price_floor_pass,
                corporate_action_verified=corporate_action_verified,
                regime_price_gate_pass=price_gate_pass,
                policy=policy,
            )
            base_trigger = bool(quadrant_12["trigger"])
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
                # MI_INDEX 的 X 是「無比價」記號，不必然是除權息；6988 在停牌後
                # 恢復交易也會出現 X。上市公司行動改以官方 TWT48U 日期與金額為準。
                for ev in listed_events.get(stock_id, []):
                    if ev.get("date") in window_labels:
                        ma20_dividends.append({
                            "date": ev["date"],
                            "cash": float(ev.get("cash_dividend", 0.0)),
                            "stock_ratio": float(ev.get("stock_dividend_ratio", 0.0)),
                            "sub_ratio": float(ev.get("subscription_ratio", 0.0)),
                            "sub_price": float(ev.get("subscription_price", 0.0)),
                        })
            else:
                # 上櫃沒有 X 旗標（exdiv_marker 恆 False），改用 tpex_exright_prepost 的日期比對
                for ev in tpex_events.get(stock_id, []):
                    if ev.get("date") in window_labels:
                        ma20_dividends.append({
                            "date": ev["date"],
                            "cash": float(ev.get("cash_dividend", 0.0)),
                            "stock_ratio": float(ev.get("stock_dividend_ratio", 0.0)),
                            "sub_ratio": float(ev.get("subscription_ratio", 0.0)),
                            "sub_price": float(ev.get("subscription_price", 0.0)),
                        })
            # all([]) 是 vacuous truth：空陣列不等於「查過了沒有事件」。
            # 上櫃在來源覆蓋不到整個回看窗時，空陣列可能只是「沒查到」，必須輸出 unknown。
            # 2026-07-26 實測：EP40 有 178 檔上櫃處於這個狀態，卻全部宣稱 verified=true。
            amounts_known = all(x["cash"] is not None for x in ma20_dividends)
            if market == "上市":
                ma20_adjust_verified: bool | None = amounts_known
            elif action_coverage.get("tpex_covers_window"):
                ma20_adjust_verified = amounts_known
            else:
                # 來源蓋不滿回看窗：有查到事件就照還原但標 unknown（可能還有沒查到的），
                # 完全沒查到更不能宣稱已驗。
                ma20_adjust_verified = None
            if closes and len(closes) == 20:
                adjusted_closes = []
                # 台股除權息參考價（三類公司行動同一條公式）：
                #   (前一日收盤 − 現金股利 + 認購率 × 認購價) ÷ (1 + 配股率 + 認購率)
                # 三類都要，缺一類就會漏還原一整群股票（2026-07-26 逐項實證）：
                #   除息   環球晶 6488 現金 5.7
                #   除權   信驊 5274 現金 0、配股率 0.1 —— 只扣現金等於完全沒還原
                #   現金增資 進泰電子 3465 現金 0、配股率 0、認購率 0.198／認購價 30
                #            —— 前兩項都是 0，只看現金與配股會把整列丟掉
                # 多個事件由早到晚依序套用，不可把現金加總後一次扣。
                later_events = sorted(ma20_dividends, key=lambda x: x["date"])
                for day, value in closes:
                    label = date_label(day)
                    adjusted = value
                    for ev in later_events:
                        if ev["date"] <= label:
                            continue
                        cash = ev.get("cash") or 0.0
                        stock_ratio = ev.get("stock_ratio") or 0.0
                        sub_ratio = ev.get("sub_ratio") or 0.0
                        sub_price = ev.get("sub_price") or 0.0
                        adjusted = (adjusted - cash + sub_ratio * sub_price) / (
                            1.0 + stock_ratio + sub_ratio
                        )
                    adjusted_closes.append(adjusted)
                ma20 = sum(adjusted_closes) / 20
            else:
                ma20 = None
                # 沒算出 MA20 就不能宣稱「還原驗過」——那是對一個不存在的指標背書。
                # 2026-07-31 實測：欣新網 2949 收盤不足 20 日、ma20=None，
                # 卻仍輸出 ma20_adjust_verified=true，被 check-ma20-coverage 抓到
                # 「月線高估 0.00 元」（因為根本沒有月線）。verified 必須綁到指標真的算出來。
                ma20_adjust_verified = None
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
                if not (
                    quadrant_12["weekly_dual_buy"]
                    and quadrant_12["selected_scale_pass"]
                    and quadrant_12["q_at_least_0_02"]
                    and quadrant_12["recent2_both_positive"]
                ):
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
                    if ma20_adjust_verified is False or ma20_adjust_verified is None:
                        # 月線的除權息還原沒驗過就不准硬退：未還原的月線偏高，
                        # 「破月線」可能是假的（EP40 實測 21 檔上櫃是這種假跌破，
                        # 信驊 5274 月線被高估 517 元）。改成浮出來讓人判，不靜默誤殺。
                        exit_reasons.append({
                            "rule": "exit_4_below_ma20_unverified",
                            "label": "疑破月線（除權息還原未驗證·需人工確認）",
                            "needs_adjudication": True,
                            "ma20_adjust_verified": ma20_adjust_verified,
                        })
                    else:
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
            quadrant_34 = evaluate_quadrants_3_4(
                foreign_lots=foreign_lots,
                trust_lots=trust_lots,
                recent2_foreign_lots=recent2_foreign,
                recent2_trust_lots=recent2_trust,
                issued_shares=issued_shares_value,
                raw_return_pct=raw_return,
                excess_pct_points=alpha,
                liquidity_pass=liquidity_pass,
                price_floor_pass=price_floor_pass,
                corporate_action_verified=corporate_action_verified,
                policy=policy,
            )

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
                    "issued_common_shares": rounded(issued_shares_value, 0),
                    "issued_common_shares_field": company.get(
                        "issued_common_shares_field"
                    ),
                    "weak_share_ratio": rounded(
                        quadrant_34["weak_share_ratio"], 9
                    ),
                    "weak_ntd": rounded(quadrant_12["weak_ntd"], 0),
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
                    "quadrant_34_ranking_score": rounded(
                        quadrant_34["ranking_score"], 6
                    ),
                    "quadrant_34_bucket": quadrant_34["bucket"],
                },
                "gates": {
                    "foreign_at_least_500": foreign_lots >= 500,
                    "trust_at_least_500": trust_lots >= 500,
                    "q_at_least_0_02": quadrant_12["q_at_least_0_02"],
                    "recent2_both_positive": quadrant_12["recent2_both_positive"],
                    "liquidity_at_least_50m": liquidity_pass,
                    "close_at_least_5": price_floor_pass,
                    "corporate_action_verified": corporate_action_verified,
                    "regime_price_gate": price_gate_pass,
                    "regime_price_gate_detail": price_gate_detail,
                    "quadrant_1_2": quadrant_12,
                    "base_trigger": base_trigger,
                    "quadrant_3_flow_out": quadrant_34["flow_out"],
                    "quadrant_4_divergence": quadrant_34["divergence"],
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

    selected, overflow, _ = select_quadrants_1_2(evidence)

    quadrant_34_selected, quadrant_34_overflow, quadrant_34_audit = (
        select_quadrants_3_4(
            evidence,
            policy=policy,
            published_calls=published_calls,
            selection_week_end=args.week_end,
        )
    )
    overflow.extend(quadrant_34_overflow)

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

    history_input = {
        "called_in": history.get("called_in", {}),
        "weeks": [
            week for week in history.get("weeks", [])
            if str(week.get("week_end", "")) < args.week_end.isoformat()
        ],
    }
    input_hashes = {
        **{
            f"official:{name}": source["sha256"]
            for name, source in sorted(fetcher.sources.items())
        },
        **{
            f"published:{name}": digest
            for name, digest in sorted(published_call_input_hashes.items())
        },
        "history:prior_semantic_payload": canonical_payload_sha256(history_input),
    }
    raw_pool_12 = {
        "q1": [
            row["stock_id"] for row in evidence
            if row["status"]["trigger"]
            and row["metrics"]["display_bucket"] == "latent"
        ],
        "q2": [
            row["stock_id"] for row in evidence
            if row["status"]["trigger"]
            and row["metrics"]["display_bucket"] == "expressed"
        ],
    }
    policy_week_record = {
        "schema_version": 1,
        "selection_week_start": args.week_start.isoformat(),
        "selection_week_start_label": date_label(args.week_start),
        "selection_week_end": args.week_end.isoformat(),
        "selection_week_end_label": date_label(args.week_end),
        "price_start": args.price_start.isoformat(),
        "price_start_label": date_label(args.price_start),
        "episode": args.episode,
        "policy_version": policy["policy_version"],
        "policy_sha256": policy_sha256,
        "policy": policy,
        "input_hashes": input_hashes,
        "raw_pool": {
            **raw_pool_12,
            "q3": [
                row["stock_id"]
                for row in quadrant_34_audit["raw_rankings"]["flow_out"]
            ],
            "q4": [
                row["stock_id"]
                for row in quadrant_34_audit["raw_rankings"]["divergence"]
            ],
        },
        "dedup_after_pool": {
            **raw_pool_12,
            "q3": [
                row["stock_id"]
                for row in quadrant_34_audit["eligible_rankings"]["flow_out"]
            ],
            "q4": [
                row["stock_id"]
                for row in quadrant_34_audit["eligible_rankings"]["divergence"]
            ],
        },
        "same_quadrant_cooldown": [
            {
                "stock_id": row["stock_id"],
                "quadrant": row["quadrant"],
                "original_rank": row["original_rank"],
                "previous_published_call": row["previous_published_call"],
            }
            for row in quadrant_34_audit["cooldown_exclusions"]
        ],
        "shadow_ranks": {
            "q4": [
                {
                    "rank": row["shadow_rank"],
                    "stock_id": row["stock_id"],
                    "ranking_score": row["ranking_score"],
                }
                for row in quadrant_34_audit["shadow_rankings"]["divergence"]
            ]
        },
        "public_ranks": {
            "q3": [row["stock_id"] for row in quadrant_34_selected["flow_out"]],
            "q4": [row["stock_id"] for row in quadrant_34_selected["divergence"]],
        },
        "data_gate": "PASS",
    }
    policy_ledger_operation = (
        "skipped"
        if args.no_policy_ledger_write
        else append_policy_week_record(policy_ledger_path, policy_week_record)
    )

    result = {
        "schema_version": 1,
        "policy": policy,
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
            # 母體排除紀錄：宣稱「全市場」就要說清楚排除了什麼、為什麼
            "excluded_non_ordinary_count": len(excluded_non_ordinary),
            "excluded_non_ordinary": excluded_non_ordinary,
            # 公司行動的取數範圍 vs 來源自身的覆蓋範圍。下游 gate（check-ma20-coverage）
            # 要靠這段判斷「空的除息陣列」是真的沒事件、還是來源根本沒蓋到。
            "max_lookback_days": MAX_LOOKBACK_DAYS,
            "corporate_action_coverage": action_coverage,
            "history_path": str(history_path),
            "history_previous_week_end": (previous_week or {}).get("week_end"),
            "policy_path": str(policy_path),
            "policy_version": policy["policy_version"],
            "policy_sha256": policy_sha256,
            "policy_ledger_path": str(policy_ledger_path),
        },
        "market_summary": market_summary,
        "main_ranking": selected["latent"],
        "expressed_ranking": selected["expressed"],
        "flow_out_ranking": quadrant_34_selected["flow_out"],
        "divergence_ranking": quadrant_34_selected["divergence"],
        "divergence_shadow_ranking": quadrant_34_audit["shadow_rankings"][
            "divergence"
        ],
        "q4_disclosure": quadrant_34_audit["q4_disclosure"],
        "quadrant_34_candidate_counts": quadrant_34_audit[
            "raw_candidate_counts"
        ],
        "quadrant_34_public_eligible_counts": quadrant_34_audit[
            "public_eligible_counts"
        ],
        "quadrant_34_raw_rankings": quadrant_34_audit["raw_rankings"],
        "same_quadrant_cooldown": quadrant_34_audit["cooldown_exclusions"],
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
            "policy_ledger_operation": policy_ledger_operation,
            "policy_hash_gate": "PASS",
            "issued_common_shares_gate": "PASS",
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
            "policy_version": policy["policy_version"],
            "policy_sha256": policy_sha256,
            "week_start": args.week_start.isoformat(),
            "week_start_label": date_label(args.week_start),
            "week_end": args.week_end.isoformat(),
            "week_end_label": date_label(args.week_end),
            "price_start": args.price_start.isoformat(),
            "price_start_label": date_label(args.price_start),
            "generated_at_asia_taipei": generated_at,
            "main_ranking": [row["stock_id"] for row in selected["latent"]],
            "expressed_ranking": [row["stock_id"] for row in selected["expressed"]],
            "flow_out_ranking": [
                row["stock_id"] for row in quadrant_34_selected["flow_out"]
            ],
            "divergence_ranking": [
                row["stock_id"] for row in quadrant_34_selected["divergence"]
            ],
            "divergence_shadow_ranking": [
                row["stock_id"]
                for row in quadrant_34_audit["shadow_rankings"]["divergence"]
            ],
            "quadrant_34_raw_rankings": {
                bucket: [row["stock_id"] for row in rows]
                for bucket, rows in quadrant_34_audit["raw_rankings"].items()
            },
            "same_quadrant_cooldown": [
                {
                    "stock_id": row["stock_id"],
                    "quadrant": row["quadrant"],
                    "original_rank": row["original_rank"],
                    "previous_published_call": row["previous_published_call"],
                }
                for row in quadrant_34_audit["cooldown_exclusions"]
            ],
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
    if not args.no_policy_ledger_write:
        print(f"[policy ledger {policy_ledger_operation}] {policy_ledger_path}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except DataAbort as exc:
        print(f"ABORT: {exc}", file=sys.stderr)
        raise SystemExit(2)
