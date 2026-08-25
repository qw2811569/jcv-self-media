# EP48 Claude × Codex 補盲複查紀錄

- 日期：2026-08-23
- 範圍：三套圖卡 current HTML／PNG 與 EP47、EP48 shorts 定案檔
- 分工：Claude CLI 唯讀挑錯；Codex 唯一整合、改檔、重產與驗證
- 非本紀錄權限：不得代替主持人視覺簽核、系列命名裁決、發布、MP4 或 Notion 完成

## 第一輪結果與處置

| Lane | Claude 第一輪 | Codex 處置 | Current |
| --- | --- | --- | --- |
| A 每週台股大小事 | PASS | 保留 5 頁 content-driven 結構 | PASS |
| B 上週事件回顧候選系列 | BLOCK | Fed 頁刪除「三張反對票＋通膨沒降」的同義重述，改成可執行的「下次盯法」；重產 HTML／PNG | PASS |
| C 下週族群表態 | BLOCK | Q1 的 `PRICE STILL FLAT` 改為「週漲跌在 ±3% 內」，並把舊英文加入 render 禁詞；重產 HTML／PNG | PASS |
| D shorts | PASS | 保留 EP47 三支、EP48 兩支 current cue／cuts／caption override | PASS |

Claude 第一輪另確認：

- `每週台股大小事` 封面只對觀眾說「下週三件大事＋一個除息校正」；Jackson Hole 頁已有主題、利率檢查與價格回看；ADI／Nvidia 已改成前後需求訊號。
- 上週事件回顧封面沒有製程筆記；ADI 頁只用 ADI 自身股價；外銷訂單機械 `+31.3%` 可追到 research、feed 與 claim binding。
- 下週族群表態卡 2 已同時揭露 `3／8` 與扣平手後 `3／5`；卡 3 已把四檔 current 雙買與六檔上週訊號池退場分成不同母體。
- EP47 三支都有問、答、結尾，並已剪掉「正的負數」矛盾段；EP48 cue 452 的字幕校正 exact 綁原話並保留稽核軌跡。

第一輪 brief 把 shorts receipt／ASR 檔位置寫錯；Claude 實際改讀 current 路徑：

- `ep47/shorts-render-receipt.json`
- `ep48/shorts-render-receipt.json`
- `podcast/tools/asr-fixes.json`
- `ep47/transcript-timing.json`
- `ep48/transcript-timing.json`

## 第二輪窄幅複查

Claude 只重驗上述兩項 BLOCK，回覆：

```text
1 PASS
2 PASS
```

Codex 另目視 current PNG：Fed 頁與四象限頁均無裁字、溢位或舊英文殘留。

## 使用者原話稽核

- 第一條固定大標 `每週台股大小事` 有主持人逐字核定。
- 第二條只核定內容工作：核對上週事件、消息公布後的股價影響與目前看好／看壞；`上週大小事開獎` 是 agent 候選名，不是主持人裁定。
- 第三條公開系列名是 `下週族群表態`；內部目錄／檔名保留 `下週族群風向` 作既有資料契約。
- Q3 能驗到的主持人原話只有「③ 要的是法人在賣」；找不到主持人逐字核定「股價還撐著」或 ±5 個百分點。Current frozen machine input不回寫，以免破壞 hash；公開卡已改成直述現行算法的「外資投信雙賣＋股價貼近大盤」，且決策文件不再把 agent 提案寫成 Owner 裁定。

## 未解除的 release 邊界

- 主持人尚未裁定第二條系列名稱。
- 主持人尚未做三套圖卡 visual signoff。
- weekly event feed 仍為 `coverage=partial`，部分官方／新聞來源留有 `fetch_failed`；review artifact 可驗，不等於 release 可發。
- 本輪沒有發布、沒有寫 Notion、沒有輸出剪輯完成 MP4。
