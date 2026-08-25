---
name: podcast-episode
description: 韭菜之聲 Podcast 的企劃、研究、口播稿、音檔、逐字稿、Notion、圖卡與短影音入口。用戶說「現在開始做 Podcast／現在開始做Podcast」或「錄完了該收尾」時必用並啟動雙模型對應 lane；提到 podcast、韭菜之聲、EP 集數、口播稿、音檔剪輯、逐字稿、圖卡或短影音時也必用。先建立受眾 brief，再依工作類型讀現行 canonical，禁止套用外部舊四段模板。
---

# 韭菜之聲 · Podcast episode router

本檔只管觸發與工序，不複製內容規範。內容 repo root 下的唯一入口是
[`podcast/INDEX.md`](../../../podcast/INDEX.md)；完整單集走
[`podcast/EPISODE-PLAYBOOK.md`](../../../podcast/EPISODE-PLAYBOOK.md)。

## 日常雙模型入口

- 「現在開始做 Podcast」（有無空格皆同）＝自行判定 active episode、錄音日與集型，啟動 Codex＋Claude 的錄前 lane，做到可直接錄音。若 active 已有錄音，先依 `EPISODE-PLAYBOOK.md §1` 用 Firstory 官方 RSS 的單集 item 查公開證據；已上架就由本句完成本機 status 對帳再開下一集，尚未上架就停，不重寫舊稿。
- 「錄完了，該收尾」（有無逗號／句號皆同）＝先處理 current 錄音 binding：檔案不存在才建立，已存在只准 `--verify`，失敗就停且不得重綁。接著啟動 Codex＋Claude 的錄後 lane，做到可簽核發佈；實際發佈仍須使用者當次明示。本地收尾不冒充已上架，日後由第一句查公開證據並完成狀態對帳。

兩句都不要求使用者補 EP 編號、星期別、模型名稱或流程參數。只有 registry、日期或錄音歸屬真的互相衝突時才回 `BLOCKED`，不得把本可由 current artifact 判斷的資訊反問使用者。完整判定與證據出口依 `EPISODE-PLAYBOOK.md §1`。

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

## EP49 起的錄音快速路徑

錄音與發佈是兩條 lane。錄音前只處理 recording data、audience brief、research、觀點骨架、rundown、draft 與 title；圖卡、shorts、最終個股 selection、逐字稿、visual signoff、音檔綁定與 handoff 都在錄音後，任何一項紅都不得倒灌成錄音 blocker。

T−1 必須先照 `EPISODE-PLAYBOOK.md §P4` 跑 `rollover-episode-registry.mjs --dry-run`，readback 正確後才真正 rollover，再唯讀核對 registry 三欄；T−1 不跑 `check-active-episode-date.mjs`。該 gate 只在 target air date 當天由 15:01 scheduler／錄音 lane 執行。`--episode auto` 不會自行推下一集；日期不符時 scheduler 會在任何 producer 前 fail closed，禁止重跑舊集。

Friday EP49+ 必須在 T−1 先跑 `node tools/init-reveal-adjudication.mjs ep<N>` 並由 owner 補事後裁決；scheduler 不替主持人發明 ruling，缺檔會 fail closed。

```bash
# Wed／Fri 15:01 的 scheduler 也先跑這條
node tools/run-slot.mjs --episode auto --lane recording \
  --week <交易週任一日> --baseline <上週五 ISO> --end <本集交易日 ISO>

# audience brief 與 research 齊後建立 spine；先填完並由另一模型 review
node tools/check-insight-spine.mjs ep<N> --init
# reviewer 寫 strongest objection＋PASS/REVISE；PASS 後才寫／重產 rundown、draft，must_say 必須入稿
# reviewer 若在 draft 後改 spine，必須再產 draft R2，確保稿件 mtime 晚於 final spine
node tools/check-insight-spine.mjs ep<N>

# 錄前唯一出口：READY=0、REVIEW_REQUIRED=3、BLOCKED=1
node tools/check-recording-ready.mjs ep<N>
```

`insight-spine.json` 不重抄 audience brief：衝突、答案、股票 payoff 與 checkpoint 只能引用 current brief 的 JSON pointer。來源不得含本集逐字稿／SRT／音檔／錄後修正，spine 必須早於 rundown／draft。正常順序是 spine R1 → 另一模型一個 strongest objection → spine lock → rundown／draft R1 → gate；20 分鐘逾時就換手。這是錄音 seam 對三方完整互審的明示例外，錄後 final handoff 仍照原規則。

錄音用 `recording-market-pack.json` 分開保存 `price_as_of`／`institutional_as_of`。T86 逾時時可以保留當日價格、法人退上一完整日，但 gate 必須回 `REVIEW_REQUIRED`，且稿內明示 as-of；不得把前一日法人貼成當日資料。17:30 應拿到錄音判定，18:00 錄音。錄音日禁止新增 runner／schema／migration；修工具留到錄後。

內容先找一個可反駁主張，再讓「下個交易週事件／前次事件的個股或族群影響判斷／下週族群方向」三帶服務它。只是背景的內容不展開；`每週台股大小事` 等非 role-locked companion carousel 可做 0–N 頁、不硬湊，Friday `core4`／Wednesday 固定角色仍照 manifest。Podcast 可用第一人稱口語，圖卡改成品牌判斷語氣。

## 圖卡不是另一份受眾真相

- 每組卡先回答 brief 的主角、衝突、股票／財務 payoff 與 next checkpoint，再決定版型。
- 每次都讀 `card-format-system.md`，並以 1080 原圖和 240px 縮圖實看；末頁深色、固定系列頁序與 color rhythm 依該檔 live gate。
- EP46 起的 `card-process-receipt.json` 每個 scope 都必須 audit `audience-and-tone.md`、`voice-profile-奎叔.md`、`card-format-system.md` 與本集 `audience-brief.json`，並填 `CARD-AUD-01` 與 `CARD-COVER-02`。後者要逐字留下 current 主標、具體錨點、觀眾問題與被淘汰的平淡候選；只跑 renderer／linter 或只列 reviewer 名字，不算文案或風格審核。

## Final exit

EP46 起，公開稿與卡都定版後建立一次簽核範本：

```bash
node tools/check-insight-spine.mjs ep<N> --transcript ep<N>/<final逐字稿>
node tools/check-audience-tone.mjs ep<N> --init-signoff
# 兩名 reviewer 依 tools/audience-tone-review.template.md 各寫 initial 原文
# 互讀對方 frozen initial SHA，再各寫 Concede／Refute／具名 sign-off
# 填每個 gate 的 finding 與 current artifact 內找得到的 quote anchor
node tools/check-audience-tone.mjs ep<N> --phase handoff
```

這關會綁 `audience-brief.json`、`draft.md`、`title-and-description.md`、最終逐字稿／SRT、caption、shorts 與所有 HTML，也會解析 `recording-binding.json` 重算本集音檔與 draft／title SHA。任一檔或音檔改動，簽核立即失效。只在 JSON 填兩個名字不算互審；initial/cross-review 必須是帶 current `REVIEW_SUBJECT_SHA256` 的獨立原文，且 `Concede`／`Refute` 不得空白。接著仍要跑 `EPISODE-PLAYBOOK.md §9` 與 `handoff-gate.md` 的其他資料、視覺、音檔與交付 gate。

不得把「schema PASS」說成文案自然。只有兩位 reviewer 都看過 current 成品、逐項留下可核 anchors，才可說 audience/tone review 完成。
