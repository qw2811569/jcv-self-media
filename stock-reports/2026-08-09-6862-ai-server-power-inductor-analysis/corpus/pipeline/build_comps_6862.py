#!/usr/bin/env python3
"""Phase 3 comps for the 6862 high-power-inductor group.

metric 六元組（PLAYBOOK 紀律 #5）在這裡是硬約束：每一欄都附 entity scope /
metric / unit / denominator / period-asOf / methodology，六元組不一致的欄位
不放進同一張表比較。所以本表刻意**不**放「AI 營收佔比」——各家定義的 AI
範疇不同、分母不同，放進同一欄就是製造一個看起來可比、實際不可比的數字。

Run:  python3 build_comps_6862.py
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ANALYSIS_PATH = ROOT / "analysis.json"
LOCK_PATH = ROOT / "data-lock.json"
OUT_PATH = ROOT / "comps_6862.json"

MM = 1_000_000.0

# 納入／排除口徑。寫在程式裡而不是只寫在正文，因為 comps 名單是本案最容易
# 被上一輪 scratch 汙染的一格（把奇力新記成 6277、把在櫃買交易的臺慶科
# 記成「查無上市」）。判準要能被重跑。
INCLUSION = {
    "3357": {
        "tier": "core",
        "reason": (
            "純電感廠，產品線含 TLVR，是台股唯一在法說會簡報逐年揭露「AI Related」"
            "營收佔比的同業（2024 年 7%→2025 年 10%→2026Q1 12%）。與 6862 最直接可比"
        ),
    },
    "7912": {
        "tier": "core",
        "reason": (
            "主營即電感，2026-04-22（星期三）登錄興櫃。題材純度與 6862 同級，"
            "但興櫃無本益比、無季報、無集保申報，只能比股價與月營收，不進任何中位數"
        ),
    },
    "3236": {
        "tier": "periphery",
        "reason": (
            "電感產線佔營收 97.2%，但應用別以工業 44.3%、通訊 23.2% 為主，"
            "TLVR 仍在 roadmap 未量產。是電感廠但 AI 供電曝險弱"
        ),
    },
    "6155": {
        "tier": "periphery",
        "reason": (
            "主力為鐵氧體磁芯 62%＋積層晶片 21%，屬 EMI 材料而非功率電感。"
            "全年營收僅 6.3 億元，量級為 6862 的三分之一"
        ),
    },
    "6284": {
        "tier": "periphery",
        "reason": (
            "主體是天線（2024 年天線 42.0 億 vs 元件 31.7 億），非電感廠。"
            "AI 關聯僅微型一體成形電感打入 DDR5 for AI server"
        ),
    },
    "2327": {
        "tier": "group-proxy",
        "reason": (
            "已於 2022-01-05（星期三）以股份轉換吸收奇力新（2456），另含 Pulse。"
            "台股電感產能有相當比例已在這個集團底下，是族群代理而非同量級可比"
        ),
    },
    "2308": {
        "tier": "group-proxy",
        "reason": (
            "已於 2010-03-31（星期三）以股份轉換吸收乾坤 Cyntec，未單獨揭露其營收。"
            "同為族群代理；量級差三個數量級"
        ),
    },
    "2492": {
        "tier": "reference",
        "reason": (
            "MLCC 為主（2026Q1 MLCC 46.4%、電阻 22.2%、電感及其他 13.3%），"
            "且為佳邦母集團。列為被動元件大盤參考，不進電感中位數"
        ),
    },
}
# 下市三檔的日期一律以 TWSE 官方終止上市清單為準。第一版靠 FinMind 的
# 「序列停在哪一天」推論，三檔全錯（2456 差四年半、2452 差十四年、3068 誤判為代號不存在）。
EXCLUSIONS = [
    {
        "stock_id": "2456",
        "name": "奇力新",
        "status": "delisted",
        "delisting_date": "2022-01-05",
        "delisting_date_label": "2022-01-05（星期三）",
        "mechanism": "依企業併購法股份轉換予國巨（2327），每 1 股換 0.2002 股國巨，溢價 10.01%",
        "last_trading_day": "2021-12-28（星期二）收 94.60 元",
        "source": "臺灣證券交易所 OpenAPI 終止上市公司清單（DelistingDate 111/01/05）",
        "reason": "已非現存上市公司；其電感產能與品牌現屬國巨集團，以 2327 作族群代理",
    },
    {
        "stock_id": "2452",
        "name": "乾坤",
        "status": "delisted",
        "delisting_date": "2010-03-31",
        "delisting_date_label": "2010-03-31（星期三）",
        "mechanism": "股份轉換予台達電（2308），1.07 股乾坤換 1 股台達電",
        "last_trading_day": "2010-03-24（星期三）",
        "source": "臺灣證券交易所 OpenAPI 終止上市公司清單（DelistingDate 099/03/31）",
        "reason": "已下市十六年；Cyntec 現為台達電 100% 子公司且未單獨揭露營收，以 2308 作族群代理",
    },
    {
        "stock_id": "3068",
        "name": "美磊",
        "status": "delisted",
        "delisting_date": "2018-06-13",
        "delisting_date_label": "2018-06-13（星期三）",
        "mechanism": "股份轉換予奇力新，終止上櫃股數 93,467,444 股；奇力新其後併入國巨",
        "last_trading_day": "2018-06-06（星期三）為停止交易前最後交易日",
        "source": "TWSE 證券編碼查詢回傳 class_nofind；併購時程見鉅亨網 2018-05-18（星期五）報導",
        "reason": "已下市八年，現屬國巨體系",
    },
    {
        "stock_id": "2478",
        "name": "大毅",
        "status": "out-of-scope",
        "reason": "主營厚膜晶片電阻，非電感廠",
        "source": "公司產品線揭露",
    },
    {
        "stock_id": "3537",
        "name": "堡達",
        "status": "out-of-scope",
        "reason": (
            "被動元件通路商而非製造商。媒體曾把它列進電感族群，屬產業定位錯置，本案不採"
        ),
        "source": "公司主營業務揭露",
    },
    {
        "stock_id": "8043",
        "name": "蜜望實",
        "status": "out-of-scope",
        "reason": "被動元件通路商而非製造商",
        "source": "公司主營業務揭露",
    },
]

CORE_TIERS = {"core"}
# 中位數母體。集團代理（量級差 3 個數量級）與 MLCC 參考不進；
# 興櫃的 7912 沒有本益比與財報，能比的欄位自然落空。
MEDIAN_TIERS = {"core", "periphery"}
MARKETS = {
    "6862": "TWSE",
    "3357": "TPEx",
    "7912": "興櫃",
    "3236": "TPEx",
    "6155": "TWSE",
    "6284": "TPEx",
    "2492": "TWSE",
    "2327": "TWSE",
    "2308": "TWSE",
}
# 樣本數低於這個值就不叫中位數，正文改稱「單一對照」。
MIN_MEDIAN_SAMPLE = 3


def median(values, digits: int = 2):
    """偶數樣本會產生 (a+b)/2 的浮點尾巴；報出去的數字一律先收斂到有效位數。"""
    ordered = sorted(values)
    count = len(ordered)
    if count == 0:
        return None
    middle = count // 2
    raw = ordered[middle] if count % 2 == 1 else (ordered[middle - 1] + ordered[middle]) / 2
    return round(raw, digits)


def direction(value, positive: str, negative: str, flat: str = "與同業中位數相當") -> str:
    """比較句的方向由數字決定，不由作者決定。

    第一版把「本益比高於同業中位數、溢價」寫死在字串裡，重跑後實際值是 -75.4%，
    敘述整句反了而沒有任何東西會紅。PLAYBOOK 紀律 #9 講的就是這件事：
    改表之後敘事必須重算，所以敘事乾脆一開始就從數字生。
    """
    if value is None:
        return "無法比較（缺值）"
    if value > 0.02:
        return positive
    if value < -0.02:
        return negative
    return flat


def build_readings(target, rows, core, summary, locked):
    peer_3357 = next(row for row in rows if row["stock_id"] == "3357")
    growth_ranked = sorted(
        (row for row in rows if row.get("ttm_revenue_yoy_pct") is not None),
        key=lambda row: row["ttm_revenue_yoy_pct"],
    )
    target_rank = [row["stock_id"] for row in growth_ranked].index("6862") + 1
    negative_growth = [row["name"] for row in growth_ranked if row["ttm_revenue_yoy_pct"] < 0]
    gross_margin_ranked = sorted(
        (row for row in rows if row.get("fy2025_gross_margin_pct") is not None),
        key=lambda row: -row["fy2025_gross_margin_pct"],
    )
    gross_margin_rank = [row["stock_id"] for row in gross_margin_ranked].index("6862") + 1
    margin_gap_fy = round(
        target["fy2025_gross_margin_pct"] - summary["core_median_fy2025_gross_margin_pct"], 1
    )
    margin_gap_q = round(
        target["latest_quarter_gross_margin_pct"]
        - summary["core_median_latest_quarter_gross_margin_pct"],
        1,
    )

    return [
        (
            f"成長：6862 的 TTM 營收年增率 {target['ttm_revenue_yoy_pct']}%，"
            f"在本表 {len(growth_ranked)} 家裡排第 {target_rank} 名（由低到高）；"
            f"年減的公司共 {len(negative_growth)} 家（{'、'.join(negative_growth)}）。"
            f"與母體中位數 {summary['core_median_ttm_yoy_pct']}%（n={summary['core_peer_count']}）差 "
            f"{summary['growth_gap_pp_vs_core_median']} 個百分點"
        ),
        (
            f"本益比：6862 為 {target['per']}x，"
            f"對唯一可用同業 {summary['single_peer_id']} 的 {summary['single_peer_per']}x "
            + direction(
                summary["per_relative_to_single_peer"],
                f"高 {round(100 * (summary['per_relative_to_single_peer'] or 0), 1)}%",
                f"低 {abs(round(100 * (summary['per_relative_to_single_peer'] or 0), 1))}%",
            )
            + f"。{summary['per_median_usability_note']}"
        ),
        (
            f"市值口徑：6862 的 P/S 為 {target['ps_ttm']}x、P/B 為 {target['pbr']}x，"
            f"對母體中位數（P/S {summary['core_median_ps_ttm']}x、P/B {summary['core_median_pbr']}x，"
        f"n={summary['core_peer_count']}）分別"
            + direction(summary["ps_premium_vs_core_median"], "偏高", "偏低")
            + "與"
            + direction(summary["pbr_premium_vs_core_median"], "偏高", "偏低")
            + "。這兩把尺不受單季獲利波動影響，是本表裡比 P/E 可信的比較基準"
        ),
        (
            f"毛利率：FY2025 的 {target['fy2025_gross_margin_pct']}% 在本表 "
            f"{len(gross_margin_ranked)} 家中排第 {gross_margin_rank} 名，"
            f"高於母體中位數 {margin_gap_fy} 個百分點；"
            f"但最新一季 {target['latest_quarter_gross_margin_pct']}% 對母體中位數只剩 "
            f"{margin_gap_q} 個百分點的差距。"
            f"領先幅度在一年內收斂了 {round(margin_gap_fy - margin_gap_q, 1)} 個百分點"
        ),
        (
            f"最直接的對照是臺慶科 3357：同為電感廠、同一天收盤，"
            f"本益比 {peer_3357['per']}x、TTM 營收年增 {peer_3357['ttm_revenue_yoy_pct']}%、"
            f"市值 {peer_3357['market_cap_mm']} 百萬元；"
            f"6862 為 {target['per']}x、{target['ttm_revenue_yoy_pct']}%、"
            f"{target['market_cap_mm']} 百萬元。"
            "同族群、同時點，成長方向相反而本益比同一級距"
        ),
    ]


def main() -> int:
    analysis = json.loads(ANALYSIS_PATH.read_text(encoding="utf-8"))
    lock = json.loads(LOCK_PATH.read_text(encoding="utf-8"))
    locked = {entry["key"]: entry for entry in lock["entries"]}

    target = {
        "stock_id": "6862",
        "name": "三集瑞-KY",
        "tier": "target",
        "market": "TWSE",
        "price_close": analysis["market"]["price_close"],
        "price_date": analysis["market"]["price_date"],
        "price_date_label": analysis["market"]["price_date_label"],
        "per": analysis["market"]["per"],
        "pbr": analysis["market"]["pbr"],
        "market_cap_mm": analysis["market"]["market_cap_mm"],
        "market_cap_100m": round(analysis["market"]["market_cap_mm"] / 100, 1),
        "ps_ttm": analysis["market"]["ps_ttm"],
        "per_usable": True,
        "shares_issued": analysis["market"]["issued_shares"],
        "data_gaps": [],
        "ttm_revenue_mm": analysis["revenue_momentum"]["ttm_revenue_mm"],
        "ttm_revenue_yoy_pct": round(100 * analysis["revenue_momentum"]["ttm_yoy"], 1),
        "fy2025_revenue_mm": analysis["annual"]["2025"]["revenue_mm"],
        "fy2025_gross_margin_pct": round(100 * analysis["annual"]["2025"]["gross_margin"], 1),
        "fy2025_eps": analysis["annual"]["2025"]["eps"],
        "latest_quarter": "2026-03-31",
        "latest_quarter_gross_margin_pct": round(
            100 * analysis["quarterly"]["2026-03-31"]["gross_margin"], 1
        ),
        "latest_quarter_operating_margin_pct": round(
            100 * analysis["quarterly"]["2026-03-31"]["operating_margin"], 1
        ),
        "inclusion_reason": "本案標的",
    }

    rows = [target]
    for peer in analysis["peers"]:
        meta = INCLUSION[peer["stock_id"]]
        rows.append(
            {
                **{key: value for key, value in peer.items() if key != "name"},
                "name": peer["name"],
                "tier": meta["tier"],
                "market": MARKETS[peer["stock_id"]],
                # 億元欄位在這裡算好。第一版讓報告版面自己除以 100，
                # 於是七個市值只存在於 HTML 裡、不在任何底稿——new-claim diff 抓到了。
                "market_cap_100m": (
                    round(peer["market_cap_mm"] / 100, 1) if peer.get("market_cap_mm") else None
                ),
                "inclusion_reason": meta["reason"],
            }
        )

    core = [row for row in rows if row["tier"] in MEDIAN_TIERS]
    core_per_usable = [row for row in core if row.get("per_usable")]
    core_per_unusable = [row for row in core if not row.get("per_usable")]

    def collect(field, source):
        return [row[field] for row in source if row.get(field) is not None]

    summary = {
        "median_population": "core + periphery（不含集團代理 2327／2308 與 MLCC 參考 2492）",
        "core_peer_count": len(core),
        "core_per_usable_count": len(core_per_usable),
        "core_per_excluded": [
            {
                "stock_id": row["stock_id"],
                "name": row["name"],
                "per": row["per"],
                "ttm_eps_implied": row.get("ttm_eps_implied"),
                "latest_quarter_operating_margin_pct": row.get(
                    "latest_quarter_operating_margin_pct"
                ),
                "why": "分母趨近零：P/E 逾 60 倍或最新季營益率低於 5%，倍數已不在描述獲利",
            }
            for row in core_per_unusable
        ],
        # n<3 不叫中位數。policy 自己這樣寫，第一版卻仍輸出 core_median_per_usable
        # 並在下游用它算「族群溢價」——n=1 沒有中位數（獨立審查指出）。
        "core_median_per_all": median(collect("per", core)),
        "per_usable_available_n": len(core_per_usable),
        "single_peer_per": (
            collect("per", core_per_usable)[0] if len(core_per_usable) == 1 else None
        ),
        "single_peer_id": (
            core_per_usable[0]["stock_id"] if len(core_per_usable) == 1 else None
        ),
        "core_median_per_usable": (
            median(collect("per", core_per_usable)) if len(core_per_usable) >= MIN_MEDIAN_SAMPLE else None
        ),
        "core_median_pbr": median(collect("pbr", core)),
        "core_median_ps_ttm": median(collect("ps_ttm", core), 4),
        "core_median_ttm_yoy_pct": median(collect("ttm_revenue_yoy_pct", core)),
        "core_median_fy2025_gross_margin_pct": median(collect("fy2025_gross_margin_pct", core)),
        "core_median_latest_quarter_gross_margin_pct": median(
            collect("latest_quarter_gross_margin_pct", core)
        ),
        "target_per": target["per"],
        "target_pbr": target["pbr"],
        "target_ps_ttm": target["ps_ttm"],
        "target_ttm_yoy_pct": target["ttm_revenue_yoy_pct"],
        "target_fy2025_gross_margin_pct": target["fy2025_gross_margin_pct"],
        "target_latest_quarter_gross_margin_pct": target["latest_quarter_gross_margin_pct"],
    }
    # P/E 只剩一家可用時不算「族群溢價」，只算對單一同業的相對值。
    summary["per_premium_vs_usable_median"] = (
        round(summary["target_per"] / summary["core_median_per_usable"] - 1, 4)
        if summary["core_median_per_usable"]
        else None
    )
    summary["per_relative_to_single_peer"] = (
        round(summary["target_per"] / summary["single_peer_per"] - 1, 4)
        if summary["single_peer_per"]
        else None
    )
    summary["ps_premium_vs_core_median"] = (
        round(summary["target_ps_ttm"] / summary["core_median_ps_ttm"] - 1, 4)
        if summary["core_median_ps_ttm"]
        else None
    )
    summary["pbr_premium_vs_core_median"] = (
        round(summary["target_pbr"] / summary["core_median_pbr"] - 1, 4)
        if summary["core_median_pbr"]
        else None
    )
    summary["growth_gap_pp_vs_core_median"] = round(
        summary["target_ttm_yoy_pct"] - summary["core_median_ttm_yoy_pct"], 1
    )
    summary["available_n_by_metric"] = {
        field: len(collect(field, core))
        for field in (
            "per",
            "pbr",
            "ps_ttm",
            "ttm_revenue_yoy_pct",
            "fy2025_gross_margin_pct",
            "latest_quarter_gross_margin_pct",
        )
    }
    summary["available_n_note"] = (
        "母體納入 5 家，但興櫃的 7912 無本益比、無季報、無集保申報，各欄實際有值只有 4 家；"
        "P/E 再扣掉 3 家分母趨近零者只剩 1 家。中位數一律看 available_n_by_metric，"
        "不要沿用納入家數"
    )
    summary["per_median_usability_note"] = (
        f"中位數母體 {len(core)} 家中只有 {len(core_per_usable)} 家的 P/E 在描述獲利，"
        f"另 {len(core_per_unusable)} 家分母趨近零或無本益比。"
        f"含全部的中位數 {summary['core_median_per_all']}x 是被撐爆的值，不採用；"
        f"可用組只剩 {len(core_per_usable)} 家，低於 {MIN_MEDIAN_SAMPLE} 家的門檻，"
        "**沒有中位數可言**——只能對臺慶科 3357 做單一對照。"
        "族群層級的估值比較改看 P/S 與 P/B 兩把不受單季獲利波動影響的尺"
    )

    payload = {
        "schema_version": 1,
        "topic": "6862-ai-server-power-inductor-analysis",
        "as_of": lock["asOf"],
        "data_lock_version": lock["lock_version"],
        "metric_contract": {
            "entity_scope": "合併報表（consolidated），非母公司單體",
            "revenue_metric": "營業收入",
            "revenue_unit": "百萬元新台幣",
            "ttm_denominator": "近 12 個月月營收合計（2025-08 至 2026-07）",
            "per_pbr_period_as_of": "2026-08-07（星期五）交易所收盤揭示值",
            "per_methodology": "交易所口徑：股價 ÷ 最近四季累計 EPS。各家財報進度不同步，分母期間不完全對齊",
            "gross_margin_methodology": "毛利 ÷ 營業收入，同期單季或同年度四季合計，不混用",
            "deliberately_excluded_columns": [
                {
                    "column": "AI 營收佔比",
                    "why": (
                        "各家對『AI 相關』的定義與分母都不同，且多數只在法說會口頭揭露、"
                        "未進財報附註。放進同一欄會製造一個看起來可比、實際不可比的數字，"
                        "違反 metric 六元組"
                    ),
                },
                {
                    "column": "TLVR 產品營收",
                    "why": "無任何一家在申報文件揭露此分項",
                },
            ],
        },
        "inclusion_policy": {
            "core": "主營即電感，且對 AI 伺服器供電有已揭露的直接曝險（TLVR 或 AI 佔比）",
            "periphery": "是被動元件／電感製造商，但 AI 伺服器供電曝險弱或非主力",
            "group-proxy": (
                "已把台股電感同業吸收進體內的集團（國巨←奇力新、台達電←乾坤）。"
                "量級差兩到三個數量級，只作族群方向與估值上緣參考"
            ),
            "reference": "被動元件大型廠但主營非電感，只作大盤對照",
            "median_basis": (
                f"中位數母體＝core＋periphery，不含 group-proxy 與 reference。"
                f"樣本數低於 {MIN_MEDIAN_SAMPLE} 的欄位不稱中位數，改稱單一對照"
            ),
            "delisting_status_authority": (
                "存續狀態一律以 TWSE／TPEx 官方清單為準，不以行情資料源的序列末日推論。"
                "本案第一版用後者推論，三檔全錯"
            ),
        },
        "rows": rows,
        "exclusions": EXCLUSIONS,
        "summary": summary,
        "readings": build_readings(target, rows, core, summary, locked),
    }

    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"rows            : {len(rows)}（target 1 + peers {len(rows) - 1}）")
    per_label = (
        f"P/E 中位數 {summary['core_median_per_usable']}x"
        if summary["core_median_per_usable"]
        else f"P/E 無中位數（可用 n={summary['per_usable_available_n']}，改對 {summary['single_peer_id']} 的 {summary['single_peer_per']}x）"
    )
    print(f"median universe : {len(core)} 家 · {per_label} / P/S {summary['core_median_ps_ttm']}x / P/B {summary['core_median_pbr']}x")
    print(
        f"target relative : P/E {summary['per_relative_to_single_peer']}（對單一同業）"
        f" · P/S {summary['ps_premium_vs_core_median']} · P/B {summary['pbr_premium_vs_core_median']}"
    )
    print(f"available_n     : {summary['available_n_by_metric']}")
    print(f"growth gap      : {summary['growth_gap_pp_vs_core_median']} pp")
    print(f"exclusions      : {len(EXCLUSIONS)}")
    print(f"WROTE {OUT_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
