# R27 原生 Artifact 同步與回讀 — PUBLISHED_AND_VERIFIED

## 結論

同一份既有 Artifact 已就地更新到 **Version 46**，四路回讀的本體都跟來源檔**逐 byte 相等**。沒有新建 artifact，沒有動 sharing、title、icon、capabilities、contract。

## 一、版本

| 項目 | 值 |
| --- | --- |
| Artifact id | `145917dc-6c65-412d-a76b-b6b77d9a988a` |
| short URL | https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm |
| long URL | https://claude.ai/code/artifact/145917dc-6c65-412d-a76b-b6b77d9a988a |
| 發布前 | Version 45 / version id `1789762708-5e4d` |
| 發布後 | **Version 46 / version id `1789763170-3e57`** |
| 發布後儲存狀態 | no contract pin · no runtime capabilities declared（與發布前相同） |

用的是原生 Artifact 工具：先 `action: "read"` 讀過 Version 45，再 `action: "publish"` 帶 `url` 就地更新。publish 只傳 `url` 與 `file_path`，沒傳 icon／title／capabilities／contract，所以那幾項都沿用舊值。

## 二、來源檔

```
/Users/chenkuichen/app/test/docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html
bytes : 2134608
SHA256: 8ab54dc035de37ba27083a9ccdc80ec5a7867ddc88121e61cf231958f2b09d37
```

## 三、四路回讀

四路的 raw 檔 SHA 完全一致：`75a1a74a5debc2fbd5698ec329cfc769385aaaa009dea58fbaa719274de32bba`（各 2134978 bytes）。

| # | 讀法 | 本機檔 | raw bytes | 來源序列起點 | body SHA256 | 逐 byte 等於來源 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | long URL + `path=index.html` | `read-long-path/index.html` | 2134978 | 355 | `8ab54dc0…2b09d37` | ✅ |
| 2 | short URL + `path=index.html` | `read-short-path/index.html` | 2134978 | 355 | `8ab54dc0…2b09d37` | ✅ |
| 3 | long URL 不帶 path | `read-long-nopath/raw.html` | 2134978 | 355 | `8ab54dc0…2b09d37` | ✅ |
| 4 | short URL 不帶 path | `read-short-nopath/raw.html` | 2134978 | 355 | `8ab54dc0…2b09d37` | ✅ |

**起點 355 是搜出來的，不是假設的。** 驗證腳本用 `Buffer.indexOf(來源整份 buffer)` 在回讀 bytes 裡定位完整來源序列，再用 `Buffer.equals` 比對；如果 artifact 那邊改動了來源內容任何一個 byte，`indexOf` 會回 `-1`，整份驗證會紅。

## 四、wrapper 只有前後兩段，來源原封不動

2134978 − 2134608 = 370 bytes，全部在來源序列之外：

- 前綴 **355 bytes**，SHA256 `e31337138497e60f14bd7cf04bac72f75eec8a64666fcbee2b21afb15bc08f02`（`<!doctype html>…<body>` 的外層殼）
- 後綴 **15 bytes**，內容就是 `\n</body></html>`

來源檔的 2134608 bytes 夾在中間，一個 byte 都沒被改。

## 五、為什麼四份是四份，不是同一份數兩次

- **帶 path 的兩路**各自給了自己的 `out_dir`，落在不同目錄，本來就是兩個獨立檔。
- **不帶 path 的兩路**有個陷阱：純讀存下的本機檔名只由 artifact id ＋ version id 決定，兩路會寫到同一個路徑，直接連讀兩次只會剩一份檔，卻看起來像驗了兩次。所以第 3 路讀完先把檔案 `cp` 出去，再把 tool-results 下的原檔 `rm` 掉；第 4 路要重新抓取才能重建那個檔，重建出來的內容 SHA 與第 3 路相同。

## 六、產出物

```
.tmp/course-artifact-sync-20260919-r27/
├── native-receipt.json        機器讀收據
├── native-final-reply.md      本檔
├── verify.json                四路完整驗證輸出
├── verify.mjs                 驗證腳本（可重跑）
├── read-long-path/index.html
├── read-short-path/index.html
├── read-long-nopath/raw.html
└── read-short-nopath/raw.html
```

## 七、本輪的誠實邊界

實際執行 session model：**Opus 5（`claude-opus-5`）**。

本輪**沒有**做、也不宣稱：跨帳號開啟、iPhone Safari 實機檢視、駁二現場投影、真人計時彩排。這裡驗到的是「發布的 bytes 跟來源 bytes 相同」，不是「有人用眼睛看過畫面」。

**PUBLISHED_AND_VERIFIED**
