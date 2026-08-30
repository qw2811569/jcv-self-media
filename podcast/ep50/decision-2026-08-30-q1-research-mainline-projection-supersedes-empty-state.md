# EP50 Q1 新埋伏策略與 hybrid 四象限裁定

日期：2026-08-30(Sun)
狀態：`SUPERSEDES_IN_PART`

## 終裁

1. 本裁定取代 `decision-2026-08-30-q1-empty-state-and-deferred-copy.md`
   的 Q1 空榜、封面「埋伏 0 檔」與 N7；舊檔的四碼 fail-closed 邊界與 N6 繼續有效。
2. 四象限是呈現層，不再是埋伏股選股引擎。Q1 exact 取當集已驗證且凍結的
   `research-mainline-shadow-issuance.json` STOCK calls；Q2–Q4 exact 取 finalized scanner roster。
   新引擎唯一優化目標是提高次週個股報酬超過 10% 的事前命中率；scanner 舊 Q1 不得回填、
   籌碼只能降低信心或否決，不得提名。
3. EP50 名單固定為 Q1 旺矽 6223 一席加第二席現金；Q2 精材 3374、玉晶光 3406；
   Q3 大中 6435、沛亨 6291；Q4 穎崴 6515、信驊 5274。股票開獎母體共七檔；現金席不是 call、不計 verdict。
4. 卡③、卡④、`forecast-contracts.json`、`frozen-calls.json`、`published-calls.json`
   與 `card-data.json` 必須對七檔同序 exact equality；不得混用舊六檔 artifact。
5. EP50 永遠是 `PILOT` sequence `0`，只是公開呈現與開獎管線的 pilot，不計正式四週勝率。
   EP52 才是第一個必備的 `WEEKLY` sequence `1`，不改 policy `effective_from`。
6. 卡④ 2×2 等高四格與 label → h3 → rule → stock 的節奏繼續 LOCK。唯一窄例外是：
   hybrid Q1 至少有一筆 STOCK 時，可在最後一筆 stock 後加一行不含 ticker、不計分的「第二席留現金」。
   這不授權塞比較股、near-miss 或理由小作文。
7. 已被 issuance pin 住的 `research-mainline-thesis-2026-08-30.md` 與舊審查 memo 保留原 bytes。
   它們記錄的是研究凍結當時 scope；本裁定只取代後續公開呈現層，不改寫研究史。
8. 本集 `published_at` 仍為 `null`，所以必須在首次公開前一次重生 HTML、PNG、
   forecast/frozen/published calls 與 card-data，再重跑 seal/freeze/QA。若執行前已變成非 `null`，立即停止，改走 append-only correction。

## 公開語意

- Q1 穩定顯示名：「① 下週有催化＋股價未反映」，不把內部 pipeline 名稱丟給觀眾。
- 選股必須同時比供應鏈位置、獲利品質、預期差、下週催化與同層公司。
- 開獎固定用週一開盤到週五收盤個股總報酬：低於 5% 失準、5%–10% 平手、
  超過 10% 且未滿 20% 為中、20% 以上大中。門檻必須由 typed profile 生成到卡面，不得手抄或套用大盤超額報酬尺。
