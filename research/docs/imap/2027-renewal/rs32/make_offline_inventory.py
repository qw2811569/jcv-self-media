#!/usr/bin/env python3
"""RS-33 12/09 離線盤點：20 方向逐格（轉、缺、漲、估值、催化、標題）列本機已存的候選原件。

只讀 repo 與本機 SSD 既存原件，不連網；每份原件重算 SHA-256。輸出 evidence/2026-12-09-rs33-offline-inventory.json，
重跑逐 byte 相同（repo 外原件不在本機時，那幾筆標 localPresent=false，測試只在本機有原件時才核重算）。

結論只有三類：
- HAS_VALUE：候選已有值（RS-52／RS-54／本人裁示），本輪不動，只記效期現況。
- LOCAL_CANDIDATE_BLOCKED：本機有相關原件與頁碼，但不能補：原件沒寫本件期限且非財因子沒有本人裁示的重驗點，
  或內容不足以判級（依 RS-54／RS-52 已記的研究判讀）。
- NO_LOCAL_ORIGINAL：查過的本機原件都沒有可判本欄的內容。
頁碼定位是 PyMuPDF 抽出的 PDF 實際頁序（從 1 起算），不是簡報印的頁碼。
"""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
OUT = HERE / 'evidence/2026-12-09-rs33-offline-inventory.json'
MD = HERE / 'RS-33-OFFLINE-INVENTORY-20261209.md'
BASE_COMMIT = 'ba2f4e6e69c4a8e5ccfe5ecb449033adaf69dee6'
REL = 'research/docs/imap/2027-renewal/rs32/bytes/2026-12-01-rs33-candidate/'
AS_OF = '2026-12-09'
RS54 = 'research/docs/imap/rotation/rs54'
RUBRIC_FROM = '2027-01-04'

# repo 外、本機 SSD 已存原件（不提交全文，只提交路徑與 SHA）
SSD = {
    'rs32-archive': '/Volumes/JCV-Projects/jcv-code-dev/mnt_data/jcv-archive/rs32-20261116/',
    'rs32-worktree': '.tmp/rs32/',
    'r2': '.tmp/rs33/r2-public-evidence/',
    'r3': '.tmp/rs33/r3-public-evidence/',
    'g-2882-2883': '.tmp/rs33/g-nov-2882-2883-20261204/',
    'g-receipt': '/Volumes/JCV-Projects/tools/briefs/receipts/jcv-self-media-RS33-G-20261204/',
    '3231-approved': '/Volumes/JCV-Projects/tools/briefs/receipts/jcv-self-media-RS33-3231-approved-20261206/',
}
SEARCHED = [
    f'{RS54}/originals/（v1 74 份：MOPS 11 月重大訊息列表、逐件公告、公司頁、部分簡報）',
    f'{RS54}/v2/originals/（v2 60 份：MOPS 法說簡報、115/11 與 116/01–03 法說日曆、上市櫃本益比表）',
    f'{RS54}/v2/decisions.json、coverage.md、missing-evidence.json（RS-54 已記的研究判讀與缺口）',
    'research/docs/imap/rotation/rs55/field-review.json（RS-55 覆核）',
    'research/docs/imap/expired-evidence/rs52/disposition.json（RS-52 逐欄要的原件）',
    'research/docs/imap/rotation/rs53/originals/（Q2／Q3 合併財報 iXBRL）',
    'research/docs/imap/2027-renewal/rs32/bytes、evidence（RS-32／RS-33 既有讀回）',
    'stock-reports/2026-09-15-wave-candidates/corpus（2026-09 研究語料，原 2026-10-09-c 的來源；效期最晚到 2026-12-31，早於 2027-01-04）',
    SSD['rs32-archive'] + '（RS-32 封存，與 .tmp/rs32 逐檔相同）',
    '.tmp/rs32/company-first、ir-first、financial-first（TWSE 公司揭露頁、少數 IR 頁、Q2／Q3 財報）',
    '.tmp/rs33/r2-public-evidence、r3-public-evidence（12/01 MOPS Q3 財報、南亞 10/27 簡報）',
    '.tmp/rs33/g-nov-2882-2883-20261204、' + SSD['g-receipt'] + '（2882／2883 11 月重大訊息列表）',
    SSD['3231-approved'] + '（3231 IR 403、MOPS 目錄、12 月列表）',
]
NOT_SEARCHED = ['/Volumes/JCV-Projects/jcv-imap-recovery-20261130.sparsebundle（未掛載；是 P4 IMAP 復原映像，不是 P5 原件存量）']

DECK_TERM = '未載：免責聲明只說內容反映簡報當時看法、公司不負更新義務，沒有本件到期日'
LIST_TERM = '未載：MOPS 列表與公告沒有本件到期日'
NO_R = '原件沒寫本件期限；非財因子沒有本人裁示的最早重驗點，12/06 無期限例外只限原 20 方向「財」，不外推'

# 公司簡報：id → 免責聲明頁（期限掃描定位）
DECKS = {
    '3231': ['3231-deck-20261111m003'], '3017': ['3017-deck-20261110m001'], '2344': ['2344-winbond-q3'],
    '6213': ['6213-deck-20261117m001'], '3661': ['3661-deck-20261106m001'], '6781': ['6781-deck-20261105m001'],
    '1560': ['1560-kinik-q3'], '2330': ['2330-tsmc-q3', '2330-deck-20261015m001'], '3037': ['3037-deck-20261111m001'],
    '2327': ['2327-deck-20261102m001'], '6446': ['6446-deck-20261111m001', '6446-deck-20261113m001', '6446-deck-20261116m001'],
    '6782': ['6782-deck-20261118m001'], '1303': ['1303-nanya-expansion', '1303-deck-20261106m001'],
}
DISCLAIMER_PAGE = {'3231-deck-20261111m003': None, '3017-deck-20261110m001': 2, '2344-winbond-q3': 2, '6213-deck-20261117m001': 2,
                   '3661-deck-20261106m001': 2, '6781-deck-20261105m001': 2, '1560-kinik-q3': 2, '2330-tsmc-q3': 19,
                   '2330-deck-20261015m001': 3, '3037-deck-20261111m001': 2, '2327-deck-20261102m001': None,
                   '6446-deck-20261111m001': 2, '6446-deck-20261113m001': 2, '6446-deck-20261116m001': 2,
                   '6782-deck-20261118m001': 2, '1303-nanya-expansion': None, '1303-deck-20261106m001': None}


def C(orig, locator, note, relevant=True):
    """relevant=True：原件有與本欄直接相關的內容（只是不足或沒有期限）；False：只是查過、沒有相關內容。"""
    return dict(original=orig, locator=locator, note=note, relevant=relevant)


# 逐格研究判讀（離線讀過的頁）。key=(code, field)。沒列的格＝查過本機原件沒有相關內容。
NOTES = {
    ('3231', '缺'): dict(cands=[], why='簡報 p.4–8 只有轉型與產品布局，沒有整櫃伺服器未交訂單、供貨缺口或交期'),
    ('3231', '漲'): dict(cands=[], why='簡報與 11 月公告沒有同規格整櫃伺服器成交價或調價'),
    ('2345', '轉'): dict(cands=[C('2345-mops-nov', '115/11/01–11/21 列表', '只有例行公告', False)], why='本機沒有智邦 2026Q3 簡報；IR／產品頁 RS-54 回 403'),
    ('3017', '轉'): dict(cands=[C('3017-deck-20261110m001', 'PDF p.13 應用別營收（Server 2026Q3 388 億元、占 65%，2025Q3 54%）',
                               '只有應用別營收占比，沒有液冷產品量產出貨或液冷營益；p.10–12、14 為圖像頁，文字層無內容')],
                         why='RS-54 coverage：追 ASIC 水冷平台與客戶交付，待法說原話；營益未拆'),
    ('3017', '缺'): dict(cands=[], why='簡報為財報與營收組合，沒有散熱件或液冷件的未交訂單、交期'),
    ('3017', '漲'): dict(cands=[], why='簡報沒有同規格散熱件售價或議價資料'),
    ('6213', '轉'): dict(cands=[C('6213-deck-20261117m001', 'PDF p.10（高頻高速材料需求、M6–M8 產品線）、p.20（基礎建設占 3Q26 74%、季增 37.3%）、p.26（AI 伺服器用 CCL 規格）',
                               '有產品與應用組合，沒有低損耗材料營收占比或獲利拆分')],
                         why='RS-52 要低損耗材料量產、產品別營收占比與獲利；簡報只到應用別'),
    ('6213', '缺'): dict(cands=[C('6213-deck-20261117m001', 'PDF p.11–12（各廠產能與 2026–2030 擴產規劃）', '是產能規劃，不是成品 CCL 供需、未交訂單或交期')],
                         why='沒有成品供需或交期'),
    ('6213', '漲'): dict(cands=[], why='簡報 p.2 的「價格波動」只在免責聲明；沒有同等級 CCL 成交價或調價'),
    ('6442', '轉'): dict(cands=[C('6442-mops-nov', '115/11/01–11/21 列表', '沒有新光通訊業務量產或營收公告', False)], why='本機沒有光聖簡報'),
    ('3661', '缺'): dict(cands=[], why='簡報 p.9 只講 N3 量產與 N2 即將 tape-out，沒有服務供給、未滿足訂單或交期'),
    ('3661', '漲'): dict(cands=[], why='簡報沒有同製程 ASIC 服務單價'),
    ('6781', '轉'): dict(cands=[C('6781-deck-20261105m001', 'PDF p.4–9 單季營收、毛利、營益、EPS', '只有公司合計財務，沒有 BBU 新業務營收占比或單組獲利')], why='簡報無產品別拆分'),
    ('6781', '缺'): dict(cands=[], why='簡報只有財務數字，沒有 BBU 出貨缺口或交期'),
    ('6781', '漲'): dict(cands=[], why='簡報沒有同容量 BBU 售價'),
    ('1560', '缺'): dict(cands=[C('1560-kinik-q3', 'PDF p.6、p.10、p.13（12 吋再生晶圓月產能 40 萬片滿載）', '滿載是供給狀態，沒有對上同期未交量或訂單交期')],
                         why='RS-54 retainedGaps 已判：供給數字未對上同期未交量；要 11/25 法說後的同規格訂單與交期'),
    ('1560', '漲'): dict(cands=[C('1560-kinik-q3', 'PDF p.10（部分產品 ASP 第三季開始調漲約 10%）、p.13（2026Q4 起部分產品價格調漲約 10%）', '沒有具名同規格品項與生效日')],
                         why='RS-54 retainedGaps 已判：未明列同規格品項與生效期，兩期觀測不能接成同一筆漲價'),
    ('2330', '轉'): dict(cands=[C('2330-tsmc-q3', '法說逐字稿 PDF p.12–13（先進封裝問答）', '有 CoWoS／先進封裝討論，沒有先進封裝營收、營益或占比'),
                               C('2330-deck-20261015m001', 'PDF p.11（近期重要事件摘要）', '沒有先進封裝營收拆分')],
                         why='RS-52 要先進封裝與既有業務各自的營收、營益及占比'),
    ('2330', '缺'): dict(cands=[C('2330-tsmc-q3', '法說逐字稿 PDF p.15（需求仍遠高於公司目前供給能力）、p.4（設備供給吃緊）', '是公司整體產能說法，沒有拆到先進封裝的可分配產能或交期')],
                         why='方向是先進封裝；RS-52 要先進封裝的未滿足需求、可分配產能或交期'),
    ('2330', '漲'): dict(cands=[C('2330-tsmc-q3', '法說逐字稿 PDF p.17–18（分析師問漲價報導、公司回應定價）', '沒有同製程、同封裝內容的實際售價')],
                         why='RS-52 要同條件實際售價與毛利變動'),
    ('3037', '轉'): dict(cands=[C('3037-deck-20261111m001', 'PDF p.8 依產品應用營收（AI Data Center 3Q25 49%→2Q26 61%→3Q26 68%）', '有應用別占比，沒有高階 AI 載板的營益或獲利橋')],
                         why='RS-54 coverage：已見 ABF 產品平台及應用組合，要具名產線投產與供貨公告'),
    ('3037', '缺'): dict(cands=[], why='簡報 9 頁沒有 ABF 供貨、交期或未交訂單'),
    ('3037', '漲'): dict(cands=[], why='簡報沒有 ABF 載板成交價或調價'),
    ('1519', '轉'): dict(cands=[C('1519-mops-20261103-1', '主旨：澄清 11/03 工商時報（子公司投資 35 億元台中港智慧工廠）', '是澄清公告，不是新電網業務營收或營益'),
                               C('1519-mops-20261103-2', '同上補充說明：以 MOPS 公告為準', '同上')],
                         why='本機沒有華城簡報；投資澄清只有公告定位'),
    ('2404', '轉'): dict(cands=[C('2404-mops-nov', '115/11/01–11/21 列表', '沒有新業務收入公告', False)], why='本機沒有漢唐簡報；.tmp/rs32/ir-first/2404-ir-1 為 IR 首頁'),
    ('2327', '轉'): dict(cands=[C('2327-deck-20261102m001', 'PDF p.13（產品別占比：MLCC、鉭電容等）、p.15（營收季增 11.4%，AI 為關鍵成長動能）', '沒有升級品項收入占比或本業獲利拆分')],
                         why='RS-52 要升級品項或新業務的收入占比、量產與本業獲利拆分'),
    ('2327', '缺'): dict(cands=[], why='簡報沒有同規格被動元件未交訂單或交期'),
    ('2327', '漲'): dict(cands=[C('2327-deck-20261102m001', 'PDF p.15（毛利率季增 2.5 個百分點，主要受惠價格調整及 A.I. 產品組合優化）', '「價格調整」沒有具名品項、幅度與生效日')],
                         why='RS-52 要同規格被動元件調價與實際成交價'),
    ('6446', '缺'): dict(cands=[], why='三份簡報是藥證與臨床資料，沒有供給短缺或未交訂單'),
    ('6446', '漲'): dict(cands=[], why='簡報沒有同國家、同劑型的淨售價或支付價'),
    ('2883', '轉'): dict(cands=[C('g-2883-nov', '115/11 全月 13 列', 'RS-33 12/04 已核：沒有任何一列單憑標題足以補欄', False)],
                         why='本機沒有凱基金法說；RS-52 要具名新業務的分部淨收益與獲利占比'),
    ('2883', '缺'): dict(cands=[], why='RS-52 原註：要先有 P4 該版金融業缺因子適用規則；本機沒有原件'),
    ('2883', '漲'): dict(cands=[], why='本機沒有同類金融服務費率或淨利差原件'),
    ('3029', '轉'): dict(cands=[C('3029-mops-nov', '115/11/01–11/21 列表', '沒有相關公告', False)], why='本機沒有零壹簡報'),
    ('6782', '轉'): dict(cands=[C('6782-deck-20261118m001', 'PDF p.4–6（綜合損益、地區別營收）', '沒有新產品或新客戶收入拆分；p.7 為圖像頁')], why='簡報無產品別資料'),
    ('6782', '缺'): dict(cands=[], why='簡報沒有隱形眼鏡未交量或交期'),
    ('6782', '漲'): dict(cands=[], why='簡報沒有同材質、同通路成交價'),
    ('1303', '缺'): dict(cands=[C('1303-nanya-expansion', 'PDF p.7–9、p.11（電子材料供給極度吃緊、供需缺口擴大、產能利用率趨近滿載）', '講的是電子材料，不是塑化方向的軟質膠布或同規格塑膠加工')],
                         why='RS-54 retainedGaps 已判：塑化方向不能直接套電子材料的供需缺口'),
    ('1303', '漲'): dict(cands=[C('1303-nanya-expansion', 'PDF p.7–9（電子材料適時調漲售價、化工乙二醇市價走高）', '沒有美國軟質膠布或同規格化工品的公司成交價與生效日')],
                         why='RS-54 retainedGaps 已判：缺塑化方向同品項成交價、生效日'),
    ('3491', '轉'): dict(cands=[C('3491-mops-20261111-1', '主旨：董事會決議美國子公司取得不動產（Ontario, CA，不高於 900 萬美元）', '是購置廠房，不是 AI RF 事業分部收入或營益')],
                         why='本機沒有昇達科簡報；RS-54 coverage：美國購置廠房與具名衛星微波元件出貨分開'),
}
for _code in ('2345', '6442', '1519', '2404', '3029', '3491'):
    for _f in ('缺', '漲'):
        NOTES.setdefault((_code, _f), dict(cands=[C(f'{_code}-mops-nov', '115/11/01–11/21 列表', '沒有供需、交期或價格公告', False)], why='本機沒有該公司簡報；11 月重大訊息列表沒有供需、交期或價格公告'))

# 已有值的格（本輪不動）：只記效期現況
VALUE_NOTE = {
    ('3231', '轉'): '本人 12/06 W-A：S1 在、S2／S3 缺，停用，validUntil null；12/06 已准的 3 個 GET 仍未補到 S2／S3',
    ('2344', '轉'): 'RS-54 0.5（CUBE 2027 量產展望），原件未給效期，validUntil null',
    ('2344', '缺'): 'RS-52 update 0.5／outlook，validUntil 2026-11-24 已過期（早於 2027-01-04）',
    ('2344', '漲'): 'RS-52 update 0.5／outlook，validUntil 2026-11-24 已過期（早於 2027-01-04）',
    ('3661', '轉'): 'RS-54 0.5（N3 量產），原件未給效期，validUntil null',
    ('1560', '轉'): 'RS-54 0.5，validUntil 2026-11-24 已過期（早於 2027-01-04）',
    ('6446', '轉'): 'RS-54 0.5（加拿大、巴西 ET 申請），原件未給效期，validUntil null',
    ('1303', '轉'): 'RS-52 update 1，validUntil 2026-11-24 已過期；84.2／84.0 億元差異成因未對帳',
}
CATALYST_RS54 = {
    '3231': 'RS-54 retainedGaps：墨西哥伺服器追加資本支出，缺 Q1 投產、具名交付與獲利連結',
    '2344': 'RS-54 retainedGaps：CUBE 量產只到年份；新 16 Gb DDR4／LPDDR4 量產排在 2027Q2',
    '2330': 'RS-54 retainedGaps：財務日曆只有例行營收發布，缺 Q1 具名出貨或新增投產',
    '6446': 'RS-54 retainedGaps：加拿大、巴西 ET 申請與墨西哥 PV 核准都在 2026-11，缺 Q1 生效或商轉',
    '6213': 'RS-54 retainedGaps：無錫擴廠追加預算，缺第一批商用交貨季度',
    '1560': 'RS-54 retainedGaps：12 吋再生擴產時點 2027Q3；鑽石碟目標在 2026 年底與 2027 年底',
    '3661': 'RS-54 retainedGaps：N2 即將 tape-out，沒有 Q1 公告日期',
    '3017': 'RS-54 retainedGaps：11 月簡報未列 2027Q1 具名液冷客戶交付',
}
# 催化：本機有相關原件的格（都不能補：沒有 2027Q1 具名日期加獲利連結，或原件沒寫期限）
CATALYST_CANDS = {
    '3231': [C('3231-mops-20261111-5', '主旨：代子公司 WIMX（墨西哥）公告擬進行建築物改良', '是資本支出公告，沒有投產日、具名交付或獲利連結'),
             C('3231-mops-20261111-1', '主旨：本公司擬進行建築物改良及取得機器設備', '同上')],
    '6213': [C('6213-mops-20261106-2', '主旨：無錫擴廠預算追加', '沒有第一批商用交貨季度'),
             C('6213-deck-20261117m001', 'PDF p.12 銅箔基板產能規劃 2026–2030（華東、泰國擴產）', '只到年度，沒有 2027Q1 具名投產')],
    '6446': [C('6446-mops-20261111-1', '主旨：子公司向加拿大衛生部申請 BESREMi 新增 ET 適應症（事實發生日 115/11/11）', '申請日在 2026-11，不是 Q1 生效'),
             C('6446-mops-20261118-1', '主旨：向巴西衛生監督局申請新增 ET 適應症（115/11/18）', '同上'),
             C('6446-mops-20261113-1', '主旨：墨西哥核准 PV（115/11/12）', '核准在 2026-11，Q1 商轉時點未載'),
             C('6446-deck-20261116m001', 'PDF p.14 ET 藥證進度（韓國預計 2027 獲證、加拿大 2026.11.11 送件）', '只到年份，沒有 Q1 日期')],
    '1560': [C('1560-kinik-q3', 'PDF p.11 產能規劃（12 吋晶圓 2027Q3 至每月 43 萬片；鑽石碟 2026 年底 8 萬、2027 年底 11 萬顆）', '時點在 2027Q3 與年底，不在 Q1')],
    '1303': [C('1303-nanya-expansion', 'PDF p.14 擴建計畫表（美國軟質膠布預計投產 2027/1；電子級液態 CO2 2027/3）',
               '有 Q1 預計投產日，但簡報範圍是「2026年第4季市場展望」（p.2 議程），RS-54 據此給 2026-12-31，早於 2027-01-04；沒有獲利連結')],
    '3491': [C('3491-mops-20261111-1', '主旨：美國子公司取得不動產（不高於 900 萬美元）', '是購置廠房，沒有投產日或獲利連結')],
}
# 「本機有原件但不能補」再拆：a＝內容已足以按 rubric 判級、只缺原件期限；b＝內容本身不足。
# 判準照既有裁示與研究前例，不另立標準：轉照本人 W-A（公司整體 AI 占比不能代替同期間出貨與營益拆分）、
# rubric turnLevels（0＝只有既有業務景氣）；缺／漲照 RS-54 retainedGaps（要同規格品項、未交量、生效日）；
# 估值要同窗 EPS 與倍數；催化要 2027Q1 具名日期與獲利連結。RS-33 初判，未經獨立研究審查。
SPLIT_RULES = {
    '轉': '本人 W-A：公司整體占比不能代替同期間該業務出貨與營益拆分；rubric turnLevels 0＝只有既有業務景氣',
    '缺': 'RS-54 retainedGaps 前例：供給或產能數字要對上同規格未交量、訂單或交期',
    '漲': 'RS-54 retainedGaps 前例：要具名同規格品項、價格基期與生效日',
    '估值': '要同窗 EPS（口徑已定）與重驗過的可比倍數；本機只有 Q2／Q3 財報與市場現值比率，沒有倍數依據',
    '催化': '要 2027Q1 具名事件、日期與獲利連結；本機原件時點都不在 Q1 或沒有獲利連結',
}
BORDERLINE = {
    ('3037', '轉'): '有具名 AI Data Center 營收占比（49%→68%），寬鬆看可算「具體新方向」0.5；但照 W-A，占比不能代替出貨與營益拆分',
    ('2330', '缺'): '公司原話「需求仍遠高於供給能力」，但回答的是整體 AI 需求，沒有拆到先進封裝產能或交期',
    ('2327', '漲'): '公司說毛利率受惠「價格調整」，但沒有品項、幅度與生效日，比 RS-54 已判不足的 1560 更模糊',
}
VALUATION_ONLINE = 'E 批 2026Q1 合併財報、F 批 2025Q4 合併財報（四季 EPS）；H 批估值日 TWSE BWIBBU_d 同日倍數'


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def load_index():
    """RS-54 v1／v2 sources.json 與 originals 目錄、RS-32 company／ir 收據。回 id → 原件紀錄。"""
    out = {}
    for sf in (f'{RS54}/sources.json', f'{RS54}/v2/sources.json'):
        data = json.loads((ROOT / sf).read_bytes())
        inh = data.get('inheritedSources')
        items = list(data.get('sources', [])) + (list(inh) if isinstance(inh, list) else [])
        for s in items:
            rp = s.get('rawRef', {}).get('path')
            if not rp or s['id'] in out:
                continue
            p = ROOT / rp
            raw = p.read_bytes()
            if sha(raw) != s['rawRef']['sha256']:
                raise SystemExit(f'原件 SHA 與登記不符：{rp}')
            rec = dict(id=s['id'], path=rp, sha256=sha(raw), bytes=len(raw), url=s.get('url'), publisher=s.get('publisher'),
                       fetchedAt=s.get('fetchedAt'), publishedAt=s.get('publishedAt'), registry=sf, inRepo=True)
            if rp.endswith('.gz'):
                rec['decompressedSha256'] = sha(gzip.decompress(raw))
            out[s['id']] = rec
    coll = json.loads((ROOT / f'{RS54}/v2/collection.json').read_bytes())
    for r in coll['calendarReadbacks'] + coll['otherReadbacks']:
        ref = r.get('captureRef', {}).get('path')
        if not ref or r['id'] in out:
            continue
        raw = (ROOT / ref).read_bytes()
        if sha(raw) != r['captureRef']['sha256']:
            raise SystemExit(f'原件 SHA 與登記不符：{ref}')
        out[r['id']] = dict(id=r['id'], path=ref, sha256=sha(raw), bytes=len(raw), url=r.get('url'),
                            fetchedAt=r['attempts'][-1].get('fetchedAt') if r.get('attempts') else None,
                            reading=r.get('reading'), meetingCount=r.get('meetingCount'),
                            registry=f'{RS54}/v2/collection.json', inRepo=True)
    g = Path(SSD['g-receipt']) / 'batch.json'
    gpath = ROOT / SSD['g-2882-2883'] / '2883.response'
    out['g-2883-nov'] = dict(id='g-2883-nov', path=SSD['g-2882-2883'] + '2883.response', inRepo=False,
                             localPresent=gpath.is_file(), sha256=sha(gpath.read_bytes()) if gpath.is_file() else None,
                             registry=str(g), note='RS-33 12/04 HA 准的單次 GET；完整收據在 SSD，不提交全文')
    return out


def deck_term(deck_id):
    page = DISCLAIMER_PAGE.get(deck_id)
    return dict(statedTerm=None, statedTermStatus='absent', basis=DECK_TERM if page else '未載：全份沒有免責聲明或期限句',
                locator=f'PDF p.{page}' if page else None)


def ref_original(index, oid):
    rec = index[oid]
    out = {k: rec[k] for k in ('id', 'path', 'sha256', 'url', 'fetchedAt', 'publishedAt', 'inRepo', 'localPresent') if k in rec}
    if rec.get('decompressedSha256'):
        out['decompressedSha256'] = rec['decompressedSha256']
    if oid in DISCLAIMER_PAGE:
        out['term'] = deck_term(oid)
        out['availableAtNote'] = ('檔名日期是 MOPS 法說場次日，不當發布時間；本機可證的最晚可得時點是 RS-54 取得時間 fetchedAt'
                                  if '-deck-' in oid else '公司官網簡報；發布時間未載，可得時點以 RS-54 取得時間為上界')
    else:
        out['term'] = dict(statedTerm=None, statedTermStatus='absent', basis=LIST_TERM)
    return out


def calendar_q1(index, code):
    ids = [f'{code}-ajax-calendar-116-0{m}' for m in (1, 2, 3)]
    present = [i for i in ids if i in index]
    return present


def build():
    base = json.loads(subprocess.check_output(['git', '-C', str(ROOT), 'show', f'{BASE_COMMIT}:{REL}judgment.json']))
    coll = json.loads((ROOT / f'{RS54}/v2/collection.json').read_bytes())
    q1 = {r['id']: r for r in coll['calendarReadbacks'] if '-116-0' in r['id']}
    index = load_index()
    hash_only = {r['id']: dict(id=r['id'], url=r['url'], fetchedAt=r['attempts'][-1]['fetchedAt'],
                               responseSha256=r['attempts'][-1]['responseSha256'])
                 for r in coll['otherReadbacks'] if not r.get('captureRef') and r.get('usable')}
    vctx = {r['candidateCode']: r for r in json.loads((ROOT / f'{RS54}/v2/valuation-context.json').read_bytes())['rows']}
    cells = []
    for i, d in enumerate(base['directions']):
        code, name = d['representative']['code'], d['representative']['name']
        did = f'D{d["id"]:02d}'
        decks = DECKS.get(code, [])
        for f in ('轉', '缺', '漲'):
            node = d['factors'][f]
            cell = dict(cell=f'{did}-{f}', pointer=f'/directions/{i}/factors/{f}', direction=d['id'], code=code, name=name, field=f,
                        before=dict(level=node['level'], gapStatus=node.get('gapStatus'), observedAt=node['observedAt'],
                                    validUntil=node['validUntil'], sources=len(node['sources'])))
            if node['level'] is not None:
                cell.update(conclusion='HAS_VALUE', note=VALUE_NOTE[(code, f)], action='不動（不是本輪補的格）')
                expired = node['validUntil'] is not None and node['validUntil'] < RUBRIC_FROM
                cell['validityState'] = 'expired-before-rubric' if expired else ('empty' if node['validUntil'] is None else 'valid')
            else:
                note = NOTES.get((code, f), dict(cands=[], why='查過的本機原件沒有可判本欄的內容'))
                cands = [dict(ref_original(index, c['original']), locator=c['locator'], note=c['note'], relevant=c['relevant']) for c in note['cands']]
                if any(c['relevant'] for c in note['cands']):
                    concl, blocked = 'LOCAL_CANDIDATE_BLOCKED', [NO_R, '內容不足以判級：' + note['why']]
                else:
                    concl, blocked = 'NO_LOCAL_ORIGINAL', [note['why']]
                cell.update(conclusion=concl, candidates=cands, blockedBy=blocked,
                            decksChecked=[ref_original(index, x)['path'] for x in decks],
                            action='改寫成 P4 未知哨兵：level 0＋gapStatus 未知；observedAt／validUntil 沒有原件依據，維持 null')
            cells.append(cell)
        v = d['valuation']
        cell = dict(cell=f'{did}-估值', pointer=f'/directions/{i}/valuation', direction=d['id'], code=code, name=name, field='估值',
                    before=dict(method=v['method'], validUntil=v.get('validUntil')))
        vrow = vctx.get(code)
        vc = []
        if vrow:
            fs, om = vrow['filingSource'], vrow['observedMarket']
            vc.append(dict(id=fs['id'], path=fs['rawRef']['path'], sha256=fs['rawRef']['sha256'], url=fs['url'], fetchedAt=fs['fetchedAt'],
                           locator='2026Q3 單季 basic EPS（ix:nonfraction BasicEarningsLossPerShare, From20260701To20260930）',
                           note='2026Q3 單季與前三季累計；2026Q2 另在 RS-32 財報', term=dict(statedTerm=None, statedTermStatus='absent', basis=LIST_TERM)))
            for q in ('2025q4', '2026q1'):
                h = hash_only.get(f'{code}-filing-{q}')
                if h:
                    vc.append(dict(id=h['id'], path=None, inRepo=False, localPresent=False, url=h['url'], fetchedAt=h['fetchedAt'],
                                   responseSha256=h['responseSha256'], relevant=True,
                                   locator=('2025 全年合併財報（IFRS Q4 報表是全年累計）' if q == '2025q4' else '2026Q1 合併財報'),
                                   note='RS-54 v2 在 2026-11-21 取得過（HTTP 200），只記回應 SHA，原件 bytes 沒存進 repo，本機沒有',
                                   term=dict(statedTerm=None, statedTermStatus='absent', basis=LIST_TERM)))
            m = ref_original(index, om['sourceId'])
            vc.append(dict(m, locator=f"代號 {code} 列（資料日 {om['dataPeriod']}，本益比 {om.get('marketPe')}、淨值比 {om.get('marketPb')}）",
                           note='是市場現值比率，不是估值要的同窗倍數'))
        if code == '2883':
            body = ROOT / SSD['r2'] / 'mops-2883-2026Q3.body'
            vc.append(dict(id='mops-2883-2026Q3', path=SSD['r2'] + 'mops-2883-2026Q3.body', inRepo=False, localPresent=body.is_file(),
                           sha256=sha(body.read_bytes()) if body.is_file() else None,
                           url='https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2883&SYEAR=2026&SSEASON=3&REPORT_ID=C',
                           fetchedAt='2026-12-01T02:46:49Z', locator='2026-09-30 歸屬母公司權益、股本、特別股股本（financial-inputs bvpsComponents）',
                           note='沒有期末普通股流通股數的直接 fact，BVPS 換算口徑未驗明；peer 2882 同樣', term=dict(statedTerm=None, statedTermStatus='absent', basis=LIST_TERM)))
        cell.update(conclusion='LOCAL_CANDIDATE_BLOCKED' if v['method'] != 'none' else 'HAS_VALUE',
                    candidates=vc,
                    blockedBy=(['method 不得自行改（南亞 none 是本人 1B，不能比照）',
                                ('本機缺 2025Q4／2026Q1 合併財報 bytes（RS-54 11/21 取得過但只留回應 SHA），湊不成四季 EPS；'
                                 '單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據' if f'{code}-filing-2025q4' in hash_only
                                 else '本機缺 2025Q4／2026Q1 合併財報，湊不成四季 EPS；單季 Q4 要用全年減前三季，口徑另定；可比倍數也沒有重驗過的依據'),
                                '估值效期沒有原件依據'] if v['method'] != 'none' else
                               ['none 分支也要 validUntil；本期不估沒有原件期限，也沒有本人裁示的重驗點']),
                    onlineNeeded=(None if v['method'] == 'none' else
                                  VALUATION_ONLINE + ('；RS-54 11/21 取得過的同網址回應 SHA 可拿來比對' if f'{code}-filing-2025q4' in hash_only else '')),
                    action='不動')
        cells.append(cell)
        c = d['catalyst']
        cell = dict(cell=f'{did}-催化', pointer=f'/directions/{i}/catalyst', direction=d['id'], code=code, name=name, field='催化',
                    before=dict(event=c['event'], dated=c['dated'], profitLink=c['profitLink'], validUntil=c.get('validUntil')))
        q1rows = [q1[x] for x in (f'{code}-ajax-calendar-116-0{m}' for m in (1, 2, 3)) if x in q1]
        cands = [dict(id=r['id'], path=r['captureRef']['path'], sha256=r['captureRef']['sha256'], url=r['url'],
                      fetchedAt=r['attempts'][-1]['fetchedAt'], reading=r['reading'], locator='MOPS 法說日曆 116 年該月',
                      note='2026-11-21 取件時查無場次；查無場次的回應逐 byte 相同，RS-54 只存一份檔（captureRef 共用）；空頁不能當成「沒有事件」') for r in q1rows]
        if f'{code}-mops-nov' in index:
            cands.append(dict(ref_original(index, f'{code}-mops-nov'), locator='115/11/01–11/21 重大訊息列表', note='只到 11/21，不是 11 月全月'))
        cands = [dict(ref_original(index, x['original']), locator=x['locator'], note=x['note'], relevant=True) for x in CATALYST_CANDS.get(code, [])] + cands
        if c['event'] is not None:
            cell.update(conclusion='HAS_VALUE', note='RS-54 美國軟質膠布擴建：event true、dated false、profitLink false；validUntil 2026-12-31 早於 2027-01-04',
                        validityState='expired-before-rubric', candidates=cands, action='不動')
        else:
            cell.update(conclusion='LOCAL_CANDIDATE_BLOCKED' if code in CATALYST_CANDS else 'NO_LOCAL_ORIGINAL', candidates=cands,
                        blockedBy=['P4 事件旗標沒有未知哨兵；false 要本輪查核來源，空頁不能判 false',
                                   CATALYST_RS54.get(code, '本機沒有 2027Q1 具名事件、日期或獲利連結的原件')],
                        action='不動（維持 null，P4 照實拒收）')
        cells.append(cell)
        cells.append(dict(cell=f'{did}-標題', pointer=f'/directions/{i}/headlineTemplate', direction=d['id'], code=code, name=name,
                          field='標題', before=dict(headlineTemplate=d['headlineTemplate']), conclusion='NO_LOCAL_ORIGINAL', candidates=[],
                          blockedBy=['標題是研究結論的文字，要等轉／缺／漲、估值、催化有據後才寫；只換掉待補字樣不算補件'],
                          action='不動'))
    for c in cells:
        if c['conclusion'] == 'LOCAL_CANDIDATE_BLOCKED':
            c['contentSplit'] = dict(group='b', rule=SPLIT_RULES[c['field']], borderline=BORDERLINE.get((c['code'], c['field'])))
    blocked = [c for c in cells if c['conclusion'] == 'LOCAL_CANDIDATE_BLOCKED']
    no_term_value = [c['cell'] for c in cells if c['conclusion'] == 'HAS_VALUE' and c['field'] in ('轉', '缺', '漲')
                     and c['before']['validUntil'] is None and c['before']['sources'] and c['cell'] != 'D01-轉']
    split = dict(
        note='「本機有原件但不能補」再拆兩類；RS-33 初判，未經獨立研究審查',
        a=dict(count=sum(c['contentSplit']['group'] == 'a' for c in blocked),
               cells=[c['cell'] for c in blocked if c['contentSplit']['group'] == 'a']),
        b=dict(count=sum(c['contentSplit']['group'] == 'b' for c in blocked),
               byField={f: [c['cell'] for c in blocked if c['field'] == f] for f in ('轉', '缺', '漲', '估值', '催化')}),
        borderline=[dict(cell=c['cell'], code=c['code'], field=c['field'], why=c['contentSplit']['borderline'])
                    for c in blocked if c['contentSplit']['borderline']],
        rules=SPLIT_RULES,
        ifNoTermExceptionExtended=dict(
            note='若本人把「原件沒寫期限，來源到期日視同 R」放寬到非財因子，實際受影響的是已有值、效期空白的格，不是上面 b 類',
            directlyAffected=dict(cells=no_term_value, count=len(no_term_value),
                                  why='已有 RS-54 值與 observedAt，來源原件本身沒寫期限；放寬後 validUntil 可取 R'),
            notCoveredNoSource=dict(cells=['D19-估值', 'D20-估值'],
                                    why='method none，沒有任何來源；例外只及「已取得但未載期限的來源」，不能替代缺失原件，要另裁本期不估的效期'),
            notCoveredDisabled=dict(cells=['D01-轉'], why='本人 W-A 停用：缺 S2／S3 必要來源，不是期限問題'),
            expiredRecheckPoint=dict(cells=[c['cell'] for c in cells if c.get('validityState') == 'expired-before-rubric'],
                                     why='效期是 RS-52（2026-11-24）或 RS-54（2026-12-31）自訂的重驗點，已早於 2027-01-04；R 能否取代過期重驗點要另裁')))
    counts = {}
    for c in cells:
        counts.setdefault(c['field'], {}).setdefault(c['conclusion'], 0)
        counts[c['field']][c['conclusion']] += 1
    sentinel = [c['pointer'] for c in cells if c['field'] in ('轉', '缺', '漲') and c['conclusion'] != 'HAS_VALUE']
    fin = json.loads(subprocess.check_output(['git', '-C', str(ROOT), 'show', f'{BASE_COMMIT}:{REL}financial-inputs.json']))
    fin_rows = []
    for k, comp in enumerate(fin['companies']):
        marked = [f"{f['metric']}/{f['period']}" for f in comp['fields'] if 'PENDING' in str(f.get('status')) or '待核' in str(f.get('validUntilReason'))]
        extra = [f"{f['metric']}/{f['period']}" for f in comp['fields'] if '待補' in str(f.get('denominator')) or '待補' in str(f.get('methodology'))]
        if marked or extra:
            fin_rows.append(dict(company=k, code=comp['code'], pendingFields=marked, bvpsPlaceholder=extra))
    return dict(schema='rs33-offline-inventory/v1', asOf=AS_OF, network='none（網路隔離沙箱）',
                base=dict(commit=BASE_COMMIT, path=REL + 'judgment.json'),
                rubricEffectiveFrom=RUBRIC_FROM, searched=SEARCHED, notSearched=NOT_SEARCHED,
                rules=dict(observedAt='只用原件可得日，不用盤點日', validUntil='只用原件自載期限；早於 2027-01-04 不可用',
                           noTermException='只限原 20 方向「財」（本人 12/06），不外推', unknown='factor 用 level 0＋gapStatus 未知；估值與催化沒有可用的未知寫法，不動',
                           noMethodChange='估值方法不自行改'),
                counts=counts, blockedSplit=split, sentinelPointers=sentinel, cells=cells,
                financialInputs=dict(rows=fin_rows, pendingFieldCount=sum(len(r['pendingFields']) for r in fin_rows),
                                     note=('financial-inputs 各欄效期與「待核／PENDING」狀態屬本人 F-A 明列不涵蓋的範圍（不改 financial-inputs 166 欄），'
                                           '本輪不動；2882／2883 BVPS 的 denominator／methodology 待補是 BVPS 未能從原件驗明，同 M1。列入待決')))


def render_md(inv):
    """盤點表的人讀版。"""
    out = ['# RS-33 離線盤點表（2026-12-09（星期三））', '',
           f"由 `make_offline_inventory.py` 從 `{inv['base']['commit'][:8]}` 候選與本機原件產生；機器版 `evidence/2026-12-09-rs33-offline-inventory.json`。"
           '全程網路隔離。頁碼是 PDF 實際頁序。SHA 只列前 12 碼，完整值在機器版。', '',
           '結論：**HAS_VALUE**＝候選已有值，本輪不動；**LOCAL_CANDIDATE_BLOCKED**＝本機有相關原件但不能補（沒寫期限、或內容不足）；'
           '**NO_LOCAL_ORIGINAL**＝查過的本機原件沒有可判本欄的內容。', '', '## 各欄統計', '', '| 欄 | HAS_VALUE | LOCAL_CANDIDATE_BLOCKED | NO_LOCAL_ORIGINAL |', '| --- | ---: | ---: | ---: |']
    for f, c in inv['counts'].items():
        out.append(f"| {f} | {c.get('HAS_VALUE', 0)} | {c.get('LOCAL_CANDIDATE_BLOCKED', 0)} | {c.get('NO_LOCAL_ORIGINAL', 0)} |")
    sp = inv['blockedSplit']
    out += ['', '## 「本機有原件但不能補」再拆', '', sp['note'] + '。', '',
            f"- **a 類（內容足以判級，只缺原件期限）：{sp['a']['count']} 格**" + (f"：{'、'.join(sp['a']['cells'])}" if sp['a']['cells'] else ''),
            f"- **b 類（內容本身不足）：{sp['b']['count']} 格**"]
    for f, cs in sp['b']['byField'].items():
        out.append(f"  - {f} {len(cs)}：{'、'.join(cs)}（{sp['rules'][f]}）")
    out += ['', '最接近 a 類的邊界格（仍判 b）：', '']
    out += [f"- {x['cell']}（{x['code']} {x['field']}）：{x['why']}" for x in sp['borderline']]
    ext = sp['ifNoTermExceptionExtended']
    out += ['', '### 若放寬無期限例外到非財因子', '', ext['note'] + '。', '',
            f"- 直接受影響 {ext['directlyAffected']['count']} 格：{'、'.join(ext['directlyAffected']['cells'])}（{ext['directlyAffected']['why']}）",
            f"- 不適用、沒有來源：{'、'.join(ext['notCoveredNoSource']['cells'])}（{ext['notCoveredNoSource']['why']}）",
            f"- 不適用、W-A 停用：{'、'.join(ext['notCoveredDisabled']['cells'])}（{ext['notCoveredDisabled']['why']}）",
            f"- 另裁、重驗點已過：{'、'.join(ext['expiredRecheckPoint']['cells'])}（{ext['expiredRecheckPoint']['why']}）"]
    out += ['', '## 逐格', '', '| 格 | 代表股 | 修前 | 結論 | 候選原件（SHA 前 12 碼／定位／可得時點／自載期限） | 卡點 |', '| --- | --- | --- | --- | --- | --- |']
    for c in inv['cells']:
        b = c['before']
        if c['field'] in ('轉', '缺', '漲'):
            before = f"{b['level']}／{b['gapStatus']}＠{b['validUntil']}"
        elif c['field'] == '估值':
            before = f"{b['method']}＠{b['validUntil']}"
        elif c['field'] == '催化':
            before = f"{b['event']}/{b['dated']}/{b['profitLink']}＠{b['validUntil']}"
        else:
            before = '待補字樣' if '待補' in b['headlineTemplate'] else '有'
        cands = []
        for x in c.get('candidates', []):
            name = x.get('id') or Path(x.get('path', '')).name
            if x.get('reading'):
                name += f"（{x['reading']}）"
            sh = (x.get('sha256') or '本機無檔')[:12]
            when = (x.get('fetchedAt') or '')[:10]
            term = (x.get('term') or {}).get('statedTermStatus', 'absent')
            cands.append(f"`{name}` {sh}／{x.get('locator', '')}／取得 {when}／期限 {'未載' if term == 'absent' else term}")
        why = '；'.join(c.get('blockedBy', [])) or c.get('note', '')
        out.append(f"| {c['cell']} | {c['code']} {c['name']} | {before} | {c['conclusion']} | {'<br>'.join(cands) or '—'} | {why} |")
    out += ['', '## financial-inputs 的待核標記（gate G3 列出）', '', '| 公司 | 待核欄 | BVPS 待補 |', '| --- | ---: | --- |']
    for r in inv['financialInputs']['rows']:
        out.append(f"| {r['code']} | {len(r['pendingFields'])} | {'、'.join(r['bvpsPlaceholder']) or '—'} |")
    out += ['', inv['financialInputs']['note'], '', '## 查過的地方', ''] + [f'- {x}' for x in inv['searched']] + ['', '沒查：'] + [f'- {x}' for x in inv['notSearched']]
    return ('\n'.join(out) + '\n').encode('utf-8')


def dump(v):
    return (json.dumps(v, ensure_ascii=False, indent=1) + '\n').encode('utf-8')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=OUT)
    parser.add_argument('--md', type=Path, default=MD)
    args = parser.parse_args()
    inv = build()
    for path, raw in ((args.output, dump(inv)), (args.md, render_md(inv))):
        path.write_bytes(raw)
        print(path.name, sha(raw), len(raw))


if __name__ == '__main__':
    main()
