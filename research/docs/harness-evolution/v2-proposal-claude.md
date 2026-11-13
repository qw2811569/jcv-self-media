**一句話結論：把「取數、對帳、找缺口」交給伺服器程式，兩個 AI 只做判斷；判斷一律寫成到期會被程式結算的具名主張，進同一本帳，所以 AI 有沒有進步由未來的真實結果決定，不由審查者喜不喜歡決定。**

最重要的三個設計決定：

1. **用「未來」當考場。** 每個 podcast 觀點、產業地圖判斷、持倉看板判斷，都寫成「具名主張」：說誰、看多看空、多久到期、用哪個數字結算、出現什麼就算錯、跟共識差在哪。答案在寫下時還不存在，所以不必再證明「AI 沒偷看答案」。RS-6～14 這條離線實驗線花了多張票建考場、證隔離，正式評分與方法比較零次；v2 從根本繞開這一步。
2. **一本帳、一個寫入點。** 正本留在 git。兩個 AI 透過同一個唯讀閘道讀最新內容；這個閘道是遠端 MCP（讓雲端 AI 呼叫我們工具的標準介面）。AI 的產出只能丟進收件匣（outbox），由收件程式合併；發布閘門和本人簽核照舊，AI 不能直接改正本。
3. **計分獎勵「比共識多知道的部分」，不獎勵「少說少錯」。** 跟共識一樣得零分；跟共識不同而且對了才加分；錯了扣分。另外設教訓數量上限、一進一出、定期拿掉教訓重測（消融），防止規則越加越多、AI 越講越保守。

---

# 研究層＋產業地圖 harness v2 架構提案（Claude 提案者）

狀態：RS-20 設計提案，**未實作、未架伺服器、未開端點、未上傳平台、未花錢、未連 FinMind、未碰正式機**。日期：2026-11-14（星期六）。另一位提案者的檔案未讀。

本提案沿用 [共同設計](final-design.md) 與 [可攜版設計](portable-design.md) 的權限邊界：AI 只提案、候選不自動生效、本人裁示研究規則。**改變的地方有三個，都需要本人核准：**（a）主要評估從「封存舊案的離線考試」改成「未來事件的到期結算」；（b）從「本人手動上傳包」改成「唯讀閘道＋收件匣」，這等於推翻共同設計 §3「不新增常駐服務」；（c）新增具名主張帳本，作為跨 AI、跨產品共用的持久層。

## 0. 依據與讀取版本

| 依據 | 版本／位置 | 用途 |
| --- | --- | --- |
| 研究 repo | `qw2811569/jcv-self-media`，工作樹基底 `1415b84`（RS-18 合入後） | final-design、portable-design、可攜包 0.1.2-candidate（`research/improvement/portable/`）、RS-6～14 停止收據 |
| P1 持倉看板 | `/home/chenkuichen/app/test` HEAD `a38a51d3d` | `api/_lib/shared-research.js`、`docs/runbooks/shared-research.md`、`src/lib/brainRuntime.js`、`scripts/eval_brain.mjs`、`api/_lib/finmind-governor.js` |
| P3 Podcast | `/home/chenkuichen/app/jcv-podcast` HEAD `8ceef5a8` | `podcast/editorial-method.md`、`podcast/tools/prepare-industry-map-week.mjs`、`podcast/tools/prepare-industry-map.mjs`、`podcast/review/error-ledger.jsonl` |
| P4 產業地圖 | `/home/chenkuichen/app/jcv-courses` HEAD `82376fc` | `docs/specs/2026-10-08-industry-map-autoupdate.md`（§2、§4.3、§4.5、§10）、`pipeline/finmind-policy.mjs`、JC-34／JC-37 收據 |
| P4 硬限制 | `/home/chenkuichen/app/.tmp/harness-v2/p4-constraints.md`（P4 Assistant 2026-11-14 回覆） | 十條限制，§9 逐條對照 |
| 本機工具盤點 | `~/.claude.json`、`~/.claude/skills/ai-memory-*`、`~/.local/share/ai-memory/`、`/etc/caddy/Caddyfile`（只讀、不印秘密） | §4.5 可否重用 |
| 官方平台文件 | §12，2026-11-14 用 Moli 實際讀頁 | §3.1 平台能力 |

共用環境檢查：`shared-context.py check` PASS，revision 131，state SHA `e4639a4f…0f70`，host 為開發機 jcv-code-dev。

## 1. 先講問題：為什麼會「越走越弱」，為什麼實驗一直卡住

### 1.1 三種讓 AI 越來越平庸保守的機制

1. **只罰錯、不罰空。** 審查者會抓「這句沒來源」「這個推論太跳」，不會抓「這段什麼都沒說」。AI 學到的最安全策略就是少下判斷、多加但書。
2. **教訓只增不減。** 每次出錯就加一條「下次要更小心」。條數只會變多，每一條都把輸出往保守推，又沒有人量過它到底有沒有讓結果變準。
3. **兩個 AI 互相附和。** 看過對方答案再發言，最後會收斂到中間值。兩個模型的差異本來是找盲點的資產，平均掉就沒了。

這三種機制的共同根源：**系統裡沒有「真實結果」這個裁判**，只有審查者的偏好。所以 v2 的核心不是更多規則，而是把真實結果接回來當分數。

### 1.2 RS-6～14 為什麼正式評分一次都沒有

逐張讀收據（`research/experiments/2026-11-harness-r1/` 各子目錄 README）。RS-7 是可攜設計，不是實驗；RS-9 的結果收在 RS-10 收據裡。

| 票 | 停在哪 | 性質 |
| --- | --- | --- |
| RS-6 | 找不到欣興中文 PDF 原件 | 材料 |
| RS-8 | 四件原件已核，但隔離未驗 | 隔離 |
| RS-10 | 受測 session 仍載入跨對話搜尋工具 | 隔離 |
| RS-11 | Claude 路線考場驗收 PASS；Codex 路線因 `codex exec` 不支援原定負件而 BLOCKED，比較仍未開始 | 工具相容 |
| RS-12 | 封包可讀路徑交接失格 | 封包 |
| RS-13 | 財報全文只讀到 5,600／11,101 行 | 上下文容量 |
| RS-14 | 切段與無計分 dry-run 通過，H0 完成一次作答但未評分；H1／H2 作者沙箱啟動 exit 1，停止比較 | 執行器 |

**正式評分與方法比較零次**（RS-14 有一次合格 H0 作答，沒有評分）。前置工作有進展：RS-8 材料合格、RS-11 Claude 考場 PASS，但每次往前一步就卡在下一個前置條件。P4 的 JC-34／JC-37 是另一題（工程考試），但結果同型：H0 三次 0/14，H1 為 0、2、0，貼著分數下限；診斷是考場雜訊和題目說明缺口（明寫 0 條、可推 8 條、沒寫 6 條）。

根本原因有四個，不是運氣差：

1. **拿「答案已存在」的舊案當考題。** 這逼我們證明 AI 讀不到答案，涵蓋檔案、Git 歷史、跨對話記憶、搜尋、平台工具。每換一個 CLI 版本就要重證，這件事本身變成主要工作。
2. **樣本太小。** 就算跑完十次，共同設計 §4.3 自己也寫了「不能證泛化」。花五小時以上的建考場成本，換一個本來就下不了結論的結果。
3. **考的是 AI 不該做的事。** 從 PDF 抄 EPS、對 XBRL 節點是確定性工作，程式做比 AI 準又不花 token。RS-13 的上下文爆掉正說明這類工作不該交給聊天模型。
4. **量的是方法，不是結果。** 「方法 H1 比 H0 少一個抽取錯」跟「podcast 觀點變得更準」中間還隔很遠。

**v2 怎麼避開：**確定性工作移到伺服器程式（§4），AI 不再考抽表。評估改用未來事件（§6）：答案還不存在，隔離不用證明；樣本來自每週真實產出，不用另建考場；結算是程式比對收盤價，跟審查者喜好無關。舊案離線考試只留給「程式能自動判對錯」的窄題，例如欄位抽取工具的回歸測試，而且受測的是程式，不是 AI。

## 2. 架構總圖

```mermaid
flowchart LR
  CA[claude.ai<br/>Project＋自訂 connector<br/>＋排程任務]
  GPT[ChatGPT<br/>Project＋自訂 MCP]
  subgraph GW[唯讀閘道：遠端 MCP，本人核准才開]
    TOOLS[讀工具<br/>快照、帳本、盲點、<br/>方法卡、計分板]
    OUTBOX[收件匣 outbox<br/>只能追加]
  end
  subgraph DEV[我們的機器：確定性工作全由程式做，不花 token]
    INTAKE[收件程式<br/>單一寫入點]
    GIT[(研究 repo 正本<br/>主張帳本)]
    PROJ[投影建置<br/>白名單欄位]
    SETTLE[結算程式<br/>到期自動對帳]
    MECH[財報抽取、驗證器、<br/>盲點地圖產生器]
  end
  subgraph PROD[正式機：不動，只多一份唯讀輸出]
    FM[FinMind 憑證與額度] --> P4P[P4 每日管線<br/>imap.market/v1 等投影]
  end
  CA -->|讀| TOOLS
  GPT -->|讀| TOOLS
  CA -->|寫| OUTBOX
  GPT -.->|Pro 只能讀：本人貼回| INTAKE
  OUTBOX --> INTAKE --> GIT
  SETTLE --> GIT
  GIT --> PROJ
  MECH --> PROJ
  P4P -->|既有唯讀通道| PROJ
  P4P --> SETTLE
  PROJ --> TOOLS
  INTAKE -->|imap.proposal/v1| P4IN[P4 收件與本人簽核]
  GIT -->|主張與對帳| P3[P3 Podcast]
  GIT -->|shared-research/v1| P1[P1 持倉看板]
```

五層分工，越往下越不花 token：

| 層 | 誰做 | 花 token 嗎 | 內容 |
| --- | --- | --- | --- |
| 判斷層 | claude.ai／ChatGPT | 花 | 寫主張、反方質疑、提教訓候選、提 imap 提案 |
| 平台接頭 | 兩平台的 Project、connector、排程 | 少量 | 入口指示（短）、連到閘道 |
| 閘道 | 遠端 MCP（§4.3） | 不花 | 回傳已算好的投影；收件匣只能追加 |
| 帳本與盲點 | 研究 repo＋程式 | 不花 | 主張、反方、結算、教訓、盲點地圖 |
| 機械層 | P4 管線、P1 cron、我們的抽取與結算程式 | 不花 | 取數、快取、抽表、到期對帳 |

## 3. A：一份正本，兩平台都讀最新版

### 3.1 兩平台官方能力（查詢日 2026-11-14，來源編號見 §12）

| 能力 | claude.ai | ChatGPT | 對本設計的意義 |
| --- | --- | --- | --- |
| 自訂遠端 MCP | **Free 到 Enterprise 都有**，Free 限一個。個人 Pro／Max 可自己加。驗證可選 OAuth 或固定 request header（API key）。連線從 Anthropic 雲端發出，伺服器必須能從公網連到。工具可讀可寫。[A1] | **Business／Enterprise／Edu 才有完整 MCP（含寫入）。Pro 只能連「read/fetch」權限的自訂 MCP。** Plus 沒寫，視為未知。私網可用 Secure MCP Tunnel：由我方主機向外連 OpenAI，不開入站埠，但要 OpenAI Platform 的 tunnel_id 與 API key。[O1][O2] | claude.ai 可以完整讀寫閘道。ChatGPT 個人方案大概只能讀，寫入要走貼回，或升級 Business（花錢，需核准）。 |
| GitHub | Project 可加 repo 的檔案或資料夾。要手按「Sync now」才更新，只能加在私人 Project。看不到 commit 歷史和 PR。[A3] | 依需要即時讀授權 repo 的內容，沒有同步索引；可不可在一般聊天用，依方案與介面而定。[O3] | 不架伺服器時的「讀最新」備案：建一個只放建好的包的私人 repo。Claude 要手按同步，ChatGPT 會即時讀。 |
| Project 來源 | 知識檔＋指示；付費版會先檢索相關段落（RAG）。（portable-design C1） | 檔案、指示，還能貼 Google Drive 檔案或資料夾、Slack 頻道當來源；可把回覆存成 Project 來源。[O4] | Drive 資料夾是 ChatGPT 讀最新的另一條路；連結來源會不會自動刷新，官方沒寫，**未知**。 |
| 排程（平台自己醒來） | 付費方案有排程任務：在遠端執行，電腦關著也會跑，可用 connector、skill、plugin。[A2] | 有排程任務；建在 Project 裡的任務**讀不到 Project 檔案**。Plus／Pro／Business 另有事件觸發任務，可對 GitHub PR 等活動反應（在 Work 執行）。[O5] | claude.ai 可以每天自己醒來呼叫閘道。ChatGPT 排程能不能呼叫自訂 MCP，**未知**；GitHub PR 觸發是可行的喚醒點，要實測。 |
| 記憶 | 每個 Project 有自己的記憶，加上 Project 外的帳號記憶；可單次關閉。[A4] | 預設記憶或 Project-only 記憶；切換要幾小時生效。[O4] | 平台記憶各自私有，兩個 AI 互相看不到，**不能當共用持久層**。共用狀態一律放我們的帳本。 |
| 自訂 GPT | — | 一般退役日 2026-12-11（portable-design O5）。 | 不用 GPT 當載體。 |

### 3.2 推薦路線：三條讀取路徑，依階段啟用

| 路徑 | 怎麼讀到最新 | 誰觸發 | 成本與核准 | 階段 |
| --- | --- | --- | --- | --- |
| R0 手動上傳（現況） | 本人每次上傳新版包 | 本人 | 0 元；本人每版約 5 分鐘 | 第 1 階段的備案 |
| R1 包專用私人 GitHub repo | build 把建好的包推到一個**只放包**的私人 repo。Claude Project 按同步；ChatGPT 用 GitHub connector 即時讀 | 本人開對話；Claude 要先按 Sync | 0 元；**新 repo 與 GitHub App 授權需本人核准** | 第 1 階段主線 |
| R2 唯讀閘道（遠端 MCP） | 每次呼叫都拿伺服器上的最新投影；回應附版本與指紋 | 本人開對話；claude.ai 排程任務每天自動跑 | 主機費用（未查價）；**開對外端點、OAuth、主機都需本人核准** | 第 2 階段 |

不讓平台讀整個研究 repo：裡面有 corpus、收據與未去敏材料，平台的 GitHub 讀取可能搜到整庫。包專用 repo 只放白名單內容，這樣洩漏面最小。

**「兩個平台不會自己醒來」的處理：**

- 機械工作（取數、結算、盲點地圖）由我們的程式每天跑，不需要任何 AI 醒來。
- claude.ai：排程任務每天一次，限定讀盲點地圖、對到期主張寫結算後檢討、對新主張寫反方。這要付費方案，而且要先有 R2 閘道，排程才讀得到最新資料。
- ChatGPT：先靠本人開對話。第 2 階段再實測兩件事：排程任務能不能呼叫自訂 MCP；GitHub PR 事件觸發能不能在新主張批次 PR 開出時叫醒它做反方審查。兩者都未證，不寫成承諾。
- 一邊沒 token：另一邊從帳本的 `task` 佇列接手（§5.2），不靠聊天記憶。

## 4. B：程式化工具層

### 4.1 該由伺服器先做好的事

原則：**確定性、可重算、需要憑證或大量原文的工作，全部在我們的機器上做完**，AI 只收結構化結果與來源指紋。

| 工具（閘道上的名字是暫定） | 伺服器先做什麼 | 資料來源 | AI 省下什麼 |
| --- | --- | --- | --- |
| `get_market_snapshot(code\|direction, as_of)` | 收盤、5／20／60 日報酬、大盤基準、估值分 | P4 `imap.market/v1` 投影（已由正式機管線產生） | 不用自己搜股價、不重算報酬（P4 限制 6：AI 不該重算機械層） |
| `get_filing_facts(code, period)` | 從 MOPS 財報抽 EPS（基本／稀釋）、營收、毛利率、業外；附 period、unit、正負號、XBRL 節點、原件 SHA-256 與定位 | 已快取原件（原件本身不外流） | 不用讀上千行財報；RS-13 的 11,101 行問題直接消失 |
| `get_monthly_revenue(code)` | 月營收、年增、累計，附公告日 | 既有快取 | 不用搜新聞找營收 |
| `get_claims(filter)`／`get_claim(id)` | 主張帳本查詢，含狀態、到期日、結算結果 | 研究 repo 帳本 | 不用整包讀帳本 |
| `get_blindspots(scope)` | 盲點地圖（§5.3） | 程式每日產生 | 不用自己盤點缺什麼 |
| `get_scoreboard(domain)` | 各 AI、各領域的計分（§6.2） | 結算程式 | 不用自己算校準 |
| `get_method(id)`／`get_pack_manifest()` | 方法卡、教訓、版本與指紋 | 可攜包建置 | 只讀本案需要的卡 |
| `validate_claim(draft)` | 檢查主張草稿能不能被機械結算：期限、結算欄位、門檻、失效條件 | 程式 | 不合格當場退回，不用等收件後退補 |
| `submit(items)` | 追加到收件匣；不改任何正本 | — | 寫入只有一個入口 |

### 4.2 Token 估算（粗估，未實測）

| 工作 | 沒有工具層 | 有工具層 | 依據 |
| --- | --- | --- | --- |
| 讀可攜包 | 單一平台實際載入的是 Project 的 `knowledge.md`＋`instructions.txt`，共 35,367 字元，其中中日韓字 10,123（`knowledge.md` 9,877＋`instructions.txt` 246）；粗估 1.5～2.5 萬 token。整個 payload 151,287 字元含兩平台鏡像與 skill 副本，不能當單次基準 | 只讀入口與本案卡片，粗估 0.3～0.8 萬 | `releases/0.1.2-candidate/payload/chatgpt/knowledge-files.json` 指定只上傳清單內檔案；token 換算是經驗值，未用平台 tokenizer 量 |
| 一檔個股季更新 | 搜尋加讀法說 PDF、財報 HTML（r90 合併財報 HTML 1,075,196 bytes），粗估 5～15 萬 | 快照＋財報事實＋帳本差異，粗估 0.5～2 萬 | RS-8 原件大小、RS-13 上下文失敗 |
| 對帳與校準 | AI 自己找到期主張、查價格、算命中，粗估每次 1～3 萬 | 0（程式算好，AI 只讀結果約 2 千） | — |

**整體粗估省 80～90%，主要來自原件閱讀（第二列）；包本身只省約一半。** 這是設計目標，不是量測結果；第 1 階段要用同三檔個股的字元數做替代量測（§8）。平台通常不顯示單則 token，量不到的部分填 unknown。

### 4.3 主機與驗證

| 選項 | 優點 | 缺點 | 建議 |
| --- | --- | --- | --- |
| 正式機 jcv-dev | 資料最近 | AI_CONTEXT 明定正式機禁止一般開發，部署須另案授權；又是 P3 writer | **否決** |
| 開發機 jcv-code-dev，接在既有 Caddy 後 | 0 元；Caddy 已有公網 HTTPS | 開發機的定位是開發、build、test，掛常駐對外服務是政策改變；開發機維護時閘道會斷 | 只當短期試點，需本人核准 |
| 獨立小主機或 serverless，放在 jcv-code-dev-20261005（已啟用計費） | 隔離最乾淨；閘道被打穿也碰不到開發機與憑證 | 要花錢（未查價）；VM 與部署歸 Codex 主責 | **第 2 階段推薦**，需本人核准費用與權限 |
| 不架主機（R0／R1） | 0 元 | 寫入只能貼回；沒有即時查詢 | 第 1 階段 |

驗證方式：OAuth 是兩平台官方頁都寫到的方式。claude.ai 另支援固定 header，但 ChatGPT 個人方案對固定 header 的支援在官方頁沒寫清楚，**未知**。所以閘道以 OAuth 為準，身分只發給本人帳號。

### 4.4 安全邊界與每日上限

**永遠不出我們機器的東西：**FinMind 憑證（P4 §10 路徑）、FinMind 原始回應、MOPS／網頁原件（再散布權未證）、`owner-trades.json`、私人持倉、私人備課講稿、考題答案與診斷（`exams/*/hidden`、`discrimination.json`）、ai-memory 資料庫、任何秘密。

**怎麼確保：**

- 閘道主機**沒有 FinMind 憑證，也沒有任何取數程式**。AI 路徑的 FinMind 呼叫因此是結構性的 0 次，不靠設定擋。
- 投影建置採**白名單 schema**：只輸出列名的欄位，多出來的欄位拒絕，不是靜默放行。P1 現在就有這個缺口：`validateSharedResearchPacket`（`api/_lib/shared-research.js:251-258`）會把 record 的額外欄位原樣帶過，runbook 的「不放持倉」只是文字政策。對外之前要由 P1 補程式層白名單。
- 投影只放摘要、數字、來源網址、指紋和定位，不放原文。
- 收件匣內容一律當不可信資料，沿用 RS-16／18 的 `intake.py` 規則：保全原件、秘密樣式隔離、不執行附件、候選不自動生效。

| 上限（第 2 階段起） | 值 | 超過時 |
| --- | --- | --- |
| AI 路徑 FinMind 呼叫 | **0／日**（結構性） | — |
| AI 提出的補資料請求 `data_request` | 每平台每日 ≤10 筆 | 拒收；請求只進佇列，由人或既有管線在原額度內決定要不要做 |
| P4 要不要從每日 20 次裡保留名額給補資料請求 | 由 P4 決定，預設 0 | — |
| 閘道讀取 | 每平台每日 ≤500 次工具呼叫；單次回應 ≤8k token，超過就分頁 | 回 429，記告警 |
| 收件匣寫入 | 每平台每日 ≤30 筆，每筆 ≤16KB，單日合計 ≤1MB | 拒收 |
| 排程任務 | 每平台每日 ≤1 次 | — |
| 緊急開關 | 本人或 Assistant 可一鍵關閉閘道 | 兩平台立即回到 R0／R1 |

**FinMind 上限以 20 次為準：**P4 規格 §10 與 P4 本次硬限制都寫「IMAP 每日 FinMind 呼叫硬上限 20 次（含重試）」，v2 照這個數字設計。`pipeline/finmind-policy.mjs:2` 的 `DAILY_LIMIT = 40` 是已確認的差異，交 P4 另案核實，本提案不改、也不拿它當可用額度。補資料請求流程啟用前，要先證明整體仍守 20 次；AI 路徑本來就不呼叫 FinMind。

### 4.5 本機已裝工具能不能重用

| 工具 | 現況（只讀盤點） | 判斷 |
| --- | --- | --- |
| ai-memory v3.3.3 | 有跨專案訊息收件匣（只能領一次）、持久頁、交接、整併、lint 與矛盾檢查。服務綁 `127.0.0.1:49374`，傳輸是 Streamable HTTP，驗證只有 bearer token 或 API key，沒看到 MCP 用的 OAuth。資料庫約 89MB，**裝的是所有專案的開發觀察** | **不直接對外。**對外等於把所有專案的開發紀錄交給雲端，持久頁也是自由寫入，沒有單一寫入點。重用它的**設計**：收件匣只領一次＝任務租約，交接＝handoff，lint／矛盾檢查＝盲點地圖的「分歧」欄。開發端 agent 可以照舊用它 |
| Notion | 只有官方託管 MCP（`mcp.notion.com`）與 claude.ai connector；本機沒有 Notion 伺服器 | 適合當**給本人看的唯讀儀表板**（盲點地圖、計分板鏡像）。不當正本：兩個 AI 都能直接改，沒有發布閘門 |
| NotebookLM | 用瀏覽器自動化操作，沒有 API，要本機登入 | 雲端 AI 用不到。可留作本人備課的人工工具，不進 harness |
| codebase-memory | stdio；9749 埠只是視覺化介面 | 跟本題無關 |
| Caddy | 公網 HTTPS 只代理到 agent bridge（127.0.0.1:9528），沒有 MCP | 試點可加新主機名；正式建議用獨立主機（§4.3） |

結論：**持久層要另建，但很小**。正本是 git 裡的 JSONL 帳本，閘道只是它的唯讀窗口；不另架資料庫。

## 5. C：跨 AI 溝通、持久化與盲點地圖

### 5.1 共同帳本：一律追加、不覆寫

未來位置建議 `research/ledger/`（實作另案）。每月一個分割檔，事件只追加；修正用新事件指向舊事件，不刪不改。

| 事件 | 誰能寫 | 主要欄位 |
| --- | --- | --- |
| `claim/v1` 具名主張 | AI 經收件匣；本人 | `id`、`author{platform, model_display, pack_version}`、`domain`（podcast／imap／p1／research）、`subject`、`statement`、`outcome_rule{metric, threshold, horizon_end, source}`、`baseline{kind, p0}`、`p_internal`（可為 null）、`invalidation`、`evidence[]`、`eligible_point_id` |
| `dissent/v1` 反方 | 另一平台 AI | `target`、`p_own`（看到作者機率之前先寫）、`strongest_counter_evidence`、`what_would_change_my_mind` |
| `finding/v1` 新資料或錯誤回報 | AI | 沿用 portable-design §5.1 的 `new_information`／`error_report` |
| `lesson_candidate/v1` | AI | 沿用 §5.1 格式，一律 candidate |
| `data_request/v1` | AI | 要什麼、為什麼、影響哪些主張 |
| `task/v1`＋`lease` | 收件程式 | 待辦、`claimed_by`、`lease_until`（預設 24 小時） |
| `handoff/v1` | AI | 做到哪、下一步、未決；指向帳本，不貼長文 |
| `settlement/v1` | **只有結算程式** | 結果 y、實際數值、資料指紋、計分 |
| `ruling/v1` | **只有本人** | 教訓晉級／退役、規則變更 |

**單一寫入點：**研究帳本由 RS 收件程式寫；imap 提案由 P4 收件寫（P4 限制 10）；P1 packet 由 P1 既有發布路徑寫。閘道永遠不寫正本。

### 5.2 一邊沒 token，另一邊怎麼接手

```mermaid
sequenceDiagram
  participant C as claude.ai
  participant G as 閘道
  participant L as 帳本（git）
  participant O as ChatGPT
  C->>G: get_open_tasks
  G-->>C: task T 未領
  C->>G: submit 領取 T，租約 24h
  C->>G: submit 部分產出＋handoff
  Note over C: token 用完，對話中斷
  G->>L: 收件程式合併：T 部分完成、租約到期
  O->>G: get_open_tasks
  G-->>O: T 已釋出＋handoff 指標
  O->>G: get_claims／get_blindspots（只讀需要的）
  O-->>L: 產出（Pro 方案：本人貼回 → 收件程式）
```

- 接手只靠帳本，不靠任何一邊的平台記憶。
- 中途斷線、沒寫 handoff 也沒關係：租約到期後任務自動釋出，部分產出已在收件匣。
- ChatGPT 個人方案寫不進閘道時，「領取」由本人貼回時一起完成。重複做同一任務的風險由收件程式去重處理（沿用 `export_id/item_id` 加內容指紋）。

### 5.3 盲點地圖：每天程式算，隨時可查

盲點地圖是**機械產物，不花 token**。每個主題（個股、產業方向、主張）列出：

| 欄 | 怎麼算 |
| --- | --- |
| 缺 | 必填欄位缺值。例：方向沒有代表股的最新季 EPS、主張沒有結算來源 |
| 舊 | 應更新的期限已過，資料卻還停在較早的期別。資料期別、取得時間、`validUntil` 分開判斷。例：過了每月 10 日，月營收仍停在上上個月；財報申報期已過，最新財報仍是上一季；判斷的 `validUntil` 已過 |
| 未驗 | 只有單一來源、只有 AI 來源、收件候選尚未回原件核實 |
| 分歧 | 兩個 AI 的機率差 ≥0.25、尚未結算的反方數 |
| 失效逼近 | 主張的失效條件接近觸發，例如價格離失效價不到 3% |
| 沒人看 | 符合條件的決策點連續 N 週沒有任何主張 |
| 模型盲點 | 某 AI 在某領域的資訊增益分數為負（§6.2），代表它在這裡系統性看錯 |

兩個 AI 開工第一步都先呼叫 `get_blindspots`，所以「去哪裡找盲點」由資料決定，不靠模型自己想起來。

## 6. D：真正的遞迴進化，不退化成平庸保守

### 6.1 什麼算一個主張

一個主張必須能讓程式在到期日自己判對錯：

```yaml
id: clm-2026w47-0003
domain: podcast
subject: 示例方向的代表股「甲公司」
statement: 20 個交易日內相對加權報酬指數超額報酬 > +2pp
outcome_rule: {metric: excess_return_vs_TAIEX_TR, threshold: "+2pp", horizon_end: 2026-12-12, source: imap.market/v1}
baseline: {kind: historical_base_rate, p0: 0.38}   # 同方向近 3 年隨機 20 日超額 >2pp 的比例，由程式算
p_internal: 0.62        # AI 交件必填；節目上不顯示（遵守 P3 規則）
invalidation: 月營收年增轉負，或跌破失效價
evidence: [{tool: get_filing_facts, sha256: "…"}]
```

**範例是格式示範，公司、數字、日期都是假的。**`baseline.p0` 由程式從歷史資料算，AI 不能自己填；這樣 AI 挑「本來就容易成真」的主張也拿不到分。

**事前封存（防事後補登）：**「答案寫下時還不存在」要靠下面這幾條才成立。

- **可信時間是收件時間，不是 AI 自填的時間。**收件程式記 `received_at`；進 git 後再以 GitHub 伺服器時間的首入 commit 當見證，沿用 decision-calibration 的封存做法（`.claude/skills/decision-calibration/SKILL.md:19–21`）。
- **結算窗口必須在收件之後才開始。**窗口起點早於收件時間的主張標 `late`，保留但不進正式計分。所以 ChatGPT 隔兩天才貼回，也不能用這兩天已發生的行情得分。
- **封存後凍結：**`statement`、`outcome_rule`、`horizon_end`、`p_internal`、基準率算法版本。要改就開新主張、重新起算；舊主張照常結算，不能撤出計分母體。觸發失效條件時照 P3 規則「原樣撤回」不再講，但計分仍看到期結果，撤回不能避分。
- **與既有登記簿的關係：**研究類正式預測仍走 decision-calibration registry；podcast、imap、P1 的主張帳本採同一套封存原則，各自分域，不互相代替。

### 6.2 計分：同時獎勵「準」與「有主見」

計分規則凍結在程式裡，AI 不能改，只有本人能核准改版。

| 指標 | 定義 | 防什麼 |
| --- | --- | --- |
| **資訊增益（主分數）** | 每筆 `log p(y) − log p0(y)`。p 是 AI 給的機率，p0 是程式算的基準率。跟基準一樣得 0，比基準多知道而且對才正分，錯了負分 | 附和共識、只挑簡單題、空泛但書 |
| 校準 reliability | Brier 拆解的可靠度項：說 70% 的事是不是約七成成真 | 過度自信 |
| 鑑別 resolution | Brier 拆解的鑑別度項：能不能把會成真和不會成真的分開 | 每題都講 50% |
| 銳度 sharpness | 平均 \|p − p0\| | **診斷用，不是門檻。**銳度下降但資訊增益或校準變好，是在修正過度自信，算進步；銳度下降而兩者都沒變好，才是越講越保守 |
| 覆蓋 | 有主張的決策點 ÷ 全部合格決策點；合格決策點由 P3 節目表、P4 方向清單機械產生，不由 AI 挑 | 用不發言來避錯 |
| 公開命中（不用機率） | 依 P3 `forecast-contracts.json` 既有的命中／部分／失準門檻，跟同條件基準率比 | 給節目用，遵守 P3 規則 |

**輸入合法性（計分程式凍結）：**

- AI 交的主張 `p_internal` 必填，`validate_claim` 擋 null。null 只允許本人或公開版；這些不進機率計分，只進公開命中，另報「未給機率」筆數。
- p 與 p0 都截在 [0.02, 0.98]，避免 0 或 1 讓 log 分數變無限大。p0 用（成真次數＋1）÷（樣本數＋2）平滑；歷史樣本少於 30 的基準率標「基準不足」，該筆不進主分數。
- 主分數分母只算：已封存、非 late、已結算、基準充足的主張。其他各類各自列數，不默默丟掉。
- 主分數報兩種平均：每筆主張的平均，以及每個合格決策點的平均（沒發言的決策點記 0）。後者才看得出「用不發言避錯」。

沒發言的合格決策點視同 p＝p0，得 0 分。所以「不講」不會被罰，但也永遠不會贏；只有「真的比基準多知道」才能贏。這是 proper scoring rule 的性質：誠實報出自己真正的判斷，期望分數最高。

**跟 P3 既有規則的銜接：**`podcast/editorial-method.md` 規定「沒有校準紀錄的機率必須是 null」，並由 `tools/lib/forward-valuation-contract.mjs` 強制。v2 遵守這條：

- 機率只存在帳本的 `p_internal`，不上節目。
- 節目只講方向、門檻、期限、失效條件，計分用公開命中。
- 某領域累積 ≥50 筆已結算、校準在容許範圍內，才由本人決定能不能把機率說出口。這時 P3 規則要的「校準紀錄」才真的存在。

**樣本量要誠實：**同公司、同事件、窗口重疊的多筆主張不是獨立樣本，合併算一個「有效群組」，bootstrap 也以群組為抽樣單位。比較兩種做法時，有效群組 ≥30 才看結果並附信賴區間；不足就是「資料不足」，不宣布贏家。P4 限制 9 的「n<10 不下結論」是底線。以每週 podcast 約 5 筆、產業地圖每週約 10～20 筆估算，扣掉群組合併，第一個可判讀的比較要 3 個月以上。這是慢的，但每筆樣本都真實、免隔離、近乎零邊際成本。

### 6.3 教訓的晉級、試用、退役（依實測效果）

沿用共同設計 §5 的狀態機（候選 → 限域試用 → 有效 → 暫停／退役），試用與判定改成：

1. **候選**：從收件匣進來，一律 candidate（沿用 RS-16 收件）。
2. **試用（本人核准才開始）：同題、同時、同資料的成對比較。**每個合格決策點同時跑兩份：帶教訓的新版、不帶教訓的舊版；同一平台、同一模型、同一份投影資料。舊版那份是影子主張，只記不發布。兩份在不同的新對話執行並關閉平台記憶，避免教訓從記憶滲進舊版；平台記憶不一定能完全關，設定照實記成殘餘風險。試用期間該領域的 AI 呼叫約變兩倍，要先列 token 預算。
3. **判定與期限，分三段：**
   - **事前檢查**：開始試用前，用前一個月的實際產量估「每週新增幾個有效群組」。預估 16 週內湊不到 30 個，就不開這個試用，改成擴大範圍或等產量，由本人決定。
   - **收樣期**：最長 16 週，或有效群組達 30 個就停止新增試用主張，以先到者為準。
   - **等結算期**：不再新增，只等已封存主張到期，最長等到收樣期最後一筆的到期日（試用主張的期限上限 60 個交易日，約 12 週）。
   - **判定**：全部結算後，用成對的資訊增益差與校準判定，按有效群組做 bootstrap。資訊增益變好、校準沒變差，才提晉級；資訊增益沒變好就退役；有效群組仍不足 30，就以「未證」退役，不無限期掛著。銳度只當診斷。一次試用從開始到判定最長約 28 週。
4. **晉級與退役都由本人裁示**（`ruling/v1`）。

**防退化護欄：**

| 護欄 | 規則 |
| --- | --- |
| 數量上限 | 每領域同時有效的教訓 ≤10 條；要加新的就要先退一條（一進一出），除非本人裁示 |
| 防保守檢查 | 只增加但書、免責、「更仔細」「保守」字樣而沒有具體觸發條件和動作的教訓，收件時直接退回；每條教訓都要寫預期對資訊增益**和**銳度的影響 |
| 留出 | 20% 的合格決策點標成留出：照常寫主張、照常結算，但不從它們產生新教訓。用來估計沒被教訓擬合過的真實分數 |
| 消融 | 每月挑一條有效教訓做成對消融：同一批決策點各跑有／無這條教訓，確認它還有用 |
| 冠軍對照 | 保留一個凍結的基準版包（v0）。每季在同一批合格決策點以影子模式跑 v0（只記不發布），現行版若明顯輸 v0，觸發回退警報 |
| 回歸門檻 | 滾動 8 週資訊增益低於前 8 週、而且校準沒變好，自動標「退化中」；若同時銳度下降，標「趨於保守」。兩者都暫停新教訓晉級，交本人看 |
| 計分器凍結 | 計分程式與基準率算法由程式版本固定；AI 不能改，變更要本人核准並保留舊版重算 |

### 6.4 兩個 AI 互相對抗審查

- **先盲後辯。**反方審查時，閘道只給主張內容、不給作者的機率；反方先寫自己的 `p_own`，送出後才看得到作者的機率，再寫反駁。這樣兩個數字是獨立的，不會互相附和。
- **兩個機率都記、都計分。**分歧不平均掉；到期後誰比較接近，誰在該領域得分。長期下來就知道哪個模型在哪類問題比較準，用來決定誰當作者，不是用多數決決定真相。
- **反方要有實質內容。**至少一個具體反證，或明寫「沒有實質異議」加自己的機率；只挑文字風格的不算。
- **趨同警報。**兩平台月同意率 >90%，或機率差中位數 <0.05，標「多樣性流失」。
- 研究規則與教訓仍由本人裁示；跨模型簽字的意義是分數上的獨立估計，不取代原有具名審查。

### 6.5 本人在哪裡核准

| 事項 | 本人核准 | 自動 |
| --- | --- | --- |
| 教訓開始試用、晉級、退役 | ✔ | 效果計算 |
| imap 判斷欄位採用（P4 §4.5、IMAP-R003） | ✔（P4 既有流程） | — |
| 節目上講的主張 | ✔（本人講就是最終決定） | 收錄進帳本 |
| P1 策略權重 | ✔（永不自動） | — |
| 機率能不能公開 | ✔ | 校準門檻達標時通知 |
| 計分規則、上限、基準率算法變更 | ✔ | — |
| 開閘道、寫入路徑、主機、花錢、平台方案升級 | ✔ | — |
| 結算、盲點地圖、計分板、退化警報 | — | ✔ |

## 7. E：導入三個產品

### 7.1 P1 持倉看板

- **研究怎麼進 shared-research/v1：**不改 schema 也接得上。已結算的主張投影成 `kind: selection_outcome`（既有 kind，`shared-research.js:18-24`）；未結算的投影成 `company_research`／`industry_research`，`text` 寫主張、期限、狀態；有效教訓投影成 `lesson`；盲點地圖填進既有的 `gaps[]`。`source_ids` 指向帳本快照檔的 SHA-256。既有的不可信標記與「不自動改分數」照舊。
- **跟 eval_brain 怎麼接：**`scripts/eval_brain.mjs` 現在是固定案例檢查（`evals/cases/` 共 10 個案例檔，判 ±1% 方向、新鮮度、提示詞內容），沒有回放、Brier、A/B 或時間切分。建議 P1 另案加「前瞻結算評估」：腦的每日盲預測（`src/hooks/useDailyAnalysisWorkflow.js:1405-1453` 已存在、但沒存進登記簿）落成 P1 本地的預測登記簿，到期用收盤價結算。再用影子呼叫比較「帶 shared_research 段」與「不帶」的已結算分數，直接回答「研究到底有沒有讓看板更準」。
- **P1 先補的缺口：**程式層白名單，讓持倉欄位進不了 packet（§4.4）。
- **留在 P1／正式環境：**持倉、FinMind、每日 cron、腦規則、權重。

### 7.2 P3 Podcast：更有主見，又能結算

P3 其實是三個產品裡最接近 v2 的：

- `editorial-method.md` 已要求每集交代「這個判斷在什麼時間內驗證，出現什麼就算我們錯」，保留命中、失準、平手與棄權的完整母體，研究交接要答最強反證與失效條件。
- `forecast-contracts.json` 已有事前門檻。
- 每集已經有 `research-codex.md` 與 `research-claude.md` 兩份不同模型的研究。

v2 補四件事：

1. **全母體主張帳本。**`review/error-ledger.jsonl` 目前 11 筆，記的是失準與流程修正（例如 `process-fix`），不是全部公開主張。v2 的主張帳本收全部公開主張與結算，命中也記；error-ledger 照舊記錯因與流程修正，兩邊以 `call_id` 互相連結，投資結果和流程修正不混算。
2. **每個主張附基準。**節目可以講「市場平常這種情況只有約四成會漲贏大盤，我們認為這次會」。主見從這裡來：不是講得更大聲，是講清楚跟共識差在哪。
3. **主見計分板。**統計「跟基準不同的主張」的命中與資訊增益，讓本人知道自己的獨到判斷到底準不準。準就更敢講，不準就知道哪類該收。
4. **兩份研究改由 claude.ai／ChatGPT 依同一個包產出結構化主張和反方。**`editorial-debate.md` 直接引用兩邊的獨立機率與分歧。

錄音、RSS、發布閘門、`check-recording-ready.mjs` 都留在 P3。

### 7.3 P4 產業地圖：授課準確度怎麼量

P4 的成功指標（規格 §2）只有運作面；`earlyConfirmed`／`earlyMismatch` 量的是早晚兩版是否一致，不是判斷準不準。v2 建議 P4 照它自己提的三件工作做（P4 限制末段）：

1. **預測帳本＋每日對帳。**每次判斷欄位變更、方向排名、席位都產生帶到期日的主張。價格類主張由正式機管線用**已經抓到的價格**每日結算，不多打 FinMind、不花 token。
2. **授課準確度分兩類量：**
   - 價格可結算的（全自動、零 token）：方向排名與實際 60 日報酬的等級相關、代表股相對方向基準的命中，分方向看有沒有退化。
   - 因子判斷：規格 §4.3 的 level 0／0.5／1 是評分等級，不是發生機率。要逐因子定義可驗事件、期限與結果來源，例如「月營收年增在某日前轉正」就用 MOPS 月營收結算；定義不出可驗事件的因子不進自動結算，交人工或維持未知。等級準確度與機率校準分開算，不把 level 當機率。
3. **對外唯讀投影 API**（快照、分數、判斷包、盲點清單；不含原件與金鑰），餵給閘道。
4. **提案收件匯入 `imap.proposal/v1`。**兩個 AI 只能產出提案，由 P4 收件、照 §4.5 簽核；代表股、方向清單、規則只有本人能批。

### 7.4 必須留在開發／正式環境的事

FinMind 取數與憑證；原件保管；持倉與交易紀錄；考題答案；判斷正本與簽核；發布閘門；P4 每日管線與部署；結算程式（在我們機器上跑，結果才進帳本）；收件與 git commit；P1 權重。兩個雲端 AI 只碰投影與收件匣。

## 8. F：分階段計畫

### 8.1 第 1 週最小可行版：不架伺服器、不花錢、不連 FinMind

**一週內能證明的是「這套機制跑得動」，證明不了「變更準」。**準不準要等第一批主張到期：20 個交易日約 4 週後才有第一批結算。

| 天 | 做什麼 | 誰 |
| --- | --- | --- |
| 1–2 | 定 `claim/v1`、`dissent/v1`、`settlement/v1`、`blindspots/v1` schema；寫離線結算程式與 `validate_claim`，只讀**已在開發機的快取資料**（P3 已凍結的 `podcast/data/industry-map/versions/*.json` 與各集 `podcast/ep<N>/market-pack.json`），不新取數；先拿已過期的舊集公開主張測結算程式本身（測的是程式，不是 AI），快取不含到期日價格的標 pending | Codex worker；Pi 做機械轉換 |
| 2 | 把本週真實產出轉成主張：最新一集的 `podcast/ep<N>/published-calls.json`／`forecast-contracts.json`、週三產業地圖段的方向判斷 | Pi 轉換；Codex 檢查 |
| 3 | 建包 0.2.0-candidate：入口、帳本快照、盲點地圖 v0、三檔個股結構化快照（R0 手動上傳；若本人已核准 R1 就推包專用 repo） | Codex |
| 3–4 | 本人操作：claude.ai 對 ChatGPT 的主張寫反方、反過來也做一次；**接手測試**：在 claude.ai 開一個任務做一半，只帶帳本到 ChatGPT 做完 | 本人約 60–90 分鐘 |
| 5 | 兩邊產出貼回收件；人工核實反方提出的反證；量替代 token（同三檔個股，原始路徑與快照路徑的輸入字元數） | Assistant／Codex；本人 15 分鐘看結果 |

**事前登記的成功標準：**

- 主張中 ≥80% 能被 `validate_claim` 判定可機械結算。
- 接手測試由第二個平台完成，本人不用重新解釋背景。
- 兩邊反方合計 ≥3 條經人工核實的新證據或已確認錯誤。
- 結構化快照的輸入字元數比原始路徑少 ≥70%。
- 收件全部是 candidate，沒有任何東西自動生效。

任一不達標就照實記失敗原因，不改標準重跑。

### 8.2 全部階段

| 階段 | 內容 | 成本 | 風險 | 需本人核准 |
| --- | --- | --- | --- | --- |
| 0 本提案 | 兩份提案、合併裁示 | 本任務額度 | — | 選定合併方向 |
| 1 第 1 週 | §8.1 | 新增 0 元；agent 約 4–6 小時；本人約 2 小時 | 主張轉換品質；平台不顯示 token | R1 包專用私人 repo 與 GitHub App 授權（不核准就用 R0） |
| 2 唯讀閘道（2–3 週） | 遠端 MCP 只開讀工具；claude.ai connector＋每日排程；ChatGPT 讀（看方案）；第一批主張到期結算 | 主機費（未查價，需列上限）；agent 約 2–3 天；安全審查 | 對外端點被掃、投影洩漏、OAuth 設定 | 開對外端點、主機與費用、OAuth、閘道放哪台；P1 先補白名單 |
| 3 寫入與產品接線（3–6 週） | 收件匣寫入（claude.ai）；教訓試用的同題成對執行；P4 預測帳本與投影 API；P1 前瞻結算評估 | agent 各產品另估；本人每週約 30 分鐘裁示 | 提示注入經收件匣進來；P4／P1 排程衝突 | 寫入路徑；ChatGPT 是否升級 Business（花錢）；P4、P1 各自開任務 |
| 4 穩態進化 | 每月計分板與退化報告；季度冠軍對照 | 每月本人約 1 小時；agent 約 1–2 小時 | 樣本少、市場型態改變 | 每次教訓晉級／退役、計分規則變更 |

**停損：**第 2 階段結束時，如果兩平台都沒有任何人在用，或第一批結算後主張多數無法機械結算，就停在 R0／R1，不擴建閘道。

## 9. P4 十條硬限制逐條對照

| # | P4 限制 | v2 處理 |
| --- | --- | --- |
| 1 | FinMind 金鑰只留我方；每日 20 次；AI 不能自己打，由我們代串並只交快照 | 閘道主機沒有憑證與取數程式，AI 路徑結構性 0 次；只交 `imap.market/v1` 等投影；補資料請求進佇列，名額由 P4 決定、預設 0 |
| 2 | 第三方原件不進包 | 投影只放摘要、數字、網址、指紋、定位；包專用 repo 只放白名單 |
| 3 | 交易紀錄、私人備課不進包 | 列入永不外流清單；白名單 schema 拒絕未知欄位 |
| 4 | 考題答案不進包 | 同上；v2 不再以舊案考 AI，降低洩題誘因 |
| 5 | AI 只能出 `imap.proposal/v1`，本人簽核 | 收件程式只把 AI 產出轉成提案交 P4 收件；閘道不寫判斷正本 |
| 6 | 機械層全自動，AI 不碰、不重算 | 機械數字只從投影讀；`validate_claim` 不讓 AI 自填基準率 |
| 7 | 授課準確度沒在量，需預測帳本 | §7.3：價格類主張全自動結算、零 token；因子類逐項定義可驗事件後才結算，level 不當機率 |
| 8 | 「把教訓交給 AI」沒證據有效 | §6.3：教訓要靠同題成對比較、已結算樣本證明效果，未證就退役；不再以考題本身產生教訓 |
| 9 | 先有不會作弊的評分；同一批題目比新舊；n<10 不下結論 | 事前封存＋到期結算（§6.1）；教訓試用採同題同時成對比較（§6.3）；門檻是有效群組 ≥30 |
| 10 | 單一寫入點 | §5.1：每個領域一個收件寫入者；閘道只追加到收件匣 |

## 10. 取捨與被否決的做法

| 做法 | 判斷 | 理由 |
| --- | --- | --- |
| 讓兩個 AI 直接改共用 Notion／Drive 文件 | 否決 | 沒有單一寫入點與發布閘門，會互相覆寫，也查不出誰改壞 |
| 直接把 ai-memory 開到公網 | 否決 | 資料庫裝的是所有專案的開發紀錄，只有 bearer 驗證 |
| 繼續 RS-6～14 的封存舊案隔離考試 | 停止當主線 | 正式評分零次；改成程式回歸測試，只考程式、不考 AI |
| 每集強制機率上節目 | 否決 | 違反 P3「無校準紀錄機率須為 null」，而且逼出不誠實的數字 |
| 兩 AI 共識當真相 | 否決 | 會把盲點平均掉；分歧要保留並交給結算 |
| 每案強制一題預測（共同設計 D13 曾否決） | 部分修正 | 研究案仍不強制；podcast 與產業地圖的主張本來就是產品內容，合格決策點由節目表與方向清單機械產生，不是另外加題 |
| 閘道放正式機 | 否決 | 正式機禁止一般開發，又是 P3 writer |
| ChatGPT 個人方案用「偽裝成讀取」的工具寫入 | 否決 | 繞過平台權限設計；寫入走貼回，或本人決定升級 |

## 11. 未知與未證明

- **本人兩個平台的方案。**這決定 ChatGPT 能不能經閘道寫入（Pro 只能讀；Plus 官方頁沒寫）、claude.ai 能不能用排程（要付費方案）。
- ChatGPT 排程任務能否呼叫自訂 MCP；GitHub PR 事件觸發能否當反方審查的喚醒點；Drive 連結來源是否自動刷新。
- claude.ai 文件提到管理員用的「MCP tunnels」，本輪沒讀，不知道個人方案能不能用；OpenAI 的 Secure MCP Tunnel 需要 Platform 帳號與 API key，個人 ChatGPT 能不能用沒驗證。
- ChatGPT 個人方案自訂 MCP 是否支援固定 header 驗證。
- 平台實際 token 用量：兩邊都不提供逐則計量，§4.2 是粗估。
- 主機費用未查價；閘道在 OAuth 下的實際維護成本未知。
- 基準率品質：沒有分析師共識資料，只能用歷史基準率當 p0；基準率算法本身要先回測合理性。
- 統計檢定力：第一個可判讀的比較要 3 個月以上（含等結算），一次教訓試用最長約 28 週；市場型態改變會讓歷史基準率失準。
- 衍生摘要的再散布權（P4 限制 2 只排除原件，摘要邊界仍要本人判斷）。
- P4 程式常數 40 與規格 20 的差異待 P4 核實；v2 一律以 20 次為準。
- 兩平台的記憶能不能完全關閉（影響教訓試用成對比較的乾淨程度）；有幾成主題的歷史基準率樣本達 30 筆。
- 本提案所有流程、上限、門檻都未實作、未實測；接受本提案不代表授權任何端點、費用或平台操作。

## 12. 官方來源與查詢日期

全部於 **2026-11-14（星期六）** 用 Moli v1.1.19 讀官方頁正文。搜尋用 Yahoo（Brave 回空頁、DuckDuckGo 出驗證挑戰，均未當證據）；未改用其他網頁工具。官方頁面會變動，實作前要再查。

| 編號 | 官方文件 | 本提案用到的內容 |
| --- | --- | --- |
| A1 | [Get started with custom connectors using remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) | 各方案可用、Free 限一個、Pro／Max 自行新增、OAuth 或 request header、從 Anthropic 雲端連線需公網可達、工具可執行動作、提示注入風險 |
| A2 | [Schedule recurring tasks in Claude Cowork](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork) | 付費方案排程任務、遠端執行、電腦關機也跑、可用 connector／skill／plugin |
| A3 | [Use the GitHub integration](https://support.claude.com/en/articles/10167454-use-the-github-integration)、[GitHub connector docs](https://claude.com/docs/connectors/github) | Project 加 repo 檔案、手動 Sync、只限私人 Project、看不到 commit 歷史與 PR |
| A4 | [Use Claude's chat search and memory](https://support.claude.com/en/articles/11817273-use-claude-s-chat-search-and-memory-to-build-on-previous-context) | Project 記憶與帳號記憶的關係、單次關閉 |
| O1 | [Connecting custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) | 完整 MCP 限 Business／Enterprise／Edu；Pro 只能 read/fetch；工具快照凍結；不能直接連本機 MCP |
| O2 | [Connect your plugin to ChatGPT](https://developers.openai.com/plugins/deploy/connect-chatgpt)、[Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) | 公網 HTTPS `/mcp`（Streamable HTTP）或 tunnel；tunnel 是向外連線、需 tunnel_id 與 API key |
| O3 | [Connecting GitHub to ChatGPT](https://help.openai.com/en/articles/11145903-connecting-github-to-chatgpt) | 依需要即時讀、無同步索引、依方案與介面而異、PR 事件觸發任務 |
| O4 | [Projects in ChatGPT](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) | Project 檔案與指示、Drive／Slack 連結來源、存回覆為來源、Project-only 記憶與生效延遲 |
| O5 | [Scheduled tasks in ChatGPT](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt) | 排程任務；Project 內任務讀不到 Project 檔案；事件觸發任務限 Plus／Pro／Business 以上 |

portable-design §9 的 C1–C9、O1–O8（2026-11-13 查詢）仍是上傳限制、上下文、隱私等細項的依據，本提案沒有重抄。
