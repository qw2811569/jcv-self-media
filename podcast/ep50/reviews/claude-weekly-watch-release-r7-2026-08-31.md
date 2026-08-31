# EP50 每週台股大小事 · release 圖卡獨立複核 R7

## 核對範圍

- `podcast/ep50/每週台股大小事/editorial.json`
- `podcast/ep50/每週台股大小事/card-data.json`
- `podcast/ep50/每週台股大小事/EP50-每週台股大小事.html`
- 同目錄 4 張 current PNG（01-cover／02-preview-1／03-preview-2／04-preview-3），逐張以 1080px 實看
- `podcast/ep50/card-process-receipt.json` scope=每週台股大小事 前輪記錄
- `podcast/ep50/audience-brief.json` scope=每週台股大小事

殘餘限制：本輪環境 Bash 工具被 sandbox 擋死（`shasum` 需要互動核准但拿不到），無法自行重算 PNG／HTML SHA-256。PNG hash 一致性採用題目給定、已復算過的事實；HTML／editorial／card-data 一致性改用內容逐欄核對（非 byte hash 核對）。

## 五項結果

1. **封面敘事與日期邊界** — PASS。封面 headline「先拆尾盤量，再驗 AI 傳導」對應三件事 MSCI（2026-08-31(Mon) 台股收盤尾盤生效）、Broadcom（美股 09-02(Wed) 盤後 → 台灣 09-03(Thu) 清晨，符合台美 12 小時時差）、美國就業（09-04(Fri) 20:30，台股收盤後）。footer「台灣事件 × 1｜全球事件 × 2」與 cover-events 的 market_label（台灣／全球／全球）對得上，三事件日期都落在 window 2026-08-31 至 2026-09-04 內。

2. **Broadcom 頁 ABF 白話與具名** — PASS。watch 欄先給白話定義「ABF 是 AI 晶片用的高階載板」，「六檔對照」detail 完整具名 ABF 載板三檔（南電、欣興、景碩）與伺服器組裝三檔（英業達、廣達、緯創），無空殼未展開的「三檔」用語，PNG 03 實看確認同一段文字完整顯示、無裁切。

3. **可驗收判斷與 checkpoint、無自保話術／內部資產外洩** — PASS。三張事件卡各自有明確撤回／確認條件（MSCI：09-01 隔日量價；Broadcom：09-04 六檔對照＋撤回條件；就業：09-07 ABF 三檔仍贏大盤），footer_note 呼應（「事件有截止日，判斷也要有期限」等）。四張卡面文字掃過一輪，無 renderer／receipt／agent／round／QA／分工／資料管線等製作過程詞彙，與 card-process-receipt.json 該 scope 的 CARD-COPY-05 pass 記錄一致。

4. **1080px／掃讀連貫性** — PASS。四張圖逐張讀圖：無裁字、無跑版，light/dark 卡對比皆清楚（04 為 dark 卡，白字對深底可讀）。敘事順序：封面立三個事件的驗證線 → MSCI 先隔離尾盤量 → Broadcom 驗 AI 需求傳導 → 就業轉強壓估值，四張滑過去邏輯連貫，無跳題。

5. **approved 狀態與 PNG bytes 不變** — PASS（依題目給定已復算事實核對，非本輪自行重算）。HTML `data-review-status="approved"`，editorial.json `review.status: "approved"`，reviewers 記 Claude CLI Sonnet + Codex，approved_at 2026-08-31T18:44:31+08:00；card-data.json 的 `built_from.editorial_sha256` 欄位存在且對應同一份 editorial。題目給定「rebuild 前後 4 張 PNG SHA 逐張不變，只有 HTML 從 pending 變 approved」，本輪未發現與此事實矛盾之處。

## 殘餘風險

- 本輪未能自行重算 SHA-256（PNG／HTML／editorial／card-data 四份),完全依賴題目給定的既有復算結果與內容比對，屬於方法上的降級，非發現的缺陷。
- `card-process-receipt.json` 內 `voice-profile-奎叔.md` 的 canonical_refs SHA-256 在 `audience-brief.json`（`84b7bc04...`）與該檔 scope 記錄（`961a7e5f...`）之間不一致；此屬跨 scope canonical 版本追蹤問題，不影響本次 4 張圖卡的文案／視覺本身，未列為 blocker，但值得另案追查。
- 未跑本集整體 audience/tone PASS 判定，本檔結論只涵蓋「每週台股大小事」這一組 4 張圖卡。

REVIEWER: Claude
DECISION: PASS
