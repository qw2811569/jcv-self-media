# EP46 出貨前 Handoff Gate（製作階段 · 2026-08-14）

> 填表人：Codex root。範圍是錄音前口播稿、研究、標題描述與星期五四張輪播卡。未冒充錄音完成、奎叔視覺簽核或外部發布。

## A. 開工前依據

- [x] 集數與集型：`EP46｜2026-08-14(Fri)｜fri｜previous=EP45`。
- [x] 前集債務：正式開獎母體為 EP44 公開卡八檔；舊 rundown 的四檔與空白 ③④ 不再作為 canonical。
- [x] 規範：讀回 `EPISODE-PLAYBOOK.md`、`production-guideline.md`、`voice-profile-奎叔.md`、`audience-and-tone.md`、`card-format-system.md` 與本 handoff gate。
- [x] 資料鐵律：日期使用完整西元年加星期；個股採還原總報酬，benchmark 採加權股價報酬指數；新資料與舊說法衝突時先重驗。
- [x] Notion：只更新既有 `EP.46｜口播稿`（page `3bc41c31-5276-811d-a2fb-c1c36edbc8b7`），未建立重複頁。最後 live readback 為完整三段、`truncated=false`；華航／崇越裁定、60% 與三筆持倉各精確出現一次，舊 40%／舊裁定皆為零筆。

## B. 根因與修復

- [x] ③④ 空白根因不是本週沒有訊號，而是目前分支遺漏 v4 四象限 scanner，退回只輸出 Q1／Q2 的舊版；舊 runner 只驗 MA20，沒有驗 scanner capability，因此錯版仍能亮綠。
- [x] 已先接回 v4-round6，再升級成 `v5-q2-entry-r1-2026-08-14`：舊 Q1／Q2-only schema、版本字串冒充、CLI episode 不一致、Q2 entry class 偽造、未觸發股手塞 ranking 與第二格超過兩席都會 fail-closed。
- [x] 第二格採主持人發布前 owner override：最近一個更早、正式公開 Q2 席才算 continuation；新進第二格以 raw 週報酬嚴格 `>20%` 取代外資／投信各 500 張門檻，其餘 q、recent2 與共用 gates 不變。EP46 明列 `week_void`，不冒充 prospective 驗證樣本。
- [x] raw scan 為 Q1 3／Q2 2／Q3 2／Q4 2；第一金 2892 因年化波動 `19.4% < 20%` 被 preflight HARD_BLOCK，只留卡③回顧，不進計分卡。最終 forward roster 為四格各 2 檔、共 8 檔，Q2 是奇鋐 3017＋創意 3443。
- [x] 華航與崇越不回寫 EP44 事前尺；兩筆以 typed post-result owner ruling 留 baseline→effective 與 favorable disclosure，計分工具會機械驗證，不能靠文字一起偽造。

## C. 機械檢查

```text
$ npm test
PASS：Node 274／274；Python 40／40

$ node podcast/tools/check-definition-lock.mjs ep46
PASS: EP46 定義已鎖

$ node podcast/tools/compute-verdicts.mjs ep46 --verify
PASS --verify：8 筆與 scoring-population.json 完全一致
strip：0 大中／3 中／2 失準／3 平手；命中率 60.0%

$ node podcast/tools/check-scoring-population.mjs podcast/ep46/scoring-population.json
PASS: 8 items verified（0 大中／3 中／2 失準／3 平手）

$ node podcast/tools/verify-published-calls.mjs ep46
PASS: snapshot 完整（計分 8 檔／回顧 5 筆／PNG 4 張指紋相符；尚未公開）

$ node podcast/tools/check-forecast-contracts.mjs ep46
PASS: 8 檔 === 計分母體 8 檔；四個 profile 各 2 檔

$ node podcast/tools/check-biaotai-scan-capability.mjs ep46
PASS: v5-q2-entry-r1-2026-08-14；①3／②2／③2／④2；③④全市場候選 3／10

$ node podcast/tools/check-production-receipt.mjs ep46
PASS: production receipt ep46 slot=fri

$ node podcast/tools/check-card-process.mjs ep46
PASS: 兩名獨立 reviewer 互讀 current-hash 原文、audited 7 筆，收據綁 final HTML hash

$ node podcast/tools/ep-deliverables.check-all.mjs ep46 --slot fri
FAIL: 2/26；未過為 audience-tone handoff（待錄音後）與奎叔本人 visual-signoff.json
其餘 24 關均 PASS 或正確判定不適用
```

補充：`check-roster-coverage.mjs` 的 legacy 掃描範圍不涵蓋 EP46；本集改由 capability、freeze、forecast contracts、published snapshot 與最後一頁卡面雙向集合 gate 驗證。

## D. 判斷類自審

- [x] 正式認錯：EP44 的「不會續漲」被 2026-08-07(Fri) 至 2026-08-14(Fri) 週報酬推翻；沒有拿星期五單日回檔洗掉整週失準。
- [x] 八檔完整開獎：長榮、華航、奇鋐、聯亞、百和、昇陽半導體、崇越、智伸科全部入表。
- [x] 最終裁定：華航 baseline 失準→主持人事後裁為平手；崇越 baseline 平手→主持人事後裁為中。兩筆都讓成績變好，口播與卡面均公開揭露。
- [x] 最終比分：0 大中／3 中／2 失準／3 平手；平手不進分母，命中率 `3 / (3 + 2) = 60.0%`。
- [x] 目標價段：把 sell-side 研究部、buy-side 客戶與交易所彙總帳戶分開；未從買賣超補寫實際交易者動機。
- [x] 持倉邊界：只報群聯認購權證再加碼、日月光投控認售權證早已全賣、宏捷科現股換成英業達現股；日期、張數、成本、損益與交易理由誠實留白。
- [x] 下週事件：使用完整日期／星期與台北時間；未預填尚未發布的數字。

## E. 四張卡親眼讀回

- [x] 01 封面：明分「本週雙買 5 檔是回顧」與「下週觀察 8 檔」，第一金不會被讀成 forward call。
- [x] 02 上週開獎：八列與 `0／3／2／3＝60.0%` 完整；明列華航失準→平手、崇越平手→中，兩筆皆為事後有利裁定。
- [x] 03 籌碼矩陣：標成「回顧 · ①＋②」，五檔含第一金，沒有冒充計分母體。
- [x] 04 四象限：Q1 聯強／旭隼；Q2 奇鋐／創意；Q3 群聯／義隆；Q4 辛耘／穎崴。第一金明列波動不足、不拿來賭發動；四格不再空白。
- [x] 兩名獨立 reviewer 均對 final stable hashes SIGN-OFF；四張 original、240px 與 contact view 無裁切、溢出或角色歧義。
- [ ] 奎叔本人視覺簽核：未簽，不由製作者或 agent 代簽。

## 尚未完成

1. 奎叔看過四張 PNG 後，才能建立 `visual-signoff.json`。
2. 尚未錄音，故沒有 audio binding、逐字稿與 shorts 挑段；`audience-tone-signoff.json` 也必須等錄音綁定與最終逐字稿後，才能由兩名 reviewer 對同一 review subject 完成 handoff，不會先做空簽。
3. `published-calls.json` 仍為本地 issuance snapshot：`published_at=null`、URLs／versions 空；未執行 `mark-published`，未 append Episode Ledger。
4. EP44 發布證明仍是 `url_claimed`，尚未完成外部逐張 readback；可作本集完整性開獎，不升格成已驗證的公開績效證明。
