# EP57 本週族群榜：把研究結論接回卡面

## 最新更正：ABF 版本已撤回

使用者指出 ABF 不在圖上十檔中，以下原「已改成品」與其接受紀錄僅保留為錯誤歷程，不再是現行結論。錯誤是把整集主題套入另一組個股榜，不能用整集研究充當本圖證據。

現行標題：「都漲兩成多，成交額卻差二十倍」。
現行主句：「七檔都漲兩成多，成交額卻有九成落在四檔。」
證據行：「9/23 嘉晶 45.2 億、碩禾 2.1 億；嘉晶、和益、達發、大甲占前七名成交額 91%。」

Codex 與 Claude 分別重算同一 frozen sector-board：官方半導體分類共 207 列，205 列有有效報酬；104 漲、95 跌、6 平，中位數 0.16%；嘉晶 24.89%、達發 21.56%。兩列缺 baseline 不納入。母群未套圖上排名的流動性門檻，指全部可計算的官方半導體類，不是所有子題材。

Claude 原提案以榜上更換三檔推論族群沒一起走，Codex 反駁證據不足；Claude 撤回並獨立重算上述數字、ACCEPT。原文：`.tmp/ep57-flow-repair/card-ten-final-review.md`（專案根）。

使用者再次退回「我不會因此去追整個半導體」。Claude 指出那仍繞著兩檔半導體，沒有解讀同圖另八檔；提出用卡面十檔在 9/23 的成交額比較。Codex 接受資料切角，反駁 Claude「其餘三檔量太小、不當真」的過度判斷；Claude 在 `.tmp/ep57-flow-repair/card-volume-rebuttal-review.md` 接受只用單日成交額排追蹤優先序。那一輪曾縮成「後面我先盯這四檔」，後來也被使用者退回。Claude 對成交額資料與反證做了覆核；最終結論句由 Codex 依使用者最新回饋整合，不冒充 Claude 另做逐字覆核。

使用者再指出「後面我先盯這四檔」是在告知個人動作，並非本圖的結論。Codex 將卡面改成價格漲幅與 9/23 單日成交分布的反差，不推論下週買點。前七名總成交額 172.87766569 億，四檔合計 157.34899101 億，占 91.0175%；四捨五入後圖上為「約 157 億／91%」。此版 gen-sector-card.mjs exit 0，bad_dates、bar_scale_errors、unreadable_returns、out_of_bounds 均空；JPG 目視主句與數字無斷行或截字。

使用者退回原主標「這三天還站著的是誰」；Codex 換成上述漲幅／成交額反差。標題由 episode-local `card-verdict.json.card_title` 供應，renderer 只在沒有已核實的 editorial／presentation headline 時採用，舊集 fallback 不變。9/23 嘉晶 45.16 億對碩禾 2.13 億為 21.2 倍，標題取整為「二十倍」；兩者皆在前三日漲幅逾兩成的前七名內。重算並目視最終 JPG，標題單行無截字；圖卡尚未宣稱已發布。

獨立重算：嘉晶 45.16 億、和益 40.67 億、達發 39.17 億、大甲 32.36 億；艾姆勒 2.80 億、碩禾 2.13 億、安葆 10.61 億。以上是 2026-09-23(Wed) 單日成交額，不能稱三日成交，也不能用來斷言其餘三檔漲勢是假。最後重跑 gen-sector-card.mjs exit 0，10 列及日期無誤，`out_of_bounds=[]`；Codex 目視最後 JPG，主句與小字均單行可讀。

已實改 card-verdict.json，重跑 gen-sector-card.mjs exit 0，HTML/JPG 均更新。10 列原始排名數字未動；bad_dates、bar_scale_errors、unreadable_returns、out_of_bounds 均空。Codex 已打開 JPG 目視核對新結論、證據及日期，來源 SHA 仍為下列原值。不宣稱已發布。

## 以下為撤回的 ABF 版本歷程

使用者退回「前七名都漲兩成以上，產業分類卻有六種」：只是狀態描述，不是結論。

## 已改成品

主句：這週的族群主軸，我看 ABF 載板。

證據：欣興 +18.3%、南電 +10.0%、景碩 +8.9%；三家成交占比從 4.9% 升至 6.5%。

## 原因及雙方討論

原句是 generator fallback；上一輪只讀卡面改字，沒有回到已存在的研究包。research-pack.md 的「週三固定族群定調」其實已選 ABF。問題是研究與圖卡沒有接上，不是缺更多禁詞或模板。

Claude 原文：`.tmp/ep57-flow-repair/card-conclusion-review.md`；Codex 反證：`card-conclusion-codex.md`、`card-conclusion-final.md`；Claude 最終接受：`card-conclusion-final-review.md`（同目錄）。

Codex 接受 ABF 與雙維度證據，反駁 Claude 的「只有 ABF」與漏寫上市範圍的「近六成股票」。Claude 明文撤回兩項並接受最終文案。此處不宣稱完整排除其他子產業，也不作未來報酬保證。既有大字「領」保留，未代替本人選新字。

## 重算來源

- `ep57/sector-board.json`：欣興 18.25%、南電 10.00%、景碩 8.89%，同一交易窗 2026-09-18(Fri)→2026-09-23(Wed)。來源 SHA 保持 `9185f747476fcdca83637df922e4afa0a39b7c62337dc5629c44b01b3d38f70e`。
- `ep57/editorial-intake-sources/research/market-history.json` 與 `market-pack.json`：09-21 三家成交 52,813,383,310／兩市1,079,389,533,778＝4.8928937753%；09-23 為74,542,249,962／1,142,517,545,443＝6.5243855781%。
- 分母沿既有市場資料：上市含全部證券，上櫃股票；這是同口徑時間比較，不是法人持股比。沒有改 raw、行情檔、稿件、Notion 或 registry。

## 執行

`ep57/card-verdict.json` 存本集結論和證據；generator 新增可選 `verdict_note`，有值才覆蓋舊方法小字，舊集沒有值仍沿原邏輯。HTML 的輸出仍 escape，未新增可注入 HTML。

實跑 `node tools/gen-sector-card.mjs --episode ep57` exit 0，重出 HTML/JPG：10 列、原始數值與順序一致，bad_dates=[]、bar_scale_errors=[]、unreadable_returns=[]、out_of_bounds=[]，footer底部52px。

實跑 `node --test tools/gen-sector-card-editorial.test.mjs`：tests24/pass24/fail0。Codex 實看新版原圖與240px縮圖；本收據不冒充整集圖卡發布簽核。
