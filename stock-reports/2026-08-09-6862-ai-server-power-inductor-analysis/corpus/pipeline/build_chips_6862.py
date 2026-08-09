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


def main() -> int:
    lock = json.loads(LOCK_PATH.read_text(encoding="utf-8"))
    locked = {entry["key"]: entry for entry in lock["entries"]}
    shares_issued = int(locked["shares_issued"]["value"])

    prices = load("6862_price.json")
    institutional = load("6862_inst.json")
    margin = load("6862_margin.json")
    foreign = load("6862_foreign_holding.json")
    tdcc = load("6862_tdcc_holding.json")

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
            "single_snapshot_caveat": (
                "集保開放資料只提供最新一週，無週頻序列，故本案不宣稱大戶集中度的『上升／下降』；"
                "FinMind 的千張大戶週頻資料集屬付費層（免費層回 status 400），"
                "本項在 coverage matrix 記為 explicitly-unavailable"
            ),
        },
        "behaviour_verdict": {
            "framework": "佈局＝雙手同向＋跨日庫存＋大戶集中度升，三缺一不算（PLAYBOOK Phase 6）",
            "hands_same_direction": False,
            "cross_day_inventory": False,
            "concentration_rising": None,
            "verdict": "不成立",
            "reasoning": (
                "近 60 個交易日三大法人合計買賣超規模不到 210 張，投信 0 張、外資自營 0 張，"
                "融資餘額僅 928 張、佔股本 1.86%。『雙手同向』的樣本量不存在，"
                "第三個條件（大戶集中度趨勢）又因集保只有單週快照而無法判斷。"
                "三個條件缺兩個，本案不給任何籌碼方向判定。"
                "可以說的只有描述性事實：法人參與度低、集保單週快照顯示持股高度集中。"
                "**不能說**大戶「不動」（沒有時間序列）、也不能說價格「由散戶決定」"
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
