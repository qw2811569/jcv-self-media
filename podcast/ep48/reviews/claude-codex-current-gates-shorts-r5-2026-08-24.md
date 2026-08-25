# EP48 current gates / shorts R5

Scope：只複核 Claude R4 後的兩個 delta：`weekly_event_review` 成績單 gate 同類字形，以及 shorts #2 ASR／時長修正。R4 已通過且未變的卡面／載體結論沿用其 current bytes；本檔重新釘住所有會受這兩個 delta 影響的 subject。不得讀成主持人發布簽核或整集 Podcast audience/tone PASS。

## Current subject

- R4 historical review：`9a24b5f1d46d2eb5f929a73660167bf278b19db960cf461552c7dee0c44cf4bb`
- event gate：`3b64e084c9f934e83d5f5086e7dac18424e9069a9925be8e0c0b1c06c867bff7`
- event gate tests：`ee7c4f78e043b94a20d1ab0b95b8738a092c48203f5ed2ee0b0289e8140d7eaa`
- event HTML（應不變）：`183adf771d9530ce059c586b375d4b5fe1af69d1b04a270d07563c45c9e0911c`
- weekly HTML（應不變）：`610667e4f4aa3190b92413dc9887a3ba42e42b086d75e5e58514e69c1c16c2e8`
- card render receipt（gate 指紋更新後重 render／重錄）：`1a976500a1000a59a4c5bf6768408cc888766cbbfc27bc52ba3df4ebb4669643`
- shorts selection：`6f76338e7a6a0109cb36ce8e678ec9e676cef0b9def19a060e134d941a272947`
- shorts annotated transcript：`af038f5021b0a15978fd176744d1d2c3660173611133b83883e5828f098f9d1e`
- shorts render receipt：`08eb81fb063c2a27cf991c767117cde7541789b495e1f8351ca37bd75409e270`
- shorts decision history：`f6e7dc6ac2dc7378d431931c4baa16fe7939ef164c67e7c55b0ce507b53f0538`
- shorts policy：`f9f57ad5af110ea5e0fed8daa551bb71b2f0c9856861446656ea8f8ca6cf64c8`
- short-video canonical：`792fb3a1ef502cffd4cd1c239c11b4ec84e66e5c9755805bec158d6f9872e5ca`
- shorts tests：`120c414a7ab84d56f59a1696ad4af4c47a18434249bfcc19e3ee6c865bd55561`
- recording binding：`919e936b65c4bc7a8ab54db142e87f380da2a63c688352b27a953e4670dacdbb`
- MP3：`65906f8c11d9d198587202a4fcc999bfd352aa1909faa657490fd6d4b37b99b7`
- SRT：`fc229b884285f194ed46865591b6adb18a34353bd882ff712e0cffcff63a5039`

## Codex current review

REVIEWER: Codex

1. **event gate class closure PASS**：公開 editorial 文案進 gate 前先 NFKC 並移除 Cf；`3/5／３／５／3 比 2／３ 比 ２／三比二／九比三／五分之三` 均 fail closed，`三家公司比去年多兩成／百分之三／第 3 頁共 5 頁` 不誤殺。renderer 自動產生的 `3/5` 頁碼不在 editorial gate surface；兩組未發布卡重 render 後 HTML／10 PNG hashes 不變，14 張 current pixels 已以新 gate 指紋重錄 receipt。
2. **shorts #2 current PASS**：formal window 仍是 19:51.93–21:03.93。cue 410–413 完整保留四格；cue 415–417 恢復後，扣平手的分母、3 中／2 失準與 60% 口播連續；無法確認原話的 cue 423 整句剪除，沒有臆造字幕。成品由 60 秒增至 63 秒。
3. **R3 blockers 仍關閉 PASS**：起點仍 cue 409，沒有 cue 407「不像」語意反轉；終點仍 cue 453，cue 454–459 及 3443 持倉句全在片段外。題目、完整四格 outro 與非投資建議不變。
4. **typed policy consistency PASS**：canonical 的「五型／六型」已統一為七型，並新增 typed policy 與 canonical 列舉數量一致的 test。EP48 check／render PASS，shorts suites 39/39，EP47 v2 check／render 回歸 PASS。
5. **recording chain PASS／主持人仍 pending**：兩組 card adaptation revision 2 已 append-only 記錄；`bind-recording --verify` PASS。Podcast MP3／SRT 未改；`host_decision.status=pending`，本 review 不代簽主持人。

CODEX-DECISION: PASS

## Claude current review

REVIEWER: Claude

驗證環境（鐵律 18）：Darwin 25.4.0 · node v24.13.1 · ffmpeg 8.1.1（`/opt/homebrew/bin/ffmpeg`，已 export PATH 與 receipt 同解碼環境）。全程唯讀，除本檔一行 REVIEWER 與內文外零寫入；未 render（`.tmp/hostile-gate-test.mjs` 只在記憶體跑 mutation、跑完即刪、未落地任何 artifact）、未 commit、未 push、未 publish、未代簽主持人。

**1. Current subject 16 項 SHA 全部重算 — 16/16 exact 相符，無一自行更新 expected**：R4 review 檔 `9a24b5f1…`、event gate `3b64e084…`、event gate tests `ee7c4f78…`、event HTML `183adf77…`（與 R4 相同，未變）、weekly HTML `610667e4…`（與 R4 相同，未變）、card render receipt `1a976500…`、shorts selection `6f76338e…`、shorts annotated transcript `af038f50…`、shorts render receipt `08eb81fb…`、shorts decision history `f6e7dc6a…`、shorts policy `f9f57ad5…`、short-video canonical `792fb3a1…`、shorts tests（`check-shorts.test.mjs` 單檔）`120c414a…`、recording binding `919e936b…`、MP3 `65906f8c…`、SRT `fc229b88…`。全部與本檔宣告 exact 相符。

必跑指令全部本機實跑：`node --test tools/lib/weekly-taiwan-watch.test.mjs` → 33/33 pass；`check-weekly-taiwan-watch.mjs ep48 --stage release` → PASS（2 組／10 張）；`check-card-source-alignment.mjs ep48` → PASS（source 6 份／HTML 3 份／renderer 指紋／卡圖 14 張 `ffmpeg_rgba_pixels` 全部與出圖時一致）；`check-shorts.mjs ep48` → PASS（2 支）；`render-shorts.mjs ep48 --check` → PASS；`node --test tools/check-shorts.test.mjs tools/render-shorts.test.mjs tools/lib/shorts-candidates.test.mjs` → 39/39 pass；`check-shorts.mjs ep47` → PASS（3 支 v2 legacy 未假紅）；`render-shorts.mjs ep47 --check` → PASS；`bind-recording.mjs ep48 --verify` → PASS（兩組 revision 2、reviewers Claude／Codex、音檔與錄音當時稿件仍 exact，僅 ⚠ 主持人未簽核，不是 FAIL）。

**2. Event gate hostile mutation — NFKC + 中文數字比分 class 已真正關閉，PASS**：不用 fixture，直接對 current `ep48/上週大小事開獎` 走 `loadWeeklyTaiwanWatch` deep clone → 改 `editorial.slots[0].watch` → `validateWeeklyTaiwanWatchInputs` 在記憶體跑，零檔案寫入；baseline（未改動）先驗 PASS。七個成績單比分全部 fail closed：`3/5`、`３／５`（全形）、`3 比 2`、`３ 比 ２`（全形）、`三比二`、`九比三`、`五分之三`，訊息全部是同一支「不得用開獎、命中、勝率或其他輸贏框架」——這正是 R4 我點名的中文數字比分破口，`weekly-taiwan-watch.mjs:47` 的 `EVENT_REVIEW_SCORE_NUMBER` 現在確實吃 `[零〇一二三四五六七八九十兩]+`，配合 `normalizePolicyCopy`（`:194-196`）先 NFKC 再比對，全形數字與零寬字元都先被正規化，root cause 补上而非新增列舉。三個一般比較句／百分比不誤殺：「三家公司比去年多兩成」「百分之三的漲幅不算異常」「第 3 頁共 5 頁的資料仍待更新」都 PASS（見上方 mutation script 輸出）。renderer 自己產生的 `1/5`～`5/5` 頁碼是 `check-weekly-taiwan-watch.mjs` 輸出裡的清單前綴，不是 editorial 欄位，不在本 gate 掃描 surface 內，未被誤擋也不該被擋。event／weekly 卡 HTML bytes（`183adf77…`／`610667e4…`）與 R4 完全相同，代表這次 gate 收緊沒有改動任何一格 current 公開文案——收緊只是把「下一次寫卡」的破口堵住。`card-render-receipt.json` 重算得 `1a976500a1000a59a4c5bf6768408cc888766cbbfc27bc52ba3df4ebb4669643`，與本檔宣告及 brief 要求的值完全一致；`check-card-source-alignment.mjs` 在 decoded pixel 層級 PASS。

**3. shorts #2 逐 cue 核對 — 與 shorts.json／annotated transcript 完全吻合，PASS**：對照 `ep48/ep48-逐字稿-標註版.md` 與 `ep48/transcript-timing.json`：cue409（19:51.93「那這八檔的結果呢」）起，cue410–413（「其實是零個大中」「三個中」「然後兩個失準」（answer_cue=412 對得上）「然後三個平手」）四格完整保留，不在 `cuts[]`；cue415–417（19:59.93「就是分別是」／20:00.93「三個中」／20:02.93「兩個失準」）確認已恢復，讓「扣掉平手不算的話呢」直接接回「3 中／2 失準」與 20:04.93「命中率只有六成」的原口播，語意連續無跳接；cue421–423（20:09.93–20:11.93「因為奇鋐／其實／上禮拜在用進去的時候」）在標註版中以刪除線整句劃除，`caption_overrides` 只列 445／451／452 三筆，421–423 沒有任何替代字幕，確認是整句剪除而非臆測補字；cue431–435 同樣整句刪除線劃除，`cuts[]` 亦列出 431–435，與標註版一致。片段收在 cue453（21:02.93「這判斷是失準」），`shorts-render-receipt.json` 的 `end_quote` 與此完全相符；cue454–459 全在片段外，其中 cue455–459 是 3443 持倉句（「但我是開心的」…「就是我要先離場嘛」）確認在 `## 這裡結束` 標記之後。`raw_seconds 72 − cut_seconds 9 = final_seconds 63`，與 `render-shorts.mjs --check` 的「原窗 72s − 刪 9s = 成品 63s」輸出一致。段落連貫性：cue409–417 給出完整戰績（0 大中／3 中／2 失準／3 平手，扣平手後 3 中 2 失準六成），cue436 起（「奇鋐跟創意他在同一格嘛」）帶出判準（已發動別追高），cue445／451／452 給出 10.79%／2.47%／3.73pp 的具體數字，cue467「判斷是中的」與 cue472「這判斷是失準」收在同一組對比上，直接支撐標題「八檔裡，跌的那檔才叫說對」——奇鋐跌了才是判準對的那檔，創意漲了才是失準的那檔，題文一致、不需要片段外脈絡。

**4. Canonical 型別數量與 typed policy 一致；EP47 legacy 仍 pass**：`tools/shorts-policy.json.types` 7 項；`short-video-tagging.md` 已改為「優先七型」並列出全部七項，不再是 R4 抓到的「六型」誤植；`tools/check-shorts.test.mjs:182-187` 新增專門 test 鎖 `policy.types.length === 7` 且 canonical 文字必須含「必須是七型之一」與完整七型列舉，防止未來加型別又漏改文案。`check-shorts.mjs:78` 的 `TYPES` 直接讀 `policy.types` 當唯一 source，checker／canonical／test 三邊同步。EP47（`render-shorts.mjs:190` 依 episode 分流讀 `legacy_v2_policy_sha256`）check／render 仍各自 PASS，3 支 v2 母帶 cue 格式未受影響。

**5. Recording binding — 兩組 revision 2 current，MP3／SRT 未改，主持人未代簽**：`bind-recording.mjs ep48 --verify` 整體 PASS（非 R4 當時的 FAIL；ledger 缺口已補齊）：「上週大小事開獎」「每週台股大小事」兩組都顯示「revision 2 — semantic_adaptation_not_verbatim — reviewers: Claude、Codex」，「音檔一致 ep48/EP48-MP3.mp3」且「錄音當時的稿件、非轉譯 targets 與音檔仍 exact」；唯一 ⚠ 是「沒有主持人 sign-off」，屬誠實揭露不是失敗。`recording-binding.json.signed_off_by` 仍 `null`。`shorts-decision-history.json.decisions[1].host_decision.status` 仍 `"pending"`（`decided_by: null`、`decided_at: null`），我沒有代簽、沒有把 Codex 的 editorial 裁定寫成主持人決定。

**6. 射程邊界**：本 R5 PASS 只涵蓋 current 兩組卡的規範 gate（含新收緊的中文數字比分 class）與兩支 shorts 的 cue／時長修正，**不等於**：整集 Podcast audience/tone handoff PASS、Notion 或 MP4 成品已完成、主持人已核准兩支短影音發布。R4 記錄的兩個碎項（cue442「用進去」ASR 破字未修、canonical 舊「六型」誤植）——ASR 破句已以 whole-cue cut 解決，canonical 誤植也已修；兩個 R4 碎項本輪都關閉。

CLAUDE-DECISION: PASS
