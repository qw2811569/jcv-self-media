# EP50「下週族群風向」四象限 footer／caption R3 最後複審

REVIEWER: Claude
REVIEWED_AT: 2026-08-31
SCOPE: 唯讀複審，只讀 brief 指定 8 個檔案（4 個受審檔＋2 個影像＋2 份前輪 review）。未改 shot.mjs／HTML／card-data／caption／任何 tool。Codex 已跑 `shot.mjs` 原子重建 4 張 PASS、`check-card-qa.mjs ep50` 全 PASS，本輪不重跑。

## 項目 1 · 封面 footer 改字是否關閉 claude-cross.md 的誤導 blocker

`EP50-下週族群風向.html:44` 現況：`<span>觀念分享 · 非投資建議</span><span>四象限看位置，不是買進排序</span>`。

`claude-cross.md` 最小阻擋集合第 10 條記的是舊句「看籌碼方向，不是買進排序」落後 2026-08-30 新策略——舊句把「籌碼方向」講成排序依據，但四象限的實際歸類邏輯不是單一籌碼方向：①埋伏格是 `research_mainline` 提名（`card-data.hybrid_selection_authority.q1.lane`）、②是價格已噴的門檻（`q2_entry_gate`）、③是外資投信雙賣＋股價貼近大盤（`q3Semantics`）、④是分歧觀察，四格判準各自不同，籌碼只是其中一格（③）的核心變數，不是全卡統一的排序依據。舊句等於把「籌碼」講成整份名單的提名來源。

新句「四象限看位置，不是買進排序」把主詞從「籌碼方向」換成「位置」（quadrant 分類本身），不再暗示任何單一指標是提名來源，也不提籌碼、外資、投信、門檻等字樣。**關閉**：不再有「籌碼是提名依據」的誤導讀法。

未洩漏內部門檻——新句零數字、零欄位名、零 machine_key。

## 項目 2 · footer 裁字／跑版

`EP50-下週族群風向-01-封面.png`（2160px 原圖）目視：footer 列 `四象限看位置，不是買進排序` 完整顯示在右下角，與左側 `觀念分享 · 非投資建議` 同一行、同高、無截斷、無溢出卡緣。

`quadrants-contact.png`（4 張縮圖 contact sheet）目視：四張版面排列正常，欄位、表格、四象限格皆完整，沒有文字溢出邊界或格線錯位的跑版跡象。封面卡（左上）footer 兩句在縮圖比例下仍各自成行，未疊字。

## 項目 3 · caption R2 兩個 nit exact 對比

N-1（`已發動・追高別上` → `已發動 · 追高別上`，U+00B7 中點＋前後半形空格）：
`caption.md:3` 現況：`已發動 · 追高別上：精材 3374、玉晶光 3406`。逐字元核對 `EP50-下週族群風向.html:107` 的 `<h3>已發動 · 追高別上</h3>`——連接符、空格皆同型同碼位（U+00B7＋左右空格）。**已改**，四個象限標籤現在對卡四 `<h3>` 全部 byte-exact。

N-2（`分開驗收` → `分開開獎`）：
`caption.md:1` 現況：`兩邊分開開獎、各算各的成績`。`開獎` 與 `EP50-下週族群風向.html` 通篇用詞一致（卡二標題「四象限卡 · 7檔開獎」、卡四 register-note「EP52 逐檔開獎」）。**已改**，與卡面用詞統一。

兩處建議皆已落地，無殘留字元級歧義。

## 項目 4 · caption 整份可複製發布

- 七檔姓名／代號逐一比對 `card-data.json.matrix[]`：`旺矽 6223`、`精材 3374`、`玉晶光 3406`、`大中 6435`、`沛亨 6291`、`穎崴 6515`、`信驊 5274` 全部在 caption L3 出現，代號緊貼名字，象限分組與 `matrix[].quadrant`／卡四 DOM 順序一致（①→②→③→④，組內順序精材在玉晶光前、大中在沛亨前、穎崴在信驊前）。無多無缺。
- 日期：`2026-08-31(Mon)–2026-09-04(Fri)` 與卡面 `data-period-start/end` render 結果逐字元同（含 U+2013 分隔線）；`card-data.dates.prediction_start/end` 三方一致。`EP52 逐檔開獎` 與卡四同字。
- 策略資產：逐項核對 `hybrid_selection_authority` 的 `capacity`／`cash_slots`／`contract_version`／`policy_ref.version`／lane 名／`generated_from` 11 組 sha256／`score.hit_rate_pct` 等，caption 全數未出現。caption 唯一數字是七個代號＋兩個日期＋EP52。
- disclaimer：`觀念分享，非投資建議` 出現 **1 次**（L7），全檔 `非投資建議` 也只 1 次，無第二種變體。
- 無 markdown heading、無內部 slug（`下週族群風向`／`下週族群表態` 皆 0 次）、無流程詞，7 行皆貼文本體，可整份 select-all 貼出。

以上與 `claude-caption-review-r2.md` 的逐項判定一致，本輪重新核過 L1／L3 兩處改動後結論不變：**可直接複製發布**。

## 項目 5 · 節目 ABF 主線與四象限名單是否第一行拆帳

`caption.md:1`：「節目裡的 ABF 是產業主線；這張四象限榜是另一份名單，兩邊分開開獎、各算各的成績。」

拆帳語句在**第一行**，用分號切開兩件事，明講「另一份名單」（不同來源）＋「各算各的成績」（不同計分母體，對應 `card-data.q4_disclosure.historical_record` 這條線自己的 12 筆帳）。`EP50-下週族群風向.html` 與 `card-data.json` 通篇零 `ABF` 字樣，七檔代號與卡面完全不含 ABF 相關內容，caption 是唯一提到 ABF 的地方，且只用來劃界，沒有把 ABF 的敘事拿來支撐這七檔。無相互背書暗示。

`claude-caption-review-r2.md` 記過的殘留風險 R-1（對比式肯定比明文否定弱一層保險，靠「另一份」的排他讀法擋住誤讀）本輪重讀仍成立，非本輪新增，不升級。

## DECISION: PASS

四項改動（footer 兩句改字、caption 兩個 nit）逐一核對皆確實落地，非文案宣稱修好。無新增裁字、跑版、洩漏或背書問題。

## 殘餘風險（非本輪 BLOCK，寫給下一位）

1. `claude-cross.md` 的整份 SIGN-OFF 是 **BLOCK**（unresolved 涵蓋 `VOICE-04`／`AUD-01`／`VAL-01`／`PERF-02` 等多項），本輪只驗證該檔第 10 條 footer finding **這一條**已關閉；不代表 EP50 全集音檔／逐字稿／其餘卡面已可發布。
2. `claude-caption-review-r2.md` 的 R-1（措辭保險層較弱，位置依賴）與 R-2（`research_mainline` lane 名與「產業主線」中文撞名，僅內部審查風險、不對外）本輪未變動，仍應留意。
3. 本輪未讀 `check:*` gate 腳本，不確認是否存在 caption↔卡面自動字串比對 gate；若有，N-1／N-2 的修正應已讓它轉綠，但未實際跑 gate 驗證。
