# Artifact 發布收據

發布時間：2026-09-15(Tue)。動作：Claude 更新既有 private Artifact（未新建、未 Share）。

## 目標 Artifact

- URL：`https://claude.ai/code/artifact/145917dc-6c65-412d-a76b-b6b77d9a988a`
- 擁有者：使用者本人（owned by you）
- 公開狀態：**private**，本輪未執行任何 Share 動作
- publish 後回傳版本：**Version 9**，readback 顯示版本標記 `1789454712-a297`
- publish 呼叫回傳的短連結 `https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm` 是同一 Artifact 的短別名（回傳訊息明寫 Version 9，不是 Version 1），不是分裂出的新 Artifact；主要存取入口仍是上面那個 `145917dc` URL。

## 發布前置：Codex 驗收 PASS（使用者已授權更新）

- PASS 指定 HTML SHA-256：`090684538497ff591501a5e28507850b0b40fe22ccd1afbc9a00ecb13b7edf82`
- 本機檔案 `docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html` 發布前 sha256 核對：與上述完全一致。
- 讀 `codex-final-review.md`：15組UI／7組地圖配時選讀／6項舊稿保存通過、375px 手機四功能目視通過、電容詳卡已從 v8 恢復到折疊選讀、archive JSON／locked-data 與 v8 相等。
- 我方最後互審：F1（開場 HBM/NOR 誤植）、F2（功能≠毛利、擴產≠完工）、F3（宣布擴產措辭）三項最小修正逐句核對已落地；手機 2×2 網格、75/95 措辭、「四階段」殘句已清乾淨（改「四個並列功能問題」）；電容卡確認在 `#seg-reference`（不計入 75 分鐘）折疊保留，資料未刪。無新增異議。

## Publish 執行

- `Artifact publish`：`file_path` 指向上述本機 HTML、`url` 指向既有 `145917dc` Artifact，未動 favicon（沿用既有 📈）。
- 回傳確認：Published at Version 9。

## Readback 驗證

- 立即以 `Artifact read` 讀回同一 `145917dc` URL，完整 HTML（514KB）存到本機：
  - `.tmp/course-progressive-20260915/native-readback.html`
- 比對方式：readback 檔案外層多包了一層平台 skeleton（開頭 `<!doctype html><html><head>...<style>:root{color-scheme:light}...</style></head><body>` 前綴，結尾多一個 `</body></html>` 收尾）——這是 Artifact 平台固定包裝，不是內容變動。
- 用 Python 定位第二個 `<!doctype html>`（即原始教材內容起點）切出內層本體，去掉結尾多餘的 `</body></html>`，重新計算 sha256：
  - 內層本體 sha256：`090684538497ff591501a5e28507850b0b40fe22ccd1afbc9a00ecb13b7edf82`
  - 本機檔案 sha256：`090684538497ff591501a5e28507850b0b40fe22ccd1afbc9a00ecb13b7edf82`
  - **完全一致**，逐位元組比對（`inner == local`）為 True，兩者長度均 347,794 字元；UTF-8 本體為 526,006 bytes，讀回含平台外層為 526,376 bytes。此單位由 Codex 讀回核對後校正。
- 結論：**publish 成功、readback 內容與本機來源逐位元組相同，沒有平台轉存造成的內容漂移**（除了預期中、每次都會出現的固定 skeleton 包裝）。

## 未做的事

- 未 Share（工具回傳 Artifact 維持 private；本輪未測試其他帳號存取）。
- 未 pin。
- 未 commit／push 任何 git 變更（Claude 負責本機 HTML、同一 Artifact 與 `.tmp/` 工作檔；Codex 另外同步入口、索引與驗收文件）。
- 未修改公開招生物料、VM、持倉看板。

Codex 已完成讀回版15組UI與7組地圖檢查，全部通過；收到Claude完整最終回覆後以 /exit 正常退出，CLI exit 0。本輪未在登入後原生viewer逐項點擊。
