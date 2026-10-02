# R52 課程研究轉入 Podcast：內容口徑與封存修正

本輪不改公開課堂HTML、私人講稿HTML或episode registry，不新增發布版本。VM仍R51，私人Artifact仍Version59。修改的是Podcast研究交接及其驗收證據。

## 內容修正

- 補ABF的白話分工、欣興正常化估值與南電仍待補的範圍。
- 五檔籃子明列緯創／華邦的同窗模型與世芯／技嘉／勤誠的條件橋，避免五檔被讀成相同證據強度。
- 華邦內文及表格一致採新CB低緣39.30%作條件比較基準，融資前42.84%另列；轉換價試算不是公告條款。
- 世芯在兩處都保留20倍約14.4%與25倍43.02%的對照，不只傳遞樂觀數字。
- 第一期10家完整模型與後續條件橋分開計數；台積電補充模型不列入五檔籃子。
- 技嘉、勤誠已建條件橋，不再寫成尚未計算。勤誠舊目標日期另回查MoneyDJ／第一銀行轉載，保留2027–2028期間以及未取得外資原報、跨年權重的界線。

## 如何讀互審原文

`review.md`、`final-review.md`保留被指出問題的當時版本，不能當成最新裁決。`root-response.md`是Codex中途回應；`closure-review.md`是Claude第三輪接受三個內容阻擋已關閉的原文。其後只有勤誠日期來源兩句補成新聞直接連結；最終補充複核另存`archive-closure.md`。

Claude對「CLOSED」一詞用法的澄清已採納：本輪統一寫「U46 OPEN」，不把「閘門關住」與「項目結案」混稱。雙方對未正式消費沒有分歧。內容進度來自實際修正與原件複核；SHA僅識別版本。

`archive-review.md`第一輪指出raw命名與收據路徑問題，已修正；它所稱self-media無版控不成立，這是獨立Git repository，不因外層ignore而失去版本控制。原文留存，修正與反駁見最終補充複核。

## 證據邊界

`production-probe.json`來自真實registry與build函式：EP57不存在，research／writing皆在完整brief產出前停止，沒有呼叫write流程。`podcast-handoff-receipt.json`以此probe整份byte-copy，不手補成功旗標。

`isolated-fixture-witness.json`與`builder-test.log`證明現行交接原件可經真實builder/checker傳入隔離環境的兩階段，缺檔、SHA漂移、刪政策會被拒絕，已錄EP55不變；不證明EP57已生產。原始舊receipt存為`previous-handoff-receipt.json`。

Artifact驗收改用manifest宣告的封存收據。已宣告封存卻缺檔時不退回暫存；四路raw仍逐byte比較來源，並檢查原始no-path快取刪除／重建紀錄。原始lane-verify.raw.json是CLI輸出的byte-copy；normalized lane-verify.json另外保留上輪衍生all_lanes_byte_equal欄與本輪相對路徑，未把衍生宣告冒充原始欄位。破壞封存raw、移走封存收據且提供完整暫存schema、刪除快取證據三種反例皆須變OPEN，還原後CLOSED。

U24、U25、U37、U41、U46、U67仍未結案。本輪不宣布全課程10/10，不把本機測試代替現場彩排、跨帳號觀看或正式節目製作。

整套 `run-all-checks.mjs` 本輪41項PASS，完整輸出見`run-all.log`；此結果只涵蓋程式明列的本機驗證範圍。

補充：`reviewed-source.md`封存已審原料位元，只作歷史證據，現行編輯入口仍是Podcast的`course-transfer-current.md`。`archive-closure.md`接受內容與日期來源；其指出整段回讀欄位缺席的漏洞，已用`whole-capture-before-fix.log`證明修前會漏過，再於修後七案驗證。最後裁決另存`last-gate-review.md`。

最終裁決：Claude完整回覆`last-gate-review.md`明文接受本批修正，無剩餘阻擋；獨立還原舊escape後第7案重現失敗，修後七案通過，成功及丟例外路徑的151個檔案皆還原一致。此接受僅涵蓋本批原料交接及封存驗收修正，不關閉全課程六個未完項目。
