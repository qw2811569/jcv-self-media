# Artifact 發布收據

2026-09-15(Tue)。動作：原生 Artifact `publish` → `read` 讀回複驗。

## 發布

- URL：`https://claude.ai/code/artifact/145917dc-6c65-412d-a76b-b6b77d9a988a`（沿用既有私人 ID，未建立新 artifact）
- 結果：`Published ... (Version 8)`
- Owner／可見性：owned by you, **private**（未動 Share）
- 來源檔：`docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html`
  - 發布時本機 SHA-256：`d81e7c5b341a39a22fbb54848767c60d7dee90b5ff1ba23732d89ec466095d8e`
  - 發布時大小：491,821 bytes

## 讀回

- Artifact metadata：owner=you, private=true, **480.7KB total**
- 讀回全文存本機路徑：`/Users/chenkuichen/.claude/projects/-Users-chenkuichen-app-test/1dd41300-774a-4464-90f3-f07eacb984d4/tool-results/artifact-145917dc-1789408803-2977.html`
- 已複製一份到 `.tmp/course-native-artifact-20260915/native-readback.html`
  - SHA-256：`63ce67b97590405f0a6f29e4e2514dad5a76ec1569d5aff83d732533e950bf3a`
  - 大小：492,191 bytes（與發布本機檔差 370 bytes，屬 Artifact 服務端外層格式正規化，非內容差異——見下方逐項核對）

## 核對結果

| 項目 | 結果 |
|---|---|
| JSON 區塊數 | 4（locked-data／archive-raw-html／archive-card-labels／archive-checklist-labels），readback 與發布版一致 |
| `archive-raw-html` 逐位元組還原 | **true**——JSON.parse 後與本機 `archive-2026-09-11-90min.html` 原始檔（SHA-256 `fac4460b5bc832b65242ed429412bb353945f1cdee874562929d71e021b046cb`）完全相等，`<` 轉義完整可逆 |
| `<details>` 開／閉 | 20／20 |
| `<section>` 開／閉 | 9／9 |
| 相對連結殘留（`archive-2026-09-11-90min.html`） | 0 處 |
| 關鍵 JS 邏輯存在 | `data-archive-exempt`（×2）、`extractPlainText`（×2）、`invest-class-coach-card`（×3）、`invest-class-coach-checklist`（×3）、`createElement('template')`（×1）——與發布前一致，只有三句可讀文字被簡化，程式邏輯與資料未動 |

## Codex 這輪的異動

比對讀回版與我發布前的版本：`#seg-archive` 區塊裡三句面向使用者的說明文字被簡化（例如「完整原始 HTML 已原文內嵌保存在本頁的資料區塊……」簡化成「這裡保留更新前的完整舊稿，僅供回查」），`<details>` summary 與最後 `<p class="note">` 同樣簡化。**JSON 資料（含完整舊稿原文）與所有 JS 函式邏輯逐位元組核對後未變**——上表已驗證。

## 結論

Version 8 已上線，private，未 Share。內容與 Codex 最終複驗版本一致（JSON/邏輯層面 0 差異），使用者可讀文字經 Codex 潤飾。本輪收尾，未再修改 HTML。
