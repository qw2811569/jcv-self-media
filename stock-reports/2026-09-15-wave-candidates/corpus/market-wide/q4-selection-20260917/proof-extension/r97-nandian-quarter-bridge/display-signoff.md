# r97 南電 observer display sign-off

日期：2026-09-20（星期日）。範圍：只複查 `coverage-view.mjs` 已補的 Q3 營收／GM、38x 卡內期間警語與展開直接連結，以及 `coverage-approval.json` hash gate；未修改任何既有檔案、consumer 或部署。

## 裁決：GO（限研究展示；不等於瀏覽器或部署驗收）

三項阻塞已具體閉合：

1. 三張卡現在會顯示 Q3：`mid` 為 161.45 億元／GM 27.1%；`high` 與 `stress_q4_plus30` 為 162.91 億元／GM 29.6%。這使「四季 EPS」包含的 Q3 分子可被讀者辨識；數值來自 `model.json` 的 named scenario。
2. 每張卡現在明示「38倍原轉述：2027全年／12個月目標，與本次四季不同」，沒有把 38x 偽裝成同窗倍數。
3. 展開區現在附有 2026-09-16（星期三） FTNN 轉述連結與同日 Yahoo 轉載連結；文案標明未具名投顧、2027 全年 EPS／12 個月期限。這些連結與 `model.json` lines 89–103 的既有 source entries 一致。

## 可重現驗證

- `renderNandianBridge()` 實跑成功，輸出長度 2,813 bytes。
- 輸出包含 Q3 161.45 億元／27.1%、Q3 162.91 億元／29.6%、`2027全年／12個月目標`、`https://www.ftnn.com.tw/news/579580`。
- `coverage-approval.json` 狀態為 `APPROVED_RESEARCH_DISPLAY_ONLY`；其列出的 10 個檔案 hash 全部與現檔相符。

## GO 邊界

此 GO 僅涵蓋本機 module render 的研究展示。仍不代表 root 的瀏覽器驗證、builder 產物部署或任何 production consumer 已完成；也不把 observer 內容升格為排名、評分、講稿或正式投資結論。

展示中的三情境、30x／38x、Q3/Q4 與 2027H1 都是研究假設或敏感度；2,700 網格不是市場範圍、機率或全市場上限。38x 是 2027 全年／12 個月轉述倍數，仍非本次 2026Q3–2027Q2 同窗倍數。

