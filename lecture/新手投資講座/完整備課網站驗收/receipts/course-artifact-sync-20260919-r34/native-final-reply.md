# R34 · 私人講稿同步到既有 Claude Artifact — 原生發布回執

日期：2026-09-19（五）台北 · session model：claude-fable-5-1 · effort high
（brief 指名 Opus 5；本 session 實際跑的是 Fable 5.1，同為 Opus-class，如實記錄。）

## 結果

**已發布、四路回讀去 wrapper 後與來源逐 byte 全等。** 同一個 Artifact，沒有建新的。

| 項目 | 值 |
|---|---|
| Artifact id | `145917dc-6c65-412d-a76b-b6b77d9a988a` |
| long / short | `https://claude.ai/code/artifact/145917dc-6c65-412d-a76b-b6b77d9a988a` / `https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm` |
| 發布前 read | Version 49 · `1789767768-3c4b` · owned by you · private · no contract pin · no capabilities |
| 發布後 | **Version 50 · `1789771826-9a8d`** |
| 未動 | sharing / title / icon / capabilities / contract（publish 只帶 url + file_path + label） |
| 來源 | 2198101 bytes · `5b9163b2d5d217ccbec5293ab6b08739f0d420fd90e882d6d113b1b57c1b7488`（與 brief 一致；本輪未改來源，git 乾淨） |

## 四路 readback

| lane | 形式 | body bytes / sha256 | 去 wrapper bytes / sha256 | byte-equal |
|---|---|---|---|---|
| A | long · 純讀 | 2198471 · `96322e02ee384254b8c0d28534578f3db90abd949ff09eca42ed6a0c38600f0a` | 2198101 · `5b9163b2…b7488` | EQUAL |
| B | short · 純讀 | 同上 | 同上 | EQUAL |
| C | long · path=index.html · out_dir=lanes/C | 同上 | 同上 | EQUAL |
| D | short · path=index.html · out_dir=lanes/D | 同上 | 同上 | EQUAL |

wrapper：前綴 355 bytes、後綴 15 bytes（`\n</body></html>`），來源 bytes 原封不動。
獨立性：A 讀完 mv 走、原路徑 `ls` 回 No such file；B 發前路徑不存在、發後重現（REGENERATED），再 mv 走。C/D 各自 out_dir。四份檔 4 個不同 inode。`cmp` 與 Python bytes 比對各四次 EQUAL。

## R20 區塊在 live body（lane A 去 wrapper 檔）

| 區塊 | live 命中 | v49 是否已有 |
|---|---|---|
| `id="full-90min-runbook"` | 1 | 有 |
| 候選籃子 `id="candidate-board"` + h3「對照講座門檻的條件候選籃子：五檔、五種必須成立的事」 | 1 / 1 · 表 8 列 | 有 |
| 七條線同層比較表 `id="seven-line-compare"` + h3「七條線排下來，結論只有兩句」 | 1 / 1 · 7 欄 × 7 列 | **本輪新上** |
| 三把尺七欄位表 `id="three-rulers-walkthrough"`，①–⑦ 七列（第⑦列「失效條件…」） | 1 · 1 表頭 + 7 列 | id 舊有，⑦ 列本輪新上 |
| 四桌實作記錄「印件 6｜四桌 × 三輪實作記錄」 | 1 · 11 欄 × 4 列 | **本輪新上** |
| `id="tiered-decision-table"` | 1 | **本輪新上** |

## 未驗／未達（不寫成完成）

- 真人計時彩排：未執行。live body 自己寫「真人計時彩排尚未執行」。
- 駁二現場投影：未驗。
- iPhone Safari 實機（含 375px）：未驗。
- 跨帳號 viewer：未驗。Artifact 仍 private，本輪未改 sharing。
- 三到五檔 40–50% 市場門檻：**未達**。live body 明寫只有緯創基準 47.05% 跨過 40%，華邦 39.30–40.41%、智邦 39.39% 壓線，且「本輪沒有『三到五檔兩三個月能達四成』已被證實這回事」。

## 檔案

`.tmp/course-artifact-sync-20260919-r34/`：`native-receipt.json`、`lane-verify.json`、本檔；`lanes/` 內四路 body 檔（laneA-long-pure / laneB-short-pure / C/index.html / D/index.html）、四份 `lane?.dewrap.html`、`pre-publish-v49.html` 與其 dewrap、`wrapper-prefix.bin`。
