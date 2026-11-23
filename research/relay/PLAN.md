# RS-59 中繼程式開發段計畫

## 要做到什麼（Goal）

在開發機用一條指令：讀一份 `shared-research/v1` 資料包，讓 Claude、ChatGPT（codex）與本機 Gemma 各自盲寫主張，程式逐字核引文，匿名互審一輪，程式對帳，把預測登記起來，到期用行情判對錯，再導出兩份**候選**檔（研究層包、產業地圖候選證據列）。同一份輸入重跑不重複寫入。

權威順序：RS-59 brief ＞ 本人 2026-11-23（星期一）裁示（`/home/chenkuichen/app/PLAN.md` decisions）＞ 本 repo `RESEARCH.md`／`research/PLAYBOOK.md`／decision-calibration ＞ 本檔。

停止條件：需要部署、正式機、timer、改 P1／P3／P4、申請金鑰、接 Google 雲端模型時停下，不做。

## 已定案與依據

- 用現有訂閱的 `claude -p`、`codex exec`，不開付費 API；免費模型只留本機 Gemma 與預設關閉的 OpenRouter 設定位（本人 11/23 15:1x、15:2x）。
- 出口只產檔：研究層走 P1 `scripts/publish-shared-research.mjs --dry-run`；產業地圖出候選證據列（本人 11/23 15:3x）。
- 事件當天可更新，不等季版（本人 11/23 15:4x）；但本票不改正式分數，升格照 RS-40 獨立覆核。
- 機率：`.claude/skills/decision-calibration` 規定只有當日封存進 main 的登記才算校準樣本。中繼的登記簿是執行期資料，**不是**該登記檔，一律標 `not-formally-sealed`；導出的文字不寫機率，只寫命中率分母與「樣本不足」。
- P1 發布會換掉 `latest` 指標，只發中繼幾筆會讓看板少掉原本的研究，所以研究層出口預設是「父包全部 records＋中繼 records」。

## 單位

| U | 檔案 | 做什麼 | 正負驗收 |
| --- | --- | --- | --- |
| U1 | `relaylib/jsjson.py`、`packet.py` | 照 P1 規則驗包、重算 `source_sha`、截止日過濾、挑一份小包 | P3 現存各版真包指紋全中；改一字、未來日期、重複鍵被擋 |
| U2 | `contract.py`、`citations.py` | 固定 JSON 契約、逐字引文核對 | 空白與全半形標點可過；改字、拼接、截半個數字、截掉「不」被擋 |
| U3 | `adapters.py`、`budget.py` | 四種轉接器、每日上限、額度用完當天停叫 | 空回覆、壞 JSON、逾時、額度、未登入、動用工具都有固定代碼；遠端 Ollama 位址與 Google 雲端模型被拒 |
| U4 | `flow.py`、`reconcile.py` | 盲寫→核引文→匿名互審→對帳 | 盲寫看不到別人；互審看不到作者；衝突不合併、各自登記；同模型不算兩票 |
| U5 | `ledger.py`、`prices.py` | 只增登記簿、到期判定、Brier、命中率 | 未到期不判、缺價不猜、除權息轉人工、竄改被抓 |
| U6 | `exporters.py`、`pins/`、`schema/` | 兩個出口、變更紀錄、回退 | P1 dry-run 過；地圖列過 schema；重跑零新增；回退後可重建 |
| U7 | `triggers.py` | 每日一輪、單日漲跌、新聞關鍵字 | 輝達三例找到方向與代表股；同事件當天只觸發一次 |
| U8 | `relay.py`、`README.md`、`package.json` | 指令入口、操作卡、接進既有檢查 | 單元測試＋`npm run verify:research` |

復原：全部是新檔，加上 `package.json` 兩行；revert 這些 commit 就回到原狀。執行期資料在 `.tmp/relay/`（不進 Git）。

## 驗證

1. `npm run test:research-relay`（假模型、離線）。
2. `RELAY_REQUIRE_P1=1 RELAY_REQUIRE_PACKETS=1 npm run test:research-relay`（開發機，真 P1 驗證器與真包指紋）。
3. Gemma 真跑一輪小包；claude／codex 真呼叫各最多 2 次。
4. `npm run verify:research`。

## 這票證明不了

正式機能跑、timer 會準時、長期命中率、研究內容正確、P4 收件流程會收這個格式、claude.ai／chatgpt.com 網頁端行為。
