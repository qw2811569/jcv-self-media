**V15 已上同址，位元組逐字對上；公開四個網址全部 200，而且線上檔案與本機 build 的 SHA 完全相同。**

## 私人 Artifact

宣告 738,208 / `557d4e62…` 與磁碟**相符**才發布。

**我沒有只信「只改一句」。** 我把 V14 讀回檔切掉已量過的 wrapper（前 355B／後 15B），還原出上次真正發布出去的那 738,201 bytes，再對現在的凍結檔 diff：

```
diff hunks: 1   changed lines: 2
```

唯一變更在 `:657`：「記憶體**NOR、南亞科**」→「華邦**NOR、南亞科一般DRAM**」，正是我上一輪列的 P2-b。位元組差 7 與這處改寫一致，其餘零變動。

「exactly one occurrence」也核過：新句全檔 2 處，但其中 1 處（`:671` 口條）**上一版就已存在**，所以本次確實只換掉一處。全檔分類短標現況：`記憶體NOR、南亞科` 0、`NOR華邦` 0、`NOR／一般DRAM` 16。

**Version 15**，讀回 `1789543410-73b6`，**owned/private/📈 未變**：

```
readback 738578 = 355 + 738208 + 15
切片 sha256 = 557d4e62…  與來源相符 = True
```

wrapper 與 V14 那次**完全一樣**（355／15）——等於把上輪寫進 memory 的描述再驗一次。**依 brief，本輪沒有動 memory。**

## 公開教材：我從 VM 外面抓回來對

不是讀 log。`curl` 下載後逐檔 hash：

| 檔案 | 線上 | 本機 |
|---|---|---|
| classroom.html | `5d7eb83a6d58…` | `5d7eb83a6d58…` **相同** |
| after-class.html | `ac14b7559bee…` | `ac14b7559bee…` **相同** |
| pen-market-game.html | `78e9278578e7…` | `78e9278578e7…` **相同** |

四個位址（含 `/invest-class/`）全部 **HTTP 200**。**我 V14 那輪記的 404 已解掉**——那時 `materials/` 整層不存在。

`after-class.html` 線上與本機都還是 `ac14b755…`，跟 V15 改寫前**同一個 SHA**，證明這句私人改寫真的沒碰到公開產物。`source-manifest.json` 的 `private_source_sha256` 也已刷新為 `557d4e62…`。

## VM 收據

`vm-replay.log` **8 條負向閘全部實際觸發**，包含我要求補的 `NEGATIVE_BASELINE_TREE_REJECTED`，加上 `ROLLED_BACK` ＋ `NEGATIVE_POST_SWITCH_ROLLBACK_PASS`，收尾 `REPLAY_PASS 18867f39…`。

`vm-publish.log` 收尾 `PUBLISH_PASS …/releases/18867f39… rollback=…9cb4dcf9…`。

**兩份收據的 bundle hash `18867f39…` 是同一個**——正是腳本裡「沒有 replay 收據就不准 publish」那道閘要求的配對，它確實成立。

## 沒做、不宣稱

沒 Share、沒改權限、沒建新 URL、沒 pin、沒編輯任何來源、**沒更新 memory**、沒 deploy。

**不宣稱有登入使用者實際點過畫面**——上面全部是工具收據、位元組比對與 HTTP 回應。私人頁的搜尋框、只練口條、遊戲投影切換、checklist 在登入 viewer 下的互動，本輪與前幾輪都未驗。

仍未驗：真裝置（只有本機 Chromium）、8 檔我只讀過 3 檔內容、外部連結未逐一開、`baseline_tree` 的「修改／刪除」情境未各自演練（機制涵蓋，測試只演練新增）、真人彩排。

回執：`native-final-result.md`（113 行，含完整 diff 收據、線上 vs 本機 hash 對照、VM log 逐條）。

CLI 保持活著，等你正常退出。