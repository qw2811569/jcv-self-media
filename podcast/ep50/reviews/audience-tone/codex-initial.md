REVIEWER: Codex
MODEL: gpt-5.6-sol
REVIEW_SUBJECT_SHA256: bd6ea9b7ba793431697d32a8381a7ee87b1228b66b8efca13485df8381258065

# EP50 Audience / Tone Initial Review

這是 Codex 在未讀取另一名 reviewer 結論前完成的 frozen initial review。判斷對象是上列 subject 綁定的 15 份 current artifacts；另為 `VIS-01`／`VIS-02` 實看三組 carousel 的 13 張 current PNG，包含 1080px 原圖與 240px 縮圖。機器 gate 通過不取代本次語意裁決。

## 逐份 artifact findings

1. `draft.md`
   - 主線有清楚排序：南電、欣興、景碩，並用 Broadcom 與 2026-09-04(Fri) 相對報酬寫出撤回條件，不是看漲說漲。
   - 錄音後公開口徑已改成「一大中、兩中、一平手、三失準」，但 draft 仍是錄音當時的歷史稿；不能靠回寫 draft 冒充錄音已說過。
   - anchor：`Broadcom 或九月四號的相對報酬任一關沒過，我就撤回。`

2. `editorial-intake-sources/late-start/mops-conferences-otc-202608.html`
   - 這是 research intake source，不是公開敘事；在 handoff subject 中只作證據來源。頁面本身不能替節目完成公司排序或受眾 payoff。

3. `editorial-intake-sources/late-start/mops-conferences-sii-202608.html`
   - 同為 research intake source；current hash 可核，但「有法說場次」不等於有新資訊，不能搬成口播流水帳。本集公開稿沒有把查詢過程拿來填時間。

4. `ep50-逐字稿.md`
   - 優點是 06:03 後快速把「指數漲、廣度只剩三成六」接到市場集中，13:55 後把 ABF 與組裝／CCL 做成可理解的產業比較。
   - 重大問題一：股票主題到 06:01 才正式開始；00:21 的一句廣度 teaser 無法抵銷其後近六分鐘的節目製作、影集、心理學與活動閒聊。
   - 重大問題二：13:02–13:16 直接叫聽眾進股市、提高股票資金、降低現金，違反第一人稱自我策略規則；結尾也沒有唸出一次性的「非投資建議」。
   - 重大問題三：錄音沿原尺說四檔失準；current 公開結果改為三失準、一平手，必須保留錄後更正 provenance，不能無痕改逐字稿。
   - anchors：`好,那我們第一段大盤週報開始喔。`、`稍微就是可以把股市裡面的資金部位給提高。`、`現金就是說可以稍微往下。`

5. `EP50.raw.srt`
   - 是 raw ASR provenance，不是可發布的零錯字字幕；存在已由 episode-local corrections 修掉的辨識問題。保留它有稽核價值，但不能拿來宣稱 final transcript 無錯。

6. `EP50.raw.逐字稿.txt`
   - 同為 raw provenance。它應與 `asr-correction-receipt.json` 一起解讀，不應成為觀眾看到的 final surface。

7. `EP50.srt`
   - 528 cues 與 current audio／timing chain 一致，六個真的無法確認處誠實保留 `〔聽不清〕`。
   - 內容仍忠實保留錄音的四檔失準、GDP「上修 4.2 個百分點」口誤與直接資產配置指令，因此機械正確不等於語意可全綠。
   - anchor：`稍微把資金部位不用留那麼多了。`

8. `EP50.逐字稿.txt`
   - 是由 final SRT 派生的 current transcript surface；文字 current，但仍保留音檔原話與其公開風險，不能用另一份修正版敘述覆蓋。

9. `recording-binding.json`
   - MP3 健康且 audio SHA current；`下週族群風向` 誠實列為錄後追加。
   - `title-and-description.md`、`rundown.md`、`research.md` 因錄後改尺揭露而漂移，且 `signed_off_by` 仍為 null。這是必要修正與舊 binding 的真衝突，不應重綁或退回錯誤數字洗綠。

10. `shorts.json`
   - Clip 1 已把 opening card 收斂為「EP48 七檔開獎｜七檔只中三檔」，不再讓 62 秒片段背書它沒有完整解釋的新舊尺分布。
   - Clip 2 以南電 1.6T 量產、營益率逾 20% 開場，並保留「同一份訊息不能算兩票」及升成族群要過兩關，對陌生人是完整判讀。
   - `_source` 明寫尚未有主持人 sign-off；目前只能稱選段與機械綁定 current，不能稱已發布成片。

11. `title-and-description.md`
   - 標題先交代「七檔只中三檔」與強茂看錯，再給 ABF 主線；描述補齊 ABF 三檔與伺服器組裝三檔，解決錄音只說「三家」的名單缺口。
   - 已明示興勤事後改判對主持人有利，並把 Broadcom 公開面壓到一次，沒有重複洗同一個催化劑。
   - anchor：`興勤因此從失準改成平手，命中率由 42.9% 變 50.0%；這是對我有利的事後改判，我直接講明。`

12. `voice05-candidates.json`
   - 三筆其實是同一句反差命題在 SRT、標註版與逐字稿三個 representation 的 current occurrence；逐筆裁處見 `codex-voice05.json`。
   - 三筆都可 retain 為 supported contrast，但這不使六分鐘暖場或資產配置指令自動通過。
   - 標註版尾句已依 audio receipt 既有 20ms 容差映射到正式 MP3 22:41.16，不再把只差 8.6ms 的 SRT 尾點誤標成無對應。

13. `上週大小事開獎/EP50-上週大小事開獎.html`
   - 封面直接給「台光電除息後漲回，廣度卻只剩三成六」；各頁都有已發生價格反應、判斷與下一檢查點，沒有只念新聞。
   - 1080px 與 240px 都可辨識主角、衝突與頁面角色，末頁深色收在除息只能校正指數、不能解釋廣度。

14. `下週族群風向/EP50-下週族群風向.html`
   - 上週七檔完整揭露一大中、兩中、一平手、三失準；下週七檔同序為旺矽、精材、玉晶光、大中、沛亨、穎崴、信驊，Q1 只有旺矽。
   - 公開卡沒有印出內部選股配方、現金席或評分門檻；四象限只交付角色與名單。1080px／240px 均可讀。
   - anchor：`埋伏格 1 檔`、`旺矽 6223`。

15. `每週台股大小事/EP50-每週台股大小事.html`
   - 三件事是 MSCI、Broadcom、就業；Broadcom 頁具名 ABF 三檔與組裝三檔，補足「伺服器三檔是哪三檔」。
   - 每件都接回台股傳導與下一時間點；1080px／240px 可讀，末頁深色收在長債與估值壓力。

## 21 checks

### AUD-01 — BLOCK

Brief 有 observed／inferred／unknown／forbidden 四層，但真錄音仍說「我節目的觀眾應該……走波段」與「長期聽節目的朋友應該都是績效還不錯」，把未知的投資方法與績效猜成群體事實。

- anchor：`ep50-逐字稿.md`｜`我節目的觀眾應該都覺得,誒,應該也是就是走波段。`
- anchor：`ep50-逐字稿.md`｜`我相信就是長期聽節目的朋友應該都是,誒,績效還不錯。`

### AUD-02 — PASS

Episode 明確選 newcomer 為 primary、loyal 為 secondary；三組 carousel 都各自用 override 綁定主角與衝突，沒有把 ABF 主線誤接成下週族群榜提名來源。

- anchor：`audience-brief.json`｜`"primary_entry_state": "newcomer"`
- anchor：`audience-brief.json`｜`ABF 是節目的產業主張，不是下週族群榜的提名來源`

### AUD-03 — BLOCK

兩支短影音本身在前 8 秒有主角與答案，但 Podcast 只在 00:21 丟一句廣度反差，隨後近六分鐘談節目流程、影集、心理學與活動，直到 06:01 才正式開始股票內容。這不是有效的第一屏交付。

- anchor：`ep50-逐字稿.md`｜`好,那我們第一段大盤週報開始喔。`
- anchor：`shorts.json`｜`EP48 七檔開獎｜七檔只中三檔`

### AUD-04 — PASS

第一次七檔出現前已說是上週「下週族群表態」；ABF 段落先白話解釋載板，才排南電／欣興／景碩；三組卡也各自有 scope override，不要求先聽前集。

- anchor：`ep50-逐字稿.md`｜`就是那個下週族群表態。`
- anchor：`ep50-逐字稿.md`｜`它中間還是要有一塊載板。`

### JOB-01 — PASS

公開面交付的是「市場集中、ABF 為何先追、誰排前面、何時撤回」；下週族群卡已移除內部四關、最多兩席、現金席與精確選股門檻，沒有把 QA 製程印給觀眾。

- anchor：`draft.md`｜`這次 ABF 我先排南電、再排欣興、最後景碩`
- anchor：`下週族群風向/EP50-下週族群風向.html`｜`埋伏格 1 檔`

### JOB-02 — PASS

載板科普接回南電 1.6T 量產與營益率、欣興規模與產品分散、景碩資本支出；事件卡也接回具名籃子和公開 checkpoint。

- anchor：`ep50-逐字稿.md`｜`資料中心1.6T的交換器載板。`
- anchor：`每週台股大小事/EP50-每週台股大小事.html`｜`南電、欣興、景碩要在 9 月 4 日贏過英業達、廣達、緯創與大盤`

### VOICE-01 — PASS

主要數字後有白話 verdict：廣度三成六接「不是全面擴散」，ABF 漲一成二接「還不是終極答案」，南電營益率接到本業獲利能力與同訊息不能算兩票。

- anchor：`ep50-逐字稿.md`｜`所以不是全面擴散。`
- anchor：`ep50-逐字稿.md`｜`還不是終極答案。`

### VOICE-02 — BLOCK

13:02–13:16 不是主持人描述自己的部位，而是對「大家」說可以進股市、提高股票部位、降低現金；21:29 又以「大家要小心」替觀眾下操作指令。這超過中性風險說明。

- anchor：`ep50-逐字稿.md`｜`稍微就是可以把股市裡面的資金部位給提高。`
- anchor：`ep50-逐字稿.md`｜`現金就是說可以稍微往下。`

### VOICE-03 — PASS

有口語重複與臨場斷句，但核心 ABF 段用公司差異與下一關推進，沒有用連串對仗、否定或防衛話術代替股票故事。Broadcom 在錄音中重複偏多是節奏債，已在公開描述與卡面壓縮，但不足以單獨構成本項 BLOCK。

- anchor：`ep50-逐字稿.md`｜`這三種的晶片平臺不同。`
- anchor：`ep50-逐字稿.md`｜`答案不再綁死單一個GPU。`

### VOICE-04 — BLOCK

公開描述只放一次 disclaimer 且錄後改尺揭露誠實；但真音檔在直接資產配置建議後，結尾沒有唸到一次性的「非投資建議／不報明牌」。錄音 currentness 不能由文字描述代簽。

- anchor：`title-and-description.md`｜`以上都是觀念分享、非投資建議，我不報明牌。`
- terminal anchor：`ep50-逐字稿.md`｜`我是奎叔。`、`下禮拜三見。`

### VOICE-05 — PASS

三筆 current contrast candidate 都有不同 representation 的逐項 judgment；「指數／盤面收紅，但上漲家數較少」在 06:08 由三成六數字與後續「不是全面擴散」支持，是新判斷而非裝飾性反差。

- structured receipt：`reviews/audience-tone/codex-voice05.json`
- caveat：全 gate 仍需 Claude 的獨立 receipt 與雙向 peer payload SHA；本初審不代簽第二人。

### CHAN-01 — BLOCK

Podcast 把近六分鐘非市場暖場放在主題前；這是載體節奏問題。兩支 shorts 的 opening card 與 62 秒選段則符合短影音載體，三組卡沒有塞研究表。

- anchor：`ep50-逐字稿.md`｜`我最近在看那個《黑兔》吧`
- anchor：`ep50-逐字稿.md`｜`好,那我們第一段大盤週報開始喔。`

### MEAS-01 — PASS

Brief 只把「完整認錯後立即給排序與驗收日」列為待驗假說，主指標鎖 Podcast 完成率，沒有拿本集單次讚數宣稱已找到爆款公式。

- anchor：`audience-brief.json`｜`"primary_metric": "Podcast 完成率"`

### READ-01 — BLOCK

錄音本身是真實口語，但存在「物價它其實沒有明顯的放緩」、「它們這週漲勢也讓下來」及多段句子失去主詞／重啟；六個 `〔聽不清〕` 也代表不能宣稱零錯字成品。逐字稿誠實可交付，不等於全文自然易讀已通過。

- anchor：`ep50-逐字稿.md`｜`所以它們這週漲勢也讓下來……下週我覺得`
- anchor：`ep50-逐字稿.md`｜`南電〔聽不清〕。`

### VIS-01 — PASS

已實看三組 13 張 current PNG 的 1080px 與 240px 縮圖。封面與內容頁在縮圖仍能辨識系列、主角、衝突與主要 verdict；沒有裁切、碰撞或文字跑出安全區。

- anchor：`上週大小事開獎/EP50-上週大小事開獎.html`｜`台光電除息後漲回，廣度卻只剩三成六`
- anchor：`下週族群風向/EP50-下週族群風向.html`｜`下週誰先表態？`
- anchor：`每週台股大小事/EP50-每週台股大小事.html`｜`先拆尾盤量，再驗 AI 傳導`

### VIS-02 — PASS

三組末頁均以深色收尾並回扣開場：上週事件收在除息與廣度、下週族群收在四象限完整名單、每週事件收在就業與長債估值壓力；沒有換成無關格言。

### PERF-01 — PASS

七檔成果在同一頁完整呈現一大中、兩中、一平手、三失準，沒有只拿強茂或單一輸家當成果本體；標題「只中三檔」也是完整分母七檔的摘要。

- anchor：`下週族群風向/EP50-下週族群風向.html`｜`EP48 四象限卡 · 7檔開獎`

### PERF-02 — BLOCK

Current 卡與描述有揭露七檔、平手不進分母及錄後改尺；但 recording binding 仍綁舊版 title／rundown／research，真音檔又只說四失準。未建立正式 post-record text correction receipt 前，成果口徑的 provenance 尚未閉合。

- anchor：`recording-binding.json`｜`"signed_off_by": null`
- anchor：`title-and-description.md`｜`這是對我有利的事後改判，我直接講明。`

### VAL-01 — PASS

公開主線有回答三檔目前位置：南電確定性最高但同訊息不能算兩票；欣興看下一季能否守住營益；景碩彈性大但資本支出先帶來成本。沒有把一成二漲幅直接寫成三檔都能買。

- anchor：`ep50-逐字稿.md`｜`只能先證明南電喔。`
- anchor：`ep50-逐字稿.md`｜`下一季能不能守住。`

### VAL-02 — BLOCK

Brief 的 valuation scope 只處理旺矽，method 寫本益比與股價淨值比只作風險上限；但 current handoff 的 title、口播與三組卡核心是 ABF 三檔與七檔榜單，沒有為出現「本益比過高」「確定性排序」的各 subject 提供一致估值方法與同一 as-of。不能用旺矽的內部研究方法替南電／欣興／景碩代簽。

- anchor：`audience-brief.json`｜`只處理旺矽`
- anchor：`ep50-逐字稿.md`｜`這三檔呢。我會覺得南電的確定性喔。是蠻高的。`

### VAL-03 — PASS

本集沒有把低倍數直接寫成便宜可買；景碩反而把資本支出、折舊先於營收與需求晚到列為風險。旺矽也明寫獲利品質通過不等於價格便宜、第二席留空。

- anchor：`ep50-逐字稿.md`｜`所以成本會比營收先跑出來。`
- anchor：`audience-brief.json`｜`獲利品質通過不等於價格便宜`

## Initial decision

INITIAL-DECISION: BLOCK

最小阻擋集合：六分鐘暖場（AUD-03／CHAN-01）、推測受眾績效與方法（AUD-01）、直接資產配置指令且錄音無一次性 disclaimer（VOICE-02／VOICE-04）、逐字稿自然度與六個未解詞（READ-01）、錄後改尺 provenance 未閉合（PERF-02／recording binding）、估值 scope 只處理旺矽卻未覆蓋公開主線其他 subject（VAL-02）。已錄音內容不應事後改字洗綠；可發布文案與 Notion 必須保留錄後更正，流程問題帶入 EP51。
