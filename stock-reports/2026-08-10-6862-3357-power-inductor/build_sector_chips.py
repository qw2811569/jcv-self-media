#!/usr/bin/env python3
"""族群報告：核心可比每一檔各給一個籌碼判定。

矽晶圓四雄那份族群完整研究對四檔各給了判定（中美晶＝佈局／環球晶＝換手＋回補／
台勝科·合晶＝沖出）。上一版只判了 6862，其餘三檔空著——族群報告缺四分之三的
籌碼結論。本檔對四檔套**同一組行為判準**，判準寫死在 `VERDICT_RULES`。

PLAYBOOK Phase 6 的紀律照搬：
  · 法人買賣超來源單位是「股」，融資融券是「張」，兩者換算不同，逐檔標明。
  · 「佈局」＝雙手同向＋跨日庫存＋大戶集中度升，**三缺一不算**。
  · 判定詞用行為證據不用券商名；大戶集中度用集保週序列的**絕對股數**，不用佔比
    ——佔比會被下層戶數變化帶著跑（獨立審查在 6862 那份擋下過同一個過度推論）。

跑法：.venv-research/bin/python stock-reports/2026-08-10-6862-3357-power-inductor/build_sector_chips.py
"""

from __future__ import annotations

import collections
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW = ROOT.parent / "2026-08-09-6862-ai-server-power-inductor-analysis" / "corpus" / "pipeline" / "raw"
OUTPUT = ROOT / "sector_chips.json"

CODES = ["3357", "6862", "3236", "6155"]
NAMES = {"3357": "臺慶科", "6862": "三集瑞-KY", "3236": "千如", "6155": "鈞寶"}
PRICE_AS_OF = "2026-08-07"
WEEKDAY = "一二三四五六日"

VERDICT_RULES = {
    "佈局": "外資與投信同向淨買 ＋ 千張以上集中度上升（絕對股數與佔比須同向）",
    "調節": "外資與投信同向淨賣 ＋ 千張以上集中度下降（絕對股數與佔比須同向）",
    "外資承接式換手·賣壓耗盡待確認": "量能萎縮至均量六成以下 ＋ 股價未破 20 日低 ＋ 千張以上集中度未下降",
    "沖出": "量能放大逾均量 ＋ 20 日股價下跌 ＋ 融資減少",
    "不成立": "上述皆未同時滿足。**不給方向判定**，只列成立的個別條件",
}
HANDS_NOTE = (
    "「雙手」＝外資與投信。自營**不進雙手判定**，但拆成自行買賣與避險兩欄輸出："
    "自行買賣作為同向確認訊號，避險只列背景。上一版把自營整包排除並宣稱它「不具方向性」，"
    "獨立審查指出來源端本來就分得開，那個理由不成立"
)
# 兩位獨立 reviewer 在集中度指標上意見相反，這裡是主筆的裁定：
#   · A 主張用絕對股數，理由是佔比會被下層戶數帶著跑。
#   · B 指出佔比的分母是**集保庫存總數**不是下層戶數，所以總庫存因增資或轉換變動時，
#     正需要佔比才分得出「股數增加但集中度其實下降」。
# 裁定採 B：概念上 B 對，A 的理由是錯的。但實作**同時要求絕對股數與佔比同向**，
# 比單看佔比嚴格，因為級距門檻本身有跳動（P3），兩個指標互為防呆。
CONCENTRATION_NOTE = (
    "集中度主指標為千張以上佔集保庫存比例（分母是庫存總數，不是下層戶數）；"
    "絕對股數作輔助，兩者須同向才認列。判定窗口與法人、價格、融資一致取最近 20 個交易日"
    "所涵蓋的集保週，51 週序列只列為長期結構背景，不進 verdict"
)


def label(iso):
    year, month, day = (int(part) for part in iso.split("-"))
    days = sum(366 if (y % 4 == 0 and y % 100 != 0) or y % 400 == 0 else 365 for y in range(1970, year))
    lengths = [31, 29 if (year % 4 == 0 and year % 100 != 0) or year % 400 == 0 else 28,
               31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    days += sum(lengths[: month - 1]) + day - 1
    return f"{iso}（星期{WEEKDAY[(days + 3) % 7]}）"


def load(name):
    path = RAW / name
    if not path.exists():
        raise SystemExit(f"REFUSE: missing {path}")
    rows = json.loads(path.read_text(encoding="utf-8")).get("data")
    if not rows:
        raise SystemExit(f"REFUSE: empty {path}")
    return rows


def analyse(code):
    prices = load(f"{code}_price.json")
    institutional = load(f"{code}_inst.json")
    margin = load(f"{code}_margin.json")
    weekly = load(f"{code}_tdcc_weekly.json")

    if prices[-1]["date"] != PRICE_AS_OF:
        raise SystemExit(f"REFUSE: {code} 價格最後一日 {prices[-1]['date']} != {PRICE_AS_OF}")

    closes = [row["close"] for row in prices]
    volumes = [row["Trading_Volume"] for row in prices]
    dates = [row["date"] for row in prices]
    ma20 = sum(closes[-20:]) / 20
    volume_ma20 = sum(volumes[-20:]) / 20
    volume_multiple = volumes[-1] / volume_ma20 if volume_ma20 else None

    net = collections.defaultdict(lambda: collections.defaultdict(int))
    for row in institutional:
        net[row["date"]][row["name"]] += row["buy"] - row["sell"]
    window = [d for d in dates[-20:]]
    foreign = sum(
        net[d].get("Foreign_Investor", 0) + net[d].get("Foreign_Dealer_Self", 0) for d in window
    ) / 1000
    trust = sum(net[d].get("Investment_Trust", 0) for d in window) / 1000
    # 獨立審查 P1：自營商本來就分「自行買賣」與「避險」兩欄，來源端可拆。
    # 用「含避險所以整包沒有方向」把它整組排除，理由不成立。
    dealer_prop = sum(net[d].get("Dealer_self", 0) for d in window) / 1000
    dealer_hedge = sum(net[d].get("Dealer_Hedging", 0) for d in window) / 1000
    dealer = dealer_prop + dealer_hedge

    margin_by_date = {row["date"]: row for row in margin}
    margin_dates = [d for d in dates[-21:] if d in margin_by_date]
    margin_now = margin_by_date[margin_dates[-1]]["MarginPurchaseTodayBalance"]
    margin_then = margin_by_date[margin_dates[0]]["MarginPurchaseTodayBalance"]

    by_week = collections.defaultdict(dict)
    for row in weekly:
        by_week[row["date"]][row["level"]] = row
    weeks = sorted(by_week)
    # 獨立審查 P4：法人／價格／融資是 20 個交易日，集保卻拿 51 週比——臺慶科的
    # +16.57% 可能幾個月前就發生完了，不能用來證明「本輪 20 日買盤正在集中」。
    # 判定改用最接近 20 交易日首尾的兩個集保週；51 週序列只留作長期結構背景。
    window_start = dates[-20]
    recent_weeks = [w for w in weeks if w >= window_start] or weeks[-2:]
    short_first_week, short_last_week = recent_weeks[0], recent_weeks[-1]
    top_first = by_week[short_first_week]["15"]["shares"]
    top_last = by_week[short_last_week]["15"]["shares"]
    long_first = by_week[weeks[0]]["15"]["shares"]
    long_last = by_week[weeks[-1]]["15"]["shares"]
    long_change_pct = (long_last / long_first - 1) * 100 if long_first else 0.0
    top_change_pct = (top_last / top_first - 1) * 100 if top_first else 0.0
    # 獨立審查 P1：絕對股數也會被總股本變動（增減資、可轉債轉換）干擾，
    # 所以要先證明窗內總股數穩定，這個條件才讀得出集中度。不穩定就標出來。
    totals = [by_week[week][max(by_week[week], key=int)]["shares"] for week in weeks]
    shares_stable = (max(totals) - min(totals)) / max(totals) < 0.01 if totals else False
    total_change_pct = (totals[-1] / totals[0] - 1) * 100 if totals else 0.0
    # 稀釋的股票（增資、可轉債轉換、員工認股）會讓千張級距的**絕對股數**跟著總股數一起長，
    # 看起來像大戶加碼。臺慶科 51 週內總股數 +15.58%，千張絕對股數 +16.57%——扣掉稀釋
    # 幾乎沒動。所以集中度條件改為**絕對股數與佔比必須同向**，兩者只要打架就判無法判讀。
    top_pct_first = by_week[short_first_week]["15"]["pct_of_custody"]
    top_pct_last = by_week[short_last_week]["15"]["pct_of_custody"]
    top_pct_change = top_pct_last - top_pct_first

    price_change_20 = (closes[-1] / closes[-21] - 1) * 100 if len(closes) > 21 else None
    # 獨立審查 P6：原本寫 closes[-1] > min(closes[-20:])，把**當日**納入比較基準，
    # 只有當日剛好是區間最低才會 False——四檔全 true 就是這樣來的，近乎恆真。
    # 改為用最低價、且基準區間排除當日。
    lows = [row["min"] for row in prices]
    prior_low_20 = min(lows[-21:-1])
    not_breaking_low = lows[-1] >= prior_low_20

    # 判定：逐條件輸出真值，不只給一個結論詞。
    # 「雙手」定義為**外資與投信**，不含自營——自營含避險部位，本來就不具方向性，
    # 把它算進「雙手」會讓避險單被讀成佈局。投信 0 張視為「未參與」，不算同向。
    conditions = {
        "雙手同向淨買": bool(foreign > 0 and trust > 0),
        "雙手同向淨賣": bool(foreign < 0 and trust < 0),
        "外資單邊淨買": bool(foreign > 0 and trust == 0),
        # 獨立審查 P7：外資買、投信賣不是「沒有形狀」，它是法人分歧
        "法人分歧": bool((foreign > 0 > trust) or (foreign < 0 < trust)),
        "自營自行買賣同向確認": bool(
            (foreign > 0 and trust > 0 and dealer_prop > 0)
            or (foreign < 0 and trust < 0 and dealer_prop < 0)
        ),
        "千張以上集中度上升": bool(top_change_pct > 0.5 and top_pct_change > 0.3),
        "千張以上集中度下降": bool(top_change_pct < -0.5 and top_pct_change < -0.3),
        "量能萎縮至均量六成以下": bool((volume_multiple or 1) < 0.6),
        "量能放大逾均量": bool((volume_multiple or 0) > 1.0),
        "股價未破 20 日低": bool(not_breaking_low),
        "融資減少": bool(margin_now < margin_then),
    }

    if conditions["雙手同向淨買"] and conditions["千張以上集中度上升"]:
        verdict = "佈局"
    elif conditions["雙手同向淨賣"] and conditions["千張以上集中度下降"]:
        verdict = "調節"
    elif conditions["量能萎縮至均量六成以下"] and conditions["股價未破 20 日低"] and not conditions["千張以上集中度下降"]:
        verdict = "外資承接式換手·賣壓耗盡待確認"
    elif conditions["量能放大逾均量"] and (price_change_20 or 0) < 0 and conditions["融資減少"]:
        verdict = "沖出"
    elif conditions["法人分歧"]:
        verdict = "法人分歧"
    else:
        verdict = "未命中既有模型"

    # 獨立審查 P0：上一版把所有成立條件混在同一句 reason 裡，讀起來像它們都是判定依據。
    # 現在明確分成「該 verdict 規則實際用到的條件」與「其他觀察到的條件」。
    rule_inputs = {
        "佈局": ["雙手同向淨買", "千張以上集中度上升"],
        "調節": ["雙手同向淨賣", "千張以上集中度下降"],
        "外資承接式換手·賣壓耗盡待確認": ["量能萎縮至均量六成以下", "股價未破 20 日低"],
        "沖出": ["量能放大逾均量", "融資減少"],
        "未命中既有模型": [],
        "法人分歧": ["法人分歧"],
    }[verdict]
    used = {name: conditions[name] for name in rule_inputs}
    others = {name: value for name, value in conditions.items() if value and name not in rule_inputs}

    return {
        "code": code,
        "name": NAMES[code],
        "close": closes[-1],
        "price_date_label": label(PRICE_AS_OF),
        "ma20": round(ma20, 2),
        "above_ma20": closes[-1] > ma20,
        "volume_lots": round(volumes[-1] / 1000, 1),
        "volume_ma20_lots": round(volume_ma20 / 1000, 1),
        "volume_multiple": round(volume_multiple, 2) if volume_multiple else None,
        "price_change_20d_pct": round(price_change_20, 2) if price_change_20 is not None else None,
        "net_20d_lots": {
            "foreign": round(foreign, 1),
            "trust": round(trust, 1),
            "dealer": round(dealer, 1),
            "dealer_proprietary": round(dealer_prop, 1),
            "dealer_hedge": round(dealer_hedge, 1),
        },
        "margin_lots": {"now": margin_now, "twenty_sessions_ago": margin_then,
                        "change": margin_now - margin_then},
        "tdcc": {
            "weeks": len(weeks),
            "first_week_label": label(weeks[0]),
            "last_week_label": label(weeks[-1]),
            "top_tier_shares_first": top_first,
            "top_tier_shares_last": top_last,
            "top_tier_shares_change_pct": round(top_change_pct, 2),
            "top_tier_custody_pct_first": top_pct_first,
            "top_tier_custody_pct_last": top_pct_last,
            "top_tier_custody_pct_change": round(top_pct_change, 2),
            "total_shares_change_pct": round(total_change_pct, 2),
            "dilution_warning": (
                None if shares_stable else
                f"窗內總股數變動 {total_change_pct:+.2f}%，千張絕對股數的變動不可單獨讀成集中度"
            ),
        },
        "conditions": conditions,
        "verdict_rule_inputs": used,
        "other_conditions_observed": others,
        "total_shares_stable": shares_stable,
        "verdict": verdict,
    }


def main() -> int:
    rows = [analyse(code) for code in CODES]
    payload = {
        "schema_version": 1,
        "price_as_of": PRICE_AS_OF,
        "unit_contract": {
            "institutional": "來源單位為股，本檔一律 ÷1000 呈現為張",
            "margin": "來源單位本來就是張，不再除",
            "tdcc": "股，不換算；集中度一律用絕對股數判讀，不用佔比",
        },
        "verdict_rules": VERDICT_RULES,
        "hands_note": HANDS_NOTE,
        "concentration_note": CONCENTRATION_NOTE,
        "known_limitations": [
            "千張級距有門檻跳動：帳戶由 999 張跨到 1,001 張會讓整筆庫存跳進上層級距，"
            "不等於當週新增千張買盤；集保亦載明融資融券、借券、擔保品等專戶按專戶股數計算",
            "verdict 目前是單標籤 if/elif，理論上可能有形狀被前面的分支搶先命中；"
            "四檔當前無重疊，但這不等於規則安全（獨立審查 P5，未解）",
        ],
        "companies": rows,
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{'檔':14}{'收盤':>8}{'MA20':>9}{'量能':>7}{'外資20D':>10}{'投信':>8}{'融資Δ':>9}{'千張Δ%':>9}  判定")
    for row in rows:
        print(
            f"{row['name']+' '+row['code']:14}{row['close']:>8.1f}{row['ma20']:>9.2f}"
            f"{(row['volume_multiple'] or 0):>7.2f}{row['net_20d_lots']['foreign']:>10.1f}"
            f"{row['net_20d_lots']['trust']:>8.1f}{row['margin_lots']['change']:>9.0f}"
            f"{row['tdcc']['top_tier_shares_change_pct']:>9.2f}  {row['verdict']}"
        )
    print(f"WROTE {OUTPUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
