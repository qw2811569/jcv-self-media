# 課程備課頁 · 原生 Artifact 同步收據（R46 · 2026-09-19）

工具：Claude Code **原生 Artifact tool**（`action: read` / `action: publish`）。全程未用 HTTP、curl 或任何替代通道。

## 1. 同步前後

| 項目 | 值 |
| --- | --- |
| Artifact id | `145917dc-6c65-412d-a76b-b6b77d9a988a` |
| long URL | https://claude.ai/code/artifact/145917dc-6c65-412d-a76b-b6b77d9a988a |
| short URL | https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm |
| 發布前 | **Version 54**（version id `1789783843-3a51`） |
| 發布後 | **Version 55**（version id `1789795683-fc86`） |
| 是否建新 Artifact | 否（帶 `url` 原地更新） |
| sharing / title / icon / capabilities / contract | 一律未傳、未改 |
| 本機來源是否被改動 | 否 |

發布前那一版**不等於**本機來源：去掉 wrapper 後 2,212,646 bytes、sha256 `6a774ee8…`，比本機來源多 168 bytes。也就是說線上掛的還是舊內容，這次同步不是空轉。

## 2. 本機來源

```
docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html
bytes  2,212,478
sha256 3a234320e928cab2c74daee3f6b1af7b8ea0d520b4ab50cc6c9bb8630f000340
```

## 3. 平台 wrapper

讀回來的檔案不是純粹的來源檔，前面被平台加了一段 355 bytes 的殼（`<!doctype html>…<body>\n`，設定 color-scheme 與底色），後面加了 15 bytes 的 `\n</body></html>`。**來源 bytes 在中間原封不動**，沒有任何其他轉換。

```
raw_bytes 2,212,848 = 355 (prefix) + 2,212,478 (source) + 15 (suffix)
```

## 4. 四路 readback（全部 Version 55 / `1789795683-fc86`）

| 路徑 | raw bytes | raw sha256 | 去 wrapper bytes | 去 wrapper sha256 | 逐 byte 等於來源 |
| --- | --- | --- | --- | --- | --- |
| A · long / 無 path | 2,212,848 | `49bdfb6b…c3d706` | 2,212,478 | `3a234320…000340` | ✅ |
| B · short / 無 path | 2,212,848 | `49bdfb6b…c3d706` | 2,212,478 | `3a234320…000340` | ✅ |
| C · long / `path=index.html` | 2,212,848 | `49bdfb6b…c3d706` | 2,212,478 | `3a234320…000340` | ✅ |
| D · short / `path=index.html` | 2,212,848 | `49bdfb6b…c3d706` | 2,212,478 | `3a234320…000340` | ✅ |

**四路全部逐 byte 相符。**

## 5. 這四份真的是四次獨立讀取（不是同一份檔數四次）

無 path 的讀取，本機落檔名只由 artifact id + version 決定，所以 long 與 short 兩次純讀**會寫到同一個檔名**。要是不處理，「四份檔 diff 全綠」其實只驗了兩份。處置：

1. A 讀完**先複製**到 `raw/A-long-nopath.html`，再去讀 short。
2. short 讀取前後量 tool-results 檔的 mtime：`1789795693 → 1789795716`，那條路徑在 short 讀取的時間窗內**被重新寫出過**。
   誠實標註強度：本輪用的是 cp＋mtime 這種**較弱**的見證；更強的做法是先 `mv` 走落地檔、`ls` 確認 **No such file**、讀完再看它重新出現（本輪未做，也沒記 inode）。
   真正的鑑別力在 C／D 兩條 `path` 讀——它們各有 `out_dir`，本來就是兩個獨立檔，且 tool result 自己就回了 sha256。
3. C、D 兩路用 `path=index.html` 搭配**各自的 `out_dir`**，本來就是兩個獨立檔。

## 6. 存檔

```
raw/PRE-v54-long-nopath.html   發布前 v54 原始 readback
raw/A-long-nopath.html         long / 無 path
raw/B-short-nopath.html        short / 無 path
raw/C-long-path/index.html     long / path=index.html
raw/D-short-path/index.html    short / path=index.html
03-four-route-compare.json     四路比對機器可讀結果
04-pre-publish-v54.json        發布前狀態
05-sync-receipt.json           本收據 JSON 版
```

## 7. 誠實邊界

- 本收據只證明**位元組層級**：Version 55 的頁面內容等於本機來源。
- **沒有**在瀏覽器實際開過這一版、沒有用眼睛看過畫面，所以「渲染正常、互動可用」不在本收據的宣稱範圍內。
