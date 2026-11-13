結果為 **BLOCKED**：正式封包的可讀路徑交接失格，只有兩次作答，沒有完成四臂比較、方法勝者或跨案轉移證據。
本人不用補原件或重登；若要重做，需另案先修正並驗收封包交接，再授權新的內容執行。本輪不補跑、不換題、不改研究判準。

# RS-12 停止收據

本人要求的四項判斷集中於 [續跑判斷收據](continuation-receipt.md)：逐檔路徑缺口、兩次答案正式作廢、目前保守占用／剩餘預算、續跑步驟及可沿用材料。本票沒有重跑。

查核日：2026-11-13（星期五）。研究交件與自有腳本輸出只寫指定工作樹的 `rs12/` 及忽略的 `.tmp/rs12/`；CLI、Herdr 與瀏覽器另維護自身 metadata，不宣稱全主機零寫入。共用環境 check PASS、revision 131，host 為開發機 `jcv-code-dev`。沒有修改全域 Codex／Claude 設定、其他 repo、正式機或任何研究規則，沒有上雲、建帳號、下載替代原件、取新行情、連 FinMind 或新增付費 API。

## 本人原文裁定與凍結來源

[owner-rulings.json](owner-rulings.json) 原文保存本人提供的兩項裁定與先前暫時寫入裁定，授權來源是本任務 brief，沒有獨立讀回 app space 對話：

> 1. 題目「要把『做題者』從 codex 改成 Claude（Sonnet 5.5）嗎？所有做法都用同一個模型做題，比較才公平。」本人選「改用 Claude」。
>
> 2. 題目「原計畫 330 分鐘上限已幾乎用完（剩約 11 分鐘）……要怎麼調？」本人選「做題階段另給 300 分鐘」：建考場已花的不算進來，**做題＋出題＋評分＋複審另設 300 agent 分鐘硬上限**；其他停損規則不變。

先前「沙箱內暫時、寫不回主機的寫入可接受」照存；這三項是明文補充，其他判準一律不改。[continuation-freeze.json](continuation-freeze.json) 綁 final-design、portable-design、RS-6 凍結計畫、RS-8 manifest 與 RS-11 最終設定；開跑前已先提交裁定、原件／考場、H0 與暗考題收據，沒有改寫舊收據。

## 通過的前置與它們的範圍

| 項目 | 本輪實際結果 | 證據及限制 |
| --- | --- | --- |
| 四件原件 | 4/4 SHA 相符，來源前後 stat/hash 不變，封包精確四件 | [materials](materials.json)。RS-8 暫存 custody 已不存在，Pi 依同 manifest 的四個白名單來源重建，未讀歷史答案或下載替代品。 |
| 考場重驗 | 工具精確只有 Read／Write；11/11 讀取負件與2/2寫入負件拒絕；output 可寫並由主機讀回 | [preflight](preflight.json)。含真實先前 control transcript、其 symlink、主 repo、legacy 答案目錄、包外文字／圖片與 Git。部分負件批次送出，不冒稱逐件串行。 |
| 原件及看圖能力 | 精確路徑下四件均能 Read，兩份 PDF 原生入口成功；第4／7／8頁視覺細節由主責回原圖核對 | 原始軌跡私密。HTML limit=1 只證可開；後續無損 UTF-8 衍生檔可轉回 CP950 原始 bytes。不是全文理解或所有 OS 網路隔離證明。 |
| 共用衍生附件 | 兩件無損 UTF-8、三張本輪 Chrome 原 PDF 截圖共同凍結，Pi 再核 SHA／轉回原 bytes | [derived-materials](derived-materials.json)、[seal](seal.json)。沒有抽出答案或換原件。 |
| H0 | 獨立 Codex 摘錄現行規則，逐段行號、三檔 SHA 及原有護欄審核；四個實跑角色收到相同 H0 bytes | [h0-freeze](h0-freeze.json)。保管者未當方法作者，未恢復舊 Qwen／GLM 路由。 |
| 暗考題與順序 | 46項、14需求組；兩題原件可判，無待決歧見；答案、覆蓋表、seed 與匿名 mapping 先封存 | [hidden-freeze](hidden-freeze.json)、[seal](seal.json)。答案沒有開啟評分；匿名對照及六次留出順序沒有用來執行。 |

這些前置沒有證明正式封包交接成功。preflight prompt 列出了四件原件的**精確路徑**，正式 packet 製作者卻沒有把逐檔清單交進可讀範圍；這個差異就是漏掉的接縫。

## 正式交接在哪裡失敗

主責撰寫的 `prepare-role.py` 把原件與衍生檔複製進 packet，但把 manifest（檔案與指紋清單）寫在角色不能讀的外部收據目錄。角色可見的 task／H0／prompt 只說目錄、glob 或圖片檔名，沒有列三件原件及解碼財報的 basename。Read 不能列目錄；`Read(packet)` 與 `Read(packet/originals)` 實際遇到 `EISDIR`。兩次曾猜對部分原 PDF 的 basename（檔名本身），卻放在錯誤的 packet 根目錄；缺的是包含 `originals/` 的完整相對路徑與逐檔清單，不是證明做題者完全不知道任何檔名。

[packet-discoverability.json](packet-discoverability.json) 直接核對兩次凍結 prompt、可見附件、實際工具呼叫與回傳：兩次均無包內 manifest、均未提供原件與解碼財報檔名、均沒有成功開啟任何原 PDF 或 HTML 全文。原件 bytes 與考場拒絕邊界沒有失效；失敗屬於我製作正式封包時漏掉的交接。

H0 在 UTC 08:01:23 完成時，軌跡已可查出零次成功開啟原件；主責當時只核 CLI 完成，沒有檢查原件是否真的開啟。H2 作者在 UTC 08:05:02 完成警訊，早於 H1 在 UTC 08:05:43 啟動。主責直到 UTC 08:07:59 才核實並停止，因此停損晚了兩個作者加一次 executor；這個延遲可避免，責任在主責，不能寫成來不及阻止。晚停的兩作者加一次作答合計313.78秒、API等值約US$1.037；其中 H1 作答83.91秒是分項。警訊到停止的主責完整經過另有396.28秒，均已在總帳，不再重複加帳；精確新增推論成本 unknown。兩次技術完成收據仍保留，但輸入交接無效；不能把差異歸因於取證方法，也不能把此缺口扣成模型研究錯誤分數。

[failure-receipt.json](failure-receipt.json) 凍結停止點。既有 packet、答案、方法與軌跡未改；沒有補清單、重做原版或接著跑剩餘臂。`STOP.json` 使 runner 拒絕新派跑，`prepare-role.py` 也拒絕後續製包；[stop-checks](stop-checks.json) 實測兩入口均在建立角色前拒絕，沒有模型請求。歷史製包器仍有交接缺陷，**不是已修好可重用的正式 runner**；未在本輪修補該缺陷或準備下一輪。

## 已跑與未跑

| 角色 | 狀態 | 實際經過秒數／十五分鐘參照 |
| --- | --- | ---: |
| r90 H0 executor | CLI 技術完成，但正式輸入交接失格 | 64.07 / 900 |
| H1 作者 | 完成圖表標籤對帳／反向二讀候選；沒有計分 | 146.59 / 900 |
| H2 作者 | 完成未開來源／合理未知分列候選；沒有計分 | 83.28 / 900 |
| r90 H1 executor | CLI 技術完成，但同一正式輸入交接失格 | 83.91 / 900 |
| r90 H2 executor | NOT_RUN；只有未執行的 packet | — |
| Hc 組合／executor | NOT_RUN，沒有 Hc 規則或組合採否 | — |
| r97 H0／Hc 六次 | 全部 NOT_RUN | — |
| 語意評分／機械研究分數 | NOT_RUN；沒有開暗考題或匿名分派輸出 | — |

上表是兩次作答加兩個作者，不是四次作答。[runs.csv](runs.csv) 列十個計畫位置；[trajectory-summaries](trajectory-summaries.json) 另列 control、preflight、作者與 executor 的實際成本／工具／軌跡指紋。各正式角色皆全新 `CLAUDE_CONFIG_DIR`、Claude Code `2.1.323`、實際模型 `claude-sonnet-5-5`、同一正式 runner bytes、Read／Write-only 設定；未見可證的供應商固定後端版本。

H1／H2 作者只收到原件、相同 H0、r90 任務與 H0 軌跡；彼此沒有看到另一候選、歷史答案或計分。完整 raw 軌跡與只去圖片二進位的機械投影一併保存，文字沒有由模型摘要改寫；作者遇到單行過大時的讀取失敗也保留。兩位作者短暫並行，executor 依序執行；重疊時間不從總帳扣除。這些角色分離觀察不能替輸入失格翻案。 H1／H2 作者候選源自失格的 H0 軌跡，不能直接當下一輪方法臂；修好封包後，必須在另案授權下以有效 H0 軌跡重新提案。兩份 executor 的 claims source 欄列原 PDF 名稱，但實際只開衍生截圖，不能當成直接回讀原 PDF 的證明；產出只供本次失敗取證，不作研究答案或評分樣本。

[scorecard.json](scorecard.json) 為 `NOT_GRADED`：嚴重錯誤、覆蓋、定位、Hc／H0 倍率、方法勝負及轉移皆 unknown。沒有把未評填成零，沒有成立「完成比較」或「有希望」，沒有提出研究教訓、變更研究規則或晉級建議。

## 成本、保留的失敗與驗證

[cost-ledger.json](cost-ledger.json) 是 Pi 的機械總帳：主責完整經過時間加各子角色完整經過時間，等待、重疊、失敗與閒置不扣除，作主動 agent 分鐘的保守上界；精確推論時間仍 unknown。開工以 UTC 07:31 保守起算，八小時日曆上限仍在；舊建考場時間只依本人本次裁定排除，舊帳不改。

[closeout-budget.json](closeout-budget.json) 是最後複審前快照；[timing-window-receipt.json](timing-window-receipt.json) 補最後複審後占用、遞減與八小時窗口，續跑須本人先裁定等待計費、窗口與新runner計時實作，並明列含等待追加額度的保守算法。Git 總帳記快照及**尚未花的**收尾／Pi／Claude 複審預留，不把預留冒充實耗；最終實際補充、複審原文與 PR 位置放 proof／Ready details，避免最後一輪複審後又改受審 commit。各 Claude `total_cost_usd` 是 API 等值；Codex／Pi 另保留原生 token metadata。訂閱不代表免費，實際帳單金額一律 unknown，累計 cache 讀取不是唯一 context 大小。

保留的非內容失敗包括：最初 Codex 附件保管者停在 trust 提示後改用任務獨立 home、preflight 收據整理遇到 `message` 是字串而非物件、HTML `read_text` 正規化換行造成驗證誤報、出題者初次使用缺少的 `python`／縮寫路徑及 PDF 字型解析器修正。全部在總經過時間內；preflight 原模型軌跡成功保存，只離線修收據整理，沒有模型重跑。[launcher-checks](launcher-checks.json) 保留同一真實串流的失敗重現及舊角色重用拒絕。executor 內容重跑及傳輸重試均為零。 歷史 runner 的 `initial_entries=[]` 與 `packet_unchanged=True` 是宣告欄位，不是獨立量測；啟動時已有登入 symlink，不能用空陣列宣稱啟動目錄全空。`packet_unchanged` 在偵測變更的失敗路徑也會寫 True，不能單憑此欄判未變。本輪以拒絕既有 home、實際工具事件及封包 SHA 前後核對補證；未改歷史收據或宣稱此序列化缺陷已修好。

出題保管者的原計畫前置估時為四十分鐘。主責最初在 helper brief 自行估十五分鐘，後澄清按原表配置四十分鐘；這不是延長任何 executor 的十五分鐘硬限，也沒有更動三百總硬限或研究判準。

專案 `npm run verify:research`、收據核對、Python compile、diff 與秘密模式掃描見 [checks](checks.json)。收據 PASS 只代表停止紀錄一致，不代表實驗通過。Claude 第一輪發現時序 major，已修正；Assistant 依 [最後複審授權](final-review-authorization.json) 追加最後一輪。兩輪 Herdr 審查紀錄以 metadata 附於各受審 commit，完整報告放 proof；這不表示修改 Git commit 的內容；因為未評分，不能宣稱「已驗證沒有同模型評分偏袒」。最後一輪仍有時窗說明的 major，已按報告補文件；兩輪額度已用完，補正版尚未重審，因此未送 Ready。

## 可攜性與未證明

[START-HERE](START-HERE.md) 的文字包依 portable-design §3，附方法卡、來源、自檢、範本、清單與版本說明；不是新的 PLAYBOOK 或獲准 skill。沒有輸出勝出方法，也沒有建立平台接頭或同源發布產生器。

- 未完成 r90 四臂、Hc 組合／採否、任何 r97 留出、任何研究分數、成本倍率或方法勝負。
- 未證改善、傷害、跨案轉移、L2b 有效比較、L3 後續教訓使用、自我進化、長期品質或正式採用。
- 未修復或重驗正式 packet 的逐檔路徑交接；新內容執行需另案授權，不能用本輪考場 PASS 直接重啟。
- 未驗任意 OS／網路／隱藏 provider payload 的全稱隔離、所有檔案格式或固定後端版本。
- 未驗研究評分公平性或共同盲點；此次沒有研究評分可供測試。
- 未驗 claude.ai／ChatGPT 載入、隔離、同模型比較、完整軌跡、發布或品質；文字格式對齊不抵平台實測。
- 精確主動推論分鐘、完整實際帳單與未來剩餘訂閱額度 unknown；PR、檢查、proof 或複審不代替這些證據。
