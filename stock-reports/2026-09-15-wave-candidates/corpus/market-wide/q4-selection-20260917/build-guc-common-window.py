#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
創意 3443 · 同窗口 (2026H2-2027H1) 正算前瞻模型
價格基準 2026-09-15(Tue) 收盤 6,035.00 元（TWSE，第二源 FinMind TaiwanStockPrice 核對）

鐵律：
  - 不用 H1*2 年化
  - 不用 目標價 ÷ PE 倒推 EPS
  - 不為了湊 40% 調參
  - 每一個假設都要標「錨在哪一筆已發生的數字上」
  - 稀釋與折舊必須顯式處理

輸出：asic-common-window.json（本檔同名 .md 另寫）
執行：python3 build-guc-common-window.py
"""
import json, os, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_JSON = os.path.join(HERE, "asic-common-window.json")

PRICE = 6035.0
PRICE_DATE = "2026-09-15(Tue)"
RESEARCH_DATE = "2026-09-17(Thu)"

# ---------------------------------------------------------------- 已發生（原件）
# 單位：新台幣百萬元。季損益來自 2026Q2 法說 p6/p7（guc-q2-ir.txt）與 TWSE 申報，
# 兩者逐季交叉；月營收來自公司投資人頁與 FinMind TaiwanStockMonthRevenue（千元換算）。
ACTUAL_Q = {
    # 期別: (營收, NRE&IP, Turnkey, 毛利, 營業費用, 營業利益, 業外, 所得稅, 稅後淨利, 基本EPS)
    # 營業費用一律由「毛利 − 營業利益」恆等式取得，不手抄。
    # 修正紀錄 2026-09-17(Thu)：2025Q2 原填 586.0，與 2,033.918 − 943.662 = 1,090.256 不符（Codex 第三輪查出）。
    #   原件核對：2026Q2 法說簡報 p6，2Q25 欄 SG&A (254) + R&D (837) = 1,091（簡報四捨五入到百萬）。
    #   該格只進 JSON 的 actuals dump，未參與任何運算，故本次修正不改動任何情境結果；但它是已發布的錯值，必須改。
    #   其餘三格（2025Q1/Q3/Q4）原為 None，本次一併由恆等式補齊，並加上 p11 OPEX 占營收比的第二源核對。
    "2025Q1": (7023.644,  None,     None,      1972.615, 877.978,  1094.637, None, None, 961.368,  7.17),
    "2025Q2": (6104.577,  2080.0,   4024.0,    2033.918, 1090.256, 943.662,  -15.0, 146.0, 781.665,  5.84),
    "2025Q3": (8613.108,  None,     None,      2086.067, 1031.267, 1054.800, None, None, 866.875,  6.47),
    "2025Q4": (12399.649, None,     None,      2361.222, 1104.705, 1256.517, None, None, 1159.658, 8.65),
    "2026Q1": (11447.812, 1643.0,   9805.0,    3113.307, 1289.129, 1824.178, 101.0, 279.0, 1646.240, 12.28),
    "2026Q2": (13896.557, 2310.0,  11586.0,    2994.017, 1317.671, 1676.346,  79.0, 200.0, 1555.257, 11.61),
}

# 法說簡報 p11「% of Sales」：OPEX 占當季營收比（公司自己印的，四捨五入到 0.1pp）。
# 這張表是 opex 的第二源。下面的 assert 就是這一格的牙齒：任何一格再被手抄錯，腳本直接不給跑。
IR_P11_OPEX_PCT = {"2025Q2": 0.179, "2025Q3": 0.120, "2025Q4": 0.089,
                   "2026Q1": 0.113, "2026Q2": 0.094}

def _assert_opex_identity():
    """opex 必須同時通過兩道檢查：
       (1) 恆等式 毛利 − 營業費用 − 營業利益 == 0（容差 0.001 百萬）
       (2) 與法說 p11 公司自印的 OPEX% 相符（容差 0.1pp，因為 p11 只印到 0.1pp）
       (1) 保證內部自洽，(2) 保證我沒有整組抄錯。少了 (2)，一個內部自洽但整體偏移的數列會全綠。"""
    for k, v in ACTUAL_Q.items():
        rev, gp, opex, op = v[0], v[3], v[4], v[5]
        assert opex is not None, f"{k} opex 不得為 None"
        resid = gp - opex - op
        assert abs(resid) < 1e-3, f"{k} 毛利-費用-營益 = {resid:.4f}，不為零"
        if k in IR_P11_OPEX_PCT:
            got, want = opex/rev, IR_P11_OPEX_PCT[k]
            assert abs(got - want) < 0.001, f"{k} OPEX% {got:.4%} 與法說 p11 的 {want:.1%} 差超過 0.1pp"

_assert_opex_identity()
# 2026 已公告月營收（百萬元）
MONTHLY_2026 = {1:4235.842, 2:3351.500, 3:3860.470, 4:4294.033, 5:4674.012,
                6:4928.512, 7:5769.170, 8:5840.094}
MONTHLY_2025 = {1:2038.665, 2:2092.746, 3:2892.233, 4:1671.800, 5:2013.507, 6:2419.270,
                7:2232.812, 8:2767.549, 9:3612.747, 10:3715.719, 11:3936.093, 12:4747.837}
MONTHLY_2024_H2 = {7:2903.133, 8:1944.750, 9:1763.514, 10:1482.729, 11:1837.436, 12:2702.478}

SHARES_BASIC_K = 134011.0        # 千股，2026H1 財報附註24 分母（2025H1 同值，期間無股本變動）
H1_26_NI = 3201.497              # 百萬元
H1_26_DILUTIVE_K = 251.0         # 千股，附註24「稀釋性潛在普通股」= 員工酬勞以股份給付假設
BPS = 13465.348 / 134011911 * 1e6  # 元/股

# D&A（附註25），百萬元
DA_1H26 = {"dep_cogs": 8.211+2.097, "dep_opex": 124.129+45.889,
           "amort_cogs": 9.593, "amort_opex": 215.164}
DA_1H25_TOTAL = 131.264 + 199.757

# ---------------------------------------------------------------- 已發生的邊際結構
def implied_segment_gm(nre_rev, tk_rev, gross, nre_gm):
    """NRE/TK 各自毛利率公司沒揭露。給定 NRE 毛利率假設，反解 TK 毛利率。
    這是恆等式不是預測；用來證明『TK 毛利率往下掉』這個結論對 NRE 假設不敏感。"""
    return (gross - nre_rev * nre_gm) / tk_rev

def incremental_gm(prev, cur):
    """ΔGP / ΔRev。這是一個**總量恆等式**，不是新增訂單的毛利率。
    它把三件事混在一格：既有訂單的價格/成本變動、產品組合移動、新增訂單自身的毛利。
    公司沒有揭露分部毛利率，所以這三者在數學上**不可識別**。
    2026-09-17(Thu) 撤回：上一版用這個數字宣稱「新接的生意毛利是負的」，那是把不可識別
    的混合量當成其中一個分量。見 attribution_identifiability()。"""
    a, b = ACTUAL_Q[prev], ACTUAL_Q[cur]
    d_rev, d_gp = b[0]-a[0], b[3]-a[3]
    return d_rev, d_gp, (d_gp/d_rev if d_rev else None)

def attribution_identifiability(nre_gm=0.58):
    """2026Q1 → Q2：同一組已公布數字，至少兩種相反的歸因都能完全重現它。
    A：既有 turnkey 訂單維持 Q1 毛利率，落差全部由新增訂單承擔 → 新增訂單毛利率為負。
    B：整本 turnkey 訂單（含既有）一起重新定價到 Q2 的水準，新增訂單與其他訂單同毛利率 → 新增訂單毛利率為正。
    兩者算出來的 Q2 毛利額完全相同，因此**這份資料無法分辨 A 和 B**。
    公司管理報告寫的是「NRE 與 TK 的 GP% 都因產品組合下降」——那是對整本書的水準陳述，
    方向上偏向 B，不支持 A。上一版採用 A 並寫成結論，本次撤回。"""
    q1, q2 = ACTUAL_Q["2026Q1"], ACTUAL_Q["2026Q2"]
    nre1, tk1, gp1 = q1[1], q1[2], q1[3]
    nre2, tk2, gp2 = q2[1], q2[2], q2[3]
    tkgm1 = implied_segment_gm(nre1, tk1, gp1, nre_gm)
    tkgm2 = implied_segment_gm(nre2, tk2, gp2, nre_gm)
    d_tk = tk2 - tk1
    # A：既有 tk1 維持 tkgm1，殘差歸新增
    a_incremental_gp = gp2 - nre2*nre_gm - tk1*tkgm1
    a_incremental_gm = a_incremental_gp/d_tk
    # B：整本重定價到 tkgm2，新增與既有同率
    b_incremental_gm = tkgm2
    b_repricing_loss_on_existing = tk1*(tkgm2 - tkgm1)
    b_gp_from_incremental = d_tk*tkgm2
    # 兩種歸因各自重建的 Q2 turnkey 毛利額（應相等）
    recon_a = tk1*tkgm1 + a_incremental_gp
    recon_b = tk1*tkgm2 + b_gp_from_incremental
    return dict(
        nre_gm_assumed=nre_gm,
        q1_implied_tk_gm=tkgm1, q2_implied_tk_gm=tkgm2,
        tk_gm_delta_pp=(tkgm2-tkgm1)*100,
        incremental_tk_revenue=d_tk,
        attribution_A_incremental_tk_gm=a_incremental_gm,
        attribution_B_incremental_tk_gm=b_incremental_gm,
        attribution_B_repricing_loss_on_existing_book=b_repricing_loss_on_existing,
        reconstructed_q2_tk_gross_profit_A=recon_a,
        reconstructed_q2_tk_gross_profit_B=recon_b,
        both_reproduce_reported=abs(recon_a-recon_b) < 1e-6,
        identified=False,
        withdrawn_claim="『創意多接的那一塊生意毛利是負的』——不可識別，撤回",
        withdrawn_claim_2="『不是一次性，是結構』——三個放量季不足以宣告結構；2025Q4→2026Q1 是營收下滑而毛利上升，方向相反",
        what_would_identify="公司揭露 NRE 與 Turnkey 各自的毛利率（或新舊專案別），或管理層明說新案毛利率區間。目前兩者都沒有。",
        management_report_wording="2026Q2 管理報告：NRE 與 TK 的 GP% 都因產品組合下降（對整本書的水準陳述）",
    )

# ---------------------------------------------------------------- 情境
# 每個參數後面的字串就是它的錨。沒有錨的參數不准存在。
SCEN = {
 "bear": dict(
   sep26=5400.0,      # 錨：7→8月僅 +1.23%，動能已走平；再退一步
   q4_qoq=-0.05,      # 錨：2024Q4/Q3 = 0.911，創意季節性不保證向上
   q1_27_qoq=-0.15,   # 錨：2026Q1 QoQ -7.67%，世代交替空窗放大
   q2_27_qoq=0.05,
   nre_qoq=0.01,
   tk_gm=0.110,       # 錨：2026Q1→Q2 turnkey 邊際毛利率為負，再降一階
   opex_var=0.052,    # 錨：1H25→1H26 營業費用邊際率 5.22%
   opex_fixed_qoq=0.040,
   nonop_q=50.0,      # 錨：2025Q2 業外為 -15
   tax=0.18,          # 錨：法定 20%，近四年有效稅率 13.0~15.6%
 ),
 "base": dict(
   sep26=5900.0,      # 錨：7/8 月均 5,804.6，給 +1.6%
   q4_qoq=0.08,
   q1_27_qoq=-0.05,
   q2_27_qoq=0.12,
   nre_qoq=0.04,      # 錨：2026Q2 NRE QoQ +41%（一次性高基期），保守取 +4%
   tk_gm=0.140,       # 錨：2026Q2 隱含 TK 毛利率 14.28%（NRE 58% 下），持平
   opex_var=0.030,
   opex_fixed_qoq=0.025,
   nonop_q=90.0,      # 錨：1H26 業外合計 180
   tax=0.150,         # 錨：2025 全年有效稅率 15.15%
 ),
 "bull": dict(
   sep26=6800.0,      # 錨：2025 年 9 月 MoM +30.5%，這裡只給 +16.4%
   q4_qoq=None,       # 由 UBS 2026 全年營收 64,972 殘差反推（外部具名情境，不是我的預測）
   q1_27_qoq=0.05,
   q2_27_qoq=0.15,
   nre_qoq=0.06,
   tk_gm=0.180,       # 錨：2026Q1 隱含 TK 毛利率 22.03%，只回補一半多
   opex_var=0.012,    # 錨：2026Q1→Q2 營業費用邊際率 1.18%
   opex_fixed_qoq=0.025,
   nonop_q=130.0,
   tax=0.130,         # 錨：1H26 有效稅率 13.02%
 ),
}
UBS_FY26_REV = 64972.0   # CMoney 轉述 UBS，2026-09-15(Tue)；只當 bull 錨，不當我的預測
UBS_FY26_EPS = 58.01

NRE_GM = 0.58            # 宣告值。公司未揭露分部毛利率。下面有 0.50/0.58/0.65 三檔敏感度。

def run(name, p, nre_gm=NRE_GM):
    jan_aug = sum(MONTHLY_2026.values())
    q3 = MONTHLY_2026[7] + MONTHLY_2026[8] + p["sep26"]
    if p["q4_qoq"] is None:
        q4 = UBS_FY26_REV - jan_aug - p["sep26"]      # UBS 全年殘差
        q4_qoq = q4/q3 - 1
    else:
        q4 = q3 * (1 + p["q4_qoq"]); q4_qoq = p["q4_qoq"]
    q1 = q4 * (1 + p["q1_27_qoq"])
    q2 = q1 * (1 + p["q2_27_qoq"])
    revs = [q3, q4, q1, q2]

    nre0 = ACTUAL_Q["2026Q2"][1]
    nres, n = [], nre0
    for _ in range(4):
        n = n * (1 + p["nre_qoq"]); nres.append(n)
    tks = [r - x for r, x in zip(revs, nres)]
    if min(tks) <= 0:
        raise SystemExit("TK 營收為負，情境參數不自洽")

    gps = [nr*nre_gm + tk*p["tk_gm"] for nr, tk in zip(nres, tks)]

    # 營業費用 = 固定部位(逐季成長，含 D&A) + 邊際率 x 當季營收
    f = ACTUAL_Q["2026Q2"][4] - p["opex_var"]*ACTUAL_Q["2026Q2"][0]
    if f <= 0:
        raise SystemExit("固定費用校準為負，邊際率設定不自洽")
    opexs, fixeds = [], []
    for r in revs:
        f = f * (1 + p["opex_fixed_qoq"])
        fixeds.append(f); opexs.append(f + p["opex_var"]*r)

    ops = [g - o for g, o in zip(gps, opexs)]
    pretax = [o + p["nonop_q"] for o in ops]
    nis = [t * (1 - p["tax"]) for t in pretax]

    rev_sum, gp_sum, opex_sum, op_sum, ni_sum = map(sum, (revs, gps, opexs, ops, nis))

    # 稀釋：附註24 的潛在股數來自「員工酬勞假設全部以股份給付」，隨獲利等比放大。
    # 1H26: 251 千股 / 3,201.497 百萬淨利。窗口每半年淨利 = ni_sum/2。
    dil_k = H1_26_DILUTIVE_K * (ni_sum/2.0) / H1_26_NI
    shares_dil_k = SHARES_BASIC_K + dil_k
    eps_basic = ni_sum / SHARES_BASIC_K * 1000.0
    eps_dil = ni_sum / shares_dil_k * 1000.0

    return dict(
        scenario=name, params=p, nre_gm=nre_gm,
        quarters=["2026Q3E","2026Q4E","2027Q1E","2027Q2E"],
        revenue=revs, q4_qoq=q4_qoq, nre=nres, turnkey=tks, gross_profit=gps,
        gross_margin=[g/r for g, r in zip(gps, revs)],
        opex=opexs, opex_fixed=fixeds, operating_income=ops,
        operating_margin=[o/r for o, r in zip(ops, revs)],
        net_income=nis,
        window=dict(revenue=rev_sum, gross_profit=gp_sum, gross_margin=gp_sum/rev_sum,
                    opex=opex_sum, operating_income=op_sum, operating_margin=op_sum/rev_sum,
                    net_income=ni_sum, net_margin=ni_sum/rev_sum,
                    turnkey_share=sum(tks)/rev_sum),
        dilution=dict(potential_shares_k=dil_k, pct_of_basic=dil_k/SHARES_BASIC_K,
                      shares_diluted_k=shares_dil_k),
        eps_basic=eps_basic, eps_diluted=eps_dil,
        implied_pe_at_price=PRICE/eps_dil,
        pe_grid={str(m): dict(price=eps_dil*m, upside=eps_dil*m/PRICE-1)
                 for m in (20,25,30,35,40,45,50,60,80,100,120,150)},
        pe_for_plus40=PRICE*1.40/eps_dil,
        pe_for_flat=PRICE/eps_dil,
    )

TTM_EPS = 6.47+8.65+12.28+11.61          # 2025Q3~2026Q2，= 39.01
TTM_PE  = PRICE/TTM_EPS                   # 現價對已實現四季 = 154.70 倍
ALCHIP_TTM_PE = 3355.0/(16.40+18.29+17.55+20.01)

# --- 外部具名 forward 引用（Codex 第三輪要求：找同期具名 forward，或誠實宣告未校準）
# 全部是「第三方轉述具名機構」，原報告未取得。收錄目的是提供一個外部前瞻分母，
# 不是採用為我的分子，也不是採用為我的倍數。
EXTERNAL_FORWARD = [
    dict(source="FactSet 分析師調查（17 位），鉅亨轉述",
         url="https://news.cnyes.com/news/id/6537924",
         published="2026-07-17(Fri) 10:14",
         basis="FY2026", eps_median=48.02, eps_high=58.72, eps_low=42.61,
         consensus_target_price=5710.0,
         caveat="調查日早於 2026-07-30(Thu) 的 Q2 財報，已過時一份財報；且『共識目標價』與『共識 EPS』未必來自同一組分析師的同一版模型，相除得到的倍數是我的算術，不是任何一家券商宣告的倍數。"),
    dict(source="里昂證券，經濟日報轉述",
         url="https://money.udn.com/money/story/5607/9481690",
         published="2026-05-04(Mon) 23:57",
         basis="FY2027", eps_median=101.19, eps_high=None, eps_low=None,
         consensus_target_price=6000.0,
         caveat="FY2027 EPS 101.19 來自另一篇 NOWnews 同日轉述；原報告未取得。媒體同時寫『48 倍』，但 101.19×48=4,857≠6,000，該轉述本身算術不自洽。"),
    dict(source="台新投顧，CMoney 轉述",
         url="https://readmo.cmoney.tw/article/c2ae1652-a431-4554-b932-4ae46a3b84c6",
         published=None,
         basis="FY2026", eps_median=48.54, eps_high=None, eps_low=None,
         consensus_target_price=3920.0,
         caveat="轉述文未載日期，亦未載其採用的倍數；3,920÷48.54=80.7 倍是我算的，不是台新宣告的。未載日期者本模型不採信其時效。"),
    # --- 2026-09-17(Thu) 補入：以下兩筆一直存在於 ../asic-valuation-inputs.json 的
    #     companies[0].external_estimates，上一版本檔漏列，導致 §7.1 寫出
    #     「我沒有找到任何一份具名研究，其目標價支持從 6,035 再往上 40%」這句**與本 corpus 自有資料相矛盾**的話。
    #     兩筆都比原本列的三筆新，且都在市價之上。列入不等於採用，採用與否見 rejection_reason。
    dict(source="統一投顧，SETN 轉述（../asic-valuation-inputs.json companies[0].external_estimates[1]）",
         url=None,
         published="2026-09-08(Tue)",
         basis="FY2027", eps_median=214.5, eps_high=None, eps_low=None,
         eps_fy2026_same_source=54.76,
         consensus_target_price=8600.0,
         caveat="未載其採用倍數。同來源的 FY2026 EPS 54.76 與我的基準 52.26 只差 4.8%。"
                "FY2027 的 214.5 我重建不出來：若淨利率停在已揭露最佳的 13.78%，需營收 208,606 百萬，"
                "為我 2026 基準營收的 3.38 倍。這是條件推算的距離，不是否證——"
                "13.78% 是過去最佳、不是未來上限（2026-09-17 更正，root-adoption-final.md 第 3 點）。",
         rejection_reason="SEPARATE_WINDOW_PENDING，另建年度模型："
                          "(a) FY2027 全年與本檔窗口（2026H2-2027H1）分開估值，不直接混用分子；"
                          "(b) 另以FY2027逐季收入、毛利、費用、稅與股數正算，核对原預估口徑及Q4採認理由；待核不等於投資價值被否定。"
                          "『我不採用』不等於『不存在』，也不等於『它錯』——這是本表唯一跨 +40% 的具名目標價；本表更新的一筆是UBS。"),
    dict(source="UBS，CMoney 轉述（../asic-valuation-inputs.json companies[0].external_estimates[0]）",
         url="https://cmnews.com.tw/article/cmoneyaicurator-f9720a2a-b0ab-11f1-b63a-898ece87035b",
         published="2026-09-15(Tue)",
         basis="FY2026", eps_median=58.01, eps_high=None, eps_low=None,
         consensus_target_price=6700.0,
         caveat="與價格基準同日，是本組最新的一筆。其 FY2026 EPS／營收已通過我的結構相容性檢查（見 §7.3），"
                "但轉述未載倍數，8,600/6,700 兩筆都不能當前瞻倍數校準。",
         rejection_reason="倍數方法未公開，不採為倍數校準；其目標價 6,700 = +11.02%，"
                          "本身不支持 +40%，但它是通過結構檢查的那一筆。"),
]

# 依日期新→舊排序；未載日期者排最後。本輪事故的機制是「用較舊來源證明較新來源不存在」，
# 排序讓那種選擇性在輸出裡看得見。
def _pubkey(e):
    p = e.get("published")
    return ("0000-00-00" if p is None else p[:10])
EXTERNAL_FORWARD.sort(key=_pubkey, reverse=True)

def external_forward_frame(fy26_eps_by_scen):
    """把外部具名 forward 攤開，並算出三件事：
       1. 該來源的『目標價 ÷ 該來源 EPS』= 它隱含的倍數（我的算術，非其宣告）
       2. 2026-09-15 的 6,035 元 ÷ 該來源 EPS = 市場今天對該分母付的倍數
       3. 我的模型 FY2026 EPS 與該來源 FY2026 EPS 的差距（同基礎才比）
    結論欄位 forward_pe_calibrated 一律 False：沒有任何一家公開了它的前瞻倍數方法。"""
    rows = []
    for e in EXTERNAL_FORWARD:
        eps = e["eps_median"]
        row = dict(e)
        row["implied_multiple_from_their_target"] = e["consensus_target_price"]/eps
        row["multiple_market_pays_today_on_their_eps"] = PRICE/eps
        row["their_target_vs_price_20260915_pct"] = e["consensus_target_price"]/PRICE - 1
        if e["basis"] == "FY2026":
            row["my_model_fy2026_eps"] = fy26_eps_by_scen
            row["my_base_vs_their_eps_pct"] = fy26_eps_by_scen["base"]/eps - 1
        row["target_vs_price_pct"] = row["their_target_vs_price_20260915_pct"]
        rows.append(row)

    above = [r for r in rows if r["their_target_vs_price_20260915_pct"] > 0]
    above40 = [r for r in rows if r["their_target_vs_price_20260915_pct"] >= 0.40]
    # GATE：本輪事故是「用較舊來源宣稱較新來源不存在」。這兩個 assert 讓
    # 『沒有任何具名目標價支持 +40%』這種句子不能在 above40 非空時被靜默重新寫進來。
    assert len(rows) >= 5, "external forward rows 少於 5 筆：是不是又漏掉 ../asic-valuation-inputs.json 的來源？"
    assert len(above40) >= 1, "above40 為空與已知的統一投顧 8,600 矛盾，請檢查資料是否被刪"
    return dict(
        rows=rows,
        named_targets_above_price_20260915=[r["source"] for r in above],
        named_targets_at_or_above_plus40=[
            dict(source=r["source"], published=r["published"],
                 target=r["consensus_target_price"],
                 vs_price_pct=r["their_target_vs_price_20260915_pct"],
                 my_disposition=r.get("rejection_reason"))
            for r in above40],
        absence_claim_forbidden=("禁止寫『沒有任何具名研究支持 +40%』：named_targets_at_or_above_plus40 非空。"
                                 "可以寫的是『有 N 筆，我因為 X 不採用』。"),
        forward_pe_calibrated=False,
        calibration_status=("沒有任何一筆公開了前瞻倍數的推導方法；所有『隱含倍數』都是我用 目標價÷EPS 算的。"
                            "因此本模型**不宣告**任何前瞻本益比，也不宣告目標價或報酬率。"),
        divergence_note=("2026-09-17(Thu) 改寫。上一版寫『我沒有找到任何一份具名研究，其目標價支持從 6,035 再往上 40%』，"
                         "**這句話是假的**：統一投顧 2026-09-08 的 8,600 元＝+42.50%，而且它一直在 ../asic-valuation-inputs.json 裡。"
                         "改寫後可誠實講的分歧是：具名目標價在 6,035 上下都有，而**方向與日期高度相關**——"
                         "兩筆在市價之上的（統一 8,600／UBS 6,700）都是 9 月的，四筆在市價之下的都是 7 月以前或未載日期。"
                         "8,600與FY2027預估保留為單獨年度路徑，待核收入、利潤、股數及Q4採認理由，不混入本檔2026H2-2027H1分子，"
                         "不是『不存在』，也不是『它錯』。表中 implied_pe 一欄是我用 目標價/該來源EPS 算的比值，"
                         "不是任何一家公布的倍數方法，不得引用為券商倍數。"),
    )

def multiple_arithmetic(r):
    """**純算術，不是估值。**
    154.70 倍是 2026-09-15 價格 ÷ 已實現四季 EPS，是一個 trailing 倍數。
    把它乘到Q4採認的共同窗口 EPS 上，等於直接沿用今日 trailing 倍數作前瞻定價；這個倍數轉用仍需獨立依據。
    那個假設本模型**沒有**驗證，也沒有任何具名來源驗證（見 external_forward_frame）。
    2026-09-17(Thu) 撤回：上一版用這條算術宣稱基準情境「+49.4% 報酬」與「安全邊際 6.3%」，
    兩者都預設了未經驗證的倍數。本次保留算術、撤回報酬與安全邊際的說法。

    真正由模型決定、與倍數無關的只有一個數字：eps_growth_vs_ttm（盈利成長）。
    真正由倍數決定的是：把那個盈利成長換成價格報酬所需要的倍數。兩者必須分開印。"""
    eps = r["eps_diluted"]
    return dict(
        window_eps=eps, ttm_eps=TTM_EPS,
        # --- 這一格是盈利結論，模型負責
        eps_growth_vs_ttm=eps/TTM_EPS-1,
        # --- 這一格是倍數問題，模型不負責，只把條件寫清楚
        forward_pe_implied_by_todays_price=PRICE/eps,
        pe_needed_for_flat=PRICE/eps,
        pe_needed_for_plus20=PRICE*1.20/eps,
        pe_needed_for_plus40=PRICE*1.40/eps,
        # --- 以下三格是**標示過的算術**，不得當成報酬預測或安全邊際
        arithmetic_only=dict(
            label="ARITHMETIC ONLY — trailing 倍數外推，非前瞻估值，不得引用為報酬或安全邊際",
            price_if_trailing_multiple_repeats=eps*TTM_PE,
            pct_vs_price_if_trailing_multiple_repeats=eps*TTM_PE/PRICE-1,
            pe_needed_for_plus40_as_pct_of_trailing=(PRICE*1.40/eps)/TTM_PE,
            price_if_valued_at_alchip_trailing_pe=eps*ALCHIP_TTM_PE,
            pct_if_valued_at_alchip_trailing_pe=eps*ALCHIP_TTM_PE/PRICE-1,
            alchip_note=("世芯 46.44 倍是**世芯自己的** trailing 倍數，來自和創意不同的營收與毛利軌跡"
                         "（世芯營收 −27%、毛利率 +11.7pp；創意相反）。把它套到創意的前瞻 EPS 上"
                         "只是算術，不構成『創意會收斂到世芯』的論據。上一版把 −55.2% 寫進下檔風險描述，本次降級為算術。"),
        ),
        forward_pe_calibrated=False,
    )

def main():
    hist_net_margin = {
        "2023": 3508.0/26241.0, "2024": 3451.0/25044.0, "2025": 3770.0/34141.0,
        "1H2026": H1_26_NI/(ACTUAL_Q["2026Q1"][0]+ACTUAL_Q["2026Q2"][0]),
        "coverage_note": "只有法說簡報 p7 揭露的 2023/2024/2025 與 1H26。不寫『史上最佳』——那個量詞我查不到底。",
    }
    hist_net_margin["best_disclosed"] = max(hist_net_margin[k] for k in ("2023","2024","2025"))

    # --- 已發生的邊際毛利率（模型骨幹）
    inc = {}
    for a, b in [("2025Q2","2025Q3"),("2025Q3","2025Q4"),("2025Q4","2026Q1"),("2026Q1","2026Q2")]:
        d_rev, d_gp, r = incremental_gm(a, b)
        inc[f"{a}->{b}"] = dict(d_revenue=d_rev, d_gross_profit=d_gp, incremental_gm=r)

    seg = {}
    for g in (0.50, 0.58, 0.65):
        seg[f"nre_gm_{g}"] = dict(
            q1_26_tk_gm=implied_segment_gm(1643.0, 9805.0, 3113.307, g),
            q2_26_tk_gm=implied_segment_gm(2310.0, 11586.0, 2994.017, g),
        )
        seg[f"nre_gm_{g}"]["tk_gm_delta_pp"] = (
            seg[f"nre_gm_{g}"]["q2_26_tk_gm"] - seg[f"nre_gm_{g}"]["q1_26_tk_gm"]) * 100
        # Q1->Q2 turnkey 邊際毛利率
        d_tk = 11586.0 - 9805.0
        d_tkgp = seg[f"nre_gm_{g}"]["q2_26_tk_gm"]*11586.0 - seg[f"nre_gm_{g}"]["q1_26_tk_gm"]*9805.0
        seg[f"nre_gm_{g}"]["tk_incremental_gm_under_attribution_A"] = d_tkgp/d_tk
        seg[f"nre_gm_{g}"]["attribution_warning"] = (
            "此欄假設既有 turnkey 訂單毛利率維持 Q1 水準（歸因 A）。歸因 B（整本重新定價）同樣能重現"
            "已公布數字且得到正數。兩者不可識別，本欄不得單獨引用為『新增訂單毛利為負』。見 attribution_identifiability。")

    res = {k: run(k, v) for k, v in SCEN.items()}
    for k in res:
        res[k]["multiple_arithmetic"] = multiple_arithmetic(res[k])
        # FY2026 全年 EPS（1H26 實績 + 本模型 Q3E/Q4E），唯一能和 FY2026 具名共識同基礎比較的數字
        fy26_ni = H1_26_NI + res[k]["net_income"][0] + res[k]["net_income"][1]
        res[k]["fy2026_eps_for_consensus_comparison"] = dict(
            net_income=fy26_ni, eps_basic=fy26_ni/SHARES_BASIC_K*1000.0,
            h1_actual_eps=ACTUAL_Q["2026Q1"][9]+ACTUAL_Q["2026Q2"][9],
            note="與 FactSet FY2026 共識同基礎；本窗口 EPS(2026H2-2027H1) 與 FY2026 不同期，不可互比")

    # --- NRE 毛利率敏感度（只跑 base）
    nre_sens = {f"{g}": dict(eps_diluted=run("base", SCEN["base"], g)["eps_diluted"],
                             implied_pe=run("base", SCEN["base"], g)["implied_pe_at_price"])
                for g in (0.50, 0.58, 0.65)}

    # --- 聯合敏感度：TK 毛利率 x 營收路徑（base 骨架）
    joint = {}
    for tk in (0.110, 0.125, 0.140, 0.155, 0.180):
        for label, mult in (("rev-10%", 0.90), ("rev base", 1.00), ("rev+10%", 1.10)):
            p = dict(SCEN["base"]); p["tk_gm"] = tk
            r = run("joint", p)
            # 營收整體縮放：重跑成本結構
            scaled = dict(p)
            base_rev = r["window"]["revenue"]
            # 用 q4_qoq 之外的整體乘數比較粗糙，改成直接縮放各季營收重算
            revs = [x*mult for x in r["revenue"]]
            nres = [x*mult for x in r["nre"]]
            tks = [a-b for a, b in zip(revs, nres)]
            gps = [nr*NRE_GM + t*tk for nr, t in zip(nres, tks)]
            f = ACTUAL_Q["2026Q2"][4] - p["opex_var"]*ACTUAL_Q["2026Q2"][0]
            opexs = []
            for rv in revs:
                f = f*(1+p["opex_fixed_qoq"]); opexs.append(f + p["opex_var"]*rv)
            ops = [g-o for g, o in zip(gps, opexs)]
            ni = sum((o+p["nonop_q"])*(1-p["tax"]) for o in ops)
            dil_k = H1_26_DILUTIVE_K*(ni/2.0)/H1_26_NI
            eps = ni/(SHARES_BASIC_K+dil_k)*1000.0
            joint[f"tk_gm={tk:.3f} | {label}"] = dict(
                window_revenue=sum(revs), eps_diluted=eps,
                implied_pe_at_price=PRICE/eps if eps > 0 else None,
                price_at_100x=eps*100, upside_at_100x=eps*100/PRICE-1,
                price_at_150x=eps*150, upside_at_150x=eps*150/PRICE-1,
                pe_needed_for_plus40=PRICE*1.40/eps if eps > 0 else None,
                arithmetic_only_price_if_trailing_multiple_repeats=eps*TTM_PE,
                arithmetic_only_pct_if_trailing_multiple_repeats=eps*TTM_PE/PRICE-1,
                arithmetic_only_label="ARITHMETIC ONLY — 每一格都預設 trailing 倍數重演；那個前提未經驗證，這張表不是報酬分布")

    # --- 外部具名預估的內部一致性檢查（不採用為我的分子）
    ext = {}
    ubs_ni = UBS_FY26_EPS*SHARES_BASIC_K/1000.0
    ubs_2h_rev = UBS_FY26_REV - (ACTUAL_Q["2026Q1"][0]+ACTUAL_Q["2026Q2"][0])
    ubs_2h_ni = ubs_ni - H1_26_NI
    ext["UBS_2026"] = dict(
        source="CMoney 轉述 UBS，2026-09-15(Tue)，原報告未取得",
        fy26_revenue=UBS_FY26_REV, fy26_eps=UBS_FY26_EPS,
        implied_fy26_ni=ubs_ni, implied_fy26_net_margin=ubs_ni/UBS_FY26_REV,
        implied_2h26_revenue=ubs_2h_rev, implied_2h26_ni=ubs_2h_ni,
        implied_2h26_net_margin=ubs_2h_ni/ubs_2h_rev,
        actual_1h26_net_margin=H1_26_NI/(ACTUAL_Q["2026Q1"][0]+ACTUAL_Q["2026Q2"][0]),
        verdict="內部一致：UBS 的 2026 數字等於『營收再上去、淨利率略降』，沒有偷偷假設毛利率回升",
        implied_2h26_monthly_run_rate=ubs_2h_rev/6.0,
        actual_jul_aug_avg=(MONTHLY_2026[7]+MONTHLY_2026[8])/2.0)

    for nm, eps27 in (("統一投顧_2027", 214.5), ("里昂_2027", 101.19), ("統一投顧_2028", 392.6)):
        ni = eps27*SHARES_BASIC_K/1000.0
        ext[nm] = dict(
            implied_net_income=ni,
            revenue_needed_at_best_disclosed_net_margin=ni/hist_net_margin["best_disclosed"],
            best_disclosed_net_margin=hist_net_margin["best_disclosed"],
            revenue_needed_at_20pct_net_margin=ni/0.20,
            x_of_2026_base_revenue=(ni/hist_net_margin["best_disclosed"])/(sum(MONTHLY_2026.values())+  # 用 base 全年
                                               res["base"]["revenue"][0]-MONTHLY_2026[7]-MONTHLY_2026[8]
                                               + res["base"]["revenue"][1]),
            is_falsification=False,
            note="創意已揭露年度中最佳淨利率 13.78%(2024，法說 p7)。倒推所需營收＝條件推算："
                 "『若淨利率不超過過去最佳，這筆外部 EPS 需要多少營收』。用來衡量它離我的重建有多遠，"
                 "不是宣告它與損益結構不相容——過去最佳不是未來上限（2026-09-17 更正）。不直接混入共同窗口分子；另建相應年度模型待核，不是價值否定。")

    peer = dict(
        note="只描述市場現在付多少，不當作前瞻倍數的校準依據（期間不同）",
        guc_ttm_eps=6.47+8.65+12.28+11.61, guc_price=PRICE,
        alchip_ttm_eps=16.40+18.29+17.55+20.01, alchip_price=3355.0,
        alchip_2026q2_gross_margin=2662.021/7639.767,
        alchip_2026q2_revenue=7639.767, alchip_2025q1_revenue=10484.855,
        alchip_contrast="世芯 2026Q2 營收比 2025Q1 少 27.1%，毛利率卻由 23.16% 升到 34.85%，EPS 反而上升；創意是反向（營收翻倍、毛利率下滑、邊際毛利率轉負）")
    peer["guc_ttm_pe"] = peer["guc_price"]/peer["guc_ttm_eps"]
    peer["alchip_ttm_pe"] = peer["alchip_price"]/peer["alchip_ttm_eps"]
    peer["alchip_2025q1_gross_margin"] = 2428.748/10484.855

    da = dict(
        h1_26_total=sum(DA_1H26.values()), h1_25_total=DA_1H25_TOTAL,
        yoy=sum(DA_1H26.values())/DA_1H25_TOTAL-1,
        pct_of_1h26_revenue=sum(DA_1H26.values())/(ACTUAL_Q["2026Q1"][0]+ACTUAL_Q["2026Q2"][0]),
        in_cogs=DA_1H26["dep_cogs"]+DA_1H26["amort_cogs"],
        in_opex=DA_1H26["dep_opex"]+DA_1H26["amort_opex"],
        pct_of_1h26_opex=(DA_1H26["dep_opex"]+DA_1H26["amort_opex"])/(ACTUAL_Q["2026Q1"][4]+ACTUAL_Q["2026Q2"][4]),
        share_sitting_in_opex=(DA_1H26["dep_opex"]+DA_1H26["amort_opex"])/sum(DA_1H26.values()),
        treatment="創意不擁有晶圓廠與封裝廠，折舊攤銷只佔營收 1.6%；95.1% 落在營業費用，已由 opex_fixed_qoq 的逐季成長承接。真正的資本佔用不是折舊，是資產負債表上的存貨 14,539.65 百萬與合約負債 13,214.722 百萬。")

    # --- Q4 唯一可查證的公司級二元事件：高毛利 NRE 專案（媒體轉述稱「黑豹案」）年底前是否 tape-out
    # 來源層級：第三方法說整理（vocus 2026-07-31、CMoney 2026-07-31）。原始法說逐字稿/webcast 未取得。
    # 公司在 Q2 IR 簡報（已逐頁讀過）中沒有任何前瞻指引頁；本事件只存在於口頭 Q&A 的轉述。
    q4_binary = {}
    base_r = res["base"]
    for extra_nre in (0.0, 800.0, 1500.0):
        eps0 = base_r["eps_diluted"]
        d_gp = extra_nre * NRE_GM
        d_ni = d_gp * (1 - SCEN["base"]["tax"])          # 費用視為已在固定部位內，不另加
        d_eps = d_ni / SHARES_BASIC_K * 1000.0
        eps = eps0 + d_eps
        # 這一筆同時改變「當季申報毛利率」——那才是重估的觸發點
        q4_rev = base_r["revenue"][1] + extra_nre
        q4_gp = base_r["gross_profit"][1] + d_gp
        q4_binary[f"Q4 額外高毛利 NRE {extra_nre:,.0f} 百萬"] = dict(
            delta_eps=d_eps, window_eps=eps,
            pct_of_window_eps=d_eps/eps0,
            q4_reported_gross_margin=q4_gp/q4_rev,
            q4_gross_margin_without=base_r["gross_profit"][1]/base_r["revenue"][1],
            pe_needed_for_plus40=PRICE*1.40/eps,
            arithmetic_only_price_if_trailing_multiple_repeats=eps*TTM_PE,
            note=("EPS 影響 ≤9.5%，當季申報毛利率影響 +1.6~2.8pp。可以說的是：這一筆對『毛利率是否止穩』"
                  "這個訊號的影響，大於它對盈利的影響。**不能**由此推論『創意的上檔由倍數決定』——"
                  "那需要先知道市場會不會因此重估，而那件事沒有證據。上一版的該句已撤回。"))

    sources = dict(
        guc_h1_2026="https://www.guc-asic.com/upload/2026_07_30/8_202607301505036267hcvmS1.pdf (2026H1 合併財報，附註24 股數、附註25 折舊攤銷)",
        guc_q2_ir="https://www.guc-asic.com/upload/2026_07_30/8_20260730150613pzdzkmEKs3.pdf (2026Q2 法說簡報 p6/p7 分季損益，全簡報無前瞻指引頁)",
        guc_q2_management="https://www.guc-asic.com/upload/2026_07_30/8_20260730150614vk7g0sPpn4.pdf (NRE/Turnkey 拆分與毛利率下滑原因)",
        guc_monthly="https://www.guc-asic.com/en/investor/financial (2026 月營收與財報行事曆)",
        finmind_monthly="FinMind TaiwanStockMonthRevenue 3443，2024-01 起；與公司頁逐月一致（第二源）",
        finmind_price="FinMind TaiwanStockPrice 3443 2026-09-15 close 6035.0（第二源，與 comparison-facts 一致）",
        finmind_fin_3443="FinMind TaiwanStockFinancialStatements 3443；2025 四季合計 GP 8,453.8 / OpInc 4,349.6 / NI 3,769.6，與法說簡報 8,454 / 4,350 / 3,770 對得上",
        finmind_fin_3661="FinMind TaiwanStockFinancialStatements 3661（世芯-KY 對照組）",
        ubs_via_cmoney="https://cmnews.com.tw/article/cmoneyaicurator-f9720a2a-b0ab-11f1-b63a-898ece87035b (2026-09-15(Tue)，原報告未取得)",
        callmeeting_thirdparty=["https://vocus.cc/article/6a713f86fd897800012d9724 (2026-07-31(Fri) 法說整理)",
                                "https://cmnews.com.tw/article/cmoney-ca8d76f7-8cd9-11f1-8b1d-5ab9a071bf83 (2026-07-31(Fri) 20:17 法說整理)"],
        tier_note="法說口頭內容全部為第三方轉述（tier 2）。原始逐字稿/webcast 未取得，本模型不把任何轉述句當公司指引使用，只當『存在一個 Q4 二元事件』的線索。媒體稱總經理具名證實 Google 次世代專案，原件未取得，本模型不給它任何營收。")

    out = dict(
        schema_version=1, research_date=RESEARCH_DATE, price=PRICE, price_date=PRICE_DATE,
        price_second_source="FinMind TaiwanStockPrice 3443 2026-09-15 close = 6035.0（與 comparison-facts 一致）",
        ticker="3443", name="創意",
        window="2026H2-2027H1（四個會計季：2026Q3、2026Q4、2027Q1、2027Q2）",
        window_rationale="與緯創、台燿及華邦電新版同為2026H2–2027H1，可按同窗口比較；華邦電舊版2027全年模型另列",
        method="由營收分部（NRE&IP / Turnkey）→ 分部毛利 → 營業費用（固定+邊際）→ 業外 → 稅 → 股數 正算。禁 H1x2、禁 目標價÷PE 倒推、禁為湊 40% 調參。",
        actuals={k: dict(zip(["revenue","nre","turnkey","gross_profit","opex",
                              "operating_income","nonop","tax","net_income","eps_basic"], v))
                 for k, v in ACTUAL_Q.items()},
        monthly_2026=MONTHLY_2026, monthly_2025=MONTHLY_2025, monthly_2024_h2=MONTHLY_2024_H2,
        observed_incremental_gross_margin=inc,
        implied_segment_margins=seg,
        seasonality=dict(
            q4_over_q3_2024=sum(MONTHLY_2024_H2[m] for m in (10,11,12))/sum(MONTHLY_2024_H2[m] for m in (7,8,9)),
            q4_over_q3_2025=sum(MONTHLY_2025[m] for m in (10,11,12))/sum(MONTHLY_2025[m] for m in (7,8,9)),
            jul_to_aug_2026=MONTHLY_2026[8]/MONTHLY_2026[7]-1,
            jun_to_jul_2026=MONTHLY_2026[7]/MONTHLY_2026[6]-1,
            note="創意沒有穩定季節性：2024 Q4/Q3=0.911、2025 Q4/Q3=1.440。Q4 只能用專案節奏推，不能用季節性推。"),
        depreciation=da, historical_net_margin=hist_net_margin,
        fy2026_base_revenue=(sum(MONTHLY_2026.values()) + res["base"]["revenue"][0]
                             - MONTHLY_2026[7] - MONTHLY_2026[8] + res["base"]["revenue"][1]),
        shares=dict(basic_k=SHARES_BASIC_K, bps=BPS, pb_at_price=PRICE/BPS,
                    capital_events="2025H1 與 2026H1 分母同為 134,011 千股，期間無現金增資、無盈餘轉增資",
                    dilution_source="附註24：員工酬勞得以現金或股票給付，公司假設全部以股份給付並計入稀釋分母",
                    dilution_scaling="潛在股數隨獲利等比放大；未計股價上升會減少同額酬勞對應股數，故本模型的稀釋是偏保守（偏多算）"),
        scenarios=res, nre_gm_sensitivity=nre_sens, joint_sensitivity=joint,
        external_estimates_consistency=ext, peer_context=peer,
        q4_binary_event=q4_binary,
        sources=sources,
        multiple_frame=dict(
            ttm_eps=TTM_EPS, ttm_pe=TTM_PE, alchip_ttm_pe=ALCHIP_TTM_PE,
            forward_pe_calibrated=False,
            note=("154.70 倍與世芯的 46.44 倍都是 **trailing** 倍數（價格 ÷ 已實現四季 EPS）。"
                  "兩者都不是前瞻倍數，因此都不得用來把本窗口的 EPS 換算成報酬、也不得用來宣告安全邊際。"
                  "本模型輸出的是：(a) 盈利結論 eps_growth_vs_ttm，(b) 要達到 0%/+20%/+40% 各需要多少前瞻倍數。"
                  "兩者之間的橋（合理前瞻倍數）沒有被驗明，見 external_forward_frame.forward_pe_calibrated=False。"),
            withdrawn=["『創意的上檔不來自重估，來自 154.7 倍不縮水加盈利成長』——自相矛盾：基準情境 EPS 成長 49.4%，"
                       "那正是盈利貢獻；倍數不變只是把盈利成長原封不動搬到價格上。正確說法是"
                       "『報酬 = 盈利成長 × 倍數變化，而倍數那一項本模型算不出來』。",
                       "『安全邊際只有 6.3%』——那是 (今日 trailing 倍數 → +40% 所需倍數) 的距離，"
                       "以一個未驗證的起點度量出來的距離，不是安全邊際。",
                       "『基準 +49.4%』作為報酬——已改為只宣告 EPS 成長 +49.4%，不宣告價格報酬。"]),
        external_forward_frame=external_forward_frame(
            {k: res[k]["fy2026_eps_for_consensus_comparison"]["eps_basic"] for k in res}),
        attribution_identifiability={f"nre_gm_{g}": attribution_identifiability(g) for g in (0.50, 0.58, 0.65)},
        forbidden=["H1*2 年化", "目標價 ÷ PE 反推 EPS", "為湊 40% 調參",
                   "用 TTM 本益比分位校準前瞻倍數", "把不同窗口的百分比直接排名"],
        open_gaps=[
            "創意未公布可查證的 Q4 營收或毛利率展望；本模型的 Q4 完全是我的假設，不是公司指引",
            "NRE / Turnkey 分部毛利率公司未揭露，58% 為宣告值；已附 0.50/0.58/0.65 敏感度",
            "前瞻本益比沒有獨立錨。本檔只輸出倍數網格與『現價已隱含幾倍』，不宣告目標價",
            "9 月營收 2026-10-05(Mon) 公布、Q3 營運報告 2026-10-29(Thu)，屆時 Q3 假設可被直接證偽",
            "法說口頭指引只有第三方轉述，原始逐字稿未取得；『黑豹案年底前 tape-out』是本窗口唯一可查證的公司級二元事件，但來源是 tier 2",
            "媒體轉述總經理具名證實 Google 次世代專案；原件未取得，本模型未給它任何營收，也不寫成已否定",
        ],
        generated_at=datetime.datetime.now().isoformat(timespec="seconds"),
    )
    with open(OUT_JSON, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    print("wrote", OUT_JSON)
    return out

if __name__ == "__main__":
    o = main()
    print("\n=== 已發生的邊際毛利率 ===")
    for k, v in o["observed_incremental_gross_margin"].items():
        print(f"  {k}: ΔRev {v['d_revenue']:+9.1f}  ΔGP {v['d_gross_profit']:+8.1f}  邊際GM "
              f"{(v['incremental_gm']*100 if v['incremental_gm'] is not None else float('nan')):+7.2f}%")
    print("\n=== 隱含分部毛利率（恆等式） ===")
    for k, v in o["implied_segment_margins"].items():
        print(f"  {k}: Q1 TK {v['q1_26_tk_gm']*100:6.2f}%  Q2 TK {v['q2_26_tk_gm']*100:6.2f}%  "
              f"Δ {v['tk_gm_delta_pp']:+6.2f}pp  TK邊際GM(歸因A) {v['tk_incremental_gm_under_attribution_A']*100:+7.2f}%")
    print("\n=== 三情境 ===")
    for n in ("bear", "base", "bull"):
        r = o["scenarios"][n]
        w = r["window"]
        print(f"\n[{n}] 窗口營收 {w['revenue']:,.0f}  毛利率 {w['gross_margin']*100:.2f}%  "
              f"營益率 {w['operating_margin']*100:.2f}%  淨利 {w['net_income']:,.0f}  淨利率 {w['net_margin']*100:.2f}%")
        print(f"      季營收 " + " / ".join(f"{x:,.0f}" for x in r["revenue"]) +
              f"   (Q4 QoQ {r['q4_qoq']*100:+.1f}%)")
        print(f"      稀釋後 EPS {r['eps_diluted']:.2f}（基本 {r['eps_basic']:.2f}，潛在股 "
              f"{r['dilution']['pct_of_basic']*100:.3f}%）")
        print(f"      現價 6,035 隱含 {r['implied_pe_at_price']:.1f} 倍；要 +40% 需 {r['pe_for_plus40']:.1f} 倍")
        m = r["multiple_arithmetic"]
        print(f"      [盈利結論] 窗口 EPS 對已實現四季 {m['eps_growth_vs_ttm']*100:+.1f}%")
        print(f"      [要多少前瞻倍數] 持平 {m['pe_needed_for_flat']:.1f}x ｜ +20% {m['pe_needed_for_plus20']:.1f}x "
              f"｜ +40% {m['pe_needed_for_plus40']:.1f}x   ← 前瞻倍數未校準，不宣告哪一格會發生")
        print(f"      [FY2026 同基礎] 本模型 FY2026 EPS {r['fy2026_eps_for_consensus_comparison']['eps_basic']:.2f}")
        a = m["arithmetic_only"]
        print(f"      [ARITHMETIC ONLY·非估值] trailing 154.7x 重演 {a['price_if_trailing_multiple_repeats']:,.0f} 元"
              f"／套世芯 trailing 46.4x {a['price_if_valued_at_alchip_trailing_pe']:,.0f} 元")
    print("\n=== 歸因可識別性（2026Q1→Q2，NRE 58%）===")
    ai = o["attribution_identifiability"]["nre_gm_0.58"]
    print(f"  隱含 TK 毛利率 {ai['q1_implied_tk_gm']*100:.2f}% → {ai['q2_implied_tk_gm']*100:.2f}% "
          f"（{ai['tk_gm_delta_pp']:+.2f}pp），新增 TK 營收 {ai['incremental_tk_revenue']:,.0f}")
    print(f"  歸因A（既有訂單維持舊毛利率）→ 新增訂單毛利率 {ai['attribution_A_incremental_tk_gm']*100:+.2f}%")
    print(f"  歸因B（整本重新定價）      → 新增訂單毛利率 {ai['attribution_B_incremental_tk_gm']*100:+.2f}%，"
          f"既有訂單重定價損失 {ai['attribution_B_repricing_loss_on_existing_book']:,.0f}")
    print(f"  兩種歸因重建的 Q2 turnkey 毛利額相同：{ai['both_reproduce_reported']} → 不可識別（identified={ai['identified']}）")

    print("\n=== 外部具名 forward 引用（未校準前瞻倍數）===")
    for row in o["external_forward_frame"]["rows"]:
        print(f"  {row['source']}｜{row['published']}｜{row['basis']} EPS {row['eps_median']}"
              f"｜目標價 {row['consensus_target_price']:,.0f}（對 9/15 收盤 {row['their_target_vs_price_20260915_pct']*100:+.1f}%）"
              f"｜隱含倍數 {row['implied_multiple_from_their_target']:.1f}x（我算的）")
    print(f"  forward_pe_calibrated = {o['external_forward_frame']['forward_pe_calibrated']}")

    print("\n=== 外部具名預估：要成立需要多少營收（條件推算，非否證） ===")
    for k, v in o["external_estimates_consistency"].items():
        if k == "UBS_2026":
            print(f"  UBS 2026: 隱含淨利率 {v['implied_fy26_net_margin']*100:.2f}%（1H26 實際 "
                  f"{v['actual_1h26_net_margin']*100:.2f}%）；隱含 2H26 月均營收 "
                  f"{v['implied_2h26_monthly_run_rate']:,.0f}（7/8 月實際均 {v['actual_jul_aug_avg']:,.0f}）")
        else:
            print(f"  {k}: 隱含淨利 {v['implied_net_income']:,.0f}；條件推算（若淨利率不超過過去最佳 13.78%）"
                  f"需營收 {v['revenue_needed_at_best_disclosed_net_margin']:,.0f}（= 2026 base 全年的 "
                  f"{v['x_of_2026_base_revenue']:.2f} 倍）；距離描述，非否證")
    p = o["peer_context"]
    print(f"\n=== 同業現況（背景，不當前瞻校準） ===")
    print(f"  創意 TTM EPS {p['guc_ttm_eps']:.2f} → {p['guc_ttm_pe']:.1f} 倍")
    print(f"  世芯 TTM EPS {p['alchip_ttm_eps']:.2f} → {p['alchip_ttm_pe']:.1f} 倍")
    print(f"  世芯 2025Q1 毛利率 {p['alchip_2025q1_gross_margin']*100:.2f}% → 2026Q2 {p['alchip_2026q2_gross_margin']*100:.2f}%")
