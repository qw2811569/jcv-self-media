# R94 官方財報抽取 · Claude 複審（只研究，不改教材）

審查日：2026-09-20（星期日）。審查者：Claude（獨立於產出 R94 的模型）。
範圍：僅 `r94-operating-inputs/` 內 `README.md`、`3491/`、`8046/` 與兩份官方 raw。未改任何其他檔案，未 commit／push／部署，未抓新資料。

## 0. 結論先講

- **兩家 2026H1／2026Q2 的所有金額、EPS、Q1 差額全部由 raw 獨立重現，無 scale、sign、context、單位錯誤。** README 引用的每個「億元」數字都對得上千元底稿。
- **3491 的「Q2 業外 1.14 億、其中處分投資利益 1.09 億、Q1 為 0」成立**：附註表是四欄（Q2-2026 / Q2-2025 / H1-2026 / H1-2025），108,602 同時出現在 Q2 與 H1 欄，且現金流量表調整項 −108,602、處分權益法投資價款 117,057 交叉吻合。不是「累計數被複製到單季欄」。
- **README 的敘述沒有超出證據**，但有兩處說法要收：8046 的 EPS 不是「抽取」而是寫死常數；「面額 10 元」不在 raw 裡。
- **真正的缺陷在工具與對稱性，不在數字**：8046 `extract.py` 忽略 `sign` 屬性（2026 欄位剛好全正才沒炸）；8046 沒抽業外與營業費用，導致「拆清楚賺錢來源」這個 R94 主題只做了 3491 一半；3491 漏記 H1 新發行的可轉債，這是唯一會動到未來股數的事實。

以下逐條給 file:line 與數字。

## 1. 方法

1. `shasum -a 256` 比對兩份 raw，與各自 `inputs.json`／README 記載一致（3491 `c2c5b853…757b`，8046 `f24dd4e2…4b60`）。
2. 兩支 `extract.py` 複製到暫存目錄重跑（3491 會覆寫 `inputs.json`，不在原目錄跑）。3491 重生檔與版本內 `inputs.json` byte-identical；8046 印 PASS。
3. 另寫獨立 `HTMLParser` 列舉每個 `(name, contextRef)` 的全部出現，含 `unitRef / scale / sign / decimals`，不共用兩支 extract 的任何程式。
4. 人眼核對 8046 README 宣稱的 HTML 行號、3491 附註表欄位標題、期後事項附註原文。

## 2. 3491 昇達科 · 逐欄核對

單位：新台幣千元；EPS 元／股。raw 每個欄位都是 `unitRef=TWD scale=3`（EPS `EarningsPerShare scale=0`），2026 兩個 context 都無 `sign="-"`。

| 欄位 | H1 raw | Q2 raw | Q1 = H1 − Q2 | inputs.json | 判定 |
|---|---|---|---|---|---|
| Revenue | 1,922,184 | 902,029 | 1,020,155 | 同 | ✓ |
| GrossProfit | 1,093,031 | 501,509 | 591,522 | 同 | ✓ |
| OperatingExpense | 537,944 | 260,066 | 277,878 | 同 | ✓ |
| ProfitLossFromOperatingActivities | 555,087 | 241,443 | 313,644 | 同 | ✓ |
| NonoperatingIncomeAndExpenses | 119,076 | 114,324 | 4,752 | 同 | ✓ |
| ProfitLossBeforeTax | 674,163 | 355,767 | 318,396 | 同 | ✓ |
| IncomeTaxExpense | 113,197 | 47,928 | 65,269 | 同 | ✓ |
| ProfitLoss | 560,966 | 307,839 | 253,127 | 同 | ✓ |
| Attributable to parent | 560,965 | 307,838 | 253,127 | 同 | ✓ |
| NCI | 1 | 1 | 0 | 同 | ✓ |
| Basic EPS | 8.15 | 4.47 | 3.68（算術差） | 同 | ✓ |
| GainsLossesOnDisposalsOfInvestments_n | 108,602 | 108,602 | 0 | 同 | ✓（見 2.1） |

四條會計等式在三個期間全部成立（README 說「12 個」，其中 Q1 的 4 條是 H1、Q2 等式的線性結果，獨立等式是 8 條；不影響正確性，只是計數話術）。

### 2.1 處分投資利益：Q2 欄位是真的，不是累計數複製

- 附註「其他利益及損失」表（raw line 8535 附近）欄位標題原文：`2026年4月1日至6月30日 | 2025年4月1日至6月30日 | 2026年1月1日至6月30日 | 2025年1月1日至6月30日`；`N7225 處分投資利益（損失）` 該列為 `108,602 | 27,726 | 108,602 | 27,726`。
- 2025 年也是 Q2＝H1（27,726），兩年都「全部落在 Q2」看起來可疑，所以再拿現金流量表交叉：`ifrs-full:AdjustmentsForGainLossOnDisposalOfInvestmentsInSubsidiariesJointVenturesAndAssociates` H1 = −108,602；`ifrs-full:ProceedsFromSalesOfInvestmentsAccountedForUsingEquityMethod` H1 = 117,057；權益變動表 `tifrs-es:DisposalOfInvestmentsAccountedForUsingEquityMethod` 資本公積 −355。三處吻合，性質是**處分權益法投資**。
- 因此 Q2 業外 114,324 扣掉 108,602 = 5,722，與 Q1 業外 4,752 同量級。README「不能把 Q2 EPS 直接乘四」有據。
- README 另一句「也不能把全部業外收益都當成一次性」也對：Q2 `OtherGainsLosses` 89,310 裡還有匯兌損失 −13,237、利息費用 8,602 等常態項。

### 2.2 EPS 加權股數：raw 沒有加權平均股數欄位，但有夠強的旁證

- raw 內 `WeightedAverage` 零筆，`加權平均` 文字零筆；EPS 附註只有基本 4.47／稀釋 4.45。
- `ifrs-full:IssuedCapital` AsOf20251231 = AsOf20260630 = 688,051 → 期間股本未變；`NumberOfSharesInEntityHeldByEntityAndByItsSubsidiaries` = 0（無庫藏股）。以面額 10 元推 68,805,100 股，EPS 反推 307,838 ÷ 4.47 ≈ 68,868 千股、560,965 ÷ 8.15 ≈ 68,830 千股，落在四捨五入容差內。
- 3491 `inputs.json` **沒有記任何股數欄位**，也沒記稀釋 EPS。這與 8046 目錄的處理不對稱（見 §3.3、§3.4）。

### 2.3 「8 月併購」註記有出處，但 inputs.json 沒指路

- `inputs.json` notes 第 3 條「Historical consolidated results precede August acquisition consolidation」在 raw 期後／重大事項附註有原文：「本公司於115年7月15日董事會決議取得巨頻科技股份有限公司…截至115年8月12日止，已向非關係人購買巨頻公司41.66%股權，購買價款共計1,489,650仟元，收購完成後持股比例自9.66%增加為51.32%。」
- README「併購後分給其他股東的獲利」因此有據（合併後 NCI 約 48.68%）。缺點是 `inputs.json` 沒給這段的定位，讀者無法從檔案本身驗證。**建議補 `source.locations` 指向該附註**。
- 我的推論（非 raw 事實，標明）：從 9.66% 增至 51.32% 屬 IFRS 3 分步收購，原持有 9.66% 要按取得日公允價值重衡量入 Q3 損益，這會再製造一筆非本業項目。R94 主題正是「拆清楚賺錢來源」，Q3 財報出來要先看這條。

### 2.4 3491 漏掉的一件事實：H1 新發可轉債

- `tifrs-SCF:ProceedsFromIssuingBonds` H1 2026 = 1,733,648；`tifrs-es:DueToRecognitionOfEquityComponentOfConvertibleBondsPreferenceShareIssued`（資本公積）= 649,074；`ifrs-full:NoncurrentPortionOfNoncurrentBondsIssued` AsOf20260630 = 1,082,739。稀釋 EPS 4.45 < 基本 4.47 也是同一件事的痕跡。
- 這是 R94 資料夾裡**唯一會改變未來股數**的官方事實，卻沒進 3491 `inputs.json`，而 README 只對 8046 提「股數假設」。既然 R94 自稱是「歷史獲利橋接、下一步接未來 EPS」，這筆不能省。

### 2.5 3491 extract.py 品質

- 用 `HTMLParser` 走 `ix:nonfraction`，逐欄 assert `unitref`、`scale`，處理 `sign="-"`，同 key 多筆要求值一致（例如 `ProfitLossBeforeTax` 在綜合損益表與現金流量表各出現一次）。**這支是對的寫法**，可當 8046 的範本。
- 小疵：`round(H1 − Q2, 2)` 對整數欄位無害；EPS 差額 3.68 是「兩個四捨五入值相減」，notes 已聲明。

## 3. 8046 南電 · 逐欄核對

| 欄位 | H1 raw | Q2 raw | Q1 = H1 − Q2 | inputs.json | 判定 |
|---|---|---|---|---|---|
| Revenue | 24,752,716 | 13,575,475 | 11,177,241 | 同 | ✓ |
| GrossProfit | 5,131,055 | 3,359,610 | 1,771,445 | 同 | ✓ |
| OperatingExpense | 879,450 | 460,242 | 419,208 | **未抽** | ✓ 數字；缺欄 |
| ProfitLossFromOperatingActivities | 4,251,605 | 2,899,368 | 1,352,237 | 同 | ✓ |
| NonoperatingIncomeAndExpenses | 322,224 | 76,264 | 245,960 | **未抽** | ✓ 數字；缺欄 |
| ProfitLossBeforeTax | 4,573,829 | 2,975,632 | 1,598,197 | 同 | ✓ |
| IncomeTaxExpense | 1,003,419 | 713,848 | 289,571 | 同 | ✓ |
| ProfitLoss = Parent | 3,570,410 | 2,261,784 | 1,308,626 | 同 | ✓ |
| NCI | 0（raw 未列，Parent = ProfitLoss） | 0 | 0 | 0 | ✓ |
| Basic EPS | 5.53 | 3.50 | 2.03（算術差） | 同 | ✓（但見 3.2） |
| IssuedCapital AsOf20260630 | 6,461,655 | — | — | 同 | ✓ |

毛利 − 營業費用 = 營業利益、營業利益 + 業外 = 稅前，兩期都成立；README 的毛利率 15.85% → 24.75% 重算為 15.849% / 24.748%，正確，**但這兩個比率沒寫進 8046 `inputs.json`**（3491 有 `gross_margin_pct`），只活在 README 散文裡。

README 宣稱的 HTML 行號全部核對屬實：line 22 `<title> 8046 2026Q2 Financial report</title>`；88–95 公司代號／中英文名／2026／2／合併報表；4336–4338 三個 6,461,655；4471 起 Q2 營收 13,575,475；4789–4794 歸母淨利 2,261,784 / (187,429) / 3,570,410 / 20,044；4821–4826 基本 EPS 3.50 / (0.29) / 5.53 / 0.03。

### 3.1 extract.py 忽略 `sign` 屬性：2026 欄位全正所以沒炸，工具本身是錯的

- `one()` 的 regex `name="…" contextRef="…"[^>]*>(?:\s*\()?([0-9,]+)` 把 `sign="-"` 吞進 `[^>]*`，永遠回傳正數。
- 同一份 raw 的 2025Q2 就是反例：`ifrs-full:ProfitLoss From20250401To20250630 sign="-" 187,429`、`ProfitLossBeforeTax sign="-" 226,580`、`IncomeTaxExpense sign="-" 39,151`、`NonoperatingIncomeAndExpenses sign="-" 592,659`。拿這支去抽 2025Q2 會把虧損 1.87 億印成獲利 1.87 億。
- 也不驗 `scale`／`unitRef`（3491 那支有驗）。這次沒出事是因為 8046 的 2026 欄位剛好全正、全 scale=3。**判定：latent P1，不能沿用到下一季或另一家。**

### 3.2 EPS 不是抽的，是寫死的；README 說法超出程式實作

- `extract.py` 第 34–35 行：`values["h1"]["eps"] = 5.53`、`values["q2"]["eps"] = 3.50`，未從 raw 讀取。
- README §可重現檢核寫「以 H1／Q2 contextRef 抽取各欄」——EPS 不在其中。數值本身我已由 raw `ifrs-full:BasicEarningsLossPerShare` 核對正確，但**這是 README 對自身工具的過度宣稱**，要改寫成「EPS 為人工核對後寫入的常數」或改成真的抽。
- 同理 `assert q1["revenue"] == 11177241`、`assert q1["parent_net_income"] == 1308626` 是把結論寫進斷言：任何 raw 換版都會直接紅，它驗的是「檔案沒變」不是「算法對」。可接受但要說清楚。

### 3.3 「面額 10 元」不在 raw 內

- 兩份 raw 都沒有「面額」文字、沒有 par value 欄位、沒有 `646,165,500` 這串數字。`inputs.json` 的 `par_value_twd: 10` 沒有 `source_location`，是台股慣例假設。
- 旁證夠強所以數字可信：股本三個時點都是 6,461,655 未變、庫藏股 0，EPS 反推 3,570,410 ÷ 5.53 ≈ 645,644 千股、2,261,784 ÷ 3.50 ≈ 646,224 千股，夾住 646,165.5 千股。
- 建議：README 把「面額 10 元」標為外部慣例假設，並把上述 EPS 反推寫進 `inputs.json` 當一致性 witness。這樣「未冒充加權平均股數」的說法會更硬——事實上 raw 支持「本期加權平均 ≈ 已發行」，比「未取得」更精確。

### 3.4 業外沒抽，8046 這一半的「拆清楚賺錢來源」等於沒做

用 raw 補算 8046 業外拆解（千元）：

| 項目 | H1 | Q2 | Q1（差額） |
|---|---|---|---|
| NonoperatingIncomeAndExpenses 合計 | 322,224 | 76,264 | 245,960 |
| 其中 ForeignExchangeGainsLosses_n | +74,096 | −37,781 | +111,877 |
| 其中 OtherGainsLosses（含匯兌） | +34,717 | −77,193 | +111,910 |
| 其中 InterestIncome_n | 81,189 | 44,309 | 36,880 |
| 其中權益法投資損益 | 25,435 | 12,638 | 12,797 |

- Q1 稅前 1,598,197 裡有 245,960（15.4%）是業外，Q2 只有 76,264（2.6%）。Q1→Q2 營業利益 +114%，稅前只 +86%，差距就是 Q1 匯兌利益 1.1 億翻成 Q2 匯兌損失 0.4 億。
- README 對 8046 只講營業利益與毛利率，這兩句都對；但 `inputs.json` 連 `nonoperating` 欄位都沒有，讀者拿 8046 稅前或 EPS 做橋接時無從拆。3491 抽了 12 欄、8046 只抽 7 欄，兩個目錄卻共用同一個 `"schema": "official-operating-inputs/1"`——同名 schema、不同欄位集，這是會咬人的不一致。

### 3.5 其他

- `TEXT = RAW.read_text(encoding="utf-8", errors="ignore")`：raw 是 big5（第 3 行 `charset=big5`）。這次 `ix:nonFraction` 與 `contextRef` 計數在兩種解碼下都是 848／991，沒漏 tag，但 `errors="ignore"` 是靜默丟位元組，中文斷言一律做不了。3491 那支用 big5 是對的。
- 身份斷言 `'>2<' in TEXT`、`'>2026<' in TEXT`、`'>8046<' in TEXT` 是全文子字串（`>2<` 出現 4 次、`>8046<` 329 次），沒綁在 `Quarter`／`Year` 標籤旁，鑑別力接近零；`<title>` 那條才是有效錨點。
- `inputs.json` `as_of: 2026-09-18（星期五）`，但 raw 檔案 mtime 為 2026-09-20（星期日） 17:49，且沒有 `provenance` 欄（3491 有「Reused archived R76…no new fetch」）。repo 內找不到另一份同 hash 的 8046 2026Q2 MOPS 原件，所以這應是本輪新抓；抓取日與 as_of 哪個對，資料夾內無法判定。要補一行 provenance。

## 4. README 敘述 vs 證據

| README 句子 | 判定 | 依據 |
|---|---|---|
| 3491 Q1 營業利益 3.14 億 → Q2 2.41 億；EPS 約 3.68 → 4.47 | ✓ | 313,644 / 241,443；8.15 − 4.47 |
| Q2 業外淨收益 1.14 億，其中處分投資利益 1.09 億 | ✓ | 114,324 / 108,602，四欄附註 + 現金流量表交叉 |
| 不能把 Q2 EPS 直接乘四 | ✓ 結論有據 | 扣處分後 Q2 業外 5,722 ≈ Q1 4,752 |
| 併購後分給其他股東的獲利 | ✓ 有出處，但檔內無定位 | 期後附註：巨頻 41.66% / 1,489,650 千元 / 9.66%→51.32% |
| 舊模型 Q4 營收 11 億與明年上半年成長 20% 是研究假設 | 範圍外，未驗 | 不在本資料夾，README 也已標為假設 |
| 處分利益為稅前數字，不可直接由稅後 EPS 扣除 | ✓ | 附註為稅前；正確的保守聲明 |
| 8046 Q1 營業利益 13.52 億 → Q2 28.99 億；毛利率 15.85% → 24.75% | ✓ | 1,352,237 / 2,899,368；15.849% / 24.748% |
| 8046「以 H1／Q2 contextRef 抽取各欄」 | ✗ 過度宣稱 | EPS 寫死（§3.2） |
| 8046「已發行股本 6,461,655 千元、面額 10 元」 | 數字 ✓；面額無出處 | §3.3 |
| 「所有金額底稿保留新台幣千元」 | ✓ | 兩份 inputs.json 皆千元 |
| 「EPS 為元／股」未註明基本／稀釋 | 需標明 | 兩家 raw 皆有稀釋 EPS（3491 4.45／8.11；8046 3.50／5.53） |
| 「講稿與簡報維持 R88 凍結；尚未發布到 VM」 | 範圍外，未驗 | 本輪只看 r94 目錄 |

## 5. 缺陷清單（依嚴重度）

1. **P1 · 8046/extract.py 忽略 `sign` 屬性**（§3.1）。這次數字對是運氣。修法：改用 3491 的 `HTMLParser` 版本，或至少 `if 'sign="-"' in tag: value = -value` 並 assert `scale="3"`／`unitRef="TWD"`。
2. **P1 · README 宣稱 8046 EPS 由程式抽取，實為寫死常數**（§3.2）。不是數字錯，是 provenance 說謊。改字或改碼二選一。
3. **P2 · 8046 未抽 `NonoperatingIncomeAndExpenses` 與 `OperatingExpense`**（§3.4）。R94 主題對 8046 只完成一半；同名 schema 不同欄位集。
4. **P2 · 3491 漏記 H1 新發可轉債 1,733,648 千元與稀釋 EPS**（§2.4）。這是資料夾內唯一會動未來股數的官方事實。
5. **P2 · 「面額 10 元」與 8046 `as_of` 無檔內出處**（§3.3、§3.5）。補 provenance 與 EPS 反推 witness。
6. **P3 · 「8 月併購」註記缺 raw 定位**（§2.3）。
7. **P3 · EPS 未標「基本」；「12 個等式」實為 8 個獨立等式；8046 身份斷言弱、`errors="ignore"`**。

## 6. 我沒做、也不該由我做的事

- 未改任何 `inputs.json`／`extract.py`／README；本檔是資料夾內唯一新增。
- 未推翻任何已驗數字：本審查零筆數值更正，全部缺陷都在工具穩健性、欄位完整性與敘述精確度。
- 未評分、未排名、未更動教材凍結狀態。
