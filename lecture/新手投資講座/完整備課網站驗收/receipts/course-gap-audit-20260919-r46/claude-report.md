# R46 課程完成度稽核與缺口修補（Claude 原文）

日期：2026-09-19（六）
模型：claude-fable-5-1（Claude Code CLI，派工 brief 執行）
對象：`2026-09-18-U01-U70逐項對照.md`、`完整問題清單逐項落地.md`、`課堂主稿.json`（R46）、六條產出頁、`current-materials-manifest.json`、`check-owner-requirements.mjs`、R41–R45 收據原文、`owner-prompts.md` U01–U70 原話
性質：只讀主稿與出貨面；**沒有改主稿、沒有重發 VM、沒有更新 Artifact、沒有 commit／push、沒有抓任何新市場數字。** 新增檔案全部在本目錄。

---

## 0. 先講結論

1. **Codex 的假設「66/70 已落地＋41/41 PASS ⇒ 除三個外部門檻外實質完成」不成立。** 不是因為 41/41 假，而是那兩個數字量的是別的東西：`run-all` 量本機可重跑的靜態契約（它自己在輸出末行寫 `claim: arithmetic, string contracts and local Chromium layout only`），而「66/70」是 `check-user-requirements-consistency.mjs` 拿**硬編的**預期清單（L53–55 `'24,25,37,67'`）比對標籤是否相符，還反過來**斷言** U23／U27／U49／U61 必須是 `已落地`（L64–66）。它是標籤政策，不是證據量測；本輪找到的五條 `已落地` 失守（下表）全部穿過它。

2. **至少五列 `已落地` 的現行證據對不上需求**（file:anchor 見第 2 節與 `gap-ledger.json`）：
   - **U46 podcast 交接**：transfer 文字是 R46，但唯一機器收據 `podcast-handoff-receipt.json` 是 09-17 舊 sha（12,199 bytes vs 現行 13,575）且記錄 `actual_builder.status = blocked_before_complete_brief`、`production_files_written = false`。podcast 端從沒消費過它。
   - **U41 嚴格互審 10/10**：兩份 on-record 10/10（Claude R45、Codex R45）都明文限定「本機互審與驗收程式」（`codex-review-r45.md` L50）。課程內容層對 U01–U70 沒有任何一份 10/10 收據。用範圍縮小關掉 owner 對課程的要求。
   - **U11 本人投報率背景**：講師介紹、雙海報、canonical PDF 印「起點約 9.2 倍／+820%」；owner 在 U24 原話是「翻十一倍」。三個對外檔的數字與本人口述不一致，且沒有口徑／截止日。
   - **U31 CLI 更新**：列上寫「2026-09-19 再跑 `claude update` 回報 up to date」，磁碟上唯一收據是 09-15 的 2.1.270→2.1.272。今天 `claude --version` 是 2.1.278（我實跑），但 09-19 那次執行沒有任何收據。
   - **U18 分點／集中度**：落點寫「籌碼方法段與**觀察器**」，但 `market-observer.html` 集中度＝0、法人＝0、集保＝0；投影第 19 頁那 5 分鐘只有 105 個字，富邦新店／散戶／下車在投影上都是 0。方法只存在於散文，主稿自己也承認「籌碼這一格今天是空的」——揭露是誠實的，落點欄是錯的。

3. **U24/U25 我獨立重算 22 檔（新 runner `compute-40pct-distance.mjs`，只吃既有凍結輸入）**：無條件跨 40% 的仍只有緯創一檔；華邦（CB 低緣）、技嘉（外部目標回推倍數）、智邦（25 倍研究折讓）三檔距門檻**不到 1% 價格波動**（−0.50%／−0.61%／−0.44%），AES 在 −3.12%；其餘 14 檔要 ≥5% 跌價、放大倍數或 EPS 上修。**3–5 檔各 40–50% 在 9/16 凍結價下是算術上湊不滿，不是文件缺口。** 那三檔任何一檔要跨線，都要換價格日、加 0.2 倍、或取敏感度高緣——三種都是挑選假設，本報告不做。

4. **出貨面實際存在的東西（第 4 節逐項）**：AI→生活→產品→台灣供應鏈七格鏈、四因子逐股逐族群映射、三把尺公開網站路徑（Yahoo 股市＋證交所）、遊戲兩種角色＋20 秒互嗆＋吸／派籌 SVG、150／95 分鐘配時、Google Maps 連結、29 張公開課後卡零私人外洩、投影最後一頁印課後網址——這些**都在出貨頁上，不是只在私人筆記**。真正只在私人筆記或散文層的是：籌碼方法的細節（U16–U18）與大健康的反問答（合理，那是 Q&A）。

5. **U24／U25／U37／U67 維持 OPEN。** 本輪沒有任何新證據能關它們。

6. **可整合、不碰主稿的修補物已放在本目錄**：`gap-ledger.json`（十條 finding，每條含路徑錨點／現狀／建議修法／指令）、`compute-40pct-distance.mjs`＋`model-pack-40pct-distance.{json,md}`（22 檔 40% 距離包，含 mutation 收據）、`verifier-environment.json`。

---

## 1. 直接反駁 Codex 的假設

> 「因為 66/70 列標已落地、41/41 靜態檢查通過，所以課程除三個外部門檻外實質完成。」

**這句話把兩個 gate 的輸出當成了它們沒量的東西。**

- `run-all-checks.mjs` 41 步（我重跑：`ran 41 / failed 0`）的最後一行就是它的邊界聲明：`"claim": "arithmetic, string contracts and local Chromium layout only; not a rehearsal, not a projector, not a publication receipt"`。它不讀 podcast 收據的 sha 是否等於現行檔、不讀 CLI 更新收據、不讀觀察器有沒有籌碼欄、不比對對外印的倍數與 owner 口述。
- `check-user-requirements-consistency.mjs`（第 41 步）的「66/70」來源是 L46–66：先硬編 `expectedPartial = '24,25,37,67'`，再斷言矩陣裡的 `部分完成` 集合**等於**它；接著斷言 U23／U27／U49／U61 **必須**是 `已落地`。這支 gate 的功能是「矩陣標籤沒有偏離政策」；一列的證據變弱時它不會翻紅——F01（收據 stale＋builder blocked）、F02（分數範圖縮小）、F05（收據缺）、F06（落點指到沒有欄位的頁）都在 41/41 綠的狀態下存在。
- `check-owner-requirements.mjs` 是唯一有證據推導的 gate，但它只覆蓋 U04/U28、U23、U24-U25、U27、U37、U41、U49/U61、U63、U67 九組；其餘約 60 列沒有任何逐列 predicate。

所以正確的說法是：**「66/70」是標籤政策的輸出；41/41 證明靜態契約成立；兩者都不證明任何一列的需求被滿足。** 本輪用需求原話逐列對證據，找到 5 列標籤失守（高 2、中 3）、1 列同表自相矛盾、3 列措辭需收緊。Codex 判斷的方向（「其他列可能只是文字宣稱」）是對的；「除三個外部門檻外實質完成」不對。

---

## 2. 逐條 finding（file:anchor 全在 `gap-ledger.json`，此處摘要）

| # | 列 | 矩陣標籤 | 判定 | 嚴重度 | 一句話證據 |
|---|---|---|---|---|---|
| F01 | U46 | 已落地 | OVERSTATED | 高 | `podcast-handoff-receipt.json`：input.sha `12f882…/12,199B` ≠ 現行 `90aabec…/13,575B`；`actual_builder.status=blocked_before_complete_brief`（ep57 不在 registry）；`production_files_written=false` |
| F02 | U41（連帶 U37） | 已落地 | OVERSTATED | 高 | `codex-review-r45.md` L50「這個 GO 只代表本機互審與驗收程式已達 10/10」；R45 Claude §0 三個缺陷全是 gate 基礎設施；課程內容層無 10/10 收據 |
| F03 | U11（連帶 U10） | 已落地 | INCONSISTENT | 中 | `講師介紹.html`／`雙海報.html`／canonical PDF 印「約 9.2 倍、+820%」；`owner-prompts.md` U24「翻十一倍」；無口徑、無截止日 |
| F04 | U25 ↔ U63、硬邊界 4 | 部分完成／已落地 | INCONSISTENT | 中 | U25 尚缺欄「7 個尚無同窗估值」；U63、硬邊界 4、after-class、入口皆寫「11 個方向待補」。r18 矩陣：20−9＝11；7 是把四個「只有條件橋」的方向算成有估值，違反同文件「條件橋≠同窗模型」 |
| F05 | U31 | 已落地 | RECEIPT_MISSING | 中 | 唯一收據 `2026-09-15-產業脈絡/cli-update.json`（2.1.270→2.1.272）；09-19「再跑 claude update／up to date」無收據；今日 `claude --version`＝2.1.278 |
| F06 | U18 | 已落地 | OVERSTATED | 中 | `market-observer.html` 集中度 0／法人 0／集保 0；投影第 19 頁 105 字；after-class 兩句互相打架（「能給法人買賣超與集保」vs「沒取到當日法人買賣超」） |
| F07 | U17／U16 | 已落地 | BOUNDARY_OK | 低 | 群創「主力獲利了結→回漲」（U17 原話）在三個出貨面都是 0；改寫成 U18 版「有人在承接」。華邦「抱一個月」有、且帶「本人經驗未對帳」標籤 |
| F08 | U04／U28 | 已落地 | BOUNDARY_OK | 低 | `native-receipt.json.independence_evidence`：A/B 長短網址無 path 讀回寫同一個本機檔名，「WEAKER witness」；只有 C/D 是獨立檔。結果正確，「四路」措辭過強 |
| F09 | U44 | 已落地（相容別名） | INFO | 低 | 兩個同 sha 的 PDF（已登記別名）；410 bytes 的 `課後延伸-主線與挑戰者.html` 轉址殘檔；五份各自宣稱權威的狀態文件 |
| F10 | 全表 | — | INFO | 結構 | `check-user-requirements-consistency.mjs` L53–66：預期清單硬編、且斷言四列必須 `已落地`——量標籤不量證據 |

每條的**建議修法**寫在 ledger 的 `proposed_fix`，全部可以不碰主稿完成：F01 是 podcast 端登錄 ep57＋重跑 builder＋新收據（並在 `check-final-checklist.mjs` 加「receipt.input.sha == sha(現行 transfer)」）；F02 是把 U41 拆成 `U41-gates`（CLOSED）與 `U41-content`（OPEN）；F03 要 owner 裁決數字與口徑（產品／個人宣稱，不是 LLM 能決的）；F04 是把 7 改成「11（其中 4 個只有條件橋）」並在 `check-doc-counts.mjs` 加錨點；F05 是補 09-19 收據或刪句；F06 是落點欄拿掉「觀察器」或把 09-16 三大法人代理表接進觀察器。

---

## 3. U24／U25：不挑選假設，能不能湊到 3–5 檔 40–50%？

**方法**：新 runner `compute-40pct-distance.mjs` 讀 `課堂主稿.json#candidateAuthority`（12 列，**取基準欄不取 headline**）＋ `r18-unmodeled-directions-20260918.json`（其餘 10 檔），共 22 檔＝矩陣所稱「已建模型或條件橋的 22 檔」，逐檔重算基準空間（與宣告值差 >0.07 就 throw），再算三個獨立維度：價格要跌到哪、凍結價下要幾倍、EPS 要上修幾成。沒有任何新市場數字。

**結果**（全表在 `model-pack-40pct-distance.md`）：

| 狀態 | 檔數 | 名單 |
|---|---:|---|
| 基準無條件跨 40% | 1 | 緯創 +47.05% |
| 距門檻 <1% 價格波動 | 3 | 華邦 39.30%（CB 低緣，價 −0.50%）、技嘉 39.14%（倍數由外部目標回推，價 −0.61%）、智邦 39.39%（25 倍研究折讓，價 −0.44%） |
| 1–5% | 1 | AES-KY 35.64%（價 −3.12%） |
| 需 ≥5% 跌價／放倍數／EPS 上修 | 14 | 奇鋐 28.24、勤誠基準 29.39、台積電橋 27.74、聯茂 25.30、光聖 17.08、世芯 20 倍 14.41、台燿 −3.02、中砂 −27.39、華城 −33.32、欣興 −42.74、順達 −52.34、巨有 −56.63、昇達科 −60.88、聯亞 −67.99 |
| 無正獲利基底／無可靠倍數 | 3 | 上詮、波若威、創意 |

**Headline 跨線但基準沒跨，因此不計**：華邦 42.84（未計 CB）、世芯 43.02（只在 25 倍）、技嘉 40.00（490 元＝外部目標本身）、勤誠 41.13（H2＝H1×1.5 上行情境）。

**判斷**：要求在凍結輸入下**不可能**成立——而且不是「差一點」的那種不可能：三檔近門檻者各自跨線的唯一途徑就是（a）換到另一個價格日且剛好跌 ≥0.5%、（b）研究倍數多給 0.2 倍、（c）取敏感度區間的高緣。三者正是 brief 要我不做的挑選。R18 已經把 11 個未建模方向做過條件橋，得到 1 個條件跨線（世芯 25 倍）與 7 個深度負值，「再建幾個模型」也不是現實路徑。

**要改變什麼才可能**：① 價格日政策（改用較晚的有日期收盤，需官方＋第二來源，本輪未做）；② 門檻定義（owner 決定，例如基準 ≥35% 就會是 5 檔：緯創、智邦、華邦、技嘉、AES）；③ 三檔近門檻者有新的公司指引把同窗 EPS 抬高 0.5–1.5%。①③要新資料、②是商業判斷，都不是本輪能替 owner 做的。

**runner 有牙**：把緯創 comparePrice 183→190 後執行，runner 以 `緯創 recomputed 41.64 != stated 47.05` 退出 1；主稿用 cp 備份還原，sha 前後相同（`e30c308f…`）。

---

## 4. 出貨面到底有沒有（不是私人筆記有沒有）

| 項目 | 投影 `classroom.html`（32 頁） | 課後 `after-class.html` | 其他 | 判定 |
|---|---|---|---|---|
| AI×人的生活（690 訂閱、工業革命、煤礦） | 第 3–5 頁；690×4、工業革命×3、煤礦×1 | 有 | 私人稿有大健康反問答；投影 0（合理，是 Q&A） | **在** |
| 產業→產品鏈（七格） | 第 4 頁［圖］、第 10 頁「錢經過哪幾手」［圖］ | `#ai` 七格表 | 私人 stageHtml 逐格口白 | **在** |
| 四因子映射 | 第 11 頁族群層一句（散熱＝轉＋財／HBM＝轉＋缺／華邦 NOR＝漲＋缺＋財／CCL＝漲＋財）；第 12–15 頁標題逐股「轉・財」「漲・缺・財」 | ×16 | 私人 ×20 | **在**（族群層只一句） |
| 三把尺公開網站 | 第 22–29 頁（Yahoo 股市 EPS／營收、證交所 PB 表） | 七欄位表＋學員自填欄 | — | **在**（U22 滿足） |
| 遊戲：兩種角色／互嗆／吸派籌圖 | 第 2 頁只是 70 字啟動頁；吸籌／派籌在投影 deck＝0 | 4／4 | 遊戲 deck 15 幕：股民＋主力（老師）、第 11–12 幕吸／派籌 SVG、教案 §二 20 秒互嗆 | **在遊戲 deck**；真人待驗（U67） |
| 150／95 分鐘配時 | 第 1 頁「今天怎麼走」；150 分鐘×1 | 95 分鐘×1 | hub：95／150；arrival：14:00–16:30／150／14:00–15:35；段落合計 15+7+13+5｜5+12+7+4+7＝75 講授＋20 休＝95 ✓ | **在** |
| 交通連結 | — | — | `arrival.html`：`https://maps.app.goo.gl/Bwo4sAcTm2YFM8HJ9`＋輕軌／捷運步行；hub 連 arrival | **在** |
| 課後包 | 第 32 頁印 after-class 網址 | 29／29 公開卡渲染，私人 id 外洩 0 | hub 卡 | **在** |
| podcast 交接 | 0 | 1 | `course-transfer-current.md` R46 文字有；收據 stale＋builder blocked（F01） | **文字在、消費無證** |
| 籌碼方法（U16–18） | 第 19 頁 105 字；富邦新店／散戶／下車＝0 | 富邦新店×2、散戶×4 | 觀察器無籌碌欄（F06） | **散文層在、資料層空**（主稿自己承認） |

---

## 5. 本輪新增／執行了什麼

**新增檔（全部在本目錄，不進主稿、不進出貨面）**
- `gap-ledger.json` — 十條 finding，機器可讀：rows／matrix_status／verdict／severity／evidence[path+anchor]／proposed_fix／commands_run；另含 U24/U25 pack 摘要、出貨面存在表、保持 OPEN 清單、未做事項。
- `compute-40pct-distance.mjs` — 可重跑；輸入缺檔、列數≠22、重算與宣告差 >0.07、或「無條件跨線者≠恰好緯創」都 throw。
- `model-pack-40pct-distance.json` ／ `.md` — 22 檔距離包。
- `verifier-environment.json` — node v24.13.1、CLI 2.1.278、指令清單、副作用聲明（run-all 第 1 步重建了 `分享教材/*.html`，mtime 變、bytes 與 manifest hash 逐一相同）。

**跑過的檢查**
```
node run-all-checks.mjs                       → ran 41 / failed 0
node check-owner-requirements.mjs             → NO-GO; Open: U24-U25, U37, U67
node compute-40pct-distance.mjs               → 22 rows, crosses_40_at_base = [緯創 47.05%]
mutation (緯創 comparePrice 183→190)          → exit 1 「recomputed 41.64 != stated 47.05」; master restored, sha same
shasum 7 canonical assets                     → 全部等於 manifest.canonical_sha256
claude --version                              → 2.1.278
```

**沒做的**：commit／push、VM 發布、Artifact 更新、主稿編輯、任何價格抓取、`claude update`（會改 owner 機器狀態）。

---

## 6. 誠實邊界

- 本報告的「已落地失守」是**對照需求原話**的判定；矩陣自己的定義「已落地＝有現行檔案與可重跑證據」較弱，在那個定義下 F01／F05／F06 仍算有檔案。問題正是這個定義讓標籤與需求脫鉤——這也是 Codex 假設會成立的原因。
- F03 的 9.2 倍 vs 11 倍我**沒有**判誰對；那是 owner 的個人宣稱，需要他給口徑。
- 40% 距離包只證明「凍結輸入下湊不滿」，不證明未來價格不會讓它成立，也不證明會。
- 我沒有跑 Chromium／真機／跨帳號；U37 的現場表 A–E 全空，維持 OPEN 是正確的。

---

- done: 讀完 U01–U70 原話與矩陣、主稿 12 個頂層鍵、32 頁投影、29 張公開卡、遊戲 deck 15 幕、manifest、owner gate、R43–R45 收據原文；重跑 41/41；找出 5 列 `已落地` 失守＋1 列同表矛盾＋3 列措辭；建 22 檔 40% 距離 runner 並做 mutation；寫 ledger 與本報告。
- changed files:（全部新增，皆在 `完整備課網站驗收/receipts/course-gap-audit-20260919-r46/`）`claude-report.md`、`gap-ledger.json`、`compute-40pct-distance.mjs`、`model-pack-40pct-distance.json`、`model-pack-40pct-distance.md`、`verifier-environment.json`；另 `.tmp/gap-audit-r46/`（run-all log、master 備份、mutant stderr）。**主稿、出貨面、VM、Artifact、git 皆未變。**
- risks: (1) F01 若 podcast 端不重跑 builder，週三集會拿到沒被消費過的 R46 交接；(2) F03 三個對外檔印的倍數可能與 owner 當天口述不同，現場會被聽眾對到；(3) 標籤 gate 的硬編清單會讓本輪五條失守在下一輪繼續全綠——不改 predicate 模型，同 class 會再穿。
- next best step: 把 ledger 的 F01／F04／F05／F06 做成四個逐列 evidence predicate 接進 `check-user-requirements-consistency.mjs`（receipt sha 相等／方向數與 r18 矩陣相等／CLI 收據日期／觀察器欄位），先在現行樹上跑一次讓它變紅，再修文字；F02 拆 U41；F03 拿去問 owner 一句：「對外要印 9.2 倍還是 11 倍，起點與截止日是哪天？」
- 我反駁 Codex 的地方：「66/70＋41/41 ⇒ 實質完成」把標籤政策 gate 的輸出當證據量測。`check-user-requirements-consistency.mjs` L53–66 是硬編預期清單並斷言四列必須已落地；`run-all` 自己聲明只驗算術、字串與版面。五條失守（U46 收據 stale＋builder blocked、U41 分數限 gate 程式、U11 9.2 倍 vs 11 倍、U31 無 09-19 收據、U18 觀察器無籌碼欄）都在 41/41 綠下存在。Codex 說「其他列可能只是文字宣稱」是對的；「除三個外部門檻外實質完成」不對。另外我不同意把 U24/U25 描述成「還差一點」或「再建模型就會有」：22 檔重算後三檔距門檻 <1% 價格波動，但每一條跨線路徑都是挑選假設，R18 的 11 個條件橋也只產生 1 個條件跨線。
- correctness: 9.5/10（F03 的 9.2 vs 11 我只能證明不一致，不能證明哪個對；F08 的四路弱證據判定引用收據自己的措辭，未重做讀回）
- coverage: 9/10（沒跑 Chromium 版面、沒開真機、沒重讀 VM HTTPS；七檔長卡「多 50 字」無 baseline 可比，未評）
- regression-safety: 10/10（零 production 變更；主稿 mutation 後 cp 還原 sha 相同；run-all 重建物 bytes 與 manifest 逐一相同；新增檔只在 receipts 子目錄與 .tmp）
- verdict: NO-GO（課程實質完成度 <66/70 已落地；U24/U25、U37、U67 維持 OPEN，另加 U46、U41-content、U11 需先處置）
