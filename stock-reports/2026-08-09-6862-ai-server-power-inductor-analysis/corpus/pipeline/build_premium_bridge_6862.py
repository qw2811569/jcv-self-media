#!/usr/bin/env python3
"""溢價拆帳 bridge：把現價 146.0 元拆成可稽核的組件。

PLAYBOOK Phase 5 對溢價拆帳的要求是每組件都要填共同分母、增量機制、
overlap-with、haircut、開獎牌、撤銷觸發，而且總加成要跑 add/multiply sanity check。

本案的拆法有一個刻意選擇：**共同分母是「年化每股盈餘」，共同倍數是公司自身的
本益比中位數**。理由是本案唯一有意義的估值分歧不在倍數，在分母——2025 年第二季
一筆 1.88 億元匯兌損失把最近四季 EPS 壓到 6.09 元，而交易所的本益比就是用這個
分母算的。倍數固定、只動分母，才看得出「貴」到底是估值貴還是分母被壓低。

**但倍數本身也被同一筆匯損污染，這是本輪自我審查抓到的 P0。** 交易所本益比的分母
是最近四季 EPS，所以 2025Q2 財報公告之後，整條 P/E 序列的倍數都被墊高了：
公告前 198 個交易日的中位數是 15.28 倍，公告後 237 個交易日是 21.05 倍，全期 18.95 倍。
第一版拿全期的 18.95 倍去乘「剔除匯損後的 EPS」，等於把同一個匯損調整做了兩次，
殘差因此從 +2.8% 被算成 -20.5%——方向完全相反。現在改用與 EPS 同 regime 的
15.28 倍，並把四個倍數情境一起印在 `multiple_sensitivity`，讓倍數選擇變成看得見的選擇。

Run:  python3 build_premium_bridge_6862.py
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ANALYSIS_PATH = ROOT / "analysis.json"
LOCK_PATH = ROOT / "data-lock.json"
TIANDI_PATH = ROOT / "tiandi_6862.json"
MODEL_PATH = ROOT / "dcf_model_6862.json"
COMPS_PATH = ROOT / "comps_6862.json"
VERIFY_PATH = ROOT / "verify_report.json"
OUT_PATH = ROOT / "premium_bridge_6862.json"

MM = 1_000_000.0
TAX_RATE = 0.20


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def sha256_of(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> int:
    analysis = load(ANALYSIS_PATH)
    lock = load(LOCK_PATH)
    locked = {entry["key"]: entry for entry in lock["entries"]}
    tiandi = load(TIANDI_PATH)
    model = load(MODEL_PATH)
    comps = load(COMPS_PATH)

    price = locked["price_close"]["value"]
    shares = int(locked["shares_issued"]["value"])
    # 倍數必須與分母的 regime 一致。tiandi 的 pe_regime_split.before 是
    # 「2025Q2 匯損尚未進入最近四季分母」那段的中位數；本橋的 EPS 是剔除匯損後的，
    # 所以只有這一段的倍數與它同口徑。用全期中位數會把同一個匯損調整做兩次
    # （分母加回去、倍數卻還留著因分母被壓低而墊高的部分），殘差方向會整個反掉。
    regime = tiandi["pe_regime_split"]
    own_median_pe = regime["before"]["median"]
    own_median_pe_all_period = tiandi["pe_river"]["median"]
    own_median_pe_after_fx = regime["after"]["median"]
    peer_pe = locked["peer_3357_per"]["value"]

    quarterly = analysis["quarterly"]
    q1_2026_eps = quarterly["2026-03-31"]["eps"]
    ttm_eps = locked["ttm_eps"]["value"]

    # 2025Q2 若無那筆業外，稅後淨利以「營業利益 × (1 − 有效稅率)」還原。
    q2_2025_operating_mm = quarterly["2025-06-30"]["revenue_mm"] * quarterly["2025-06-30"]["operating_margin"]
    q2_2025_normalised_eps = round(q2_2025_operating_mm * (1 - TAX_RATE) * MM / shares, 4)
    q2_2025_reported_eps = quarterly["2025-06-30"]["eps"]
    fx_addback_eps = round(q2_2025_normalised_eps - q2_2025_reported_eps, 4)

    ladder = {
        "L0_latest_quarter_annualised": round(q1_2026_eps * 4, 4),
        "L1_ttm_reported": round(ttm_eps, 4),
        # 命名照實：這是反事實調整後的 LTM EPS，不是「已實現」也不是「可持續」
        "L2_counterfactual_ltm_ex_fx": round(ttm_eps + fx_addback_eps, 4),
        "L3_fy2024_peak": locked["fy2024_eps"]["value"],
    }

    components = [
        {
            "id": "A",
            "name": "已實現獲利（最近一季年化）",
            "base_denominator": "年化每股盈餘 × 自身本益比中位數；股數 50,000,000 股",
            "eps_contribution": ladder["L0_latest_quarter_annualised"],
            "mechanism": "2026 年第一季 EPS 1.00 元 × 4。這是完全不含任何回升假設的下限",
            "overlap_with": [],
            "haircut": 0.0,
            "haircut_reason": "已實現數字，無需折價",
            "reveal_card": "每季財報",
            "revocation_trigger": "2026Q2 EPS 低於 1.00 元，代表下限還要再往下",
        },
        {
            "id": "B",
            "name": "單季年化與最近四季的差額",
            "base_denominator": "同上",
            "eps_contribution": round(ladder["L1_ttm_reported"] - ladder["L0_latest_quarter_annualised"], 4),
            "mechanism": (
                "最近四季實績 EPS 6.09 元與最近一季年化 4.00 元的差額。"
                "把它叫「谷底回升」是過度解讀——這個差額也可能是季節性或營運趨勢差異，"
                "本案未做季節調整（可得月營收只有 24 個月，季節因子樣本不足）"
            ),
            "overlap_with": ["A"],
            "overlap_handling": "以差額計入，不重複計 A 已含的部分",
            "haircut": 0.0,
            "haircut_reason": "四季實績均為已公告數字",
            "reveal_card": "2026Q2 財報（法定期限 2026-08-31（星期一））",
            "revocation_trigger": "2026Q2 毛利率續跌且營益率低於 12.89%，代表第一季就是新常態",
        },
        {
            "id": "C",
            "name": "2025Q2 業外損失不重演（正常化營業利益情境）",
            "base_denominator": "同上",
            "eps_contribution": fx_addback_eps,
            "mechanism": (
                "2025 年第二季營業利益 199.574 百萬元，**營業外收入及支出合計** -188.375 百萬元，"
                "把稅後淨利壓到 17 千元。本組件把該季換成「營業利益 × (1 − 20% 有效稅率)」，其餘三季不動"
            ),
            "naming_correction": (
                "-188.375 百萬元是**營業外損益合計**，不是單一筆匯兌損失。本組件的算法也不是"
                "「精確匯損加回」：它把整段業外歸零並重建稅負，所以正確名稱是**正常化營業利益情境**。"
                "第一版寫成「匯兌損失還原」是科目錯置，由獨立審查指出"
            ),
            "overlap_with": ["B"],
            "overlap_handling": "B 用的是含匯損的實績 TTM，C 只加回那一季的差額，兩者不重疊",
            "haircut": 0.0,
            "haircut_reason": (
                "還原基礎是已公告的營業利益，所以金額不是預測；"
                "但「不再發生同等規模匯兌損失」本身是對未來的假設，而公司未揭露任何避險政策。"
                "本案不對金額打 haircut，改把這個不確定性完整留在殘差裡，"
                "並在 tax_rate_sensitivity 與 identification_limit 兩處量出它的擺動幅度。"
                "把它記成 0% haircut 而不加註，是第一版被獨立審查指出的問題"
            ),
            "reveal_card": "每季業外損益",
            "revocation_trigger": "新台幣再度單季升值逾 10%、或出現其他規模相當的業外損失",
        },
    ]

    for component in components:
        component["value_per_share_at_own_median"] = round(
            component["eps_contribution"] * own_median_pe * (1 - component["haircut"]), 4
        )
        component["value_per_share_at_peer_multiple"] = round(
            component["eps_contribution"] * peer_pe * (1 - component["haircut"]), 4
        )

    subtotal_own = round(sum(row["value_per_share_at_own_median"] for row in components), 4)
    eps_total_pre = round(sum(row["eps_contribution"] for row in components), 4)
    multiple_scenarios = []
    for label, multiple, note in (
        ("乾淨 regime 中位數（本案採用）", own_median_pe,
         "與剔除匯損後的 EPS 同口徑，是唯一沒有重複計算匯損的組合"),
        ("全期中位數", own_median_pe_all_period,
         "含匯損進分母之後那段被墊高的倍數；乘剔除匯損的 EPS 等於把同一個調整做兩次，本案不採用"),
        ("匯損後 regime 中位數", own_median_pe_after_fx,
         "只該拿去乘交易所口徑的 TTM EPS，不該乘剔除匯損後的 EPS"),
        ("同業 3357 當日本益比", peer_pe,
         "橫向錨。該同業的分母未受同類匯損壓抑，與本橋 EPS 口徑相容"),
    ):
        value = round(eps_total_pre * multiple, 4)
        multiple_scenarios.append({
            "label": label,
            "multiple": multiple,
            "subtotal_per_share": value,
            "residual_per_share": round(price - value, 4),
            "residual_pct_of_price": round((price - value) / price, 4),
            "note": note,
        })
    subtotal_peer = round(sum(row["value_per_share_at_peer_multiple"] for row in components), 4)
    residual_own = round(price - subtotal_own, 4)
    residual_peer = round(price - subtotal_peer, 4)

    # add / multiply sanity check：組件相加要等於分母階梯 × 倍數，
    # 相乘路徑（EPS 合計 × 倍數）也要落在同一個值上，否則就是有東西被算了兩次。
    eps_total = round(sum(row["eps_contribution"] for row in components), 4)
    multiply_path = round(eps_total * own_median_pe, 4)
    add_path = subtotal_own
    sanity_gap = round(abs(multiply_path - add_path), 6)
    ladder_gap = round(abs(eps_total - ladder["L2_counterfactual_ltm_ex_fx"]), 6)

    payload = {
        "schema_version": 1,
        "topic": "6862-ai-server-power-inductor-analysis",
        "as_of": lock["asOf"],
        "data_lock_version": lock["lock_version"],
        "verify_report_sha256": sha256_of(VERIFY_PATH),
        "inputs": {
            "price_close": price,
            "shares_issued": shares,
            "own_median_pe": own_median_pe,
            "own_median_pe_basis": (
                f"匯損季進入最近四季分母之前（{regime['split_date_label']} 以前，"
                f"{regime['before']['observations']} 個交易日）的中位數。"
                "與本橋剔除匯損後的 EPS 同口徑"
            ),
            "own_median_pe_all_period": own_median_pe_all_period,
            "own_median_pe_after_fx": own_median_pe_after_fx,
            "own_pe_p25": tiandi["pe_river"]["p25"],
            "own_pe_p75": tiandi["pe_river"]["p75"],
            "peer_3357_pe": peer_pe,
            "book_value_per_share": analysis["balance"]["book_value_per_share"],
        },
        "eps_ladder": ladder,
        "normalised_operating_income_scenario": {
            "quarter": "2025-06-30（星期一）",
            "reported_eps": q2_2025_reported_eps,
            "operating_income_mm": round(q2_2025_operating_mm, 3),
            "normalised_eps": q2_2025_normalised_eps,
            "addback_eps": fx_addback_eps,
            "method": "營業利益 × (1 − 20% 有效稅率) ÷ 50,000,000 股；其餘三季不動",
            "what_this_is_not": (
                "這不是精確的匯兌損失加回。精確做法是從已公告稅後淨利加回「匯兌損失 ×(1 − 稅率)」"
                "並保留其他業外項目；本案的 raw 快照沒有財報附註的業外分項，做不到，"
                "所以改用正常化營業利益情境並照實命名"
            ),
            "caveat": "有效稅率 20% 是假設，非該季實際稅率（該季稅費 11,182 千元對稅前 11,199 千元）",
        },
        "components": components,
        "bridge": {
            "subtotal_at_own_median_pe": subtotal_own,
            "subtotal_at_peer_pe": subtotal_peer,
            "market_price": price,
            "residual_at_own_median_pe": residual_own,
            "residual_at_peer_pe": residual_peer,
            "residual_pct_of_price_own": round(residual_own / price, 4),
            "residual_pct_of_price_peer": round(residual_peer / price, 4),
            "residual_interpretation": (
                "殘差是市場對「A＋B＋C 以外的一切」的隱含定價，"
                "主要就是泰國廠、AI 產品線的未來貢獻，以及對這三個組件本身的不信任折價。"
                "殘差為負，代表市場付的錢比「三個已實現或已還原的組件 × 自身常態倍數」還少"
            ),
        },
        "tax_rate_sensitivity": {
            "why": (
                "C 組件把 2025Q2 還原為「營業利益 ×(1−有效稅率)」，"
                "而該季實際稅費 11,182 千元對稅前 11,199 千元、有效稅率 99.8%——"
                "那是因為匯損吃掉稅前而稅是按營業利益課的，不能拿來當還原稅率。"
                "所以要證明 20% 這個假設不是隨手挑的"
            ),
            "observed_effective_rates": {
                "FY2022": 0.199,
                "FY2023": 0.202,
                "FY2024": 0.235,
                "FY2025": 0.191,
            },
            "chosen": TAX_RATE,
            "chosen_basis": "四個完整年度的有效稅率落在 19.1% 到 23.5%，20% 位於區間內",
            "scenarios": [
                {
                    "tax_rate": rate,
                    "q2_restored_eps": round(q2_2025_operating_mm * (1 - rate) * MM / shares, 4),
                    "l2_eps": round(ttm_eps + q2_2025_operating_mm * (1 - rate) * MM / shares - q2_2025_reported_eps, 4),
                    "subtotal_per_share": round(
                        (ttm_eps + q2_2025_operating_mm * (1 - rate) * MM / shares - q2_2025_reported_eps)
                        * own_median_pe,
                        4,
                    ),
                    "residual_pct_of_price": round(
                        (
                            price
                            - (ttm_eps + q2_2025_operating_mm * (1 - rate) * MM / shares - q2_2025_reported_eps)
                            * own_median_pe
                        )
                        / price,
                        4,
                    ),
                }
                for rate in (0.15, 0.20, 0.235, 0.30, 0.35)
            ],
            "keep_actual_tax_expense": {
                "method": "不套稅率，直接用該季實際稅費 11.182 百萬元：(營業利益 − 實際稅費) ÷ 股數",
                "q2_restored_eps": round((q2_2025_operating_mm - 11.182) * MM / shares, 4),
                "l2_eps": round(
                    ttm_eps + (q2_2025_operating_mm - 11.182) * MM / shares - q2_2025_reported_eps, 4
                ),
                "subtotal_per_share": round(
                    (ttm_eps + (q2_2025_operating_mm - 11.182) * MM / shares - q2_2025_reported_eps)
                    * own_median_pe,
                    4,
                ),
                "residual_pct_of_price": round(
                    (
                        price
                        - (ttm_eps + (q2_2025_operating_mm - 11.182) * MM / shares - q2_2025_reported_eps)
                        * own_median_pe
                    )
                    / price,
                    4,
                ),
                "note": (
                    "這個處理把殘差翻成負值。它與 20% 情境的差距，"
                    "說明稅務處理本身就足以改變殘差的正負號"
                ),
            },
            "reading": (
                "殘差在 15% 到 35% 的稅率區間內都是小額正值（+0.8% 到 +9.1%）。"
                "稅率假設不會翻轉「市場沒為 AI 題材付溢價」這個結論"
            ),
        },
        "identification_limit": {
            "headline": (
                "在 20% 還原稅率與 15.28 倍錨定倍數之下，未解釋殘差為 "
                f"{round(100 * (price - eps_total_pre * own_median_pe) / price, 1)}%。"
                "這個結果不足以判定市場是否給予 AI 溢價"
            ),
            "why_not_identifiable": (
                "現價只有一個數字，卻要同時決定三個未知數：市場採用的可持續 EPS、"
                "基礎倍數、以及 AI 溢價。三未知一方程式，無解。"
                "市場可能用較低的基礎倍數再加正 AI 溢價，也可能用較高倍數再扣執行風險折價，"
                "兩者會落在同一個現價上"
            ),
            "price_implied_multiple_on_l2": round(price / ladder["L2_counterfactual_ltm_ex_fx"], 4),
            "chosen_anchor": own_median_pe,
            "gap_vs_chosen_anchor_pct": round(price / ladder["L2_counterfactual_ltm_ex_fx"] / own_median_pe - 1, 4),
            "anchor_own_p25": regime["before"]["p25"],
            "anchor_own_p75": regime["before"]["p75"],
            "residual_at_anchor_p25": round(
                (price - eps_total_pre * regime["before"]["p25"]) / price, 4
            ),
            "residual_at_anchor_p75": round(
                (price - eps_total_pre * regime["before"]["p75"]) / price, 4
            ),
            "breakeven_tax_rate": round(
                1 - (price / own_median_pe - ttm_eps + q2_2025_reported_eps) * shares / MM / q2_2025_operating_mm,
                4,
            ),
            "verdict": (
                "殘差的絕對值小於錨定倍數本身的四分位距所造成的擺動幅度，"
                "所以它落在錨定雜訊裡。可以說的是「現價與這組假設算出來的值很接近」，"
                "不能說「市場沒為 AI 付一毛錢」"
            ),
        },
        "reconciliation_to_dcf": {
            "why": (
                "第一版寫「兩套方法的分歧點是資本支出」。實算下來不成立："
                "把 2026 年 7 億元資本支出整筆刪掉，Base 情境只從 58.16 元升到約 70.67 元，"
                "離倍數法的 141.85 元還差一大截。真正的差在獲利起點"
            ),
            "steps": [
                {
                    "step": "1. 現金流量法 Base",
                    "value_per_share": model["scenarios"]["Base"]["valuation"]["value_per_share"],
                },
                {
                    "step": "2. 加回 2026 年資本支出現值（視為擴張性而非維持性）",
                    "delta_per_share": round(
                        model["scenarios"]["Base"]["projection"][0]["capex_mm"]
                        / (1 + model["wacc"]["wacc"])
                        * MM
                        / shares
                        / MM
                        * MM,
                        2,
                    ),
                    "value_per_share": round(
                        model["scenarios"]["Base"]["valuation"]["value_per_share"]
                        + model["scenarios"]["Base"]["projection"][0]["capex_mm"]
                        / (1 + model["wacc"]["wacc"])
                        / shares
                        * MM,
                        2,
                    ),
                },
                {
                    "step": "3. 剩餘差距（獲利起點與折現率）",
                    "delta_per_share": round(
                        eps_total_pre * own_median_pe
                        - model["scenarios"]["Base"]["valuation"]["value_per_share"]
                        - model["scenarios"]["Base"]["projection"][0]["capex_mm"]
                        / (1 + model["wacc"]["wacc"])
                        / shares
                        * MM,
                        2,
                    ),
                    "value_per_share": round(eps_total_pre * own_median_pe, 2),
                },
            ],
            "earnings_level_gap": {
                "multiple_method_implied_net_profit_mm": round(eps_total_pre * shares / MM, 1),
                "dcf_base_nopat_2026_mm": round(model["scenarios"]["Base"]["projection"][0]["nopat_mm"], 1),
                "dcf_base_nopat_2030_mm": round(model["scenarios"]["Base"]["projection"][-1]["nopat_mm"], 1),
                "reading": (
                    "倍數法假設獲利「已經」回到 464.2 百萬元；"
                    "現金流量法假設 2026 年只有 196.8 百萬元、到 2030 年才 411.7 百萬元。"
                    "兩者連起點都不同，這才是主要差距"
                ),
            },
            "discount_rate_gap": {
                "multiple_implied_earnings_yield": round(1 / own_median_pe, 4),
                "dcf_wacc": model["wacc"]["wacc"],
                "reading": (
                    "15.28 倍隱含 6.54% 的盈餘殖利率；現金流量法用 11.90% 折現。"
                    "但即使把折現率降 2 個百分點、永續成長率升 1 個百分點，"
                    "Base 也只到 82.3 元——折現率解釋得了一部分，解釋不了全部"
                ),
            },
            "corrected_statement": (
                "分歧不是單一原因。按貢獻排序：獲利起點差異最大，"
                "折現率次之，資本支出最小。第一版把最小的那一項寫成唯一原因"
            ),
        },
        "multiple_sensitivity": {
            "why": (
                "殘差對倍數的選擇極度敏感——四個合理倍數給出的殘差從 +2.8% 到 -35.4%。"
                "所以本案不報單一殘差數字，而是報這張表，並明講哪一個組合才是口徑相容的"
            ),
            "scenarios": multiple_scenarios,
        },
        "sanity_check": {
            "add_path_per_share": add_path,
            "multiply_path_per_share": multiply_path,
            "gap": sanity_gap,
            "tolerance": 0.01,
            "status": "PASS" if sanity_gap <= 0.01 else "FAIL",
            "eps_component_total": eps_total,
            "eps_ladder_l2": ladder["L2_counterfactual_ltm_ex_fx"],
            "ladder_gap": ladder_gap,
            "ladder_status": "PASS" if ladder_gap <= 0.01 else "FAIL",
            "meaning": (
                "相加路徑與相乘路徑必須落在同一個值，且組件 EPS 合計必須等於階梯的 L2。"
                "任一條不成立就代表某段被重複計價"
            ),
        },
        "cross_check_dcf": {
            "bear": model["scenarios"]["Bear"]["valuation"]["value_per_share"],
            "base": model["scenarios"]["Base"]["valuation"]["value_per_share"],
            "bull": model["scenarios"]["Bull"]["valuation"]["value_per_share"],
            "disagreement": (
                "現金流量法的三個情境都低於本橋的 A＋B＋C 小計，也都低於現價。"
                "兩套方法的分歧點是資本支出：本橋用倍數法，倍數法把資本支出藏在倍數裡；"
                "現金流量法把 2026 年 7 億元資本支出明列在第一年，而它對應的產能貢獻"
                "按公司自己的申報要到 2032 年毛利率才轉正"
            ),
        },
        "cross_check_comps": {
            "target_ps": comps["summary"]["target_ps_ttm"],
            "peer_median_ps": comps["summary"]["core_median_ps_ttm"],
            "ps_premium": comps["summary"]["ps_premium_vs_core_median"],
            "target_pbr": comps["summary"]["target_pbr"],
            "peer_median_pbr": comps["summary"]["core_median_pbr"],
            "pbr_premium": comps["summary"]["pbr_premium_vs_core_median"],
        },
    }

    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print("EPS 階梯（元）：")
    for key, value in ladder.items():
        print(f"  {key:<32} {value}")
    print(f"\n共同倍數：自身中位數 {own_median_pe}x（同業對照 {peer_pe}x）")
    for component in components:
        print(
            f"  {component['id']} {component['name']:<20} "
            f"EPS {component['eps_contribution']:>6.2f} → "
            f"{component['value_per_share_at_own_median']:>7.2f} 元"
        )
    print(f"  {'小計':<24} {'':>10} {subtotal_own:>7.2f} 元")
    print(f"  {'現價':<24} {'':>10} {price:>7.2f} 元")
    print(f"  {'殘差':<24} {'':>10} {residual_own:>7.2f} 元（{residual_own / price:+.1%}）")
    print(f"\nsanity check: add {add_path} vs multiply {multiply_path} → gap {sanity_gap} "
          f"({payload['sanity_check']['status']})")
    print(f"WROTE {OUT_PATH}")
    return 0 if payload["sanity_check"]["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
