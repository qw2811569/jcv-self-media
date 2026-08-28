---
name: podcast-episode
description: 韭菜之聲 Podcast 的企劃、研究、口播稿、音檔、逐字稿、Notion、圖卡與短影音入口。用戶說「現在開始做 Podcast／現在開始做Podcast」或「錄完了該收尾」時必用並啟動雙模型對應 lane；提到 podcast、韭菜之聲、EP 集數、口播稿、音檔剪輯、逐字稿、圖卡或短影音時也必用。先讓兩模型獨立研究、辯論並選定可反駁主張，再建立受眾 brief；禁止套用外部舊四段模板。
---

# 韭菜之聲 · Podcast episode router

本檔只管觸發與工序，不複製內容規範。內容 repo root 下的唯一入口是
[`podcast/INDEX.md`](../../../podcast/INDEX.md)；完整單集走
[`podcast/episode-workflow.md`](../../../podcast/episode-workflow.md) 的週三／週五總覽與
[`podcast/EPISODE-PLAYBOOK.md`](../../../podcast/EPISODE-PLAYBOOK.md) 的細部 gates。

## 日常雙模型入口

- 「現在開始做 Podcast」（有無空格皆同）＝自行判定 active episode、錄音日與集型，啟動 Codex＋Claude 的錄前 lane，做到可直接錄音。若 active 已有錄音，先依 `EPISODE-PLAYBOOK.md §1` 用 Firstory 官方 RSS 的單集 item 查公開證據；已上架就由本句完成本機 status 對帳再開下一集，尚未上架就停，不重寫舊稿。
- 「錄完了，該收尾」（有無逗號／句號皆同）＝先處理 current 錄音 binding：檔案不存在才建立，已存在只准 `--verify`，失敗就停且不得重綁。接著啟動 Codex＋Claude 的錄後 lane，做到可簽核發佈；實際發佈仍須使用者當次明示。本地收尾不冒充已上架，日後由第一句查公開證據並完成狀態對帳。

兩句都不要求使用者補 EP 編號、星期別、模型名稱或流程參數。只有 registry、日期或錄音歸屬真的互相衝突時才回 `BLOCKED`，不得把本可由 current artifact 判斷的資訊反問使用者。完整判定與證據出口依 `EPISODE-PLAYBOOK.md §1`。

## 每次都先做

1. cwd 切到本 repo 的 `podcast/`，讀 `INDEX.md` 與 `episode-workflow.md`。
2. 選題／研究 lane 只先讀 `editorial-method.md`、前 1–2 集實際逐字稿、上個同型集與本次原始來源。先由 Codex 與 Claude 各自研究，不把整套口吻、圖卡與發布規範倒進發散階段。
3. 選完 `ep<N>/editorial-thesis.md` 後，公開寫作 lane 再完整讀 `audience-and-tone.md`、`voice-profile-奎叔.md`、`EPISODE-PLAYBOOK.md`、`ep-planning-checklist.md` 與 `production-guideline.md`。
4. 圖卡再讀 `card-format-system.md`；短影音再讀 `short-video-tagging.md`；單純音檔診斷／剪輯保留原始母帶，先唯讀驗證。
5. repo canonical 與外部／全域 skill 衝突時，repo canonical 贏。不得使用過時的四段節目模板。

## 主張選完後的 audience/tone preflight

獨立研究 memo 與 thesis 選擇不需 audience brief，也不受它預選答案。主張已寫入 `ep<N>/editorial-thesis.md` 後，任何公開稿、出卡、挑短影音或派公開成品 reviewer 前，才建 `ep<N>/audience-brief.json`：

```bash
node tools/check-audience-tone.mjs ep<N> --init-brief   # 只在檔案不存在時；拒絕覆寫
# 填完 audience-and-tone.md §11 的內容與條件題
```

Brief 是把已選主張翻成聽眾能跟上的編輯合約，不是研究發散工具；它不得把 thesis 的具名標的、資金替代或失效條件講軟。錄前 `check-recording-ready.mjs` 只驗它是有效 object 且晚於 thesis；會掃圖卡／shorts 的完整 audience checker 留到 final handoff。

研究派工附原始來源範圍與 `editorial-method.md`，不附對方結論。主張選完後的寫稿／review brief 才附 `editorial-thesis.md` 與 `audience-brief.json`。

## EP50 起的錄前研究室

錄音與發佈是兩條 lane。錄音前先整理舊主張：週三只做中場更新、不計分結案，週五才逐條正式開獎；再完成兩份獨立研究 memo、一輪辯論、`editorial-thesis.md`、audience brief、research、rundown 與 draft。標題敘述、圖卡、shorts、完整排名、逐字稿、visual signoff、音檔綁定與 handoff 都不得倒灌成錄音 blocker。

T−1 依 `EPISODE-PLAYBOOK.md §P4` 核對 registry，同時開始廣搜事件、法說、上下游與前次公開主張。Friday 的開獎裁決仍先補齊，但不拿九檔追蹤清單當新選題母體。

Codex 與 Claude 各自讀原始來源，分別寫 `ep<N>/research-codex.md` 與 `ep<N>/research-claude.md`，交件前不讀對方結論。交換後在 `ep<N>/editorial-debate.md` 各做一次 concede／refute，然後必須選一個主張，用 5–10 句白話寫入 `ep<N>/editorial-thesis.md`。不建新的語意 JSON schema；`insight-spine.json` 如仍為錄後發布 gate 所需，它只是事後可追溯收據，不是研究或寫稿的上游。

```bash
# Friday 的 recording lane 只結算舊主張；Wednesday 不需要跑。廣搜與 market pack 可另在背景做，不是錄音門
node tools/run-slot.mjs --episode auto --lane recording \
  --week <交易週任一日> --baseline <上週五 ISO> --end <本集交易日 ISO>

# 主張必須早於 audience brief、rundown 與 draft
node tools/check-recording-ready.mjs ep<N>
```

第一段是預設 30–45 秒、硬上限 3 分鐘的市場劇本，口播最多三個必要數字。沒有 thesis 相關結構變化就縮成一句答案＋驗證點；只有市場結構本身是證據時才延長。默認用最新一個完整、已驗證的交易日，一次講明 as-of；不等當日 T86，不把 17:15 refresh 或六點盤後資料當錄音條件。當日 delta 只在改變主張、標的排序或失效條件時入稿。

內容先找一個可反駁主張，再讓事件、前次判斷、產業鏈與下週 checkpoint 服務它。只是背景的內容不展開；圖卡與 companion carousel 的頁數與 role lock 仍依原 canonical。

## 圖卡不是另一份受眾真相

- 每組卡先回答 brief 的主角、衝突、股票／財務 payoff 與 next checkpoint，再決定版型。
- EP48 起，只要 `planned_outputs` 含 `carousel`，`carousel_scopes[]` 必須逐一覆蓋每個 current 最上層系列目錄，明文選 `audience_binding: "episode"` 或 `"override"`；實際已有 HTML／HTM／PNG／JPG 卡面卻漏寫 `planned_outputs: carousel` 也直接 BLOCK。缺一組不得把忘填當成沿用，carousel 也不得散在 episode root。override 的四欄逐欄都要非空且與 episode 層實質不同；`audience_version`、`primary_entry_state`、`canonical_refs` 永遠留在 episode 層。
- 每次都讀 `card-format-system.md`，並以 1080 原圖和 240px 縮圖實看；末頁深色、固定系列頁序與 color rhythm 依該檔 live gate。
- EP46 起的 `card-process-receipt.json` 每個 scope 都必須 audit `audience-and-tone.md`、`voice-profile-奎叔.md`、`card-format-system.md` 與本集 `audience-brief.json`，並填 `CARD-AUD-01` 與 `CARD-COVER-02`。後者要逐字留下 current 主標、具體錨點、觀眾問題與被淘汰的平淡候選；只跑 renderer／linter 或只列 reviewer 名字，不算文案或風格審核。

## Final exit

EP46 起，公開稿與卡都定版後建立一次簽核範本：

```bash
# EP46–49 legacy 仍跑 check-insight-spine --transcript；EP50+ 不得把它當錄前上游
node tools/check-audience-tone.mjs ep<N> --init-signoff
# 兩名 reviewer 依 tools/audience-tone-review.template.md 各寫 initial 原文
# 互讀對方 frozen initial SHA，再各寫 Concede／Refute／具名 sign-off
# 填每個 gate 的 finding 與 current artifact 內找得到的 quote anchor
node tools/check-audience-tone.mjs ep<N> --phase handoff
```

這關會綁 `audience-brief.json`、`draft.md`、`title-and-description.md`、最終逐字稿／SRT、caption、shorts 與所有 HTML，也會解析 `recording-binding.json` 重算本集音檔與 draft／title SHA。任一檔或音檔改動，簽核立即失效。只在 JSON 填兩個名字不算互審；initial/cross-review 必須是帶 current `REVIEW_SUBJECT_SHA256` 的獨立原文，且 `Concede`／`Refute` 不得空白。接著仍要跑 `EPISODE-PLAYBOOK.md §9` 與 `handoff-gate.md` 的其他資料、視覺、音檔與交付 gate。

不得把「schema PASS」說成文案自然。只有兩位 reviewer 都看過 current 成品、逐項留下可核 anchors，才可說 audience/tone review 完成。
