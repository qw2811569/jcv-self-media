# EP58 另兩組卡面受眾契約重新認證（Claude，2026-10-04）

**為什麼要重簽**：`audience-brief.json` 為了《大小事後來呢》改了 `carousel_scopes[上週大小事開獎]` 四欄，整檔 SHA 由 784527c3111e… 變 7553cf8b0537…。`check-card-process.mjs` 的受眾快照綁整檔（`:373`、`:626–628`），`card-format-system.md` CARD-AUD-01「brief 漂移即 FAIL」。我原本只換兩組收據的 `brief_sha256`（`card-receipt-audience-rebind-20261004.md`），Codex R10 反駁：那是讓舊 PASS 靜默存續、不是當版認證——**我接受**，改成以下重新認證。

**我讀了什麼**：current `ep58/audience-brief.json`（version 1.6、primary_entry_state newcomer、canonical_refs 三個 method snapshot）、兩組當版卡面 HTML 可見文字（`htmlVisibleText` 抽出全文）、2026-09-26 舊收據（備份 `scratchpad/card-process-receipt.before.json`）與 `ep58/reviews/card-final-codex-20260926.md` 指向的卡面 SHA。

**差異**：兩組卡面 HTML 與 9/26 收據的 SHA 相同（未改）；兩組的 override 四欄、binding、version、entry state、canonical refs 與舊快照逐字相同；整份 brief 只有《大小事後來呢》那一列不同。

## 下週族群風向（`ep58/下週族群風向/EP58-下週族群風向.html`）

CARD-AUD-01 逐張：①封面「週四兩市僅 39% 上漲之後，下週誰先表態？」＋下週 2026-09-29–10-02、5 檔、埋伏格未發行——對應 named_subject（EP58 下週正式四象限名單）與 current_conflict（研究主線未發行不能假裝主動空手）；②EP56 上週 6 檔按原卡判定，含更正「埋伏 0 檔有誤」——對應「上一輪事前主張的正式結果」；③下週 5 檔本週籌碼與位置（②已發動 1、③雙賣 2、④分歧 2）——對應 payoff「各格可採的行動，不把多檔都寫成觀察」；④四象限格與埋伏格未發行、教師節休市——next_public_checkpoint 2026-09-29–10-02 四個交易日按原契約驗證。新聽眾 entry（newcomer）從封面問題與四象限說明進入。**判定：與 current brief 的本組 override 一致，PASS。**

觀察（2026-10-04 依 Codex R11 更正）：卡②的「這週對答案」「失準」「開獎」在四象限系列現行契約下就是合法用語——`card-format-system.md` §4.1 規定 score strip 用「大中／中／失準／平手」，§4.2 說這些詞保留給已事前發布、有固定評估窗與判準的 forecast loop（本卡②回看已發布的 EP56 六檔，正是這種情況）；輸贏框架禁詞的斷言只套在 `weekly_event_review` scope（`tools/lib/weekly-taiwan-watch.mjs` 以 `profile.scopeId` 限定）。我原本寫「靠當時規則、bytes 未變」是錯的理由，不需要另開改詞工作。

## 每週台股大小事（`ep58/每週台股大小事/EP58-每週台股大小事.html`）

CARD-AUD-01 逐張：①封面「外資賣超，載板三家卻同買」＋事件窗 2026-09-29–10-02、判讀主軸——對應 named_subject（台股復市與美國 PCE、ISM）與 current_conflict（上市外資賣超、載板三家雙買；美債 5.18%）；②連假後頭兩個交易日：欣興約 170 億、南電約 54 億、景碩約 47 億九月營收檢查線，營收低於檢查線又外資連賣就轉保守——對應 payoff「先看各產業自己的法人與股價，不用總外資替所有高估值產業下結論」；③八月 PCE（2026-09-30 20:30）與④九月 ISM 製造業 PMI（2026-10-01 22:00）——對應 next_public_checkpoint。**判定：與 current brief 的本組 override 一致，PASS。**

## 收據處理

兩組以 `--init` 產新收據：reviewers Codex／Claude；reviewed_at 為本次時間；CARD-AUD-01 換成本檔判定；其餘六項卡面人審項目因卡面 bytes 未變，沿用 2026-09-26 審核並在 note 開頭明示「沿用」；audited 保留原清單並加本檔與換綁紀錄。這份重簽要 Codex 另外獨立讀 current brief 與兩組卡面後明文 ACCEPT 才算完成；在那之前不 commit。
