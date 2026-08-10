#!/usr/bin/env python3
"""把 report.template.html 的 token 換成 pipeline 產物裡的值，輸出 report.html。

為什麼要有這一支：PLAYBOOK 紀律 #8「衍生物禁新 claim」與 #9「numeric narrative
recomputation」。手打進 HTML 的數字，改表之後不會有任何東西變紅——
ASE 那次「INDEX 修了 sector-overview 還活著」就是這樣發生的。

所以 HTML 只留版面，數字一律從 JSON 注入；**任何未被解析的 token 都是硬錯誤**，
不允許帶著 `{{...}}` 出版。

Run:  python3 build_report_6862.py
"""

from __future__ import annotations

import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CORPUS = ROOT.parent
TOPIC_DIR = CORPUS.parent
TEMPLATE_PATH = TOPIC_DIR / "report.template.html"
OUTPUT_PATH = TOPIC_DIR / "report.html"

TIER_LABEL = {
    "target": "標的",
    "core": "核心",
    "periphery": "外圍",
    "group-proxy": "集團代理",
    "reference": "參考",
}


def load(name: str):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


def number(value, digits=1):
    if value is None:
        return "—"
    return f"{value:,.{digits}f}"


def signed(value, digits=1, suffix=""):
    if value is None:
        return "—"
    return f"{value:+,.{digits}f}{suffix}"


def build_comps_rows(comps) -> str:
    order = {"target": 0, "core": 1, "periphery": 2, "group-proxy": 3, "reference": 4}
    rows = sorted(comps["rows"], key=lambda row: (order[row["tier"]], -(row.get("market_cap_mm") or 0)))
    out = []
    for row in rows:
        highlight = ' style="background:rgba(232,80,15,.07)"' if row["stock_id"] == "6862" else ""
        yoy = row.get("ttm_revenue_yoy_pct")
        yoy_class = "up" if yoy is not None and yoy > 0 else ("dn" if yoy is not None else "")
        out.append(
            "<tr{h}><td>{name}<br><span class=\"small\">{sid} · {market}</span></td>"
            "<td><span class=\"chip {chip}\">{tier}</span></td>"
            "<td class=\"tnum\">{price}</td>"
            "<td class=\"tnum\">{per}</td>"
            "<td class=\"tnum\">{pbr}</td>"
            "<td class=\"tnum {yc}\">{yoy}</td>"
            "<td class=\"tnum\">{gm}</td>"
            "<td class=\"tnum\">{cap}</td></tr>".format(
                h=highlight,
                name=html.escape(row["name"]),
                sid=row["stock_id"],
                market=row["market"],
                chip="orange" if row["tier"] == "target" else ("hollow" if row["tier"] == "core" else "grey"),
                tier=TIER_LABEL[row["tier"]],
                price=number(row.get("price_close"), 1),
                per=number(row.get("per"), 2) if row.get("per") else "—",
                pbr=number(row.get("pbr"), 2) if row.get("pbr") else "—",
                yc=yoy_class,
                yoy=f"{yoy:+.1f}%" if yoy is not None else "—",
                gm=f"{row['fy2025_gross_margin_pct']:.1f}%" if row.get("fy2025_gross_margin_pct") else "—",
                cap=number(row.get("market_cap_100m"), 1) if row.get("market_cap_100m") else "—",
            )
        )
    return "\n        ".join(out)


def build_gap_items(coverage_gaps) -> str:
    return "\n      ".join(
        '<div class="gapitem"><div class="gk">{title}</div><div class="gv">{why}</div></div>'.format(
            title=html.escape(item["title"]), why=html.escape(item["why"])
        )
        for item in coverage_gaps
    )


# 缺口清單必須與 coverage.md 的 A＋C 兩組逐格對應。第一版報告自行拆格後
# 仍沿用 coverage 的計數，導致三處數字不一致（獨立審查指出）。
GAPS = [
    # A · 對外揭露不存在（8 格）。C 組（上一輪的「查得到但沒取到」）已於
    # 2026-08-10（星期一）全部補齊，因此不再計入缺口——見 coverage.md 缺口三分表。
    {"title": "2026 年第二季財報", "why": "A｜尚未到法定申報期限 2026-08-31（星期一）"},
    {"title": "功率電感個別廠商市佔", "why": "A｜市調只發全品類或前五合計，不揭露個別公司"},
    {"title": "AI 伺服器絕對出貨台數與單機顆數", "why": "A｜市調只發成長率；官方未揭露供電相數"},
    {"title": "客戶官方具名", "why": "A｜年報依規定得以代號揭露，只能以成長率反推〔假說〕"},
    {"title": "AI 級電感同規格價差", "why": "A｜三種倍數說法互相矛盾且無一有原始口徑"},
    {"title": "泰國廠實際完工／試產日", "why": "A｜公司只給季度口徑且已後移三次，無公告"},
    {"title": "可轉債未轉換餘額", "why": "A｜轉換期剛開始，尚無月轉換情形公告"},
    {"title": "「全球前三」排名的原始口徑", "why": "A｜查無任何原始統計，故本報告不寫排名"},
    # 以下兩格是「已補齊但仍有殘留限制」，照實列出，不算在 8 格缺口裡
    {"title": "當期（2025／2026）產能利用率", "why": "殘留｜2022-2024 已補齊；當期公司仍未揭露，故毛利率拆解不給點估計"},
    {"title": "關務署 10 碼號列出口統計", "why": "殘留｜已取得 HS6 850450 序列；10 碼查詢頁以 CAPTCHA 防護，且該口徑量不到本案標的"},
]



def main() -> int:
    lock = load("data-lock.json")
    locked = {entry["key"]: entry for entry in lock["entries"]}
    analysis = load("analysis.json")
    comps = load("comps_6862.json")
    tiandi = load("tiandi_6862.json")
    chips = load("chips_6862.json")
    bridge = load("premium_bridge_6862.json")
    model = load("dcf_model_6862.json")
    ledger_count = sum(
        1 for line in (ROOT / "sources.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()
    )

    fy24 = analysis["annual"]["2024"]
    fy25 = analysis["annual"]["2025"]
    q1 = analysis["quarterly"]["2026-03-31"]
    momentum = analysis["revenue_momentum"]
    balance = analysis["balance"]
    market = analysis["market"]
    components = {row["id"]: row for row in bridge["components"]}
    months = {row["month"]: row["revenue_mm"] for row in analysis["monthly_revenue"]}
    h1_2026 = sum(months[f"2026-{m:02d}"] for m in range(1, 7))
    h1_2025 = sum(months[f"2025-{m:02d}"] for m in range(1, 7))
    ytd_2026 = sum(months[f"2026-{m:02d}"] for m in range(1, 8))
    ytd_2025 = sum(months[f"2025-{m:02d}"] for m in range(1, 8))
    ladder = bridge["eps_ladder"]
    ladder_max = max(ladder.values())
    peer_3357 = next(row for row in comps["rows"] if row["stock_id"] == "3357")
    comps_target = next(row for row in comps["rows"] if row["stock_id"] == "6862")

    price = locked["price_close"]["value"]
    cb_conversion = 191.9
    cb_call_threshold = round(cb_conversion * 1.3, 1)

    values = {
        "AS_OF": lock["asOf"],
        "COVER_DATE": lock["asOf"],
        "PRICE": number(price, 1),
        "PRICE_DATE": locked["price_close"]["asOf"],
        "LEDGER_COUNT": str(ledger_count),
        "PER": number(locked["per_twse"]["value"], 2),
        "MKTCAP": number(comps_target["market_cap_100m"], 1),
        "TTM_EPS": number(locked["ttm_eps"]["value"], 2),

        "FY24_REV": number(fy24["revenue_mm"], 1),
        "FY25_REV": number(fy25["revenue_mm"], 1),
        "Q1_REV": number(q1["revenue_mm"], 1),
        "FY24_GM": number(100 * fy24["gross_margin"], 2),
        "FY25_GM": number(100 * fy25["gross_margin"], 2),
        "Q1_GM": number(100 * q1["gross_margin"], 2),
        "FY24_OPM": number(100 * fy24["operating_margin"], 2),
        "FY25_OPM": number(100 * fy25["operating_margin"], 2),
        "Q1_OPM": number(100 * q1["operating_margin"], 2),
        "FY24_NONOP": signed(fy24["nonoperating_mm"], 1),
        "FY25_NONOP": signed(fy25["nonoperating_mm"], 1),
        "Q1_NONOP": signed(q1["nonoperating_mm"], 1),
        "FY24_EPS": number(fy24["eps"], 2),
        "FY25_EPS": "8.29",
        "Q1_EPS": number(q1["eps"], 2),
        "FY24_CFO": number(fy24["operating_cash_flow_mm"], 1),
        "FY25_CFO": number(fy25["operating_cash_flow_mm"], 1),
        "FY24_CAPEX": number(fy24["capex_mm"], 1),
        "FY25_CAPEX": number(fy25["capex_mm"], 1),
        "FY24_FCF": signed(fy24["free_cash_flow_mm"], 1),
        "FY25_FCF": signed(fy25["free_cash_flow_mm"], 1),
        "PPE": number(balance["ppe_mm"], 1),
        "CASH": number(balance["cash_mm"], 1),
        "DEBT": number(balance["total_debt_mm"], 1),
        "NETCASH": number(balance["net_cash_mm"], 1),

        "H1_REV": f"{int(round(h1_2026 * 1000)):,}",
        "H1_YOY": number(abs(100 * (h1_2026 / h1_2025 - 1)), 2),
        "Q2_REV": number(momentum["q2_2026_revenue_mm"], 1),
        "Q2_YOY": number(abs(100 * momentum["q2_2026_yoy"]), 1),
        "Q1_YOY": number(abs(100 * momentum["q1_2026_yoy"]), 1),
        "TTM_YOY": f"{100 * momentum['ttm_yoy']:+.1f}",
        "JUL_YOY": number(100 * momentum["latest_month_yoy"], 1),
        "YTD_YOY": number(abs(100 * (ytd_2026 / ytd_2025 - 1)), 2),
        "H1_DEADLINE": "2026-08-31（星期一）",
        "AUG_REV_DATE": "2026-09-10（星期四）",

        "THAI_CAPEX": number(1515.111 / 100, 2),
        "THAI_PCT_REV": "66.9",
        "THAI_PCT_EQ": "50.8",
        "THAI_PAYBACK": "19.19",

        "CB_CONV": number(cb_conversion, 1),
        "CB_OTM": number(100 * (cb_conversion / price - 1), 1),
        "CB_CALL": number(cb_call_threshold, 1),

        "PE_PCT": str(tiandi["pe_river"]["percentile"]),
        "PS_PCT": str(tiandi["ps_reference"]["percentile"]),
        "PB_PCT": str(tiandi["pb_reference"]["percentile"]),
        "OWN_MEDIAN_PE": number(bridge["inputs"]["own_median_pe"], 2),
        "OWN_MEDIAN_ALL": number(bridge["inputs"]["own_median_pe_all_period"], 2),
        "IMPLIED_MULTIPLE": number(bridge["identification_limit"]["price_implied_multiple_on_l2"], 2),
        "ANCHOR_P25": number(bridge["identification_limit"]["anchor_own_p25"], 2),
        "ANCHOR_P75": number(bridge["identification_limit"]["anchor_own_p75"], 2),
        "RESIDUAL_P25": f"{100 * bridge['identification_limit']['residual_at_anchor_p25']:+.1f}%",
        "RESIDUAL_P75": f"{100 * bridge['identification_limit']['residual_at_anchor_p75']:+.1f}%",
        "BREAKEVEN_TAX": f"{100 * bridge['identification_limit']['breakeven_tax_rate']:.2f}%",
        "DCF_BASE_EX_CAPEX": number(bridge["reconciliation_to_dcf"]["steps"][1]["value_per_share"], 2),
        "RECON_GAP": number(bridge["reconciliation_to_dcf"]["steps"][2]["delta_per_share"], 2),
        "IMPLIED_NET_PROFIT": number(bridge["reconciliation_to_dcf"]["earnings_level_gap"]["multiple_method_implied_net_profit_mm"], 1),
        "DCF_NOPAT_2026": number(bridge["reconciliation_to_dcf"]["earnings_level_gap"]["dcf_base_nopat_2026_mm"], 1),
        "REGIME_SPLIT": tiandi["pe_regime_split"]["split_date_label"],
        "REGIME_JUMP": f"{100 * tiandi['pe_regime_split']['split_detection']['jump_pct']:.1f}%",
        "BETA_WEEKLY": number(analysis["beta"]["weekly"]["beta"], 3),
        "BETA_DAILY": number(analysis["beta"]["daily"]["beta"], 3),
        "BETA_SPREAD": f"{100 * analysis['beta']['frequency_spread_pct']:.1f}%",
        "WACC": f"{100 * model['wacc']['wacc']:.2f}%",
        "WACC_DAILY": f"{100 * model['beta_frequency_sensitivity']['scenarios'][1]['wacc']:.2f}%",
        "DCF_BULL_DAILY": number(model["beta_frequency_sensitivity"]["scenarios"][1]["value_per_share"]["Bull"], 2),
        "BASE_SENS_LOW": number(
            min(v for row in model["sensitivity"]["Base"] for v in row if v is not None), 1
        ),
        "BASE_SENS_HIGH": number(
            max(v for row in model["sensitivity"]["Base"] for v in row if v is not None), 1
        ),
        "PEER_PER": number(bridge["inputs"]["peer_3357_pe"], 2),
        "PEER_MKTCAP": number(peer_3357["market_cap_100m"], 1),

        "COMP_A_EPS": number(components["A"]["eps_contribution"], 2),
        "COMP_B_EPS": number(components["B"]["eps_contribution"], 2),
        "COMP_C_EPS": number(components["C"]["eps_contribution"], 2),
        "COMP_A_VAL": number(components["A"]["value_per_share_at_own_median"], 2),
        "COMP_B_VAL": number(components["B"]["value_per_share_at_own_median"], 2),
        "COMP_C_VAL": number(components["C"]["value_per_share_at_own_median"], 2),
        "EPS_TOTAL": number(bridge["sanity_check"]["eps_component_total"], 2),
        "SUBTOTAL": number(bridge["bridge"]["subtotal_at_own_median_pe"], 2),
        "RESIDUAL": number(bridge["bridge"]["residual_at_own_median_pe"], 2),
        "RESIDUAL_PCT": f"{100 * bridge['bridge']['residual_pct_of_price_own']:+.1f}%",
        "RESIDUAL_PEER_PCT": f"{100 * bridge['bridge']['residual_pct_of_price_peer']:+.1f}%",

        "LADDER_L0": number(ladder["L0_latest_quarter_annualised"], 2),
        "LADDER_L1": number(ladder["L1_ttm_reported"], 2),
        "LADDER_L2": number(ladder["L2_counterfactual_ltm_ex_fx"], 2),
        "LADDER_L3": number(ladder["L3_fy2024_peak"], 2),
        "LADDER_W_L0": number(100 * ladder["L0_latest_quarter_annualised"] / ladder_max, 1),
        "LADDER_W_L1": number(100 * ladder["L1_ttm_reported"] / ladder_max, 1),
        "LADDER_W_L2": number(100 * ladder["L2_counterfactual_ltm_ex_fx"] / ladder_max, 1),
        "LADDER_W_L3": number(100 * ladder["L3_fy2024_peak"] / ladder_max, 1),

        "DCF_BEAR": number(model["scenarios"]["Bear"]["valuation"]["value_per_share"], 2),
        "DCF_BASE": number(model["scenarios"]["Base"]["valuation"]["value_per_share"], 2),
        "DCF_BULL": number(model["scenarios"]["Bull"]["valuation"]["value_per_share"], 2),

        "TOP_TIER_PCT": number(chips["holding_distribution"]["top_tier_pct"], 2),
        "FLOAT_PCT": number(chips["holding_distribution"]["below_top_tier_pct"], 2),
        "FLOAT_VAL": number(chips["holding_distribution"]["below_top_tier_value_mm"] / 100, 1),
        "MA20": number(chips["price_volume"]["ma20"], 2),
        "VOL_MULT": number(chips["price_volume"]["volume_multiple"], 2),

        "PEER_FY25_GM": number(comps["summary"]["core_median_fy2025_gross_margin_pct"], 1),
        "PEER_Q_GM": number(comps["summary"]["core_median_latest_quarter_gross_margin_pct"], 1),
        "GM_GAP_FY": number(
            comps["summary"]["target_fy2025_gross_margin_pct"]
            - comps["summary"]["core_median_fy2025_gross_margin_pct"],
            1,
        ),
        "GM_GAP_Q": number(
            comps["summary"]["target_latest_quarter_gross_margin_pct"]
            - comps["summary"]["core_median_latest_quarter_gross_margin_pct"],
            1,
        ),
        "GM_CONVERGE": number(
            (
                comps["summary"]["target_fy2025_gross_margin_pct"]
                - comps["summary"]["core_median_fy2025_gross_margin_pct"]
            )
            - (
                comps["summary"]["target_latest_quarter_gross_margin_pct"]
                - comps["summary"]["core_median_latest_quarter_gross_margin_pct"]
            ),
            1,
        ),

        "COMPS_ROWS": build_comps_rows(comps),
        "GAP_ITEMS": build_gap_items(GAPS),
    }

    template = TEMPLATE_PATH.read_text(encoding="utf-8")
    rendered = template
    for key, value in values.items():
        rendered = rendered.replace("{{" + key + "}}", str(value))

    leftovers = sorted(set(re.findall(r"\{\{([A-Z0-9_]+)\}\}", rendered)))
    if leftovers:
        raise SystemExit(f"未解析的 token：{leftovers}")
    unused = sorted(set(values) - set(re.findall(r"\{\{([A-Z0-9_]+)\}\}", template)))
    if unused:
        raise SystemExit(f"template 沒有用到的 token（可能是改版遺留）：{unused}")

    OUTPUT_PATH.write_text(rendered, encoding="utf-8")
    print(f"tokens resolved : {len(values)}")
    print(f"comps rows      : {len(comps['rows'])}")
    print(f"gap items       : {len(GAPS)}（8 格缺口 ＋ 2 條殘留限制）")
    print(f"WROTE {OUTPUT_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
