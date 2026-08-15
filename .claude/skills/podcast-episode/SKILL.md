---
name: podcast-episode
description: 韭菜之聲 Podcast 的企劃、研究、口播稿、音檔、逐字稿、Notion、圖卡與短影音入口。用戶提到 podcast、韭菜之聲、EP 集數、口播稿、音檔剪輯、逐字稿、圖卡或短影音時必用；先建立受眾 brief，再依工作類型讀現行 canonical，禁止套用外部舊四段模板。
---

# 韭菜之聲 · Podcast episode router

本檔只管觸發與工序，不複製內容規範。內容 repo root 下的唯一入口是
[`podcast/INDEX.md`](../../../podcast/INDEX.md)；完整單集走
[`podcast/EPISODE-PLAYBOOK.md`](../../../podcast/EPISODE-PLAYBOOK.md)。

## 每次都先做

1. cwd 切到本 repo 的 `podcast/`。
2. 完整讀 `INDEX.md`、`audience-and-tone.md` 與 `voice-profile-奎叔.md`。
3. 依工作類型再讀：
   - 完整單集／企劃／研究／稿／上架：`EPISODE-PLAYBOOK.md`、`ep-planning-checklist.md`、`production-guideline.md`。
   - 圖卡：再讀 `card-format-system.md`；固定系列 role lock 優先。
   - 短影音：再讀 `short-video-tagging.md`；只能從實際錄音／逐字稿挑段，不另寫一段冒充原音。
   - 單純音檔診斷／剪輯：保留原始母帶，先唯讀驗證，再依 `production-guideline.md` 的音檔邊界處理。
4. repo canonical 與外部／全域 skill 衝突時，repo canonical 贏。不得使用過時的四段節目模板。

## EP46 起的 audience/tone preflight

任何寫稿、出卡、挑短影音或派 reviewer 前，該集必須有 `ep<N>/audience-brief.json`：

```bash
node tools/check-audience-tone.mjs ep<N> --init-brief   # 只在檔案不存在時；拒絕覆寫
# 填完 audience-and-tone.md §11 的內容與條件題
node tools/check-audience-tone.mjs ep<N> --phase brief
```

`PASS` 以前不得開始公開文案。Brief 至少要鎖定 entry state、具名主角、真衝突、一句答案、新觀眾最低背景、兩筆證據、股票／財務 payoff、下一個公開驗證點，以及 OBSERVED／INFERRED／UNKNOWN／禁止推論。績效或估值題必打開相應條件欄；不適用要寫理由，不能塞假資料。

派給 Claude／Codex／Qwen 的所有 brief 都要附 `ep<N>/audience-brief.json` 原檔路徑。Reviewer 必讀原檔與彼此原文，具名 concede／refute；「不要 solo」不接受 hub-and-spoke 轉述或代簽。

## 圖卡不是另外一條線

- 每組卡先回答 brief 的主角、衝突、股票／財務 payoff 與 next checkpoint，再決定版型。
- 每次都讀 `card-format-system.md`，並以 1080 原圖和 240px 縮圖實看；末頁深色、固定系列頁序與 color rhythm 依該檔 live gate。
- EP46 起的 `card-process-receipt.json` 每個 scope 都必須 audit `audience-and-tone.md`、`voice-profile-奎叔.md`、`card-format-system.md` 與本集 `audience-brief.json`，並填 `CARD-AUD-01` 與 `CARD-COVER-02`。後者要逐字留下 current 主標、具體錨點、觀眾問題與被淘汰的平淡候選；只跑 renderer／linter 或只列 reviewer 名字，不算文案或風格審核。

## Final exit

EP46 起，公開稿與卡都定版後建立一次簽核範本：

```bash
node tools/check-audience-tone.mjs ep<N> --init-signoff
# 兩名 reviewer 依 tools/audience-tone-review.template.md 各寫 initial 原文
# 互讀對方 frozen initial SHA，再各寫 Concede／Refute／具名 sign-off
# 填每個 gate 的 finding 與 current artifact 內找得到的 quote anchor
node tools/check-audience-tone.mjs ep<N> --phase handoff
```

這關會綁 `audience-brief.json`、`draft.md`、`title-and-description.md`、最終逐字稿／SRT、caption、shorts 與所有 HTML，也會解析 `recording-binding.json` 重算本集音檔與 draft／title SHA。任一檔或音檔改動，簽核立即失效。只在 JSON 填兩個名字不算互審；initial/cross-review 必須是帶 current `REVIEW_SUBJECT_SHA256` 的獨立原文，且 `Concede`／`Refute` 不得空白。接著仍要跑 `EPISODE-PLAYBOOK.md §9` 與 `handoff-gate.md` 的其他資料、視覺、音檔與交付 gate。

不得把「schema PASS」說成文案自然。只有兩位 reviewer 都看過 current 成品、逐項留下可核 anchors，才可說 audience/tone review 完成。
