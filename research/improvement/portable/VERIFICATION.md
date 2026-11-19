# 回流候選核實操作卡（RS-40）

接在 [INTAKE.md](INTAKE.md) 之後：收件把聊天端交回的東西保全成「未經核實的候選」，本流程讓**沒有寫來件的人**回原件核實，並留下只追加的紀錄。核實通過不等於採用：不改 intake 收據、不改 `pr_eligible`（仍是 false）、不改研究規則與已發布包。這是 L2「收件可入正本」的門的工程部分；入正本要另案、另有研究 owner 與本人裁示。

工具 `verification.py` 只用 Python 標準庫，離線，不上網、不查 DNS。它只負責：工作單、紀錄格式、檔案 SHA-256 與差異比對、結論能不能成立的狀態轉換。**取得官方原件是驗證者的事**，原件以本機檔案交入，工具只算指紋、不複製內容。

## 流程（Assistant 照順序跑；都從 repo 根目錄）

1. **開工作單**。輸入收據 ID；收據在別的工作樹（例如本人貼回時用的 `/home/chenkuichen/app/jcv-self-media`）就加 `--intake-root`。收據不是 `received`／`duplicate`（退補、衝突、隔離）一律拒絕，敏感件先隔離去敏，不夾入任務或 PR。

   ```bash
   python3 research/improvement/portable/verification.py --intake-root /收件所在工作樹 order --receipt-id r-… [--finding RS24-A-01 | --item 項目ID]
   ```

   工作單固定列：收據 ID／原件 SHA／接收時間、固定包版本與來源 commit、來件自稱分類、候選 ID 與內容指紋、來件宣稱的缺證與矛盾、來件平台與 run、**待核的逐項主張（assertion）**。同一收據同一主題重開是冪等的，不改既有工單。
2. **固定包忠實度先機械核**（只有 checkpoint 工單有）：`verification.py autocheck wo-…`。它讀固定包的 `projection.json`，核 finding 引用的 ledger 狀態與盲點代號是否真在包裡；相符記 `verified`、不符記 `contradicted`。這一層只證「來件引用的和固定包一致」，不證任何外部事實。比對列由工具從固定包讀出，驗證者自填的列（即使檔案正確）一律拒絕。
3. **外部事實由驗證者回原件**：驗證者自己取得發行者原件，填一份 `rs.verification-input/v1` JSON（範本見下），再 `verification.py record --input 檔`。原件取不到就照實寫 `original: null`，結論只能是 `unverified`，並列缺什麼。
4. **看狀態與跨來件查詢**：`show wo-…` 看工單、全部紀錄與有效狀態；`lookup --claim RS24-A-01`（或 `--fingerprint`）跨收據、跨來件查同一主張。同內容指紋的多張工單各自累計紀錄，**不會互相自動核實**。
5. **匯出可提交的紀錄**（只限來源 checkpoint 已在 Git 的工單）：`export wo-…` 寫到 `research/improvement/portable/verifications/<工單ID>/`，再 `verify-export <目錄>` 驗指紋與紀錄鏈。feedback 候選一律留在 `.tmp/feedback-verification/`（已被 `.gitignore` 排除），不匯出、不進 PR。

## 驗證者提交格式

```json
{"schema": "rs.verification-input/v1", "order_id": "wo-…", "assertion_id": "X-OFFICIAL",
 "verifier": {"handle": "代稱", "kind": "human｜agent｜tool", "platform": "none 或實際平台",
              "session_id": null, "relationship": "none｜forwarder｜same_platform_other_session｜same_session｜author_identity"},
 "original": {"class": "publisher_original｜custody_snapshot｜release_payload", "file": "本機檔案路徑",
              "publisher": "發行者", "url": "公開網址", "locator": "頁、表、列或段落",
              "retrieved_at": "含時區的取得時間", "as_of": "原件資料截止期間", "published_at": null},
 "comparisons": [{"field": "欄位", "kind": "number｜date｜text｜set｜sha256", "claimed": "來件宣稱", "original": "原件所載"}],
 "conclusion": "verified｜contradicted｜unverified", "reason": "代碼", "missing": ["缺什麼"], "notes": "自由說明或 null"}
```

`original` 可為 `null`（原件不可得）。檔案路徑只用來算指紋，不寫進紀錄。字串含疑似秘密或個資就整筆拒絕、不入庫。

**外部事實只核「明確宣告的結構化主張欄位」，工具不從自由文字猜數字。**

- checkpoint 工單的欄位取自鎖定帳本的 `numeric_contract`（扣掉 `unit`、`tolerance`、`rounding`），例如 RS24-A-01 是 `2025H1=1259410`、`2026H1=911645`。
- feedback 項目由開工單的人宣告：`order --item ID --declared-by 代稱 --claim-field 金額=1000 --claim-field 筆數=911645`（一次只能替一個項目宣告，來件須有引用來源）。**每個宣告值必須逐字出現在來件 observation**（NFKC、空白正規化後；前後不能緊接數字，所以 `100` 對不上 `1000`），找不到就拒絕開單（`claim_field_not_in_text`），不能手打一個數字去核。工單記下宣告者代稱（checkpoint 為 `locked-ledger`），**宣告者本人不能當這張工單的驗證者**（`verifier_declared_the_claim_fields`）。
- 工單開出後欄位與宣告者不能改：同一份收據同一主題再開、內容不同會被擋（`order_exists_with_different_content`）。宣告錯了要改，只能把原件重新收件成新收據再開新工單。
- 驗證者的每一列必須用宣告的欄位名，且 `claimed` 與宣告值完全相同；欄位外的列、改過的值一律整筆拒絕（`comparison_not_bound_to_claim`）。要 `verified`，所有宣告欄位都要有列涵蓋，否則留 `claim_values_not_covered`。
- **沒有宣告欄位的主張（自由文字）一律「需人工核對」**：工單列出原文片段（`claim_excerpt`），工具不收比對列、不能 `verified` 也不能 `contradicted`，只能 `unverified`（理由 `manual_check_required`）並把人工核對的缺口寫進 `missing`。短編號、區間、日期邊界、中文數量詞、正負號這些抓不準的寫法，都因此不會被工具自動算成涵蓋。
- `tool` 類驗證者只能核固定包忠實度，不能核外部事實。

來件自己的原檔（收件區的 `original.bin`）與固定包的 `projection.json` 不能當外部事實的原件（`self_referential_original`）：被核的東西不能證明它自己；這只擋逐位元組相同的檔案，改過一個字元的副本擋不住。

## 結論怎麼決定（工具強制，驗證者不能寫得比證據強）

| 結論 | 條件 |
| --- | --- |
| `verified` | 證據等級夠（固定包忠實度要 `release_payload`、外部事實要 `publisher_original`）＋逐項比對全相符＋原件資料期間與來件宣稱**同期**＋驗證者獨立＋聲明完整（發行者、公開網址、定位、取得時間）＋`missing` 為空；來件若自報有矛盾，`notes` 必須逐項說明處置。 |
| `contradicted` | 有原件（含已保管快照）且同期，但至少一項比對不符。**原件較新不算矛盾**：那是「之後新資訊」，只能 `unverified`（`original_newer_than_claim`），並保留新舊日期與數字差異。 |
| `unverified` | 其餘都是。必填 `missing`，說明缺什麼。 |

- 證據等級由工具判定，不由驗證者宣稱：檔案 SHA 在 `pilot-v2/sources.json`（RS-24 已保管的 S04–S12）就是 `custody_snapshot`，**即使自稱官方原件也最多留 `unverified`（`custody_snapshot_matches_only`）**；自稱保管但 SHA 不在登錄就當沒有證據。
- 期間：兩邊都是區間（年、半年、季、月）時必須整段相同，全年與單季即使截止日相同也算 `period_not_comparable`；任一邊是單日時點（如「截至 2026-06-30」的累計值）只比截止日；任一邊無法解析同樣不能 `verified`。
- 同一主張出現互相矛盾的獨立紀錄（有人 `verified`、有人 `contradicted`）狀態為 `disputed`，兩筆都留，不覆寫，交本人裁。
- 紀錄只追加：每筆紀錄含前一筆的指紋，檔案必須是工具寫出的規範位元組（多一個空白都算改過）；另有鏈尾錨點（私密區 `heads/`、匯出目錄 `head.json`）記筆數與鏈尾指紋，刪掉尾端或整條鏈會被發現。寫入先落「意圖檔」（整筆紀錄加新錨點），再寫紀錄檔、換錨點；中斷後下次進鎖（任何寫入、匯出或查詢）會依意圖檔補完，所以刪掉未錨定的尾筆也補得回來；所有檔案都先寫暫存再 rename，不會留下寫一半的紀錄。意圖檔補不完（損毀、與現有紀錄矛盾）只讓那一張工單 fail closed，其他工單照常；意圖檔也算「能改私密區的人」的範圍。`lookup` 遇到損毀的工單會整個失敗（fail closed），不會略過。匯出的檢查、發布與換錨點在同一把鎖內，錨點只能往前。錨點只擋單方刪尾；能同時改紀錄與錨點的人只能靠 Git 歷史發現。

## 「沒有寫來件的驗證者」怎麼檢查

工單記來件平台（優先用轉交者補述，模型自稱 unknown 時不採用）、run／checkpoint ID；紀錄記驗證者代稱、類型、平台、session 與和來件的關係。

- **拒絕（不留紀錄）**：關係自述為 `same_session`／`author_identity`；驗證者代稱或 session 等於來件的 run／checkpoint／export ID（忽略大小寫與空白）。
- **弱獨立**：與來件同平台（不同 session；平台寫法會正規化，網址取主機名，`chatgpt.com`、`chat.openai.com`、`ChatGPT (web)` 都算 ChatGPT，`claude.ai`、`claude.com`、`Claude (web)`、裸 `Claude` 保守算 claude.ai，`Claude Code` 是另一個平台），來件平台未知而驗證者是 agent，或 agent 填了工具認不得的平台名。只能留 `contradicted` 或 `unverified`，不能 `verified`。
- **獨立**：其餘。`tool`（如 `autocheck`）只用於固定包忠實度。
- 這些都是驗證者自述，工具只檢查它與收據已知身分是否衝突；**同家族模型跨平台核實仍算獨立，風險要在 `notes` 說明**，是否接受由本人裁。

## 本人什麼時候要裁示

- 紀錄出現 `disputed`。
- 要讓任何候選進正本、打開 `pr_eligible` 或再發包：本流程不做，另案開 PR 並由研究 owner 與本人裁示。
- 官方原件要付費、要登入或要從本人帳號取得。
- 敏感件要去敏後重交。
- 想接受「同家族模型」當 `verified` 的唯一驗證者。

## 2026-11-19（星期四）本人兩平台試用第 1 步的演練

對象：收據 `r-21c4140f382b40dfad0a37cf74e59b49`（claude.ai 正向停點，3 筆 finding，原件 SHA `29c3b365…5fba`）。結果已匯出到 `verifications/wo-2be894b0…`、`wo-754472ef…`、`wo-fbf5cb60…`。

| 層 | 結果 |
| --- | --- |
| 固定包忠實度（3 筆 finding 引用的 ledger 狀態與盲點，共 9 項） | 9 項 `verified`（工具機械核，證據是固定包 `projection.json`） |
| 外部事實（3 筆各 1 項） | 3 項維持 `unverified`：只有已保管快照（S08、S12）；S08 的 2026H1／2025H1 累計與年減幅重算符合、S12 的三個最大客戶占比符合，但**官方 MOPS 原表、三家年報原件頁碼與首次可用時間都沒有取得**。S12 是內部整理，不是年報原件 |

沒有任何一筆 `contradicted`。這不是研究採用，也不代表 claude.ai 的內容在官方原件層面正確。

## 已知的小缺口（不修，記在這裡）

- 帳本 `numeric_contract` 裡不是字串的值會被略過，該欄位不必核；目前凍結的帳本全是字串。
- 預測型帳本（RS24-A-05、A-06）的 operator、threshold 會被當成等值欄位；目前只因 `observation_end` 為 null、期間比對得到 unknown 而擋住，未來要先標為人工核對。
- 重複欄位名檢查在去空白前比對，`a=1` 與 ` a=2` 不會被拒，後者蓋掉前者。
- 來件沒有引用來源（S0）時，不能宣告欄位（會拒絕開單），只能人工核對。
- 工單只有一個 `claimed_as_of`：單日截止日配季度原件會被判同期，若欄位是半年累計，可能被誤記成 contradicted。
- 正負號、百分號由逐欄相等判定，工具不做單位換算。
- 宣告值邊界規則：前後不能緊接數字、不能是小數或千分位（`100.5`、`1,000,000`）的一截、前面不能接 `-`／`−`／`+`（`-12%` 不能宣告成 `12`）。以下寫法**擋不住**：en dash 等其他負號（`–12`、U+2010–U+2015）、括號負數 `(12)`、▼／△ 標記、以空格分千位（`1 000 000`）、區間兩端處理不一致（`1500-1800` 只擋右端，`1500~1800`、`1500–1800` 兩端都過）、`Q3`／`2026/06/30`／`2026年6月` 內的數字片段、科學記號 `1.5e3` 的片段、百分號。這些都比下一條「不綁欄位名」小，要成真原件也得剛好寫著那個值。
- 舊私密工單缺宣告者欄位時，送紀錄不會檢查宣告者（可核自己的舊單）；舊單請清掉重開。
- 宣告值只綁來件原文，不綁欄位名：原文寫「營收 1000、成本 100」，宣告 `營收=100` 會通過開單，之後若原件的營收真是 100 就會記成 verified。宣告者要自己對好欄位與數字，複審要看。
- 宣告者與驗證者都只比代稱（自述），同一個人換個代稱就能繞過；`locked-ledger` 代稱保留給鎖定帳本，不接受冒用。
- 本機私密區裡本流程更新前開出的舊工單沒有宣告者欄位：重開會因欄位缺漏而失敗、送紀錄時不檢查宣告者；舊工單請清掉重開（已提交的演練匯出已重新產生）。

## 不證明

- 沒有上網讀任何官方原件；`publisher_original` 路徑只用合成資料與已保管檔案測過。
- 驗證者身分與關係、「檔案確實來自發行者」都是驗證者自述。
- 自由文字主張只能人工核對，工具不證任何一句；結構化欄位由開工單的人宣告，宣告是否完整由那個人與複審負責。
- 沒有證明聊天端真的讀了固定包（那是 L1 兩平台試用本身的問題）。
- 沒有試過 ChatGPT 回件；兩平台的實際回件形狀以後可能需要補新的工單來源類型。
- 工具尚未接進任何自動排程；每次由 Assistant 手動跑。

## 檢查

```bash
python3 -m unittest discover -s research/improvement/portable -p 'test_*.py' -v
npm run verify:research
```

`test_verification.py` 用 RS-26 真回件、RS-24 已保管來源 S08 與 RS-17 彩排原件做正負件，並驗已提交的演練匯出沒被改過。
