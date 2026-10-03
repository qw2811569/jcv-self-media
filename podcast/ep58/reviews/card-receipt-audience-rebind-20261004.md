# EP58 卡面製程收據：受眾設定換綁紀錄（2026-10-04）

**原因**：《大小事後來呢》（scope＝上週大小事開獎）依本人 2026-10-03／10-04 指示改成前瞻預測版（Codex 卡審 R9 10／10／10，限本卡組；Claude 簽核 `card-forward-claude-signoff-r9-20261004.md`）。這組的受眾覆寫（`audience-brief.json` 的 `carousel_scopes[上週大小事開獎]`）還寫 9/26 舊結論，與新卡相反，所以改寫四個欄位：named_subject、current_conflict、stock_or_financial_payoff、next_public_checkpoint。

**影響**：`check-card-process.mjs` 的受眾快照綁整份 `audience-brief.json` 的 SHA-256（784527c3111e… → 7553cf8b0537…），另外兩組收據（下週族群風向、每週台股大小事）的 CARD-AUD-01 因此失效。

**換綁前的機械驗證**（腳本逐項 assert，全部通過才寫入）：
1. 新舊 brief 去掉「上週大小事開獎」那組 override 後完全相等（其他欄位零變動；`diff` 只有第 15 行那一組）。
2. 兩組收據原快照的 `named_subject`、`current_conflict`、`stock_or_financial_payoff`、`next_public_checkpoint`、`audience_binding` 與新 brief 該組逐字相等；`audience_version`、`primary_entry_state`、`canonical_refs` 相等。
3. 原快照 `brief_sha256` 等於舊 brief 的 SHA。

**只改了**兩組收據的 `audience.brief_sha256` 一個欄位；它們的 reviewers、audited、items、cards 與 9/26 審核時間都沒動。這兩組卡面與受眾內容都沒有改，原審核仍對應同一組內容；換綁不代表重新審核。

同輪另一處整理：本組 `raw/` 底下 24 個檔（20 個新聞與 MOPS 網頁原檔 .html、4 個 FinMind 新聞 JSON）搬進 `raw/forward-20261003/sources/`、`raw/sources/`（`isCarouselArtifactRel` 規定網頁快照放 `sources/` 才不被當成卡），檔案 bytes 不變；`build-inputs.mjs` 的收據雜湊只看內容，重建後 `editorial.json`、`calendar-feed.json` 與卡面 HTML（SHA c3747abb2c11d929…）與 Codex R9 簽核版完全相同。

## 2026-10-04 R10 後更正

Codex R10 反駁「只換 hash、舊審核繼續有效」：內容等值的證明成立，但現行收據綁整檔，舊 PASS 不是對新 brief 的當版簽核。**我接受**，上面的換綁作廢，改成重新認證：`card-aud-recert-claude-20261004.md`（Claude）＋ Codex 下一輪獨立 ACCEPT；兩組收據以 `--init` 重產、審核時間改為本次。若要讓收據只綁 scope 自己那一片，是工具與契約的另案，不在資料上先換綁。
