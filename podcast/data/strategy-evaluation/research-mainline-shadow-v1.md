# 研究主線埋伏股 shadow v1

## 四句規則

1. 先從下週事件與產業鏈找「誰真的會開始忙」，不讓排行榜直接提名股票。
2. 候選必須同時講清楚供應鏈位置、尚未反映的預期差、下週可驗催化，並和最直覺的同業或龍頭比較。
3. 籌碼只負責否決、揭露風險與排先後；它不能把一檔沒有研究主線的股票硬選進來。
4. 每週最多兩檔、可以空手；週一用第一筆可成交價進場、週五開獎，每四個已結算正式週先檢討再發第五週。

## v2 進場時點修正（2026-09-25 起，EP58 向後生效）

2026-09-28(Mon) 教師節休市，v1 固定週一開盤無法執行。本人 2026-09-25(Fri) 選項裁決改為「選股週後第一個 TWSE 交易日開盤」（Codex 轉述，非本人逐字原話）。

- 新 policy：`research-mainline-shadow-policy-v2.json`，`revision.kind=AMENDMENT`，parent 釘住本 v1 原 bytes；授權檔 `research-mainline-shadow-v2-amendment-authority-2026-09-25.json`。checker 重算兩份 policy 的實際差異，必須恰好是進場時點、日曆契約與開獎 metric 名稱三項；選股規則、檔數、CASH、四週檢討與開獎門檻不變。
- 實驗 identity 仍是 `research-mainline-shadow-v1`，sequence 與四週時鐘接續；EP52–EP56 永遠讀 v1，EP58 起只能用 v2。四週 review 可跨這個 AMENDMENT 回到同一 base。
- v2 issuance（`research-mainline-shadow-issuance-v2`）必須釘住 `ep<N>/research-mainline-trading-calendar-<選股日>.json`＝TWSE OpenAPI holidaySchedule 原始 bytes。進場日、出場日與跳過的休市日都由這份日曆重算，issuance 自填不算；EP58 本期是 2026-09-29(Tue) 開盤進場、2026-10-02(Fri) 收盤出場。
- 出場仍是同週週五收盤。週五休市（例如 2026-10-09 國慶補假）或週一到週四全休時，v2 沒有規則，一律 BLOCK 交裁決，不自行改成週四。
- v2 個股的開獎尺、forecast profile 與卡面時鐘仍只認 v1 週一開盤，尚未接線；在接線前 settlement profile 會拒絕 v2 policy_ref，EP58 renderer 也拒絕渲染 v2 個股。

## 與舊策略的邊界

- experiment identity 固定為 `research-mainline-shadow-v1`。
- 它不屬於 A3、A2、legacy Q1 或 Q4 的 nomination/index/settlement/勝率，不讀任何既有四象限 ranking 當 nomination authority。通過驗證的 STOCK call 可投影到公開 Q1，但仍只讀自己的 settlement 與四週回顧，不回填舊策略勝率。
- `biaotai-scan.json` 可以提供凍結行情、法人與公司行動；這些只是 shared market evidence。
- EP50 是 `PILOT`、sequence `0`，凍結於 2026-08-30(Sun)，執行窗從 2026-08-31(Mon) 開始。它不計入標準週五四週時鐘。
- 正式 `WEEKLY` cohort 從 EP52 起，sequence 自 `1` 連續增加。

## 每週決策 gate

唯一優化目標是提高下一週個股報酬超過 10% 的事前命中率；四象限只負責把結果呈現給觀眾，不能反過來替 Q1 提名。這不是要求研究者憑感覺填一個勝率百分比，而是每個候選都要交代「為何它比同業與現金更可能跨過 10%」的可驗路徑，證據不足就少選或留現金。

每個候選都必須有：

- `research-mainline-candidate-universe-<YYYY-MM-DD>.json`：先掃次週上市櫃 MOPS 場次，再沿供應鏈補同層 peer；至少兩檔、至少一檔完整深挖，且不得虛稱窮盡全市場；
- 股票代號、名稱、市場與供應鏈的具體製程／產品位置；
- 至少一項市場尚未完全反映的預期差，並分開標示事實與推論；
- 當期與去年同一期間、相差一年的營收、毛利／毛利率、營業利益／營益率；`2026-H1` 對 `2025-Q3` 這種錯期比較不合格；
- 落在 entry Monday 到同週 Friday 內、寫成 `YYYY-MM-DD(Day)` 的催化；
- 最直覺同層競爭者或上下游比較，以及獨立必填的 `cash_comparison`，明講為何選它、不選龍頭或全部空手；
- 反轉、安靜或動能 lane；動能高於 3% 只能留在研究比較裡叫趨勢股，禁止進埋伏股 issuance；
- 結構化 nomination provenance 必須固定為 research mainline 五項研究 basis；chips 與 Q1／Q4／A2／A3 legacy strategy 的 nomination authority 都必須為 false；
- checkpoint 與 invalidation。

單週最多兩檔，零檔是合法 `CASH` 決策，但必須留下空手理由與被淘汰候選。三檔、重複代號、缺欄、未來資料、來源晚於 cutoff、政策或來源 SHA 漂移一律 BLOCK。cutoff＝選股日 23:00（台北）：在這之前已公開的資料都可以用，包含選股日收盤價、盤後法人買賣超與盤後看板；之後才公開的資料與下週行情不得引用（本人 2026-10-06 裁定：「收盤後到晚上定案前公布的資料都能用」）。23:00 是上限，不是提案凍結點：雙簽只認提案 source_refs 釘住的來源版本；提案產生後才公開或改版的資料只能用來質疑、拒簽或揭露缺口，不能成為已簽提案的肯定依據，也不能在 r2 補成來源（r2 來源資格見上方修訂規則）；需要靠新資料成立時具名停止，不湊簽、不冒充 CASH。`CASH` 是主動決策；忘記發行是 `MISSED_ISSUANCE`，兩者不得混用。

## 執行與開獎

- 凍結後不得把週一看到的行情倒灌進選股理由。
- 進場基準固定為 2026-08-31(Mon) 官方開盤價；正式週依各自下一個 Monday official open。不能用前一個 Friday close、盤中價或人工填值冒充。
- 觀察窗終點為同週 Friday close；遇休市或公司行動由已驗日曆與事件資料決定，不手算日期或時間戳。
- `CLOSED_POSITIONS` settlement 必須以 SHA exact 綁定開獎集 `reveal-daily.json`，並由 checker 重播 content-addressed 官方 raw 後核對每檔 Monday `open`／Friday `close`；找不到原始 bytes、日期、股票或欄位時只能 fail closed 為 `VOID_SOURCE`／`VOID_CALENDAR`，不得另找未釘選來源補值。
- 兩檔等權；若一檔不可成交，該席保留現金，不把權重補給另一檔。
- 結果看個股還原總報酬：entry／exit price 加上每股現金分配與股數調整因子後由 checker 重算，禁止手填互相矛盾的報酬；`<5%` 失準、`5%–10%` 含端點為平手、`>10% 且 <20%` 為中、`>=20%` 為大中。
- settlement 狀態必須區分持股結算、空手結算、漏發、日曆作廢與來源作廢，不能把流程錯誤藏成零報酬。

## 四週定期回顧

- 四週時鐘只看 `WEEKLY` sequence，不看 EP50 pilot。
- 每四個連續且已結算的正式 cohort 形成固定區塊：1–4、5–8、9–12；不做滑動選樣，也不能跳過失準、空手或漏發週。
- 四週勝率固定為 `(大中 + 中) / 所有股票 call`；平手與失準都留在分母，另完整列出四種 verdict 與五種 terminal status。禁止刪掉 5%–10% 平手來抬高勝率，也禁止拿現金週冒充零報酬。
- 第四個 cohort settled 後，第五週發行前必須有 review receipt。receipt 要綁 ordered cohort IDs、當時 policy SHA、每筆 settlement SHA、Codex 與 Claude 兩份 memo、互審與機器可驗的雙方 correctness／regression-safety／coverage 全 10/10 signoff；四種 evidence path 與 SHA 都不得共用。
- review 決策只能是 `KEEP` 或 `REVISE`。`REVISE` 必須建立新版本、新 path 與新 SHA，生效 sequence 嚴格晚於已結算區塊；歷史 cohort 永遠保留原 policy pin。
- 四週 review 是流程節奏，不是策略勝率已證成。是否升為公開 live 策略，仍需至少八個 informative divergence cohort 與主持人裁決。

## 每週固定產物

```text
ep<N>/research-mainline-codex[-rN]-<YYYY-MM-DD>.md
ep<N>/research-mainline-claude[-rN]-<YYYY-MM-DD>.md
ep<N>/research-mainline-mutual-review[-rN]-<YYYY-MM-DD>.md
ep<N>/research-mainline-candidate-universe-<YYYY-MM-DD>.json
ep<N>/research-mainline-thesis-<YYYY-MM-DD>.md
ep<N>/research-mainline-shadow-issuance.json
ep<N>/research-mainline-shadow-settlement.json
```

週五開獎批次先跑 `node podcast/tools/settle-research-mainline.mjs <reveal-episode> --write`：程式由開獎集的 definition lock 找回來源 issuance，用同集已驗官方 raw 產生 settlement 並更新 canonical index；來源未登錄才可 `SKIP`，已登錄卻缺資料必須 BLOCK。接著 checker 才准計算 verdict。

機器 checker 負責候選池 closed schema、日期、來源指紋、最多兩檔、四週 receipt 與政策不可回溯；每次 issuance 必須精確釘住一份候選池，入選股票也必須先存在於其 `deep_dive_stock_ids`，並分別釘住 Codex memo、Claude memo 與 mutual review，三者不得共用同一檔案。研究內容是否真的有洞察，仍由 Codex／Claude 先獨立研究、再互相 concede／refute，最後共同簽核。
