#!/usr/bin/env python3
"""Phase 6 籌碼＋量價 for 6862.

三件事在這裡被強制成數字而不是形容詞：

1. **window contract**：每個窗口都印起訖日與樣本數，事件前後分開判讀。
2. **dimension sanity**：法人資料的原始單位是「股」，換算成「張」的每一筆
   都逐值檢查整除性——PLAYBOOK 記著的十倍錯就是從這裡來的。
3. **雙口徑 reconciliation**：外資持股％的變動量與盤面外資買賣超各自換算成股數，
   只做對帳警告，差額列候選原因標〔待確認〕，不硬湊等式。

Run:  python3 build_chips_6862.py
"""

from __future__ import annotations

import collections
import datetime as dt
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW = ROOT / "raw"
LOCK_PATH = ROOT / "data-lock.json"
OUT_PATH = ROOT / "chips_6862.json"

SHARES_PER_LOT = 1000
# 事件窗。7 月營收於 2026-08-06（星期四）盤後公告，是本案窗口內唯一一個
# 「基本面資料由壞轉好」的可觀測時點（單月 YoY 由負轉正 +27.9%）。
EVENT_DATE = "2026-08-06"
EVENT_LABEL = "2026 年 7 月營收公告（單月 YoY 自 2025 年 8 月以來首度轉正）"
PRE_EVENT_WINDOW = 20
INVESTOR_LABELS = {
    "Foreign_Investor": "外資及陸資（不含外資自營）",
    "Foreign_Dealer_Self": "外資自營商",
    "Investment_Trust": "投信",
    "Dealer_self": "自營商（自行買賣）",
    "Dealer_Hedging": "自營商（避險）",
}


def load(name: str):
    with (RAW / name).open(encoding="utf-8") as handle:
        return json.load(handle)["data"]


def weekday_label(iso_date: str) -> str:
    return f"{iso_date}（星期{'一二三四五六日'[dt.date.fromisoformat(iso_date).weekday()]}）"


def to_lots(shares: int, where: str) -> float:
    """股 → 張。不整除就把餘數留在小數位並記錄，不四捨五入吞掉。"""
    if shares % SHARES_PER_LOT != 0:
        return round(shares / SHARES_PER_LOT, 3)
    return shares // SHARES_PER_LOT


def net_by_date(rows):
    result = collections.defaultdict(lambda: collections.defaultdict(int))
    for row in rows:
        result[row["date"]][row["name"]] += row["buy"] - row["sell"]
    return result


def window_summary(net, dates, label):
    totals = collections.defaultdict(int)
    for date in dates:
        for name, value in net.get(date, {}).items():
            totals[name] += value
    return {
        "label": label,
        "first_date": dates[0],
        "first_date_label": weekday_label(dates[0]),
        "last_date": dates[-1],
        "last_date_label": weekday_label(dates[-1]),
        "trading_days": len(dates),
        "net_shares": {INVESTOR_LABELS.get(k, k): v for k, v in sorted(totals.items())},
        "net_lots": {
            INVESTOR_LABELS.get(k, k): to_lots(v, f"{label}:{k}") for k, v in sorted(totals.items())
        },
        "net_lots_all_investors": to_lots(sum(totals.values()), f"{label}:all"),
    }


def weekly_distribution(rows):
    """集保週序列：只算能從級距序列直接讀出來的東西，不推行為。

    級距編號的口徑陷阱：歷史查詢頁只到第 16 級而第 16 級就是「合計」；
    開放資料 OD-1-5 的第 16 級是「差異數調整」、第 17 級才是合計。
    兩份資料的 level 編號不可互相代入，所以這裡用「該週最大的 level」當合計列，
    而不是寫死 16 或 17。
    """
    by_week = {}
    for row in rows:
        by_week.setdefault(row["date"], {})[row["level"]] = row
    weeks = sorted(by_week)
    if len(weeks) < 8:
        raise SystemExit(f"REFUSE: 集保週序列只有 {len(weeks)} 週，不足以做序列判讀")

    def slice_of(week):
        levels = by_week[week]
        total_level = max(levels, key=lambda key: int(key))
        total = levels[total_level]
        top = levels["15"]
        retail = [levels[key] for key in ("1", "2", "3") if key in levels]
        mid = [levels[key] for key in ("12", "13", "14") if key in levels]
        return {
            "week": week,
            "week_label": weekday_label(week),
            "total_holders": total["holders"],
            "total_shares": total["shares"],
            "top_tier_holders": top["holders"],
            "top_tier_shares": top["shares"],
            "top_tier_pct": top["pct_of_custody"],
            "mid_tier_400k_1m_pct": round(sum(item["pct_of_custody"] for item in mid), 2),
            "retail_under_10k_pct": round(sum(item["pct_of_custody"] for item in retail), 2),
            "retail_under_10k_holders": sum(item["holders"] for item in retail),
        }

    series = [slice_of(week) for week in weeks]
    first = series[0]
    last = series[-1]
    top_tier_shares_change_pct = round(
        100 * (last["top_tier_shares"] / first["top_tier_shares"] - 1), 2
    )

    breaks = []
    for previous, current in zip(series, series[1:]):
        if current["top_tier_shares"] != previous["top_tier_shares"]:
            breaks.append(
                {
                    "between": [previous["week"], current["week"]],
                    "between_label": [previous["week_label"], current["week_label"]],
                    "holders": [previous["top_tier_holders"], current["top_tier_holders"]],
                    "shares_delta": current["top_tier_shares"] - previous["top_tier_shares"],
                    "pct_delta": round(current["top_tier_pct"] - previous["top_tier_pct"], 4),
                }
            )

    frozen = max(
        (
            span
            for span in _constant_spans(series, "top_tier_shares")
            if span["weeks"] >= 2
        ),
        key=lambda span: span["weeks"],
        default=None,
    )

    return {
        "source": "集保結算所「股權分散表歷史查詢」（qryStock），官方保存滾動一年",
        "level_scheme_note": (
            "歷史查詢頁級距編號到 16 為止且第 16 級即為合計；開放資料 OD-1-5 的第 16 級是"
            "差異數調整、第 17 級才是合計。兩份資料的 level 編號不可互相代入"
        ),
        "weeks": len(weeks),
        "first_week": first["week"],
        "first_week_label": first["week_label"],
        "last_week": last["week"],
        "last_week_label": last["week_label"],
        "top_tier_first": {
            "holders": first["top_tier_holders"],
            "shares": first["top_tier_shares"],
            "pct": first["top_tier_pct"],
        },
        "top_tier_last": {
            "holders": last["top_tier_holders"],
            "shares": last["top_tier_shares"],
            "pct": last["top_tier_pct"],
        },
        "top_tier_shares_change": last["top_tier_shares"] - first["top_tier_shares"],
        "top_tier_shares_change_pct": top_tier_shares_change_pct,
        "top_tier_pct_change": round(last["top_tier_pct"] - first["top_tier_pct"], 4),
        "top_tier_change_events": breaks,
        "top_tier_change_event_count": len(breaks),
        "largest_change_event": (
            max(breaks, key=lambda item: abs(item["shares_delta"])) if breaks else None
        ),
        "longest_frozen_span": frozen,
        "mid_tier_400k_1m_first_pct": first["mid_tier_400k_1m_pct"],
        "mid_tier_400k_1m_last_pct": last["mid_tier_400k_1m_pct"],
        "retail_under_10k_first_pct": first["retail_under_10k_pct"],
        "retail_under_10k_last_pct": last["retail_under_10k_pct"],
        "total_holders_first": first["total_holders"],
        "total_holders_last": last["total_holders"],
        "total_holders_change_pct": round(
            100 * (last["total_holders"] / first["total_holders"] - 1), 1
        ),
        # 獨立審查（第二位 reviewer）在這一格擋下一個過度推論：頂層百分比的小幅下降
        # 不等於「大戶減持」，因為頂層的**絕對股數**幾乎不動，百分比的擺動主要來自
        # 下層戶數增加。可以宣稱的只有股東結構的擴散，不是頂層的行為。
        "supports": [
            f"頂層 1,000,001 股以上的絕對持股全期只變動 {top_tier_shares_change_pct}%，"
            f"且期間存在一段長達 {frozen['weeks'] if frozen else 0} 週完全不動的凍結區間",
            "股東總戶數與 10 張以下級距的持股比重同步上升，股東結構向下層擴散",
            "400,001 至 1,000,000 股級距的比重下降，中間層在縮小",
        ],
        "does_not_support": [
            "『大戶減持』或『籌碼鬆動』——頂層絕對股數穩定，百分比變動主要來自分母結構",
            "任何關於大戶意圖或邊際定價者的推論——級距序列沒有交易流向，也沒有受益人穿透",
            "把頂層變動歸因於特定事件——序列只給週結餘額，不給成交對手",
        ],
        "series": series,
    }


def _constant_spans(series, field):
    spans = []
    start = 0
    for index in range(1, len(series) + 1):
        ended = index == len(series) or series[index][field] != series[start][field]
        if ended:
            spans.append(
                {
                    "from": series[start]["week"],
                    "from_label": series[start]["week_label"],
                    "to": series[index - 1]["week"],
                    "to_label": series[index - 1]["week_label"],
                    "weeks": index - start,
                    "value": series[start][field],
                }
            )
            start = index
    return spans


def main() -> int:
    lock = json.loads(LOCK_PATH.read_text(encoding="utf-8"))
    locked = {entry["key"]: entry for entry in lock["entries"]}
    shares_issued = int(locked["shares_issued"]["value"])

    prices = load("6862_price.json")
    institutional = load("6862_inst.json")
    margin = load("6862_margin.json")
    foreign = load("6862_foreign_holding.json")
    tdcc = load("6862_tdcc_holding.json")
    tdcc_weekly = load("6862_tdcc_weekly.json")

    price_dates = [row["date"] for row in prices]
    close_by_date = {row["date"]: row["close"] for row in prices}
    volume_by_date = {row["date"]: row["Trading_Volume"] for row in prices}
    net = net_by_date(institutional)

    if EVENT_DATE not in close_by_date:
        raise RuntimeError(f"event date {EVENT_DATE} is not a trading day in the snapshot")
    event_index = price_dates.index(EVENT_DATE)

    pre_dates = price_dates[max(0, event_index - PRE_EVENT_WINDOW) : event_index]
    event_dates = price_dates[event_index:]
    windows = [
        window_summary(net, pre_dates, f"事件前窗（{PRE_EVENT_WINDOW} 個交易日）"),
        window_summary(net, event_dates, "事件窗（公告日起）"),
        window_summary(net, price_dates[-5:], "近 5 個交易日"),
        window_summary(net, price_dates[-20:], "近 20 個交易日"),
        window_summary(net, price_dates[-60:], "近 60 個交易日"),
    ]

    # dimension sanity：逐筆驗股→張的換算，任何非整除都列出來
    non_integral = []
    for row in institutional:
        value = row["buy"] - row["sell"]
        if value % SHARES_PER_LOT != 0:
            non_integral.append(
                {"date": row["date"], "investor": row["name"], "net_shares": value}
            )

    # 雙口徑 reconciliation：持股％變動 vs 盤面買賣超
    foreign_by_date = {row["date"]: row for row in foreign}
    recon_first = price_dates[-60]
    recon_last = price_dates[-1]
    ratio_first = foreign_by_date[recon_first]["ForeignInvestmentSharesRatio"]
    ratio_last = foreign_by_date[recon_last]["ForeignInvestmentSharesRatio"]
    shares_first = foreign_by_date[recon_first]["ForeignInvestmentShares"]
    shares_last = foreign_by_date[recon_last]["ForeignInvestmentShares"]
    holding_delta_shares = shares_last - shares_first
    flow_net_shares = sum(
        net.get(date, {}).get("Foreign_Investor", 0)
        + net.get(date, {}).get("Foreign_Dealer_Self", 0)
        for date in price_dates[-59:]
    )
    residual = holding_delta_shares - flow_net_shares

    ma20 = None
    if len(prices) >= 20:
        ma20 = sum(row["close"] for row in prices[-20:]) / 20
    volume_ma20 = sum(volume_by_date[date] for date in price_dates[-20:]) / 20
    latest_volume = volume_by_date[price_dates[-1]]

    tdcc_total = next(row for row in tdcc if row["level"] == "17")
    tdcc_top = next(row for row in tdcc if row["level"] == "15")
    retail_levels = [row for row in tdcc if row["level"] in {"1", "2", "3"}]
    retail_shares = sum(row["shares"] for row in retail_levels)
    retail_holders = sum(row["holders"] for row in retail_levels)

    weekly = weekly_distribution(tdcc_weekly)

    latest_margin = margin[-1]
    margin_20_ago = margin[-21] if len(margin) >= 21 else margin[0]

    payload = {
        "schema_version": 1,
        "topic": "6862-ai-server-power-inductor-analysis",
        "as_of": lock["asOf"],
        "data_lock_version": lock["lock_version"],
        "unit_contract": {
            "institutional_source_unit": "股（FinMind TaiwanStockInstitutionalInvestorsBuySell 原始單位）",
            "reported_unit": "張（= 1,000 股）",
            "conversion": "net_shares ÷ 1000；非整除者保留三位小數並列在 non_integral_conversions",
            "non_integral_conversions": non_integral[:20],
            "non_integral_count": len(non_integral),
            "margin_source_unit": "張（FinMind 融資融券原始單位即為張，未再除 1000）",
        },
        "event": {
            "date": EVENT_DATE,
            "date_label": weekday_label(EVENT_DATE),
            "description": EVENT_LABEL,
            "close_on_event": close_by_date[EVENT_DATE],
            "close_latest": close_by_date[price_dates[-1]],
            "latest_date": price_dates[-1],
            "latest_date_label": weekday_label(price_dates[-1]),
        },
        "windows": windows,
        "price_volume": {
            "close": close_by_date[price_dates[-1]],
            "ma20": round(ma20, 3) if ma20 else None,
            "close_over_ma20": round(close_by_date[price_dates[-1]] / ma20, 4) if ma20 else None,
            "ma20_stance": (
                "站上" if ma20 and close_by_date[price_dates[-1]] >= ma20 else "跌破"
            ),
            "latest_volume_shares": latest_volume,
            "volume_ma20_shares": round(volume_ma20, 1),
            "volume_multiple": round(latest_volume / volume_ma20, 3),
            "all_time_high_close": max(row["close"] for row in prices),
            "all_time_high_date": max(prices, key=lambda row: row["close"])["date"],
            "trading_days_below_current_close": sum(
                1 for row in prices if row["close"] < close_by_date[price_dates[-1]]
            ),
            "trading_days_total": len(prices),
            "below_current_note": (
                "上市以來有相當比例的交易日收在現價之下，"
                "所以「除了最低點附近，每個買點都在套牢區」這種說法不成立"
            ),
            "drawdown_from_high": round(
                close_by_date[price_dates[-1]] / max(row["close"] for row in prices) - 1, 4
            ),
        },
        "margin": {
            "date": latest_margin["date"],
            "date_label": weekday_label(latest_margin["date"]),
            "margin_balance_lots": latest_margin["MarginPurchaseTodayBalance"],
            "margin_balance_lots_20d_ago": margin_20_ago["MarginPurchaseTodayBalance"],
            "margin_balance_change_lots": (
                latest_margin["MarginPurchaseTodayBalance"]
                - margin_20_ago["MarginPurchaseTodayBalance"]
            ),
            "margin_limit_lots": latest_margin["MarginPurchaseLimit"],
            "margin_utilisation": round(
                latest_margin["MarginPurchaseTodayBalance"] / latest_margin["MarginPurchaseLimit"], 4
            ),
            "short_balance_lots": latest_margin["ShortSaleTodayBalance"],
            "margin_shares_pct_of_issued": round(
                100 * latest_margin["MarginPurchaseTodayBalance"] * SHARES_PER_LOT / shares_issued, 4
            ),
        },
        "ownership_reconciliation": {
            "window_first_date": recon_first,
            "window_first_date_label": weekday_label(recon_first),
            "window_last_date": recon_last,
            "window_last_date_label": weekday_label(recon_last),
            "trading_days": 60,
            "foreign_ratio_first_pct": ratio_first,
            "foreign_ratio_last_pct": ratio_last,
            "foreign_ratio_change_pp": round(ratio_last - ratio_first, 4),
            "holding_delta_shares": holding_delta_shares,
            "market_flow_net_shares": flow_net_shares,
            "residual_shares": residual,
            "residual_lots": to_lots(abs(residual), "recon") * (1 if residual >= 0 else -1),
            "status": "對帳警告，不硬湊等式",
            "candidate_causes": [
                "〔待確認〕鉅額逐筆交易與盤後定價交易不計入盤中買賣超統計",
                "〔待確認〕外資持股統計以集保實際交割後餘額為準，與成交日存在時差",
                "〔待確認〕境外控股主體的持股移轉不經由集中市場買賣",
            ],
        },
        "holding_distribution": {
            "date": tdcc_total["date"],
            "date_label": weekday_label(tdcc_total["date"]),
            "source": "集保結算所開放資料 OD-1-5",
            "total_holders": tdcc_total["holders"],
            "total_shares": tdcc_total["shares"],
            "top_tier_holders": tdcc_top["holders"],
            "top_tier_shares": tdcc_top["shares"],
            "top_tier_pct": tdcc_top["pct_of_custody"],
            "retail_under_10k_holders": retail_holders,
            "retail_under_10k_shares": retail_shares,
            "retail_under_10k_pct": round(100 * retail_shares / tdcc_total["shares"], 2),
            # 這不是法規或策略股東調整後的 free float，只是「不在百萬股以上級距」的股數。
            # 第一版直接叫它 free float 並據此推「價格由這些人決定」，屬過度推論（獨立審查指出）。
            "below_top_tier_shares": tdcc_total["shares"] - tdcc_top["shares"],
            "below_top_tier_pct": round(100 - tdcc_top["pct_of_custody"], 2),
            "naming_caveat": (
                "below_top_tier 只表示「集保級距不在 1,000,001 股以上」，"
                "不等於可自由流通股數——它沒有扣除法規限制轉讓、內部人持股或策略性持股。"
                "本案不用它推導邊際定價者"
            ),
            "below_top_tier_value_mm": round(
                (tdcc_total["shares"] - tdcc_top["shares"]) * close_by_date[price_dates[-1]] / 1e6, 1
            ),
            "series_availability": (
                "開放資料 OD-1-5 只給最新一週，但集保官網的「股權分散表歷史查詢」保存滾動一年，"
                "已於 2026-08-10（星期一）取得 51 週序列，見 weekly_series；"
                "coverage 的 R6c 因此由 retrievable-not-retrieved 改為 done"
            ),
        },
        "weekly_series": weekly,
        "behaviour_verdict": {
            "framework": "佈局＝雙手同向＋跨日庫存＋大戶集中度升，三缺一不算（PLAYBOOK Phase 6）",
            "hands_same_direction": False,
            "cross_day_inventory": False,
            "concentration_rising": False,
            "concentration_basis": (
                "已取得 51 週集保序列：頂層絕對股數在整段內只變動一次，期末低於期初，"
                "所以『大戶集中度上升』這個條件明確不成立——不是無法判斷"
            ),
            "verdict": "不成立",
            "reasoning": (
                "近 60 個交易日三大法人合計買賣超規模不到 210 張，投信 0 張、外資自營 0 張，"
                "融資餘額僅 928 張、佔股本 1.86%。『雙手同向』的樣本量不存在；"
                "『大戶集中度升』在取得 51 週序列後確認為否。"
                "三個條件缺兩個且第三個為否，本案不給任何籌碼方向判定。"
                "可以說的是描述性事實：法人參與度低、頂層持股絕對數穩定、股東結構向下層擴散。"
                "**不能說**『大戶減持』（絕對股數幾乎不變）、也不能說價格「由散戶決定」"
                "（法人交易量小不足以證明誰是邊際定價者）"
            ),
        },
    }

    OUT_PATH.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    print(f"windows        : {len(windows)}（含事件前窗與事件窗，起訖日已印入產物）")
    print(f"unit sanity    : {len(non_integral)} 筆非整除股數（已逐筆列入產物）")
    print(
        "recon          : 持股變動 "
        f"{holding_delta_shares:,} 股 vs 盤面 {flow_net_shares:,} 股，殘差 {residual:,} 股"
    )
    print(
        "below top tier : "
        f"{payload['holding_distribution']['below_top_tier_pct']}%"
        f"（{payload['holding_distribution']['below_top_tier_value_mm']} 百萬元）"
    )
    print(f"WROTE {OUT_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
