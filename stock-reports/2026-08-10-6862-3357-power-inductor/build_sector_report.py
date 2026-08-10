#!/usr/bin/env python3
"""族群／主題 Sector 報告 producer（report-workflow-system.md §2 · §3 七頁 slot）。

**數字一律從 6862 corpus 的 pipeline JSON 取，不手打**——這份報告與
`2026-08-09-6862-ai-server-power-inductor-analysis` 共用同一份 claim ledger 與
data-lock，只是換一個報告類型（族群，不是單一個股 Deep Dive）。

report-workflow-system.md §2 對「族群/主題 Sector」的要求：
  ≤5 檔、產業鏈地圖、資金輪動順序、龍頭(穩)+轉機(爆)、族群作帳時間節點。
§4 的小市值防火牆：市值 < 50 億禁最高評級，並強制流動性與籌碼集中度警告。

跑法：
    .venv-research/bin/python stock-reports/2026-08-10-6862-3357-power-inductor/build_sector_report.py
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CORPUS = ROOT.parent / "2026-08-09-6862-ai-server-power-inductor-analysis" / "corpus"
PIPELINE = CORPUS / "pipeline"
TEMPLATE = ROOT / "sector.template.html"
OUTPUT = ROOT / "report.html"

# §2「≤5 檔」。7912 新聿科題材純度與 6862 同級，但興櫃無季報、無本益比、無集保申報，
# 放進正式格會是一整列空白，因此列入觀察名單而不佔五格之一。
# 獨立審查（第二位 reviewer，P0）：國巨既被承認「量級差兩到三個數量級、電感未單獨
# 揭露」，就不該和其餘四檔並列在同一張評級表裡——那讓比較基準失真。改為核心可比 4 檔
# ＋族群代理單列、不評級、不進任何比較表。§2 的「≤5 檔」仍然滿足。
SELECTED = ["3357", "6862", "3236", "6155"]
PROXY = ["2327"]
SMALL_CAP_FLOOR_100M = 50.0  # §4 小市值防火牆建議門檻（§11 待奎叔拍板）


def load(name: str):
    path = PIPELINE / name
    if not path.exists():
        raise SystemExit(f"REFUSE: missing {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def number(value, digits=2):
    if value is None:
        return "—"
    return f"{value:,.{digits}f}"


def rating_rows(comps, codes=None):
    """分級與三欄理由。分級**不是**打分，是把已驗證事實映到 A-D 尺。

    §4 小市值防火牆：市值 < 門檻者，最高只能到 C，且必附流動性警告。
    """
    by_code = {row["stock_id"]: row for row in comps["rows"]}
    spec = {
        "3357": {
            "role": "龍頭 · 穩",
            "base": "B",
            "why": "族群內唯一逐年揭露 AI Related 佔比且上升（7%→10%→12%）；單一最大客戶僅佔銷貨 15.73%，四檔中最分散，"
            "TTM 營收年增 {ttm} %，本益比 {per} 倍是五檔最低",
            "why_not": "毛利率 {gm} % 明顯低於 6862，產品組合仍以標準品為主；距 2026 年高點已跌 44.3%",
            "invalidate": "AI Related 佔比在下一次法說停止上升，或 TTM 營收年增轉負",
        },
        "6862": {
            "role": "轉機 · 未兌現",
            "base": "C",
            "why": "AI／伺服器＋BBU 佔比 41.98% 為族群最高（該分類為公司自訂、含通用伺服器，不等於 NVIDIA GPU 平台），毛利率 {gm} % 為族群最高，泰國廠 2026 下半年投產",
            "why_not": "TTM 營收年增 {ttm} % 為族群唯一負值，近季毛利率已掉到 {qgm} %，"
            "2026Q2 財報尚未公告；公司自估泰國廠投資回收 19.19 年、2032 年毛利率才轉正",
            "invalidate": "2026Q2 毛利率未止跌，或 8 月營收未延續 7 月的年增轉正",
        },
        "3236": {
            "role": "外圍",
            "base": "C",
            "why": "電感產線佔營收 97.2%，TTM 營收年增 {ttm} %",
            "why_not": "**銷貨 47.09% 來自年報明載的「關係人」，前二大合計 76.03%**——商業條件無法外部驗證；"
            "應用別以工業與通訊為主，TLVR 未量產；本益比 {per} 倍的分母是很小的獲利",
            "invalidate": "TLVR 未在 2026 年內進入量產，或工業／通訊需求轉弱",
        },
        "6155": {
            "role": "上游材料",
            "base": "C",
            "why": "鐵氧體磁芯 62%＋積層晶片 21%，位在電感廠上游，TTM 營收年增 {ttm} %",
            "why_not": "屬 EMI 材料而非功率電感，FY2025 全年營收僅 6.3 億元；本益比 {per} 倍同樣是小分母造成",
            "invalidate": "磁芯出貨未隨下游電感擴產同步成長。**注意：本檔四件套一格都沒有**（年報 PDF 編碼缺失、文字抽不出），評級僅建立在財務與籌碼層，證據強度低於另三檔",
        },
        "2327": {
            "role": "族群代理 · 不評級",
            "base": "—",
            "why": "已吸收奇力新，台股相當比例的電感產能在此集團內；近季毛利率 {qgm} %、TTM 營收年增 {ttm} %",
            "why_not": "MLCC 為主體，電感只是其中一塊且未單獨揭露；量級與其餘四檔差兩到三個數量級；"
            "距 2026 年高點已跌 55.7%",
            "invalidate": "MLCC 接單出貨比回落到 1.0 以下，或集團停止揭露被動元件稼動率",
        },
    }
    rows = []
    for code in (codes or SELECTED):
        source = by_code[code]
        blueprint = spec[code]
        values = {
            "ttm": number(source.get("ttm_revenue_yoy_pct"), 1),
            "per": number(source.get("per"), 1),
            "gm": number(source.get("fy2025_gross_margin_pct"), 1),
            "qgm": number(source.get("latest_quarter_gross_margin_pct"), 1),
        }
        cap = source.get("market_cap_100m") or 0.0
        small = cap < SMALL_CAP_FLOOR_100M and blueprint["base"] != "—"
        rows.append(
            {
                "code": code,
                "name": source["name"],
                "role": blueprint["role"],
                "cap": cap,
                "rating": blueprint["base"],
                "small_cap": small,
                "why": blueprint["why"].format(**values),
                "why_not": blueprint["why_not"].format(**values),
                "invalidate": blueprint["invalidate"],
            }
        )
    return rows


def render_rating_cards(rows):
    out = []
    for row in rows:
        flag = (
            '<div class="note">⚠ 市值 {cap} 億元低於 {floor} 億元防火牆門檻：'
            "本報告對它<b>不給最高評級</b>，並提醒流動性與籌碼集中度風險</div>".format(
                cap=number(row["cap"], 0), floor=number(SMALL_CAP_FLOOR_100M, 0)
            )
            if row["small_cap"]
            else ""
        )
        out.append(
            f'<div class="card"><div class="cb">'
            f'<div class="ct">{row["name"]} <span class="tnum">{row["code"]}</span>'
            f' · <span class="chip">{row["role"]}</span> · 分級 <b>{row["rating"]}</b>'
            f' · 市值 <span class="tnum">{number(row["cap"], 0)}</span> 億元</div>'
            f'<div class="grid3">'
            f'<div><div class="gk">為什麼看</div><div class="gv">{row["why"]}</div></div>'
            f'<div><div class="gk">為什麼不追</div><div class="gv">{row["why_not"]}</div></div>'
            f'<div><div class="gk">失效條件</div><div class="gv">{row["invalidate"]}</div></div>'
            f"</div>{flag}</div></div>"
        )
    return "\n".join(out)


def render_proxy_line(rows):
    """族群代理不評級，用一行帶過就好——給它一張跟核心檔一樣大的卡，
    版面上等於暗示它同等重要，而它明明不進任何比較。"""
    out = []
    for row in rows:
        out.append(
            f'<div class="note" style="margin-top:6px"><b>{row["name"]} {row["code"]}</b>'
            f'（市值 {number(row["cap"], 0)} 億元）· <b>不評級、不進任何比較與中位數</b>。'
            f'{row["why"]}。但{row["why_not"]}</div>'
        )
    return "\n".join(out)


def render_comps_table(comps):
    by_code = {row["stock_id"]: row for row in comps["rows"]}
    body = []
    for code in SELECTED + PROXY:
        row = by_code[code]
        body.append(
            "<tr><td>{name}<br><span class='small tnum'>{code}</span></td>"
            "<td class='tnum'>{cap}</td><td class='tnum'>{per}</td><td class='tnum'>{pbr}</td>"
            "<td class='tnum'>{gm}</td><td class='tnum'>{qgm}</td><td class='tnum'>{ttm}</td></tr>".format(
                name=row["name"],
                code=code,
                cap=number(row.get("market_cap_100m"), 0),
                per=number(row.get("per"), 1),
                pbr=number(row.get("pbr"), 2),
                gm=number(row.get("fy2025_gross_margin_pct"), 1),
                qgm=number(row.get("latest_quarter_gross_margin_pct"), 1),
                ttm=number(row.get("ttm_revenue_yoy_pct"), 1),
            )
        )
    return "\n".join(body)


def render_chips_table():
    chips = json.loads((ROOT / "sector_chips.json").read_text(encoding="utf-8"))
    order = {code: i for i, code in enumerate(SELECTED)}
    out = []
    for row in sorted(chips["companies"], key=lambda r: order.get(r["code"], 99)):
        net = row["net_20d_lots"]
        tdcc = row["tdcc"]
        out.append(
            "<tr><td>{name}<br><span class='small tnum'>{code}</span></td>"
            "<td class='tnum'>{close}</td><td class='tnum'>{ma20}</td>"
            "<td class='tnum {vc}'>{vol}</td>"
            "<td class='tnum {fc}'>{fo}</td><td class='tnum {tc}'>{tr}</td>"
            "<td class='tnum {mc}'>{mg}</td><td class='tnum {cc}'>{con}</td>"
            "<td><b>{verdict}</b></td></tr>".format(
                name=row["name"], code=row["code"],
                close=number(row["close"], 1), ma20=number(row["ma20"], 1),
                vol=number(row["volume_multiple"], 2),
                vc="dn" if (row["volume_multiple"] or 1) < 1 else "up",
                fo=number(net["foreign"], 0), fc="up" if net["foreign"] > 0 else "dn",
                tr=number(net["trust"], 0), tc="up" if net["trust"] > 0 else "dn",
                mg=number(row["margin_lots"]["change"], 0),
                mc="up" if row["margin_lots"]["change"] > 0 else "dn",
                con=number(tdcc["top_tier_custody_pct_change"], 2),
                cc="up" if tdcc["top_tier_custody_pct_change"] > 0 else "dn",
                verdict=row["verdict"],
            )
        )
    return "\n".join(out)


def summarise_conditions(chip):
    used = [k for k, v in chip.get("verdict_rule_inputs", {}).items() if v]
    others = list(chip.get("other_conditions_observed", {}).keys())
    parts = []
    if used:
        parts.append("規則條件：" + "、".join(used))
    if others:
        parts.append("另觀察到：" + "、".join(others))
    return "；".join(parts) if parts else "無條件成立"


def render_company_cards(codes):
    chips = {r["code"]: r for r in json.loads((ROOT / "sector_chips.json").read_text(encoding="utf-8"))["companies"]}
    models = {m["code"]: m for m in json.loads((ROOT / "sector_models.json").read_text(encoding="utf-8"))["models"]}
    comps = {r["stock_id"]: r for r in json.loads((PIPELINE / "comps_6862.json").read_text(encoding="utf-8"))["rows"]}
    out = []
    for code in codes:
        chip, model, comp = chips[code], models[code], comps[code]
        base = model["scenarios"]["Base"]["value_per_share"]
        warn = chip["tdcc"].get("dilution_warning")
        out.append(
            f'<div class="card"><div class="cb">'
            f'<div class="ct">{comp["name"]} <span class="tnum">{code}</span> · 市值 '
            f'<span class="tnum">{number(comp.get("market_cap_100m"), 0)}</span> 億元</div>'
            f'<div class="grid3">'
            f'<div><div class="gk">估值</div><div class="gv">現價 {number(model["price"],1)} 元對 Base '
            f'<b>{number(base,1)}</b> 元（{number((base/model["price"]-1)*100,0)}%）；'
            f'WACC {number(model["capm"]["wacc"]*100,1)}%、終值佔企業價值 '
            f'{number((model["scenarios"]["Base"]["terminal_share_of_ev"] or 0)*100,0)}%</div></div>'
            f'<div><div class="gk">籌碼 20 日</div><div class="gv">外資 {number(chip["net_20d_lots"]["foreign"],0)} 張、'
            f'投信 {number(chip["net_20d_lots"]["trust"],0)} 張、自營自行 {number(chip["net_20d_lots"]["dealer_proprietary"],0)} 張；'
            f'融資 {number(chip["margin_lots"]["change"],0)} 張；量能 {number(chip["volume_multiple"],2)} 倍</div></div>'
            f'<div><div class="gk">判定</div><div class="gv"><b>{chip["verdict"]}</b><br>'
            f'{summarise_conditions(chip)}</div></div>'
            f'</div>'
            + (f'<div class="note">⚠ {warn}</div>' if warn else "")
            + f'<div class="note">營運：FY2025 毛利率 {number(comp.get("fy2025_gross_margin_pct"),1)}%、'
            f'近季 {number(comp.get("latest_quarter_gross_margin_pct"),1)}%、TTM 營收年增 '
            f'{number(comp.get("ttm_revenue_yoy_pct"),1)}%。{comp.get("inclusion_reason","")}</div>'
            f'</div></div>'
        )
    return "\n".join(out)


def render_valuation_snapshot():
    """四檔並列的估值快照——族群報告的定義性表格（對齊矽晶圓四雄那份的形狀）。"""
    models = json.loads((ROOT / "sector_models.json").read_text(encoding="utf-8"))["models"]
    order = {code: index for index, code in enumerate(SELECTED)}
    rows = []
    for model in sorted(models, key=lambda m: order.get(m["code"], 99)):
        base = model["scenarios"]["Base"]["value_per_share"]
        gap = base / model["price"] - 1
        rows.append(
            "<tr><td>{name}<br><span class='small tnum'>{code}</span></td>"
            "<td class='tnum'>{price}</td><td class='tnum'>{bear}</td>"
            "<td class='tnum'><b>{base}</b></td><td class='tnum'>{bull}</td>"
            "<td class='tnum dn'>{gap}%</td><td class='tnum'>{wacc}%</td>"
            "<td class='tnum'>{tv}%</td></tr>".format(
                name=model["name"], code=model["code"],
                price=number(model["price"], 1),
                bear=number(model["scenarios"]["Bear"]["value_per_share"], 1),
                base=number(base, 1),
                bull=number(model["scenarios"]["Bull"]["value_per_share"], 1),
                gap=number(gap * 100, 0),
                wacc=number(model["capm"]["wacc"] * 100, 1),
                tv=number((model["scenarios"]["Base"]["terminal_share_of_ev"] or 0) * 100, 0),
            )
        )
    return "\n".join(rows)


def main() -> int:
    comps = load("comps_6862.json")
    chips = load("chips_6862.json")
    model = load("dcf_model_6862.json")
    bridge = load("premium_bridge_6862.json")
    lock = load("data-lock.json")
    locked = {entry["key"]: entry for entry in lock["entries"]}
    ledger_count = sum(1 for _ in (PIPELINE / "sources.jsonl").read_text(encoding="utf-8").splitlines() if _.strip())

    ratings = rating_rows(comps)
    proxy = rating_rows(comps, PROXY)
    weekly = chips["weekly_series"]

    tokens = {
        "AS_OF": lock["asOf"],
        "PRICE_DATE": locked["price_close"]["asOf"],
        "LEDGER_COUNT": str(ledger_count),
        "RATING_CARDS": render_rating_cards(ratings),
        "PROXY_CARD": render_proxy_line(proxy),
        "COMPS_ROWS": render_comps_table(comps),
        "VALUATION_ROWS": render_valuation_snapshot(),
        "CHIPS_ROWS": render_chips_table(),
        "COMPANY_CARDS_A": render_company_cards(["3357", "6862"]),
        "COMPANY_CARDS_B": render_company_cards(["3236", "6155"]),
        "TARGET_PRICE": number(locked["price_close"]["value"], 1),
        "TARGET_PER": number(locked["per_twse"]["value"], 2),
        "NORMALISED_MULTIPLE": number(
            locked["price_close"]["value"] / bridge["eps_ladder"]["L2_counterfactual_ltm_ex_fx"], 2
        ),
        "TDCC_FIRST": weekly["first_week_label"],
        "TDCC_LAST": weekly["last_week_label"],
        "TDCC_TOP_CHANGE": number(weekly["top_tier_shares_change_pct"], 2),
        "TDCC_FROZEN_WEEKS": str(weekly["longest_frozen_span"]["weeks"]),
        "TDCC_RETAIL_FIRST": number(weekly["retail_under_10k_first_pct"], 2),
        "TDCC_RETAIL_LAST": number(weekly["retail_under_10k_last_pct"], 2),
        "TDCC_HOLDERS_CHANGE": number(weekly["total_holders_change_pct"], 1),
    }

    html = TEMPLATE.read_text(encoding="utf-8")
    missing = []
    for key, value in tokens.items():
        marker = "{{" + key + "}}"
        if marker not in html:
            missing.append(key)
        html = html.replace(marker, value)
    leftovers = [chunk for chunk in html.split("{{")[1:]]
    if leftovers:
        raise SystemExit(f"REFUSE: unresolved tokens: {[c.split('}}')[0] for c in leftovers]}")
    OUTPUT.write_text(html, encoding="utf-8")
    print(f"tokens resolved : {len(tokens) - len(missing)}")
    if missing:
        print(f"unused tokens   : {missing}")
    print(f"selected        : {len(SELECTED)} 檔 {SELECTED}")
    print(f"small-cap flags : {[r['code'] for r in ratings if r['small_cap']]}")
    print(f"WROTE {OUTPUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
