#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
R59 日月光投控(3711) 四季情境原型 — 2026Q3~2027Q2
用途：重跑 claude-research.md §10 的三情境輸出。所有參數集中在下方 PARAM，可逐格替換後重跑。
非 gate、非測試，不接 CI。單位：營收/損益為新台幣百萬元，股數/分子調整為千元或千股，EPS 為元。

基底(官方 S1)：ATM 用單獨表基底 p7，EMS 用單獨表基底 p11。
警告：EMS 的季節性形狀取自「合併貢獻基底」(p6)，因單獨表官方季點僅 3 個 —— 跨基底代理，屬研究假設。
"""

# ---------- 官方基期 (S1 2026Q2) ----------
ATM0, EMS0 = 126_148, 65_789          # 單獨表基底營收
ATM_GP0, ATM_OI0 = 34_491, 19_782     # 單獨表毛利 / 營業淨利
EMS_OI0 = 1_569
CON0, OI_CON0 = 191_064, 21_134       # 合併營收 / 合併營業淨利
# Q2 分部合計與合併之「淨差」(含其他業務，非純沖銷)
NET_REV = (ATM0 + EMS0 - CON0) / (ATM0 + EMS0)          # 873 / 191,937
NET_OI  = (ATM_OI0 + EMS_OI0 - OI_CON0) / (ATM0 + EMS0)  # 217 / 191,937

SCEN = ['保守', '基準', '樂觀']
Q = ['Q3/26', 'Q4/26', 'Q1/27', 'Q2/27']

PARAM = {
  # ATM 營收 QoQ。Q3=官方指引；其餘為研究假設(歷史值僅為來源參考)
  'atm_g': {'Q3/26': (.110, .120, .130),    # 【官】S1 p15 +11~13%
            'Q4/26': (-.025, .030, .094),   # 【假】前二=FY26封測+35%美元口徑兩版橋接推導；.094 取自 2025Q3→Q4 歷史
            'Q1/27': (.000, .025, .050),    # 【假】.025 取自 2025Q4→2026Q1 歷史
            'Q2/27': (.068, .095, .122)},   # 【假】.068/.122 取自 2025、2026 之 Q1→Q2 歷史
  # EMS 營收 QoQ。Q3=官方指引；其餘為研究假設，形狀取自合併貢獻基底歷史
  'ems_g': {'Q3/26': (.400, .400, .400),    # 【官】S1 p15 約 +40%
            'Q4/26': (-.050, .002, .050),   # 【假】.002 取自 2025Q3→Q4 歷史
            'Q1/27': (-.150, -.105, -.050), # 【假】-.105 取自 2025Q4→2026Q1 歷史
            'Q2/27': (.000, .066, .100)},   # 【假】.066 取自 2026Q1→Q2 歷史
  'atm_gm_q3':   (.280, .285, .290),        # 【官】S1 p15 封測毛利率 28~29%
  'atm_gm_rest': (.273, .285, .295),        # 【假】下端 = 2026Q2 實際 27.3%
  'atm_opexr':   (.119, .1166, .113),       # 【假】中值 = (34,491-19,782)/126,148
  'ems_opm_q3':  (.032, .033, .034),        # 【官】S1 p15 EMS 營業利益率 3.2~3.4%
  'ems_opm_rest':(.024, .030, .034),        # 【假】下端 = 2026Q2 實際 2.4%
  'nonop':       (-1_436_455, 76_605, 4_495_884),  # 千元/季【推】見 §4-4
  'tax':         (.18, .1624, .15),         # 【假】中值 = 2026Q2 實際
  'nci':         .0214,                     # 【假】= 2026Q2 實際
  'sub_adj':     (350_000, 280_880, 210_000),      # 千元/季【假】中值 = 2026Q2 實際；不假定必然成長
  'dil_shares':  4_505_703,                 # 千股【假】= 2026Q2 實際；CB 未計入(分類未定)
}

OFFICIAL_Q3_OPM = (.115, .125)   # 【官】合併營業利益率指引，用於偏離標記

def run():
    out = {}
    for i, s in enumerate(SCEN):
        a, e, rows, acc = ATM0, EMS0, [], 0.0
        for q in Q:
            a *= 1 + PARAM['atm_g'][q][i]
            e *= 1 + PARAM['ems_g'][q][i]
            gm  = PARAM['atm_gm_q3'][i]   if q == 'Q3/26' else PARAM['atm_gm_rest'][i]
            eom = PARAM['ems_opm_q3'][i]  if q == 'Q3/26' else PARAM['ems_opm_rest'][i]
            aoi = a * (gm - PARAM['atm_opexr'][i])
            eoi = e * eom
            ssum = a + e
            con  = ssum * (1 - NET_REV)
            oi   = aoi + eoi - ssum * NET_OI
            pbt  = oi * 1000 + PARAM['nonop'][i]                    # 千元
            att  = pbt * (1 - PARAM['tax'][i]) * (1 - PARAM['nci'])
            eps  = (att - PARAM['sub_adj'][i]) / PARAM['dil_shares']
            acc += eps
            flag = ''
            if q == 'Q3/26':
                opm = oi / con
                if not (OFFICIAL_Q3_OPM[0] <= opm <= OFFICIAL_Q3_OPM[1]):
                    flag = f'  << 合併OPM {opm*100:.2f}% 偏離官方指引 11.5~12.5%'
            rows.append((q, a, e, con, oi, pbt/1000, att/1000, eps, flag))
        out[s] = (rows, acc)
    return out

if __name__ == '__main__':
    res = run()
    hdr = f"{'情境':<6}{'季':<8}{'ATM':>9}{'EMS':>8}{'合併':>9}{'營業淨利':>9}{'稅前':>9}{'歸母':>10}{'稀釋EPS':>8}"
    print(hdr); print('-' * len(hdr))
    for s, (rows, acc) in res.items():
        for q, a, e, con, oi, pbt, att, eps, flag in rows:
            print(f"{s:<6}{q:<8}{a:>9,.0f}{e:>8,.0f}{con:>9,.0f}{oi:>9,.0f}{pbt:>9,.0f}{att:>10,.0f}{eps:>8.2f}{flag}")
        print(f"{'':<6}{'四季合計':<8}{'':>53}{acc:>8.2f}\n")
    print("四季稀釋EPS合計：", {s: round(v, 2) for s, (_, v) in res.items()})
    print("605 元對應窗口本益比：", {s: round(605 / v, 1) for s, (_, v) in res.items()})
    print("\nCB 敏感度（固定分子、全期增股）：不含 IAS33 要求的稅後利息/評價分子調整與時間加權，非正式稀釋結果")
    add = 1_000_000_000 * 32.3880 / 927.20 / 1000
    for s, (_, v) in res.items():
        print(f"  {s}: {v:.2f} -> {v * PARAM['dil_shares'] / (PARAM['dil_shares'] + add):.2f}")
