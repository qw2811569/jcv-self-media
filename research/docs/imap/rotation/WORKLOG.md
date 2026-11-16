# RS-34 執行與接手紀錄

更新：2026-11-17（星期二）。提案、P4 交接、固定來源與有限模擬已完成，正交 Herdr 獨立審查；最終 review／proof／ready 收據以 Herdr 本任務為準。這是設計交件，不是市場輪替已驗證或正式採用。

## 已定案邊界

- 本人選 B：代表公司依資料輪替。只寫提案，不改 P4 程式、正式資料或設定；JC-60 A 止血另案。
- 只 commit `research/docs/imap/rotation/`；branch `task/34-p4`，base `research/entry-20261112`。初始 git status 乾淨；開工接手計畫已以 `e1279b2` 保存。
- 六問對照：README §2候選／指標、§3頻率／遲滯、§4缺件／A、§5判斷包／pin／ledger、§6九項簽核、§7有限模擬。P4-HANDOFF 列工程檔案、欄位、RS-33影響、正負驗收、回退。
- 不 push、不手動 merge、不啟動研究helper。只有brief指定interactive read-only reviewer，最多2輪、major以上必修；Merge是Herdr ready後自動合併，與禁止手動合併相容。
- 根目錄與本任務樹未找到 AGENTS.md／CLAUDE.md；已依 RESEARCH.md／research/PLAYBOOK.md 研究規則、RS-29 O1～O6與本次brief。舊Qwen／GLM或多agent規則不替代當次Herdr分工。

## 環境與查核證據

- physical cwd 是指定工作樹，hostname為jcv-code-dev；只在本機工作，不SSH、不呼叫P4 pipeline／正式機。
- 已讀 AI_CONTEXT revision 139。sandbox check exit3為 `.shared-context.lock` read-only；外層Assistant t2d代跑PASS，revision139，stateSHA `bf7e7fffc494317493b09fc732270e21fac74889465cb899cdafd282db0daaba`；本人指示不再補跑。這是外層收據，不冒稱本機check成功。
- 使用本機受限版ce-plan／ce-work(mode:return-to-caller)整理本任務計畫與交件，ce-code-review做當前差異自查；獨立review走Herdr外層。
- codebase-memory `list_projects`／`index_status`／有界search及32路徑coverage已跑。P4圖世代2026-10-08（星期四），32路徑全為not_tracked，所以以固定Git原件查核，不以圖空結果推論沒有其他消費者，未重建索引。
- P4固定HEAD `860f37c2c63dcac0fd1c06d72dc5bfc3bdec278a`，查核時tracked worktree乾淨。32份原件path／SHA／函式位置在sources.json；JC-60為`217469dc6d78ab0c461ead8e594dda5d98a2f401`。
- 已核對 parser的found.length===1、assembler完整方向coverage、diff以code接baseline、owner-only gate、每日FinMind五端點窗口、JC-60整份ledger隔離、A依原code結算與F/G identity_change。
- 沒有採用持久memory registry的歷史事實，沒有修改持久memory／規則／skills。

## 工作單位與結果

| 單位 | 完成產物／驗收 | 範圍限制與回退 |
| --- | --- | --- |
| U1 現況查核 | sources.json固定32個P4原件及函式；verify.py逐檔讀固定commit核SHA | 直接source分析不是正式runtime證明；撤回本任務文件即可 |
| U2 規則提案 | README及P4-HANDOFF；明定9項待簽、權重／門檻／週頻／冷卻／補位／pin／局部發布／帳本 | 所有新增參數待本人；未改P4，工程及採用仍另案 |
| U3 真資料有限模擬 | 從archive複製3份財報中間件至.tmp/rs34/inputs；輸入SHA在input-manifest；結果JSON及逐方向表可重跑 | 每方向1候選、每日市場快照0，20方向換手次數／對象均null；非歷史零換手 |
| U4 驗證與交付 | 專案檢查及正負件已跑，獨立review／recipe proof／ready由Herdr接續 | 原始大檔、log、proof均在.tmp，不commit；本人批准與正式啟用未完成 |

有限模擬：21家財報資料＝20候選＋2882 PB依賴；一般公司19家比較完整，16個改善／3個下降提案；金融2883缺Q3，留待補。所有研究效期／review仍待補，正式參賽資格未驗證。只對RS32固定抽取值重算，未在RS34重新抽全部原HTML。

## 已執行檢查

- `python3 -B research/docs/imap/rotation/verify.py --inputs .tmp/rs34/inputs --p4-repo /home/chenkuichen/app/jcv-courses`：PASS，32來源SHA與函式位置、2次結果bytes一致且與tracked交件相同；3個負件通過（輸入SHA變動、既有輸出、寫出.tmp邊界）。真實缺件方向保留，沒有填零。
- `npm run verify:research`：exit0；包含portable80項通過。artifact-consistency仍列既有矽晶圓2個KNOWN GAP，沒有把它們稱為已驗證；legacy expected-fail照契約維持。
- 日期lint最初抓到本檔裸日期1處，已補星期後PASS；git diff --check通過。最後commit前再核日期與秘密樣式，只報數量不印值。
- logs：`.tmp/rs34/npm-verify-research.log`（保留首次取回後的完整後續輸出及exit）、`.tmp/rs34/verify-final.log`；真實模擬在`.tmp/rs34/run-final/`。初始run-1／run-2保留修正前summary（2882角色名稱修正），不作最後bytes證據，最後verify已比對修正後交件。

## 接續入口

1. 完成限定路徑commit後，以brief原CLI啟動RS-34 read-only reviewer；讀`~/.config/herdr-core/templates/reviewer.md`，diff對base，最多2輪。每輪用herdr-task reviewed記到它實際審過的commit；有major以上修正需新commit再審。
2. `.tmp/rs34/proof/recipe.json`建立一份完整任務標題加「 · Proof」的recipe，真實命令輸出逐項caption及Not proven；不得拿示範公式當市場證據。
3. publish後preview，task browser以390×844與1280×800實看及截圖。最後ready帶proof id及簡短details，不能自行done。若review消耗完而final commit未被審，停在status說明，由Assistant決定補輪，不能硬ready。

所有Herdr／artifact／git add/commit／hc命令從第一下require_escalated、各一條plain command。herdr-task完整路徑 `/home/chenkuichen/.local/bin/herdr-task`，task `RS-34 --folder /home/chenkuichen/app/jcv-self-media`；status每自然階段及至少5分鐘更新，附done／left。
