# Q7-B 輪替 carry 綁定草案

本人已選 B「另簽輪替沿用」，但下列白名單、上限、期限與 exact 綁定**仍待本人再簽**。這份草案讓 P4 能準備確定的授權附件，現在沒有任何輪替包可據此沿用上季。本人目前不用操作；工程補齊附件後，才送下方文字與附件同次簽核。

草案日：2026-11-17（星期二）。選 B 的原話及出處見 [ownerRuling Q7](OWNER-RULINGS.md#q7)。carry 是「在明示期限內顯示已驗的上季原值」，不把它當本季合格資料。下列範圍與數值是**研究層本次提案**，不冒稱本人在選項卡已批准，也不是已存在的 P4 schema。

## 建議的最小白名單與上限

先限 R8 三試點的原代表，不因 40 家名單已簽就全數開放 carry。這是待審的保守起點，與 R1 名單批准範圍不同。

| directionId／方向 | 可提請沿用的 code／市場 | 同方向另一候選 | 限制 |
| --- | --- | --- | --- |
| 1 ODM／伺服器 | 3231 緯創／TWSE | 2382 廣達 | 只在該股仍是目標 judgment 的現任，且通過下列逐股條件時顯示。 |
| 3 散熱 | 3017 奇鋐／TWSE | 3324 雙鴻／TPEx | 另一候選不在本草案 carry 白名單，仍按有效完整研究參賽。 |
| 11 ABF載板 | 3037 欣興／TWSE | 8046 南電 | 完成補位後，不把前任 carry 權限移交新人。 |

建議上限是**每方向 1 股、全圖最多 3 股／3 方向 carried**，且只准同股緊接上一季的原值，不連續沿用兩季、不串接前一次 carried 快照作新來源。其他 17 方向與三試點的新候選都不在本次白名單。增加股票、方向、數量、季度或有效 judgment 清單，均另送 exact 內容本人簽。

逐股必須同時符合：仍在已簽 R1 池內；可信且非空的最新財報來源對該股是零列，沒有多列、期別不符或資料矛盾；有可驗的最近一次**未 carry、已接受 full** 上季來源；股碼／市場／方向、財報期別與原值一致；當日實價及必要 peer 可驗；研究與證據沒有獨立到期或重大事件失效。carry 只例外處理這次換季的「新季缺列」，不能解除其他 stale 原因，也不能把缺列說成尚未公告。實際是否缺列需後續當日原件重驗，本票沒有宣稱這三股現在缺財報。

上季值與來源日逐欄原樣保留，另標 expectedQuarter／carriedFromQuarter／absence reason／deadline；不能拿上一季 EPS 充作新季 EPS。無可驗來源、非白名單、缺當日價、獨立研究過期、多列／矛盾均顯示待補；全局來源、日曆、政策或 state 壞掉仍整版 STOP。

## 期限草案

建議最多 **3 個曆日**，與交易日分開。起算點固定為該公司／市場／目標季依法應公告期限的翌日 00:00（Asia/Taipei），終點為第 3 個曆日 23:59:59.999；不能從首次抓不到、重新簽核、換包或週末後重新起算。法定期限／例外必須由工程附件引可驗原件及 calendar，不能從本文件日期猜。

實際可用區間是：`effectiveFrom=max(完整新批准可用時間, 原定起點)`；`effectiveUntil=min(第3曆日終點, 新carry政策終點, 輪替政策終點, 每股獨立研究／證據效期, 同一事件既有A已簽終點〔如有〕)`。新季完整資料首次可驗時立即停止 carry；若出現其他隔離原因也立即停。批准晚於終點、期限不明或有效交集為空，就拒絕，不補過去、不向後挪 3 日。這三日是待簽建議，不是本票授予的新寬限。

工程須把每列計算結果填成**含時區的絕對起迄時間**，連同兩季名稱、依據與資料效期交本人簽；這份草案不造出現在可用的日期。R8 影子 20 交易日不會把 carry 延為 20 日。

## exact judgment、工程與批准附件

exact 是把確定檔案內容及其完整 SHA256 一起列出，SHA256 是核對內容有無變動的指紋。P4 應交一份有限、逐項列明的 `carry-binding manifest`；以下是附件欄位草案，**不是現成檔案路徑或正式 schema**，不得用萬用字元、目錄、commit 前綴或「任何依 policy 衍生者」代替 exact judgment 白名單。

| 附件組 | 每一筆必填確定內容 |
| --- | --- |
| 新授權 | 新 decision 的 ownerRef、可驗批准時間、用途與版本；本人簽的是 manifest 的 exact bytes，批准收據再引用其 SHA，避免把自身 SHA 塞回自身造成循環。draft 與缺值附件不能過 gate。 |
| 父政策與池 | 輪替 policy、R1 核准 pool、已審逐股研究及 review、seed／初始 state／baseline、calendar、季度與資料有效期的 repo／完整 commit／path／完整 SHA256。R1 記錄不能代替正式池的 exact refs。 |
| 每個允許的目標 judgment | `bundleId/path/sha256/directionId/code/market/researchRef`，逐個 target judgment 明列；同時綁導出的 selection／父委任 refs，重算後必須匹配。新 selection 導致 judgment SHA 不在有限清單時不得 carry，另提擴簽。 |
| 同股上季來源 | source judgment 的 bundleId／path／SHA，原未 carry 的 accepted full receipt／packet／filings／raw 路徑與 SHA、來源日期與期別；來源包與目標包是兩個不同 exact 綁定，不能只驗其中一個。 |
| 工程白名單 | U2 carry adapter、candidate-filings、U4 admission／衍生 judgment 驗證、新 schema／contracts、相關計算／發布／renderer／ledger拒收／監看 consumer 的完整實作 manifest；每檔 path／SHA256，完整工程 commit 與 code closure（實際會影響驗證及輸出的程式集合）指紋。工程續改即失配，不沿用舊閉包。 |
| 白名單與數量 | 上表三組 directionId／code／market；同一授權全圖 carried≤3、每方向≤1、僅緊接上季。peer 只核依賴，不因被引用就獲 carry 資格。 |
| 期限 | 每股 expectedQuarter／carriedFromQuarter、可驗法定期限、原已簽 A 終點（如有）、絕對 effectiveFrom／effectiveUntil 與所有有效期交集。 |
| 驗收與復原 | 正負件收據、無新政策 legacy bytes 等價、20 卡 carried／active 計數、帳本拒收、提交重試／跨日到期、consumer 相容與回退版本；R9 仍需另簽。 |

目前上述新授權附件**不存在**，所以不列假 SHA、不填 approved=true。工程預先生成候選 target judgment 以供核對，不是正式採用；未列入的新衍生包仍按 Q4 顯示待補。若有限清單無法涵蓋要用的包，就縮小試點或再送本人擴簽，不能偷換成無限委任。

## 與 JC-60 舊 A 及現任資格的關係

JC-60 舊 A 的原 judgment／工程／白名單／期限與舊路 bytes 都不改；B 使用**獨立新授權**。即使讀同一份上季 raw，也要重新驗 source 與 target 雙綁定，不能把舊政策當新批准。舊 A 不延長、不自動擴到新股；本草案也不把新允許股倒灌舊 A。同一缺件事件取更早的已簽終點，不能用另簽重開寬限。

carried 現任保留身分與有來源的上季展示，`active=false`、有效排名／現行分數／gap=null；carried 計數獨立於 active X／20，兩者不可重複。最多三個 carried 不代表 active 加三；若其餘 17 方向都有效、三試點都 carry，頁首是 active 17／20、carried 3、另列待補原因。這是規格例，不是實際網站讀回。

carry 不可新當選，也不新累積勝日。normal→carry 時舊 normal streak 歸零，合格新人 score≥60 當日從 replacement 第 1 勝起，持續 carry 不清合格新人的 replacement 勝日；滿 5 日才依週決定與額度補位，pin 仍阻擋。carry→available 時 replacement→normal 歸零，再按 gap≥8 驗當日第一勝；carry 到期但現任仍缺件時，不把單純缺件原因變動當新人重置。任何 carry 快照仍整份拒絕新預測與新觀察，舊預測按 R7／Q9 原契約，不能以 carry 補到期觀察。

## 送本人再簽的精確文字

下段連同**填齊 exact 附件**才能送簽；本票只起草，不能簽空白附件後補。若本人改名單、上限或日期，工程須重出 manifest SHA 再簽。

> 我批准 Q7-B 輪替沿用的本次限定版本，批准對象只限所附 carry-binding manifest 的確定內容及完整 SHA256。白名單只有方向 1 的 3231／TWSE、方向 3 的 3017／TWSE、方向 11 的 3037／TWSE，而且僅在各股仍為附件所列 exact target judgment 的現任時可用。每方向最多一股、全圖最多三股，只顯示可驗的同股緊接上季原值，不連續沿用兩季。期限由可驗法定公告期限翌日開始最多三個曆日，實際起迄依附件逐股絕對時間及有效期交集；批准不追溯、不重開寬限。只在可信最新來源零列且其他必要資料有效時適用，不能消除歧義、獨立研究過期或全局錯誤。沿用不計 active X、不給有效排名、不作新當選或新勝日；合格新人按 R4／Q6 補位，pin 照 R6。任何 carry 快照整份不收新預測或新觀察。舊 A 的 bytes、期限與白名單不變，不自動擴到新股；新工程、來源與目標 judgment 任一 exact 綁定不符即拒絕。本次簽核仍不代替 R9、原 2027 採用或部署／啟用授權。

## P4 U 切片影響與必留負件

沿用 [RS-36 所引 JC-65 計畫](qa/README.md#來源邊界與交件方式) 的 U0～U8。下表的相對工程檔名都是該計畫的**建議責任邊界**，不是宣稱本輪已存在或已修改；新根為 `lecture/新手投資講座/industry-map-rotation/`。本票沒有改 P4。

| 切片 | B 相對 A 的影響 | 必驗正負件 |
| --- | --- | --- |
| U0 契約 | 在新契約明訂獨立 carry 綁定、有限 target judgments、三股／三日上限及 carried／active，不能拿舊 schema 塞新欄位；exact 名稱由工程交。 | 未簽／空附件／未知版／額外欄位拒收，無政策四組 legacy 等價。 |
| **U2 財報與 carry adapter** | `rotation/candidate-filings.mjs`、`rotation/carry-adapter.mjs` 需驗新 manifest、source／target judgment、逐股 raw、白名單／上限與期限；舊 `pipeline/filing-carry-policy.mjs` 只對照，不改舊閉包。 | 有效新綁定才顯示上季；舊批准跨包、2382／3324／8046 借權、第四股、非相鄰季、carried 作來源、多列、過期、缺當日價皆拒收；新季可驗立即停止。 |
| **U4 委任採用鏈** | `rotation/admission.mjs`、transition／baseline 責任加入新 carry decision→manifest→exact target judgment 的驗證，不能只驗父 rotation policy 或沿 JC-60 舊 SHA。 | 任一 source／target／工程 SHA 改動即拒；selection 導出未列 judgment 不 carry，父 R9 未簽不採用；舊包 bytes 不變，拒絕不得前進 state。 |
| U3 選擇狀態 | carried 排除 active／新當選；normal→replacement、恢復歸零與 pin 依已簽 Q6／Q8。 | 期限內 carry，到期仍缺件則轉待補，合格新人 replacement 勝日繼續累積至五；新人缺件中斷；不把 carry 舊分設零參賽，也不為湊五日展期。 |
| U5／U6 發布與畫面 | 分列 active／carried／其他待補，同提交附來源季與截止時間，不以 carried 填 active 或排名。 | 17 active＋3 carried 規格例、carry 到期、0 active、手機／桌面讀回；舊 full／early bytes 不變。 |
| U7 帳本 | 維持 R7／Q9 A 的純關聯與整份 carry 拒收，不能因 B 放寬；adapter 等價仍交 OPS-11。 | 任一 carry 拒絕新預測／觀察；舊 A 原股原窗口，F/G identity_change，不改 rule SHA。 |
| U8 整合與啟用交接 | 新工程閉包／consumers／監看／回退收據須納 R9；影子隔離，無授權預設關閉。 | 同 intent 重試不重複；跨日到期不續用；無批准或期限已過不得開跑 carry；合成不冒充真 20 日影子。 |
