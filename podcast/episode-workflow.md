# 韭菜之聲·單集製作框架
> 這是週三型與週五型的共同總覽。研究判準見 `editorial-method.md`，細部指令與 gates 見 `EPISODE-PLAYBOOK.md`；本檔負責回答「先做什麼、什麼真的要等、兩種集型差在哪」。

## 節目承諾

《韭菜之聲》不跟日更節目比誰更快念完收盤數字。每集要交付四件事：

1. 市場還沒完全反映的端倪。
2. 事件往產業鏈下一層傳時，誰會開始忙、誰只是新聞主角。
3. 同一筆資金為什麼選 A，不選同業 B、事件主角 C 或現金。
4. 可驗證的時間、反證，以及上次公開主張有沒有說中。

第一段只提供理解主張所需的市場劇本；第二段交付研究與預判；第三段交代主持人真實動作。節目價值不是「今天漲所以看多」，而是有證據、敢排序、可被開獎。

## 一條共同關鍵路徑

```text
集數／集型與前集債務
  → 程式背景廣搜
  → Codex memo ＋ Claude memo（彼此不先看答案）
  → 一輪 concede／refute
  → 選 editorial thesis
  → audience brief
  → research／rundown／draft
  → recording-ready
  → 錄音
  → 音檔／逐字稿／標題敘述／Notion／圖卡／shorts
  → final handoff
  → 經使用者授權後發布、驗證與記帳
```

錄音關鍵路徑到 `draft.md` 為止。標題敘述、圖卡、shorts、完整 T86、最終逐字稿、Notion 最終頁面與發布簽核都在錄後，不得拿來延後錄音。

## 共同時序

| 時點 | 工作 | 產物／完成定義 |
|---|---|---|
| T−1 | 核對 registry、Ledger、上 1–2 集實際逐字稿、上一個同型集與未回收主張 | `target_episode`、`slot_type`、`必回收／留別段／禁止重複` |
| T−1 | 程式廣搜價格、廣度、族群、法說／簡報、公告、事件、上下游與舊 calls；以 `editorial-intake.preclose.json` 凍結事前候選底；Codex、Claude 各自研究，不讀對方結論 | 背景資料＋`research-codex.md`、`research-claude.md`；排名不是結論 |
| 錄音日上午 | 只更新真正改變答案的 source delta；交換 memo，各做一次 concede／refute，選唯一優先主張 | `editorial-debate.md`、`editorial-thesis.md` |
| thesis 後 | 把主張翻成聽眾聽得懂的三段節目 | `audience-brief.json`、`research.md`、`rundown.md`、`draft.md` |
| 錄音前 | 兩模型／主寫者做人眼敵意檢查：是否只是漲跌重述、是否有同業與資金替代、是否小數／術語過量；機器另驗檔案、順序、memo 篇幅範圍與第一段上限 | 人眼確認主張沒有被寫軟，且 `check-recording-ready` READY；主持人可直接錄 |
| 錄音後 | 綁音檔、校正逐字稿、補標題敘述、Notion 與視覺／短影音 | release artifacts 與 final handoff PASS |
| 發布後 | 查公開證據、替已凍結 calls 蓋章、回收錯誤與更新 Ledger | generated、published、verified 三種狀態分開回報 |

## 錄音現場停止點（EP51 起）

`recording-ready` 只能守稿，守不到主持人臨場加講；錄音現場再用五個很短的停止點：

1. **00:45 還沒講出本集市場命題，就停下重錄開場。** 可以留人格，但不能讓影集、活動或製作心得把股票答案推到三分鐘後；超過三分鐘不靠後製補救。
2. **講成對聽眾的資產配置指令，就停下重說。** 「大家可以提高股票部位、把現金往下」改成可驗的市場條件，或只講「我自己的部位會怎麼做」；`你／大家` 只留中性問題。
3. **第一次說「N 檔／N 家」就同段具名。** `script-focus-contract.json` 先守 draft；臨場新增集合仍要立即列完，否則連空殼數字一起刪掉。
4. **同一催化劑第二次出現前，先問是不是新用途。** 第一次完整講機制與撤回條件；後面只有在新增持倉決策、事件時間或開獎結果時才能再提。只是重講同一需求或門檻就跳過。
5. **按停止錄音前，逐字念完一次收尾 disclaimer。** `draft.md` 有寫不等於音檔有錄到；固定尾句「以上都是觀念分享、非投資建議，我不報明牌」後，才接主持人名與下集見。漏念就當場補錄尾段，不靠上架描述代簽。

錄完、離開錄音狀態前先快聽開頭 90 秒與最後 45 秒，再搜尋一次核心事件名、`大家可以`／`你可以`／`關注一下`／`留意`／`資金部位`／`現金`；最後確認音檔真的含一次「非投資建議」。若踩到上面五項，當場決定重錄或留下具名錄後更正；不得等逐字稿、圖卡都做完才發現。

## 什麼真的要等收盤

| 項目 | 週三 | 週五 |
|---|---|---|
| 最新完整交易日 | 足夠；明說 as-of | 第一段足夠；正式開獎另見下一列 |
| 當日收盤價／OHLC | 預設不等；只有會翻轉 thesis、排序或反證才補 | 要等觀察窗結束後的期末價格／必要 OHLC，供逐條開獎 |
| 當日 T86／17:15 refresh／六點資料 | 不等 | 不等；只供錄後資料與卡片，除非它真的翻轉主張 |
| 完整族群榜、卡片、freeze、contracts | 不等 | 不等；全部屬錄後 release lane |

原則不是「永遠不用今天資料」，而是今天資料只有在會改變結論時才有資格拖動稿件。

若開工時已錯過收盤前窗，不回填假 preclose。播出日 15:01 後改用 `editorial-intake.late-start.json`：候選底、產業籃子與事前主張仍取 air date 之前、本週最新已完整交易日，並固定明列「無 preclose→postclose 差分」、「選擇時點帶後見性」與 `air_date_market_session_intentionally_excluded`。標準 preclose＋postclose 與 late-start 互斥，不得混用或用人工 waiver 洗成同一種 provenance。

當日收盤資料不是整包禁用。若 `recording-market-pack.json` 已通過 recording profile，第一段可只把大盤廣度更新到 air date 收盤；口播在同一句講 air-date 收盤與廣度比例，另交代產業／族群籃子仍停在哪個 frozen 日期，不講內部查詢流程。沒有 opt-in 時仍說 frozen exact as-of 與不含 air date；有 opt-in 時，pack 缺失、日期／集數不符、廣度比例不符或把口徑擴張成「所有市場資料到今天」都直接 BLOCKED。

目前 15:01 LaunchAgent 只跑 `run-slot` 的 recording／release producer，不會偷建 editorial intake。preclose／late-start 先用明示集數 foreground 跑過真實單集；確認沒有把 `DRAFT READY` 拖晚後，才能再把 T−1 preclose 接入 timer。

## 週三型：中場研究更新

### 節目任務

週三回答「這一週走到中間，哪個原判斷正在被證實或推翻？下一個尚未被充分反映的傳導在哪？」不是替全部股票做一次績效播報。

### 三段內容

1. **大盤週報｜市場劇本，預設 30–45 秒，硬上限 3 分鐘**
   - 最多三個必要數字。
   - 沒有主張相關的結構變化時，只留一句市場答案與驗證點，不硬點股票。
   - 只有市場結構本身是 thesis 證據時才延長，點 2–4 檔具名代表股與具體子產業角色。
   - 只講它如何改變本集主張及下一個驗證點。

2. **追蹤清單對帳＋本集主張，核心段**
   - 追蹤清單是舊主張的問責池，不是新機會池，也不是假設持有的投資組合。
   - 先做中場更新，不正式計分或結清；挑 2–3 個最有教學價值的案例。
   - 新主張必須來自全市場／事件研究，包含產業鏈下一層、同業比較、首選、資金替代與反證。

3. **持倉動作**
   - 沒有買賣：一句「這週沒有買賣」即可。
   - 只有買進：標的＋一句核心理由；與主 thesis 無關不展開。
   - 有賣出：深入講觸發條件、原判斷哪裡錯、資金移去哪；報酬用聽得懂的約數。

### 週三完成線

最新完整交易日已能支撐 thesis 就可以錄。每週對帳單使用它自己的週二到週二完整窗口，可在錄音日前先做；不必為了等週三六點資料拖住整集。

## 週五型：正式開獎與下週預判

### 節目任務

週五回答「上次公開說法結果如何？扣掉大盤後還成立嗎？下週最值得押哪一條傳導，又該避開什麼？」

### 三段內容

1. **大盤週報｜市場劇本＋必要行事曆，預設 30–45 秒，硬上限 3 分鐘**
   - 只留會改變下週風險或 thesis 的市場結構。
   - 法說、除權息、財報與國際事件先廣搜，口播只挑有投資含義者；不報活動清單。

2. **全部舊 calls 正式開獎＋下週可反駁預判，核心段**
   - 上次公開股票 calls 與事件 register 分別逐條驗收、口播整合成同一段；失準也講，不能只選贏家。事件母體讀 register，不讀圖卡精選槽位。
   - 事件只在錄音 cutoff 前已發生且已有可驗結果時，才能算進「上週開獎／消息後來呢」的已發生組。尚未公布的事件保留在 `event-forward-register.json`，最多口播成下一關；若同一輪播需保留，必須放在 `section=preview`、頁籤與 box 都寫「待驗收」，且不得算入「已發生」件數。
   - 正式結果用觀察窗結束後的期末價格／OHLC與原判定尺；不需要等 T86。
   - 下週預判必須具名排序：首選、同業／事件主角比較、資金替代、驗證期與反證。
   - 沒有足夠優勢時可以明講「這週先不做」，不能為了湊榜硬選。

3. **持倉動作**
   - 規則同週三；賣出與 thesis 衝突時優先深講，沒有交易就一句收掉。

### 週五完成線

週五唯一正常等待的是「正式開獎觀察窗是否已結束」。15:01 後補必要價格與路徑資料、重算 verdict；通過後即可錄。完整 T86、下週榜卡、forecast contracts 與發布 receipts 在錄後完成。

若節目研究主線與錄後四象限榜是兩套獨立 calls，公開 caption／描述必須直接說兩邊「分開開獎、各算各的成績」，不能只把拆帳留在內部 brief；也不能為了解釋分流，把選股門檻或評分公式公開出去。

### 研究主線埋伏股（EP50 pilot，EP52 起必備）

埋伏股的選股引擎是獨立的 `research-mainline-shadow-v1`；唯一優化目標是提高下一週個股報酬超過 10% 的事前命中率，四象限只是對觀眾的呈現。當集已驗證、已凍結的 research-mainline STOCK calls exact 供給 Q1，空席以現金表示；Q2、Q3、Q4 仍由 formal scanner 供給。舊 A3／A2 Q1 籌碼策略不再擁有埋伏股提名權，也不得補人。每個週五批次先建立候選池：掃次週上市櫃 MOPS 場次，再沿供應鏈補同層 peer；候選池至少兩檔、至少一檔完整深挖，且不能虛稱已窮盡全市場。接著凍結 Codex、Claude 兩份獨立研究再互審；issuance 必須以 SHA 分別釘住候選池與三份審查檔，入選股也必須已列在候選池的 `deep_dive_stock_ids`。候選必須同時通過供應鏈位置、預期差、下週催化與同層比較，並回答為何它比同業與現金更可能跨過 10%；證據不足就少選或正式留現金。籌碼只作否決與風險揭露，單週最多兩檔、可以正式空手，前週漲逾 3% 的動能股不得進埋伏股 issuance。

正式週固定用次週一官方開盤價進場、同週五官方收盤價開獎；不能用前週五收盤、盤中價或人工填值替代。週五 runner 必須先執行 `settle-research-mainline.mjs <reveal-episode> --write`，再進 checker 與 verdict 計算；已登錄 cohort 缺官方證據就整段 BLOCK，不能繞過 producer。`research-mainline-shadow-settlement.json` 必須以 SHA 釘住開獎集的 `reveal-daily.json`，checker 會重播其 content-addressed 官方原始資料，再逐檔核對 Monday `open` 與 Friday `close`；原始資料、交易日或任一價格缺漏就記 `VOID_SOURCE`／`VOID_CALENDAR`，不得 fallback。每四個連續 `WEEKLY` sequence 固定回顧一次，漏發、休市或來源作廢也要進流程檢討，不能跳過輸家湊漂亮樣本；勝率固定為 `(大中 + 中) / 所有股票 call`，平手仍留在分母。第 5 週發行前若缺前四週 review receipt，release 必須 BLOCK；修規則只能建立新版本並向後生效。EP50 僅是 2026-08-30(Sun) 凍結的 weekend pilot，不計正式四週時鐘。

## 人與程式的分界

| 角色 | 責任 | 不得做 |
|---|---|---|
| 程式／API | 廣搜、去重、計算、日期與來源存證、異常提示 | 用排名或分類替節目下結論 |
| Codex | 完整研究、語意分析、產業鏈與同業推演、主張與反證 | 只當資料員或 gate 操作員 |
| Claude | 同樣完整且獨立的研究與預判 | 只寫骨架、語氣或複查 Codex |
| 主寫者 | 在辯論後選一條 thesis，寫成能錄的稿 | 把兩份 memo 全塞進稿、講成無排序流水帳 |
| 奎叔 | 拍板公開 call、補持倉真實動作與錄音 | 被迫替模型第一次提出「有戲在哪」 |
| 額外 reviewer | hostile QA、語感或數據複核 | 重新成為前置單點或延後錄音 |

主寫者可輪替，兩模型都要能研究、推論與寫稿；不再固定「一個抓資料、一個寫文案」。

## 錄前與錄後檔案

### 錄前必須

```text
research-codex.md
research-claude.md
editorial-debate.md
editorial-thesis.md
audience-brief.json
research.md
rundown.md
draft.md
```

EP51 起再加 `script-focus-contract.json`：每個「N 檔」數字集合必須綁定成員，第一次口播就在同一語意段展開；每個核心主題的每種角色最多一段，且要有專屬新資訊錨點。contract 必須綁 current `draft.md` SHA，改稿後未重審就不得錄音。

週五另需正式開獎的 `reveal-scan-contract.json`、`reveal-daily.json`、`verdicts.computed.json`，以及事件生命週期的 `event-review-verdicts.json`／`event-forward-register.json`。週三沒有盤後 producer 前置。

EP50 pilot 若已在 research-mainline index 登記 issuance，卡片必須同步走 hybrid Q1；不得略過 authority 退回舊空榜。EP52 起，每個週五 release 另需 `research-mainline-shadow-issuance.json`，並通過獨立 research-mainline checker；缺檔不是「本週無推薦」，而是漏發。空手必須以合格的 `CASH` decision 留下淘汰理由。

EP50 起兩型都必須有一個 current intake 候選底：正常路徑用 preclose；週五若用 preclose，錄前再必須有 postclose delta。錯過窗的週三／週五可用 late-start 取代整組，由 `check-recording-ready` 根據實際 artifact 自動選 checker，不需要主持人手動選 gate。

`check-recording-ready` 只能證明檔案存在、mtime 順序、memo 最低／最高篇幅、稿件 lint、第一段字數、數字集合具名與主題角色不重複等機械條件；它不能證明兩份研究真的獨立，也不能判斷傳導、同業比較或預判是否有洞察。這些仍須由兩模型的實際分開派工、互審與主寫者拍板負責。

### 錄後才必須

```text
錄音 binding／清理版音檔
最終逐字稿與 SRT
title-and-description.md
Notion 最終頁面
圖卡、shorts 與 visual signoff
published-calls／forecast contracts／release receipts
final handoff 與 Ledger
```

主持人臨時要在 Notion 看口播稿時，可在 `recording-ready` 後先做一次窄幅 draft sync；每次都先 fetch 正確頁、更新指定區塊、再 fetch 驗證。這不代表標題、卡片或最終逐字稿已完成。

## 狀態回報

- `DRAFT READY`：口播稿可錄，尚未錄音。
- `RECORDED`：音檔已穩定上傳並完成 binding 驗證。
- `HANDOFF READY`：本地 release artifacts 與 final gates 已齊。
- `PUBLISHED VERIFIED`：經使用者授權發布，且外部頁面／音檔／卡片已讀回驗證。

不得用 renderer PASS、Notion 已更新或本地檔存在，冒充整集已發布。
