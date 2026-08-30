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
3. EP50 名單固定為 Q1 旺矽 6223 一檔；內部 issuance 保留一個未用容量，公開卡不顯示容量、席次或現金。Q2 精材 3374、玉晶光 3406；
   Q3 大中 6435、沛亨 6291；Q4 穎崴 6515、信驊 5274。股票開獎母體共七檔；現金席不是 call、不計 verdict。
4. 卡③、卡④、`forecast-contracts.json`、`frozen-calls.json`、`published-calls.json`
   與 `card-data.json` 必須對七檔同序 exact equality；不得混用舊六檔 artifact。
5. EP50 永遠是 `PILOT` sequence `0`，只是公開呈現與開獎管線的 pilot，不計正式四週勝率。
   EP52 才是第一個必備的 `WEEKLY` sequence `1`，不改 policy `effective_from`。
6. 卡④ 2×2 等高四格繼續 LOCK。hybrid 公開卡的格內節奏為 label → h3 → stock；四格的精確門檻、入選理由、容量／現金席、`q-sig` 籌碼複述、風險計分與總結小作文都是內部策略資產，禁止渲染到 HTML／PNG。卡③負責籌碼快照，最後一欄以「位置」及 ①②③④ 完整標記；卡④只給分格結果。
7. 已被 issuance pin 住的 `research-mainline-thesis-2026-08-30.md` 與舊審查 memo 保留原 bytes。
   它們記錄的是研究凍結當時 scope；本裁定只取代後續公開呈現層，不改寫研究史。
8. 本集 `published_at` 仍為 `null`，所以必須在首次公開前一次重生 HTML、PNG、
   forecast/frozen/published calls 與 card-data，再重跑 seal/freeze/QA。若執行前已變成非 `null`，立即停止，改走 append-only correction。

## 內部語意與公開投影

- 內部選股必須同時比供應鏈位置、獲利品質、預期差、下週催化與同層公司；開獎固定用週一開盤到週五收盤個股總報酬的 typed profile。兩者都只留內部 contract、settlement 與四週回顧。
- 公開 Q1 穩定顯示名改為「① 埋伏股」；卡面只放入選的旺矽與最終四象限結論，不公開選股配方、門檻、容量或「對大盤尺／個股報酬尺／錄後新尺」。
- 卡②保留個股、實際漲跌、必要的領先／落後大盤事實與最終判定；事後改尺的原新門檻、effect_on_host 與命中率變化不渲染。
