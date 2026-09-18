# 私人 Artifact V15 同步回執（最終）

Claude Opus 5（`claude-opus-5`）。2026-09-16(Wed)。依 `native-final-brief.md`。
只更新既有私人 Artifact，**未 Share、未改權限、未建新 URL、未編輯任何來源、未更新 memory、未 deploy**。

---

## 1 · 發布前：凍結核對與變更範圍

| 項目 | brief 宣告 | 我實算 | 結果 |
|---|---|---|---|
| bytes | 738208 | 738208 | **相符** |
| SHA-256 | `557d4e625c42960049208f47f4a6581641883589ddf9e4b0c514e4a34505baa2` | 同左 | **相符** |

**我沒有只信「只改一句」這句話，我把它跟上一個已發布版本逐位元組比對過。**作法：從 V14 的讀回檔切掉已量過的 wrapper（前 355B／後 15B），還原出「上次真正發布出去的那 738,201 bytes」，再對現在的凍結檔做 diff。

```
diff hunks  : 1
changed lines: 2   （一行 <，一行 >）
```

唯一變更在 `:657`：

> 記憶體**NOR、南亞科**的漲價依據比較直接 → 華邦**NOR、南亞科一般DRAM**的漲價依據比較直接

正是我上一輪 `final-challenger-closure.md` 列的 **P2-b**。位元組差 `738208 − 738201 = 7`，與這一處改寫一致。**其餘零變動。**

補充確認「exactly one occurrence」：`華邦NOR、南亞科一般DRAM` 在新版出現 2 次，但在**上一個已發布版本已有 1 次**（`:671` 的口條，先前那輪就修好了）。所以本次確實只換掉一處。全檔分類短標現況：`記憶體NOR、南亞科` **0**、`NOR華邦` **0**、`NOR（華邦` **0**、`NOR／一般DRAM` **16**。

## 2 · 發布收據

```
Published docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html
at https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm (Version 15)
```

參數：`action=publish`、`url=<既有 UUID 網址>`、`file_path=<凍結來源>`、`label="NOR 短句釐清"`。
**沒有帶** `favicon`／`title`／`files`／`capabilities`／`contract`／`pin`／`force`。

## 3 · 讀回與位元組驗證

| 項目 | 值 |
|---|---|
| 版本 | `1789543410-73b6`（前一版 `1789543035-c713`） |
| 大小 | 721.3KB |
| 所有權／隱私 | **owned by you, private**（未變） |
| favicon | 📈（未變） |
| 讀回檔 | `~/.claude/projects/-Users-chenkuichen-app-test/9b903f46-90f0-4092-b55e-8052769ced27/tool-results/artifact-145917dc-1789543410-73b6.html` |

```
readback : 738578 bytes
完整來源位元組序列存在於讀回檔：True，offset = 355
  355 + 738208 + 15 = 738578
  切片 sha256 = 557d4e625c42960049208f47f4a6581641883589ddf9e4b0c514e4a34505baa2
  與來源相符  = True
```

**wrapper 與 V14 那次完全一樣**：前綴 355 bytes、後綴 15 bytes。來源在 Artifact 內部逐位元組原封不動。這次重複量到相同結果，等於把上一輪寫進 memory 的那個描述再驗一次（**依 brief，本輪未更新 memory**）。

讀回檔內文字核對：`華邦NOR、南亞科一般DRAM` **2 處**、`記憶體NOR、南亞科` **0 處**。修正確實上線。

## 4 · 公開教材：我自己從 VM 抓下來對

brief 說公開 8 檔已上線。**我沒有只讀 log，我從外面抓了檔案回來 hash。**

| 路徑 | HTTP | 大小 | 型別 |
|---|---|---|---|
| `/invest-class/` | **200** | 44,159 B | text/html |
| `/invest-class/materials/classroom.html` | **200** | 26,402 B | text/html |
| `/invest-class/materials/after-class.html` | **200** | 158,367 B | text/html |
| `/invest-class/materials/pen-market-game.html` | **200** | 29,045 B | text/html |

**線上 vs 本機逐檔 SHA-256：**

| 檔案 | 線上 | 本機 | |
|---|---|---|---|
| `classroom.html` | `5d7eb83a6d58…` | `5d7eb83a6d58…` | **相同** |
| `after-class.html` | `ac14b7559bee…` | `ac14b7559bee…` | **相同** |
| `pen-market-game.html` | `78e9278578e7…` | `78e9278578e7…` | **相同** |

**三個檔在 VM 上服務出來的內容，與本機 build 出來的位元組完全一致。**這是從被測系統外面觀察到的端到端證據，不是內部日誌自述。

**我上一輪（V14）記的 404 已經解掉**：那時 `/invest-class/materials/` 整層是 404，現在四個位址全部 200。

## 5 · VM 收據核對

`vm-replay.log`：**8 條負向閘全部實際觸發**——
`NEGATIVE_BASELINE_TREE_REJECTED`（我要求的整棵樹檢查）／`NEGATIVE_BASELINE_REJECTED`／`NEGATIVE_ARCHIVE_REJECTED`／`NEGATIVE_MISSING_MEMBER_REJECTED`／`NEGATIVE_DUPLICATE_MEMBER_REJECTED`／`NEGATIVE_SYMLINK_REJECTED`／`NEGATIVE_MANIFEST_REJECTED`／`NEGATIVE_CONTENT_HASH_REJECTED`，
再加 `ROLLED_BACK …9cb4dcf9…` ＋ `NEGATIVE_POST_SWITCH_ROLLBACK_PASS`，收尾 `REPLAY_PASS 18867f39…`。

`vm-publish.log`：兩輪 8 檔 `sha256sum -c` 全 OK，收尾
`PUBLISH_PASS /var/www/invest-class-public/releases/18867f39… rollback=/var/www/invest-class-public/releases/9cb4dcf9…`。

**收據綁定對得上**：replay 的 `REPLAY_PASS` bundle hash `18867f39…` 與 publish 的 release 目錄名 `18867f39…` **是同一個**——這正是腳本裡「沒有 replay 收據就不准 publish」那道閘要求的配對，它確實成立了。

`source-manifest.json` 的 `private_source_sha256` 已刷新為 `557d4e62…`（本次凍結源），三個公開檔的 SHA 仍與磁碟相符——**證明這句私人改寫沒有改到任何公開產物**，與 brief 的說法一致。

## 6 · 我沒有做，也不宣稱的事

- **沒有 Share、沒有改權限、沒有建新 URL、沒有 pin。**發布前後的 `read` 都回報 `owned by you, private`。
- **沒有編輯任何來源檔**（私人主稿、canonical fragment、generator、publisher 都沒動）。
- **沒有更新 memory**（brief 明確要求）。
- **沒有 deploy**；公開發布是主責在 VM 上跑的，我只做唯讀查證。
- **不宣稱有登入使用者實際點過畫面。**上面全部來自工具收據、位元組比對與 `curl` 的 HTTP 回應。**沒有任何一項是真人或瀏覽器在原生 Artifact 頁面上的實點。**私人頁的搜尋框、只練口條、遊戲投影切換、checklist 在登入 viewer 下的互動，本輪與前幾輪都未驗。
- **不簽任何關於未來報酬的保證。**

## 7 · 仍未驗（維持）

1. **真裝置**：公開頁我只在本機 Playwright Chromium 驗過，沒有 iPhone Safari。
2. **8 個發布檔我只讀過 3 個的內容**；另外 5 個機制上會被覆蓋並逐一驗雜湊，但「是不是你要的那份」仍需人看。
3. **外部連結未逐一開**；這幾輪我親自重讀過的原件只有 4 份。
4. **`baseline_tree` 的「修改」與「刪除」情境**未各自演練（機制涵蓋，測試只演練了「新增」）。
5. **真人計時彩排**未執行。
