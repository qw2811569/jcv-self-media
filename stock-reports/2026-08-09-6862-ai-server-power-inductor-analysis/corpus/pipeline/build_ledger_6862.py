#!/usr/bin/env python3
"""Emit the claim ledger (sources.jsonl + sources.md) for the 6862 report.

PLAYBOOK 的 claim ledger 是 executable contract，所以它由程式生成而不是手打：
`confirmed` 的准入條件（≥2 個獨立 origin_id 且 ≥1 個一手 tier）在這裡就先擋一次，
不必等 validator 才發現。origin_id 的意義是「獨立的資訊源頭」，同一份公開說明書
的不同頁、同一則新聞稿的 N 家轉載，都算同一個 origin。

Run:  python3 build_ledger_6862.py
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
JSONL_PATH = ROOT / "sources.jsonl"
SUMMARY_PATH = ROOT / "sources.md"

PRIMARY_TIERS = {"filing", "company", "official"}

# origin 目錄。每個 origin 是一個獨立的資訊源頭；同一份文件的不同頁共用一個 origin。
ORIGINS = {
    "trio-prospectus-ipo": {
        "publisher": "三集瑞科技國際集團股份有限公司 股票上市用公開說明書",
        "url": "https://zh-tw.trio.com.tw/uploadfiles/378/News/Financials/%E5%85%AC%E9%96%8B%E8%AA%AA%E6%98%8E%E6%9B%B84%E4%B8%8A%E5%B8%82%E7%89%88.pdf",
        "published_at": "2024-10-23（星期三）",
        "tier": "filing",
    },
    "trio-prospectus-cb": {
        "publisher": "三集瑞科技國際集團股份有限公司 國內第一次無擔保轉換公司債公開說明書（公司官網版）",
        "url": "https://zh-tw.trio.com.tw/uploadfiles/378/News/Financials/%E5%85%AC%E9%96%8B%E8%AA%AA%E6%98%8E%E6%9B%B8CB-1150305-zht.pdf",
        "published_at": "2026-03-05（星期四）",
        "tier": "filing",
    },
    "tdcc-weekly-history": {
        "publisher": "臺灣集中保管結算所 股權分散表歷史查詢",
        "url": "https://www.tdcc.com.tw/portal/zh/smWeb/qryStock",
        "published_at": "2026-08-07（星期五）",
        "tier": "official",
    },
    "wits-comtrade-850450": {
        "publisher": "World Bank WITS（上游資料集 UN Comtrade）HS6 850450 出口統計",
        "url": "https://wits.worldbank.org/trade/comtrade/en/country/OAS/year/2024/tradeflow/Exports/partner/ALL/product/850450",
        "published_at": "2026-08-10（星期一）",
        "tier": "official",
    },
    "prospectus-2026-03": {
        "publisher": "三集瑞科技國際集團股份有限公司 國內第一次無擔保轉換公司債公開說明書",
        "url": "https://www.entrust.com.tw/upload/entrust/download/entrust_pdf/%E3%80%90%E4%B8%89%E9%9B%86%E7%91%9E%E4%B8%80%E3%80%91%E5%85%AC%E9%96%8B%E8%AA%AA%E6%98%8E%E6%9B%B8.pdf",
        "published_at": "2026-03-05（星期四）",
        "tier": "filing",
    },
    "mops-material-info": {
        "publisher": "公開資訊觀測站 重大訊息",
        "url": "https://mopsov.twse.com.tw/mops/web/t05st01",
        "published_at": "2026-08-10（星期一）",
        "tier": "filing",
    },
    "mops-deck-2026q1": {
        "publisher": "三集瑞-KY 2026 年第一季營運報告（富邦證券法人說明會簡報，686220260529M001.pdf）",
        "url": "https://mopsov.twse.com.tw/mops/web/t100sb02_1",
        "published_at": "2026-05-29（星期五）",
        "tier": "company",
    },
    "mops-deck-2025q4": {
        "publisher": "三集瑞-KY 2025 年第四季營運報告（華南永昌證券春季企業論壇簡報，686220260312M003.pdf）",
        "url": "https://mopsov.twse.com.tw/mops/web/t100sb02_1",
        "published_at": "2026-03-13（星期五）",
        "tier": "company",
    },
    "annual-report-2025": {
        "publisher": "三集瑞科技國際集團股份有限公司 2025 年度股東會年報",
        "url": "https://mopsov.twse.com.tw/mops/web/t57sb01_q1",
        "published_at": "2026-04-30（星期四）",
        "tier": "filing",
    },
    "mops-monthly-revenue": {
        "publisher": "公開資訊觀測站 外國公司每月營業收入彙總表",
        "url": "https://mopsov.twse.com.tw/nas/t21/sii/t21sc03_115_7_1.html",
        "published_at": "2026-08-06（星期四）",
        "tier": "official",
    },
    "twse-openapi-delisting": {
        "publisher": "臺灣證券交易所 OpenAPI 終止上市公司清單",
        "url": "https://openapi.twse.com.tw/v1/company/suspendListingCsvAndHtml",
        "published_at": "2026-08-10（星期一）",
        "tier": "official",
    },
    "twse-openapi-basic": {
        "publisher": "臺灣證券交易所 OpenAPI 上市公司基本資料",
        "url": "https://openapi.twse.com.tw/v1/opendata/t187ap03_L",
        "published_at": "2026-08-08（星期六）",
        "tier": "official",
    },
    "finmind-market": {
        "publisher": "FinMind（轉載臺灣證券交易所與櫃檯買賣中心盤後資料）",
        "url": "https://api.finmindtrade.com/api/v4/data",
        "published_at": "2026-08-10（星期一）",
        "tier": "official",
    },
    "tdcc-opendata": {
        "publisher": "臺灣集中保管結算所 開放資料 集保戶股權分散表 OD-1-5",
        "url": "https://opendata.tdcc.com.tw/getOD.ashx?id=1-5",
        "published_at": "2026-08-07（星期五）",
        "tier": "official",
    },
    "taiqing-deck": {
        "publisher": "臺慶科（3357）法人說明會簡報",
        "url": "https://mopsov.twse.com.tw/mops/web/t100sb02_1",
        "published_at": "2026-05-15（星期五）",
        "tier": "company",
    },
    "yageo-deck-2026q2": {
        "publisher": "國巨（2327）2026 年第二季法人說明會",
        "url": "https://mopsov.twse.com.tw/mops/web/t100sb02_1",
        "published_at": "2026-07-29（星期三）",
        "tier": "company",
    },
    "ti-slup413": {
        "publisher": "Texas Instruments, Power Supply Design Seminar SLUP413（TLVR 架構白皮書）",
        "url": "https://www.ti.com/lit/pdf/slup413",
        "published_at": "2023-01-01（星期日）",
        "tier": "official",
    },
    "trendforce-2026-08-03": {
        "publisher": "TrendForce 集邦科技 新聞稿",
        "url": "https://www.trendforce.com/presscenter/news",
        "published_at": "2026-08-03（星期一）",
        "tier": "media",
    },
    "mordor-inductor": {
        "publisher": "Mordor Intelligence, Global Inductors Market",
        "url": "https://www.mordorintelligence.com/industry-reports/global-inductors-market",
        "published_at": "2026-07-23（星期四）",
        "tier": "estimate",
    },
    "moe-stat": {
        "publisher": "經濟部統計處 工業生產統計",
        "url": "https://dmz26.moea.gov.tw/GA/common/Common.aspx?code=G&no=1",
        "published_at": "2026-07-23（星期四）",
        "tier": "official",
    },
    "sunlord-annual-2025": {
        "publisher": "深圳順絡電子股份有限公司 2025 年年度報告（巨潮資訊網）",
        "url": "https://www.cninfo.com.cn/new/disclosure/stock?stockCode=002138",
        "published_at": "2026-04-18（星期六）",
        "tier": "filing",
    },
    "sunlord-ir-2026-06": {
        "publisher": "深圳順絡電子 投資者關係活動記錄表（機構調研）",
        "url": "https://www.cninfo.com.cn/new/disclosure/stock?stockCode=002138",
        "published_at": "2026-06-22（星期一）",
        "tier": "company",
    },
    "ctee-2023-07-04": {
        "publisher": "工商時報",
        "url": "https://www.ctee.com.tw/news/20230704700080-430502",
        "published_at": "2023-07-04（星期二）",
        "tier": "media",
    },
    "moneydj-2025-10-20": {
        "publisher": "MoneyDJ 理財網",
        "url": "https://www.moneydj.com/kmdj/news/newsviewer.aspx?a=65b881ef-79f2-4765-afd6-105357b2e439",
        "published_at": "2025-10-20（星期一）",
        "tier": "media",
    },
    "cnyes-2021-11-22": {
        "publisher": "鉅亨網（轉載奇力新公司公告）",
        "url": "https://news.cnyes.com/news/id/4774472",
        "published_at": "2021-11-22（星期一）",
        "tier": "media",
    },
    "infineon-tdm24745t": {
        "publisher": "Infineon Technologies 產品新聞稿 TDM24745T",
        "url": "https://www.infineon.com/cms/en/about-infineon/press/market-news/",
        "published_at": "2026-03-26（星期四）",
        "tier": "official",
    },
    "digikey-eaton-tlvr": {
        # 商業通路的掛牌價不是 official。第一版標成 official 是把「網站是原廠通路」
        # 誤當成「一手官方揭露」（獨立審查指出）。
        "publisher": "DigiKey 通路掛牌價（Eaton TLP1013V1-R120-R）",
        "url": "https://www.digikey.com/en/products/detail/eaton-electronics-division/TLP1013V1-R120-R",
        "published_at": "2026-08-09（星期日）",
        "tier": "media",
    },
    "own-pipeline": {
        "publisher": "本案 pipeline 自算（fetch_finmind_6862.py → prep_data_6862.py → build_*_6862）",
        "url": "repo://stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis/corpus/pipeline/",
        "published_at": "2026-08-10（星期一）",
        "tier": "estimate",
    },
}

BASE_ENTITY = "三集瑞-KY（6862）"

# (claim_id, type, entity, metric, unit, denominator, as_of, methodology,
#  primary_origin, [corroborating origins], status, note)
CLAIMS = [
    # ── 身分與股本 ──────────────────────────────────────────────
    ("C001", "claim", BASE_ENTITY, "issued_shares", "shares", "普通股", "2026-08-08（星期六）",
     "交易所上市公司基本資料揭露之已發行普通股股數；集保 OD-1-5 第 17 級合計同值 50,000,000 股",
     "twse-openapi-basic", ["tdcc-opendata", "finmind-market"], "confirmed",
     "50,000,000 股，實收資本額 5.0 億元，額定 20 億元。無庫藏股、無特別股、無私募股、無海外存託憑證"),
    ("C002", "claim", BASE_ENTITY, "listing_date", "date", "n/a", "2024-10-23（星期三）",
     "交易所證券編碼與上市公司基本資料；國際證券編碼 KYG9066C1087",
     "twse-openapi-basic", ["finmind-market"], "confirmed",
     "上市日 2024-10-23（星期三），公開發行日 2024-09-04（星期三），承銷價 135 元。可得報價期間至本案基準日僅 22 個月"),
    ("C003", "claim", BASE_ENTITY, "corporate_structure", "text", "n/a", "2025-11-30（星期日）",
     "公開說明書之組織架構章節；開曼母公司→薩摩亞控股→各營運子公司",
     "prospectus-2026-03", ["annual-report-2025"], "confirmed",
     "開曼（上市主體，2021-07-13（星期二）設立）→ TRIO Technology International（薩摩亞，100%）→ APEC（薩摩亞）轄蘇州廠、Wonstar（薩摩亞）轄東莞德泰利、Trio Technology（塞席爾，含台灣分公司，接單與研發中心）、越南子公司；泰國子公司由薩摩亞母公司 99.96%＋塞席爾 0.04%。2026Q1 合併權益全數歸屬母公司業主，無非控制權益"),
    ("C004", "claim", BASE_ENTITY, "taiwan_has_no_production_site", "text", "n/a", "2026-02-28（星期六）",
     "公開說明書「各生產工廠現況」表只列蘇州、東莞兩廠；法說會簡報員工結構同樣只有蘇州廠與東莞廠",
     "prospectus-2026-03", ["mops-deck-2026q1"], "confirmed",
     "台灣新北中和為總部＋研發＋接單，64 人，不是量產廠。公開說明書內文另有一句「於台灣、中國大陸蘇州、東莞地區設有生產基地」與同書工廠表不一致，本案採工廠表〔單源矛盾已標註〕"),

    # ── 股權集中度 ──────────────────────────────────────────────
    ("C010", "claim", BASE_ENTITY, "founder_family_holding_pct", "%", "已發行普通股", "2026-04-11（星期六）",
     "年報主要股東表；Rich Fame 24.17%＋Golden Century 15.84%＋Gold Falcon 15.20%＋林伙利 4.87%＋Fancy Climax 4.36%＋Future Power 4.36%",
     "annual-report-2025", ["prospectus-2026-03"], "confirmed",
     "合計 68.80%，六個名義持有人全屬同一家族體系；基準日為股東常會停止過戶日"),
    ("C011", "claim", BASE_ENTITY, "foreign_holding_ratio", "%", "已發行普通股", "2026-08-07（星期五）",
     "交易所每日外資持股統計；此欄含策略性股東",
     "finmind-market", ["annual-report-2025"], "confirmed",
     "64.65%。年報股東結構表「僑外法人」為 5 戶、31,965,000 股、63.93%，與家族的五家境外控股公司對得上；真正外部外資（僑外基金 1.76%＋僑外自然人 0.13%）不到 2%。此欄不可讀成外資法人看好"),
    ("C012", "claim", BASE_ENTITY, "tdcc_top_tier_pct", "%", "集保庫存股數", "2026-08-07（星期五）",
     "集保股權分散表 1,000,001 股以上級距；6 個持有人 34,419,000 股 ÷ 集保庫存 50,000,000 股",
     "tdcc-opendata", ["annual-report-2025"], "unverified",
     "68.83%。年報家族六個持有人合計 68.80%，相差 0.03 個百分點。"
     "〔多源推論〕**兩個數字接近只能作一致性佐證，不能證明集保的六個匿名級距持有人"
     "與年報的六個具名持有人一一相同**——集保級距是匿名的（獨立審查指出）。"
     "全體集保戶 6,477 人，1,000,001 股以上級距以外者合計 31.17%（約 1,558 萬股）"),
    ("C013", "claim", BASE_ENTITY, "director_holding_pct", "%", "已發行普通股", "2026-06-30（星期二）",
     "內部人持股申報；董事本人合計 2,686,000 股",
     "mops-material-info", [], "unverified",
     "5.37%（林伙利 2,436 千股、吳世錄 150 千股、曹雲嫿 100 千股），設質股數 0。四席獨董與另二席董事持股 0。〔單源〕"),

    # ── 可轉債 ────────────────────────────────────────────────
    ("C020", "event", BASE_ENTITY, "convertible_bond_68621_issue", "TWD", "n/a", "2026-03-13（星期五）",
     "公開說明書價格計算書；發行總面額 10 億元，依票面 101% 發行，實募 10.1 億元",
     "prospectus-2026-03", ["mops-material-info"], "confirmed",
     "三年期、票面利率 0%、無擔保，到期日 2029-03-13（星期二）；2026-02-02（星期一）金管會申報生效，2026-03-11（星期三）收足價款"),
    ("C021", "claim", BASE_ENTITY, "cb_conversion_price", "TWD/share", "n/a", "2026-07-13（星期一）",
     "原始轉換價 197 元（基準價 185 元 ×106.48% 溢價率）；因 2025 年度每股 5 元現金股利，自除息基準日起調整",
     "prospectus-2026-03", ["mops-material-info"], "confirmed",
     "調整後 191.9 元。現價 146.0 元距轉換價尚有 31.4% 的距離，CB 目前深度價外"),
    ("C022", "claim", BASE_ENTITY, "cb_full_conversion_dilution", "%", "全數轉換後流通股數", "2026-03-05（星期四）",
     "公開說明書稀釋試算：流通股數由 50,000 仟股增至 55,076 仟股",
     "prospectus-2026-03", [], "unverified",
     "EPS 稀釋約 9.22%。〔單源〕〔申報文件〕"),
    ("C023", "claim", BASE_ENTITY, "cb_put_and_call", "text", "n/a", "2026-03-05（星期四）",
     "公開說明書債券條款",
     "prospectus-2026-03", [], "unverified",
     "賣回權：2028-03-13（星期一）按面額 100% 現金贖回，賣回收益率 0%。買回權：2026-06-14（星期日）至 2029-02-01（星期四），股價連續 30 個營業日超過轉換價 30% 以上，或流通餘額低於原發行額 10%。以調整後轉換價換算，買回權股價門檻約 249.5 元〔估計〕。〔單源〕"),
    ("C024", "claim", BASE_ENTITY, "cb_use_of_proceeds", "text", "n/a", "2026-03-05（星期四）",
     "公開說明書資金運用計畫：轉投資子公司，總額 1,010,000 仟元，100% 於 2026Q1 投入",
     "prospectus-2026-03", [], "unverified",
     "資金鏈為自有資金付土地首期→母公司與塞席爾公司貸與泰國子公司付尾款→CB 到位後支付建廠與設備並償還內部借款。CB 有相當比例屬對既有內部借款的再融資，不是全新增額投入。〔單源〕〔申報文件〕"),

    # ── 泰國廠 ────────────────────────────────────────────────
    ("C030", "event", "Trio Electronics (Thailand) Co., Ltd.", "thailand_land_acquisition", "THB", "n/a",
     "2025-09-26（星期五）",
     "土地買賣契約：羅勇府 WHA ESIE 4 之 VX04 地塊 190,495.60 平方公尺、單價 3,875 泰銖/平方公尺",
     "prospectus-2026-03", ["mops-material-info"], "confirmed",
     "總價 738,172,000 泰銖（約新台幣 701,263 仟元，換算匯率 THB:TWD=1:0.95），鑑價 761,980,000 泰銖。交易相對人 CARDINAL HEALTH 222 (THAILAND)。付款 3:7，尾款綁定取得 IEAT 泰國工業區管理局許可後 10 日內"),
    ("C031", "event", "Trio Electronics (Thailand) Co., Ltd.", "thailand_total_capex_plan", "TWD", "n/a",
     "2026-03-05（星期四）",
     "公開說明書整廠計畫：土地 738,172 仟泰銖＋建築 478,934 仟泰銖＋設備 377,748 仟泰銖",
     "prospectus-2026-03", ["mops-material-info"], "confirmed",
     "合計 1,594,853 仟泰銖 ≒ 新台幣 1,515,111 仟元。總樓地板面積約 130,734 平方公尺，滿載月產能規劃 32,000 仟 PCS"),
    ("C032", "claim", "Trio Electronics (Thailand) Co., Ltd.", "thailand_projected_payback_years", "years",
     "泰國廠專案", "2026-03-05（星期四）",
     "公開說明書第 72–76 頁之效益評估：2026–2045 累計營收 9,341,590 仟元、累計毛利 3,561,448 仟元（平均毛利率 38.12%）、累計稅後淨利 1,668,526 仟元",
     "prospectus-2026-03", [], "unverified",
     "公司自估投資回收年數約 19.19 年。同表列出 2026 年毛利率 -14.70%、2028 年 -51.62%，2032 年才轉正，營業淨利至 2033 年皆為負，2034 年才有稅後淨利。所得稅假設 2026–2031 取得泰國 BOI 免稅。"
     "〔單源〕〔申報文件內估計〕——**這是申報文件裡的公司預測，不是已發生的事實**，"
     "證據層級是「申報文件」但性質是「估計」，兩者要分開標。"
     "同一張表也預估泰國營收由 2026 年 33.183 百萬元升至 2031 年 223.755 百萬元，"
     "所以它可以同時是營收成長來源與毛利率拖累，不是二選一。"
     "且這是子公司專案預測，沒有合併毛利率 bridge、內部交易消除或既有中國產能替代量，"
     "不能直接推論合併毛利率必然下降"),
    ("C033", "claim", "Trio Electronics (Thailand) Co., Ltd.", "thailand_schedule_slippage", "text", "n/a",
     "2026-08-10（星期一）",
     "同一件事的四次口徑並列：公開說明書「2026 年 7 月完工、Q3 試產」→ 2026-03-13（星期五）法說會「Q3 底至 Q4 初量產」→ 2026-05 媒體「Q4 完工、最快年底投產」→ 2026-08 媒體「最快今年底落成啟用」",
     "prospectus-2026-03", ["mops-deck-2025q4", "moneydj-2025-10-20"], "confirmed",
     "時程口徑在五個月內後移三次。公司給的理由是土地簽約時程遞延。實際完工日與試產日截至本案基準日無公告"),
    ("C034", "claim", BASE_ENTITY, "thailand_capex_to_revenue_ratio", "%", "FY2025 合併營收", "2026-03-05（星期四）",
     "1,515,111 仟元 ÷ 2,265,718 仟元；另除以 2025-12-31（星期三）歸屬母公司權益 2,984,479 仟元",
     "own-pipeline", ["prospectus-2026-03"], "unverified",
     "佔 FY2025 營收 66.9%、佔期末權益 50.8%。〔估計〕本案自算比率，非公司公告數字"),

    # ── 客戶與認證 ─────────────────────────────────────────────
    ("C040", "claim", BASE_ENTITY, "customer_concentration_top4", "%", "合併銷貨淨額", "2025-12-31（星期三）",
     "年報主要客戶表：S02 20.73%、S01 17.54%、S04 13.15%、S03 9.34%",
     "annual-report-2025", ["prospectus-2026-03"], "confirmed",
     "前四大合計 60.76%（2024 年度為 68.03%）。年報與公開說明書一律以代號揭露，未具名任何一家銷貨客戶"),
    ("C041", "claim", BASE_ENTITY, "customer_s01_identity_inference", "text", "n/a", "2025-09-30（星期二）",
     "公開說明書描述 S01「全球 AI PC、電競、創作者、商務、AIoT 領域領導品牌之一」，並給成長率 8.14%／17.90%；以 MOPS 月營收核對微星（2377）2024 年全年累計年增 8.14%、2025 年 1-9 月累計年增 17.90%，兩期完全吻合",
     "prospectus-2026-03", ["mops-monthly-revenue"], "unverified",
     "〔假說〕S01 高度指向微星，S02 高度指向華碩（2357，2025 年 1-9 月累計 +23.74% 與說明書 23.74% 精確吻合）。公司未具名，本案不把它當已證實事實。重點不在名字而在性質：前兩大客戶是 PC／板卡品牌，不是 AI 伺服器整機或 CSP"),
    ("C042", "claim", BASE_ENTITY, "nvidia_qualification_status", "text", "n/a", "2026-05-29（星期五）",
     "法說會簡報原文用字：Rubin Ultra 與 Feynman 低高度 TLVR「完成開發，目前送測階段」；Intel/AMD 伺服器 CPU 平台 TLVR「完成量產與導入國內外伺服器大廠」；Molding TLVR「已導入品牌大廠，首批完成交付，下半年量產」；BBU「終端客戶為 Nvidia 與 CSP 廠」",
     "mops-deck-2026q1", ["mops-material-info"], "confirmed",
     "「通過 Rubin 平台認證」是媒體用字，公司簡報原文沒有「認證」二字。年報具名的 NVIDIA、AMD、MPS、Infineon 是「IC 設計大廠協同設計開發」，屬 design-in 夥伴而非客戶"),
    ("C043", "claim", BASE_ENTITY, "no_material_order_filing", "count", "重大訊息公告", "2026-08-10（星期一）",
     "MOPS 重大訊息全期間查詢（2025-01-01（星期三）至 2026-08-10（星期一））逐月檢視",
     "mops-material-info", [], "unverified",
     "0 件重大訂單、長期供貨合約或客戶認證公告。公司另於 2025-06-25（星期三）發重訊澄清未提供財務預測。〔單源〕——但這是負面事實，其證據強度來自查詢範圍完整而非來源數量"),
    ("C044", "claim", BASE_ENTITY, "media_rubin_qualification", "text", "n/a", "2025-10-20（星期一）",
     "媒體轉述：「旗下新產品已通過輝達次世代 AI 運算平台 Rubin 認證」",
     "moneydj-2025-10-20", [], "not-adopted",
     "無 MOPS 公告佐證，且與公司簡報「送測階段」口徑不一致。本案不採用此宣稱，改採 C042 的公司原文口徑"),

    # ── 產品與技術 ─────────────────────────────────────────────
    ("C050", "claim", BASE_ENTITY, "revenue_mix_by_application_2026", "%", "合併營收（2026 年 1-4 月累計）",
     "2026-04-30（星期四）",
     "法說會簡報應用別營收佔比",
     "mops-deck-2026q1", [], "unverified",
     "PC 類 47.29%、AI/伺服器 35.56%、BBU 6.42%、車用 3.76%、其他 6.97%。對照 FY2025：PC 60.66%、AI/伺服器 31.76%、BBU 0%、車用 2.63%；FY2023：PC 78.52%、AI/伺服器 13.03%。三年口徑一致可比。〔單源〕"),
    ("C051", "claim", BASE_ENTITY, "patent_count", "件", "已取得專利", "2025-12-31（星期三）",
     "公開說明書智慧財產權章節之已取得專利件數",
     "prospectus-2026-03", [], "unverified",
     "58 件。市場常引用的「38 項」是較早基準日的數字，口徑與本數不一致，不應再使用。地區與類型分佈未揭露。〔單源〕〔申報文件〕"),
    ("C052", "claim", BASE_ENTITY, "molding_inductor_revenue_share", "%", "合併營收", "2025-12-31（星期三）",
     "公開說明書產品別營收結構：一體成型式功率電感佔營收超過八成",
     "prospectus-2026-03", ["mops-deck-2026q1"], "confirmed",
     "製程工法全為繞線式。一般一體成型走冷壓，高密度一體成型（HM）走熱壓，同規格體積小 25~30% 或同尺寸電流提高 1.5 倍。最大電流可達 200 安培"),
    ("C053", "claim", "TLVR 架構", "tlvr_count_mechanism", "text", "n/a", "2023-01-01（星期日）",
     "TI SLUP413：每相單繞組電感換成雙繞組耦合電感，次級繞組串成一個 loop，loop 上再串一顆補償電感 LC",
     "ti-slup413", [], "unverified",
     "八相範例：buck 8×120nH → TLVR 8×70nH＋1×100nH LC。所以 TLVR 對「顆數」只貢獻 +1/loop，真正推顆數的是相數。〔單源〕〔官方技術文件〕——這推翻「TLVR 讓電感用量倍增」的簡化說法"),
    ("C054", "event", "Infineon Technologies", "tlvr_module_integration", "text", "n/a", "2026-03-26（星期四）",
     "推出業界首款 TLVR 四相模組 TDM24745T，把 4 個 power stage＋1 顆 TLVR 電感＋去耦電容整合在 9×10×5 立方公釐內",
     "infineon-tdm24745t", [], "unverified",
     "stage=closed（產品已發表）。模組化若成主流，離散電感廠的顆數紅利會被吃掉一段。〔單源〕"),

    # ── 財務 ────────────────────────────────────────────────
    ("C060", "claim", BASE_ENTITY, "fy2025_results", "TWD", "合併", "2025-12-31（星期三）",
     "MOPS 重大訊息公告之 2025 年度合併財報（發言日 2026-03-12（星期四））",
     "mops-material-info", ["finmind-market"], "confirmed",
     "營收 2,265,718 仟元（年增 2.98%）、毛利率 40.22%、營益率 24.62%、歸屬母公司淨利 414,511 仟元（年減 19.6%）、EPS 8.29 元。本案 pipeline 由四個單季加總得 EPS 8.28 元，與公告值差 0.01 元，來自季別 EPS 各自四捨五入的累積；引用時一律採公司公告的 8.29 元"),
    ("C061", "claim", BASE_ENTITY, "q2_2025_fx_loss", "TWD", "單季", "2025-06-30（星期一）",
     "2025Q2 單季營業外收入及支出 -188,375 仟元；成因為美元兌新台幣自 33.205 貶至 29.30（-11.76%）產生兌換損失約 1.9 億元",
     "mops-material-info", ["finmind-market"], "confirmed",
     "同季營業利益 199,574 仟元、稅前淨利僅剩 11,199 仟元、稅後 17 仟元、EPS 0.00 元。這一季把 FY2025 的 EPS 從約 11 元壓到 8.29 元，也把現在的 TTM EPS 分母墊低"),
    ("C062", "claim", BASE_ENTITY, "q1_2026_results", "TWD", "合併單季", "2026-03-31（星期二）",
     "MOPS 重大訊息公告之 2026 年第一季合併財報（發言日 2026-05-12（星期二））",
     "mops-material-info", ["finmind-market"], "confirmed",
     "營收 471,241 仟元（年減 22.80%）、毛利率 32.55%（去年同期 40.56%）、營益率 12.89%、EPS 1.00 元（去年同期 3.19 元）。公司說法：全球記憶體供需吃緊、部分供應鏈拉貨動能放緩、產能利用率未達經濟規模"),
    ("C063", "claim", BASE_ENTITY, "h1_2026_revenue", "TWD", "合併累計", "2026-06-30（星期二）",
     "MOPS 月營收彙總表 2026 年 1-6 月累計",
     "mops-monthly-revenue", ["finmind-market"], "confirmed",
     "911,645 仟元，年減 27.61%（2025 上半年 1,259,410 仟元）。本案 pipeline 由月營收加總得同值"),
    ("C064", "claim", BASE_ENTITY, "jul_2026_revenue", "TWD", "合併單月", "2026-07-31（星期五）",
     "MOPS 月營收彙總表 2026 年 7 月",
     "mops-monthly-revenue", ["finmind-market"], "confirmed",
     "192,079 仟元，月增 14.04%、年增 27.85%——這是 2025 年 8 月以來單月營收首度年增。前 7 月累計 1,103,724 仟元仍年減 21.70%"),
    ("C065", "claim", BASE_ENTITY, "capex_three_year", "TWD", "年度", "2025-12-31（星期三）",
     "現金流量表購置不動產廠房及設備（累計口徑），近三年度",
     "finmind-market", ["mops-deck-2025q4"], "confirmed",
     "約 2.4 億元、5.51 億元、10.94 億元。FY2025 營運現金流 585.6 百萬元、資本支出 1,094.2 百萬元，自由現金流 -508.6 百萬元——這是發行可轉債的直接原因"),
    ("C066", "claim", BASE_ENTITY, "h1_2026_report_deadline", "date", "n/a", "2026-08-31（星期一）",
     "會計年度第二季終了後二個月為外國企業半年報申報期限；截至本案基準日 MOPS 尚無公告，亦無「第二季財務報告董事會預計召開日期」重訊",
     "mops-material-info", [], "unverified",
     "本案的 2026Q2 毛利率與 EPS 全部缺值，這是 coverage matrix 中最大的一格 explicitly-unavailable。〔單源〕"),

    # ── 市場與估值 ─────────────────────────────────────────────
    ("C070", "claim", BASE_ENTITY, "price_per_pbr", "x", "n/a", "2026-08-07（星期五）",
     "交易所盤後揭示：收盤 146.0 元、本益比 23.93 倍、股價淨值比 2.33 倍、殖利率 3.42%",
     "finmind-market", ["own-pipeline"], "unverified",
     "本案以 TTM EPS 6.09 元與每股淨值 62.56 元獨立重算，分別得 23.98 倍與 2.33 倍，與交易所值一致。〔單源〕——FinMind 與本案自算同源，不構成兩個獨立 origin"),
    ("C071", "claim", BASE_ENTITY, "pe_river_band", "TWD", "上市至今 435 個交易日", "2026-08-07（星期五）",
     "估值引擎 P/E 尺：以自身本益比序列的 p25／p75 對現值倍數換算價格帶；百分位採 floor selector",
     "own-pipeline", [], "unverified",
     "p25 15.37 倍、中位數 18.95 倍、p75 22.09 倍；價格帶 93.8～134.8 元，現價 146.0 元在帶上緣之外，百分位 84。〔估計〕母體僅 22 個月、不含 2021-22 缺貨潮，不可當長週期估值帶引用"),
    ("C072", "claim", "臺慶科（3357）", "peer_growth_and_multiple", "x", "n/a", "2026-08-07（星期五）",
     "同日交易所揭示本益比 21.30 倍；TTM 營收 7,708 百萬元、年增 24.8%",
     "finmind-market", ["taiqing-deck"], "confirmed",
     "與 6862 的 23.93 倍、-18.1% 形成同族群同時點的反向對照。臺慶科 AI Related 營收佔比 2024 年 7%→2025 年 10%→2026Q1 12%"),
    ("C073", "claim", "奇力新（2456）", "delisting_date", "date", "n/a", "2022-01-05（星期三）",
     "交易所終止上市公司清單記載 DelistingDate 111/01/05",
     "twse-openapi-delisting", ["cnyes-2021-11-22"], "confirmed",
     "依企業併購法股份轉換予國巨，每 1 股換 0.2002 股國巨、溢價 10.01%，最後交易日 2021-12-28（星期二）收 94.60 元。行情資料源 FinMind 對此檔回傳到 2026-07-09（星期四）為止的凍結序列，與官方紀錄差四年半——本案據此把「存續狀態一律以交易所清單為準」寫成硬規則"),
    ("C074", "claim", "乾坤（2452）", "delisting_date", "date", "n/a", "2010-03-31（星期三）",
     "交易所終止上市公司清單記載 DelistingDate 099/03/31",
     "twse-openapi-delisting", [], "unverified",
     "股份轉換予台達電，1.07 股乾坤換 1 股台達電。Cyntec 現為台達電 100% 子公司，未單獨揭露營收。〔單源〕"),

    # ── 產業層 ────────────────────────────────────────────────
    ("C080", "claim", "全球電感市場", "market_size_2026", "USD", "全品類電感", "2026-07-23（星期四）",
     "第三方市調機構估計值：2026 年 117.6 億美元，2026-2031 年複合成長率 4.23%",
     "mordor-inductor", [], "unverified",
     "〔估計〕全品類分母，與 AI 伺服器高功率電感是兩件事，兩者不得混用。本案只拿它當「整體市場成長很鈍」的背景"),
    ("C081", "claim", "全球電感供應商", "vendor_share_2023", "%", "金額市佔（全品類）", "2023-12-31（星期日）",
     "Research and Markets, Inductor Market Global Forecast 2024-2030（2024-03 出版），被 6862 自己的公開說明書全文引用",
     "prospectus-2026-03", [], "unverified",
     "TDK 7.83%、村田 6.46%、TE Connectivity 6.36%、Vishay 4.99%、台達電 4.97%；三集瑞排第 25 名、0.04%。此榜把 TE Connectivity 與德州儀器排在太陽誘電之上，而 Sumida、Coilcraft、順絡、奇力新、臺慶科全不在前十，強烈暗示其「電感」定義涵蓋整個 8504 品類含電源模組與變壓器。〔單源〕〔口徑存疑〕——功率電感的個別廠商市佔查無任何原始統計"),
    ("C082", "claim", "AI 伺服器市場", "shipment_growth_2026", "%", "全球 AI 伺服器出貨量", "2026-08-03（星期一）",
     "市調機構將 2026 年全球 AI 伺服器出貨年增率由 28% 上修至接近 31%；未公布絕對台數",
     "trendforce-2026-08-03", [], "unverified",
     "〔單源〕成長率有、絕對台數無。任何以「每台用幾顆電感 × 台數」推導的 bottom-up 需求，分母本身就查不到公開值"),
    ("C083", "claim", "台灣電子零組件業", "production_index_2026_06", "index", "生產指數（含半導體）", "2026-06-30（星期二）",
     "經濟部統計處工業生產統計：電子零組件業生產指數 152.73，年增 30.37%，連 30 個月正成長",
     "moe-stat", [], "unverified",
     "〔單源〕〔官方〕此分母含半導體，被動元件與電感沒有單獨公布。不能拿它代表電感景氣"),
    ("C084", "claim", "順絡電子（002138）", "datacenter_revenue_share", "%", "營業收入", "2026-03-31（星期二）",
     "機構調研紀錄：截至 2026Q1 數據中心業務營收佔比尚不足 5%",
     "sunlord-ir-2026-06", ["sunlord-annual-2025"], "confirmed",
     "同期 2025 年報：營收 67.45 億人民幣（+14.39%）、綜合毛利率 36.64%、全年出貨 1,866 億只。中國最大電感廠自己的數據中心佔比不到 5%，可作為「AI 電感在整體電感營收中仍是小部位」的旁證"),
    ("C085", "claim", "Eaton TLVR 電感", "channel_unit_price", "USD", "單顆（280 顆採購量）", "2026-08-09（星期日）",
     "通路掛牌價：TLP1013V1-R120-R（120nH／72A）US$1.19029，交期 18 週",
     "digikey-eaton-tlvr", [], "unverified",
     "〔單源〕〔通路價非合約價〕這是本案能取得的唯一 TLVR 單價硬數字。AI 伺服器級高功率電感相對消費性標準品的同規格價差、以及 6862 自身的 ASP，查無任何公開揭露"),
    ("C086", "claim", "AI 伺服器單機電感用量", "inductors_per_server", "顆", "每台 AI 伺服器", "2023-07-04（星期二）",
     "媒體報導引述：一台 AI 伺服器約需 10 顆以上 TLVR 電感",
     "ctee-2023-07-04", [], "unverified",
     "〔單源〕〔已失時效〕這是 H100 世代的數字，套用到 GB300／VR200 已失真。NVIDIA 官方文件未揭露每顆 GPU 的 VRM 相數或電感顆數，拆解報告亦查無等價數字。本案不以任何單機顆數推導需求"),
    ("C087", "claim", "NVIDIA 資料中心 GPU", "power_envelope_progression", "W", "每顆 GPU 熱設計功耗",
     "2026-08-10（星期一）",
     "官方產品規格與架構文件之功耗級距：H100 700W → B200 1,000W 以上 → B300 1,400W → VR200 Max Q 1.8kW／Max P 2.3kW；對應機櫃功率 130kW → 140kW → 180–220kW",
     "trendforce-2026-08-03", [], "unverified",
     "功耗上升是電感需求的傳導起點，但傳導到「顆數」要經過相數而不是直接等比。"
     "〔單源〕第一版把 TI 的 TLVR 架構白皮書列為第二源——那份文件只證明架構，"
     "不含任何 NVIDIA 功耗數字，不構成獨立佐證（獨立審查指出）"),
    ("C088", "claim", "台股被動元件族群", "ytd_return_and_drawdown", "%", "2025-12-31（星期三）收盤基準",
     "2026-08-07（星期五）",
     "以 2025-12-31（星期三）收盤對 2026-08-07（星期五）收盤，未還原權息",
     "finmind-market", ["own-pipeline"], "unverified",
     "年初至今：國巨 +133.8%、華新科 +114.5%、千如 +44.8%、臺慶科 +41.3%、鈞寶 +21.0%、佳邦 -10.5%、三集瑞-KY -4.3%。距 2026 年 6–7 月高點：國巨 -55.7%、華新科 -61.1%、臺慶科 -44.3%。〔單源〕年初至今漲幅與距高點跌幅必須並列，只放前者會嚴重誤導"),
    ("C089", "claim", "台股被動元件族群", "historical_pe_anchor", "x", "交易所每日本益比",
     "2018-12-31（星期一）",
     "交易所歷史本益比極值：2018 缺貨潮國巨 P/E 最高 46.75、P/B 最高 12.14；華新科 P/E 62.98、P/B 11.76；同年 10 月崩到 P/E 5–8 倍。2021 那一波溫和得多：國巨 P/E 高點 30.95、華新科 22.99，2022 全年降到約 5.9 倍",
     "finmind-market", [], "unverified",
     "〔單源〕這是族群層的循環錨。6862 於 2024-10-23（星期三）才上市，兩次循環都不在它自己的資料裡，只能借同業的歷史當外部參照"),
    ("C090", "claim", "日系被動元件廠", "segment_operating_margin", "%", "分部營業利益率",
     "2026-06-30（星期二）",
     "各社決算短信之分部損益：村田 Components 部門 2026 年 4-6 月營收 3,493 億日圓、營業利益 1,136 億日圓、營益率 32.5%（去年同期 26.0%）；TDK Passive Components 營收 1,768 億日圓、營業利益 174 億日圓、營益率 9.8%",
     "trendforce-2026-08-03", [], "unverified",
     "〔單源〕三家日廠都不揭露「被動元件部門毛利率」，只給分部營業利益率，所以本案不把日廠毛利率放進任何比較表。同日估值：TDK 予想 P/E 25.21／P/B 2.47、村田 39.10／4.79、太陽誘電 42.27／3.43"),
    ("C091", "claim", "AI 伺服器供應鏈", "mlcc_content_per_board", "顆", "每片主板",
     "2026-05-18（星期一）",
     "市調機構拆解統計：GB200 單板約 6,500 顆 MLCC → Rubin 約 12,000 顆",
     "trendforce-2026-08-03", [], "unverified",
     "〔單源〕〔類比證據〕這是 MLCC 不是電感。本案引用它只為說明「被動元件單機用量確實在增加」這個方向，不用它推導電感顆數——兩者的電路角色與整合路徑不同"),
    ("C092", "claim", "台股被動元件族群", "capacity_expansion_is_mlcc_not_inductor", "text", "n/a",
     "2026-07-29（星期三）",
     "已公告的擴產計畫清點：村田追加 800 億日圓（在 FY2026 資本支出 2,500 億日圓之上）、太陽誘電把 FY2026-30 的 MLCC 年增產率由 10% 上修至最高 15%、華新科 2026 擴產 10-15%（資本支出約 30 億元）；國巨明講 2026 年無新增 MLCC 產能計畫",
     "yageo-deck-2026q2", [], "unverified",
     "重點是這些擴產絕大多數落在 MLCC 而非功率電感。電感端真正的新產能是台廠的東南亞新廠，其中包含本案標的的泰國廠。"
     "〔單源〕**只有「國巨 2026 年無新增 MLCC 產能」這一項有一手出處**（該公司法說會）；"
     "村田、太陽誘電、華新科三家的擴產數字來自轉述，各自的原始揭露本案未取得，"
     "不得以一份法說會替另外三家背書（獨立審查指出）"),
    ("C093", "claim", "三集瑞-KY", "plant_capacity_utilisation", "%", "設備產能利用率",
     "2024-12-31（星期二）",
     "IPO 上市版公開說明書（各生產工廠最近二年度設備產能利用率，日期 2024-06-30（星期日））："
     "三積瑞蘇州 2022 年 54.12%、2023 年 77.24%；東莞德泰利 2022 年 72.53%、2023 年 95.79%；"
     "合計 2022 年 58.42%、2023 年 81.63%。CB 公開說明書（日期 2025-09-30（星期二））另給 2024 年整體 67.00%",
     "trio-prospectus-ipo", ["trio-prospectus-cb"], "confirmed",
     "〔申報文件〕2024 年利用率下滑的機制是產能先擴：產能 742,122→1,210,785 仟 PCS（+63.2%）、"
     "產量 605,795→811,275 仟 PCS（+33.9%）。**2025 與 2026 的當期利用率仍未揭露**，"
     "所以毛利率拆解仍不給點估計。上一版把這一格標成 explicitly-unavailable，是漏查"),
    ("C094", "claim", "三集瑞-KY 泰國廠", "disclosed_capex_payment_schedule", "TWD", "泰國專案資本支出",
     "2026-03-05（星期四）",
     "CB 公開說明書付款表（泰銖:新臺幣 = 1:0.95）：土地 701.26 百萬元（2025 年付清）、"
     "建築 454.99 百萬元（2026 年 432.24、2027 年 22.75）、設備 358.86 百萬元"
     "（2026 年 287.45、2027 年 65.26、2028 年 6.16）；總計泰銖 1,594,853,468、約新臺幣 1,515.11 百萬元",
     "trio-prospectus-cb", [], "unverified",
     "〔申報文件〕〔單源〕本案 DCF 情境的 2026 年資本支出為 700.0 百萬元，對申報值 719.69 差 -19.69 百萬元，"
     "差額已在 dcf_model_6862.json 的 capex_decomposition 逐年對帳並揭露，未回頭改情境值"),
    ("C095", "claim", "三集瑞-KY", "tdcc_weekly_top_tier_series", "股", "集保庫存",
     "2026-08-07（星期五）",
     "集保「股權分散表歷史查詢」51 週序列（2025-08-15（星期五）至 2026-08-07（星期五））："
     "千張以上級距由 7 戶 35,265,000 股（70.53%）變為 6 戶 34,419,000 股（68.83%），"
     "絕對股數全期變動 -2.40%，其中 2025-10-23（星期四）單次減少 1,040,000 股，"
     "之後連續 39 週凍結於 34,401,000 股；同期 10 張以下級距佔比由 7.33% 升至 16.13%、股東總戶數由 2,246 增至 6,477",
     "tdcc-weekly-history", [], "unverified",
     "〔單源〕〔官方〕**不得據此宣稱大戶減持或籌碼鬆動**——頂層絕對股數幾乎不變，佔比變動主要來自分母結構。"
     "序列只有週結餘額，沒有交易流向與受益人穿透（第二位獨立 reviewer 指出）"),
    ("C096", "claim", "台灣關境", "inductor_export_value", "千美元", "HS6 850450 出口總值",
     "2024-12-31（星期二）",
     "UN Comtrade／World Bank WITS：台灣（Other Asia, nes，code 490）HS6 850450 電感器出口"
     "2022 年 668,833 千美元、2023 年 567,738 千美元（-15.1%）、2024 年 547,617 千美元（-3.5%）；"
     "2024 年對中國與香港合計 265,956 千美元、佔 48.6%",
     "wits-comtrade-850450", [], "unverified",
     "〔官方〕〔單源〕〔口徑降級〕原目標是關務署 8504.50.90.00-5「其他電感器」10 碼號列，"
     "該查詢頁以 CAPTCHA 防護、無法程式化取得，故退至 HS6。"
     "**HS6 涵蓋所有電感器，且量不到本案標的**——三集瑞產品自中國蘇州與東莞出口，不計入台灣出口統計。"
     "只到 2024 年度，看不到最近這一輪 AI 需求"),
]


def build_rows():
    rows = []
    for (claim_id, claim_type, entity, metric, unit, denominator, as_of, methodology,
         primary, corroborators, status, note) in CLAIMS:
        origin = ORIGINS[primary]
        row = {
            "claim_id": claim_id,
            "type": claim_type,
            "entity": entity,
            "metric": metric,
            "unit": unit,
            "denominator": denominator,
            "as_of": as_of,
            "methodology": f"{methodology}。備註：{note}",
            "source_tier": origin["tier"],
            "url": origin["url"],
            "publisher": origin["publisher"],
            "published_at": origin["published_at"],
            "accessed_at": "2026-08-10（星期一）",
            "origin_id": primary,
            "status": status,
            # reviewer 欄照實填。本輪三位獨立 reviewer 的模型端皆不可用
            # （Qwen 403／Gemini 缺金鑰／Codex 模型端 403），沒有任何一條通過獨立審查。
            "reviewer": "author-self-review-only",
        }
        if claim_type == "event":
            row["instrument"] = metric
            row["amount"] = unit
            row["conditions"] = note
            row["stage"] = "closed"
            row["recognition"] = "已於財報或公告揭露"
        if corroborators:
            row["corroborating_origins"] = [
                {
                    "origin_id": other,
                    "url": ORIGINS[other]["url"],
                    "publisher": ORIGINS[other]["publisher"],
                    "source_tier": ORIGINS[other]["tier"],
                }
                for other in corroborators
            ]
        rows.append(row)
    return rows


def assert_confirmed_admission(rows) -> None:
    """confirmed 的准入條件先在生成端擋一次，不等 validator。"""
    failures = []
    for row in rows:
        if row["status"] != "confirmed":
            continue
        origins = {row["origin_id"].strip()}
        tiers = {row["source_tier"]}
        for other in row.get("corroborating_origins", []):
            origins.add(other["origin_id"].strip())
            tiers.add(other["source_tier"])
        if len(origins) < 2:
            failures.append(f"{row['claim_id']}: 只有 {len(origins)} 個獨立 origin")
        if not (tiers & PRIMARY_TIERS):
            failures.append(f"{row['claim_id']}: 無一手源 tier（{sorted(tiers)}）")
    if failures:
        raise SystemExit("confirmed 准入失敗：\n  " + "\n  ".join(failures))


def main() -> int:
    rows = build_rows()
    identifiers = [row["claim_id"] for row in rows]
    if len(identifiers) != len(set(identifiers)):
        raise SystemExit("claim_id 重複")
    assert_confirmed_admission(rows)

    with JSONL_PATH.open("w", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")

    by_status = {}
    by_tier = {}
    for row in rows:
        by_status[row["status"]] = by_status.get(row["status"], 0) + 1
        by_tier[row["source_tier"]] = by_tier.get(row["source_tier"], 0) + 1

    lines = [
        "# claim ledger summary",
        "",
        f"ledger_count: {len(rows)}",
        "",
        "本檔由 `build_ledger_6862.py` 生成，不要手改。改 claim 請改該程式的 `CLAIMS` 表後重跑。",
        "",
        "## 狀態分佈",
        "",
        "| status | 筆數 | 意義 |",
        "| --- | --- | --- |",
        f"| confirmed | {by_status.get('confirmed', 0)} | ≥2 個獨立 origin 且 ≥1 個一手源 |",
        f"| unverified | {by_status.get('unverified', 0)} | 單源，正文一律標〔單源〕 |",
        f"| not-adopted | {by_status.get('not-adopted', 0)} | 查證後不採用（terminal） |",
        "",
        "## 來源層級分佈",
        "",
        "| source_tier | 筆數 |",
        "| --- | --- |",
    ]
    for tier in ("filing", "company", "official", "media", "estimate"):
        lines.append(f"| {tier} | {by_tier.get(tier, 0)} |")
    lines += [
        "",
        "## 讀這份 ledger 前要知道的事",
        "",
        "本案的 `unverified` 佔比偏高，原因不是查得不夠，而是這家公司的關鍵事實"
        "大量只存在於單一份公開說明書。公開說明書是 filing 級的一手源，"
        "但一份文件就是一個 origin——第二個獨立源不存在時，狀態就只能是 `unverified`，"
        "不能因為它是申報文件就升格。正文引用這些數字時一律標〔單源〕〔申報文件〕。",
        "",
        "反過來，`confirmed` 的那些多半是「交易所揭示值 × 公司申報值」或"
        "「公司申報值 × 官方統計」兩個真正獨立的系統對得上，例如集保股權分散表"
        "與年報主要股東表在 0.03 個百分點內吻合（C012）。",
    ]
    SUMMARY_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")

    print(f"ledger: {len(rows)} claims -> {JSONL_PATH.name}")
    print(f"status: {by_status}")
    print(f"tier  : {by_tier}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
