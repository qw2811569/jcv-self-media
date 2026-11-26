# RS-24 執行計畫

目標：沿 RS-23 六筆草稿鎖定主題 A，在研究 repo 留可精確查詢、可重建的離線事件及今日核對。權威依序為本人本票裁定、v2-final-design（432ab03）§4／6／7／11.1、RS-23 與既有 portable 收件語意。

## 已定案與停止線

- 2 事實、2 算式、2 forecast 候選；不改問題、不造到期結果。試點鎖定時間用實際本機時鐘；正式 `registered_at` 僅能由 decision-calibration 原 registry 投影。缺 registry／公布期限列不能正式登錄，不能用 entry 合併代替 main 見證。
- 僅公司名、公開問題、公開來源定位、自寫最小摘要可分享；來源 S04–S12 hash 固定，raw 不複製入新帳本或對外材料。
- 不改其他 repo／PLAYBOOK／skill／rubric，不取行情、不連 FinMind、不開端點、不上傳兩平台；新增購買 0 元。20 agent 小時上限，含 reviewer；原生 token／實帳不可得為 unknown。

## 工作單位與驗收

| 單位 | 檔案邊界與前提 | 正件、負件及復原 |
| --- | --- | --- |
| U1 契約與來源 | 本目錄政策、六陳述與來源清單；只讀 S04–S12 | 六筆必填或具體缺件、來源重算符合 RS-23；未知欄位拒絕。鎖定後僅追加 correction，原件不覆寫。 |
| U2 收件與查詢 | `portable/pilot.py`、`portable/test_pilot.py`；沿 intake 的 parse／scan／原件保全／鎖定 | 正常事件、ID 查 claim/source/reconciliation/blindspot；重建一致；缺快照、過時、重送、同 ID 異內容、污染／秘密及索引損壞皆拒絕並留安全收據。SQLite 只在 .tmp，Git 事件為正本。 |
| U3 真輸入與今日核對 | 本目錄 events／reports；核對 producer 只產資料並經唯一 receive writer | RS 真歷史算式診斷與未到期候選分流；真 P4 F/G 另需完整批准／快照鏈，由 Assistant 轉 P4 限量支援。缺件寫明，不拿 RS 算式替代 P4。今日台北日報告，後兩日交 RS-25；不改排程。 |
| U4 交件 | 本目錄 README／成本／收據，`.tmp/rs24` proof 不進 commit | `npm run verify:research`、秘密樣式掃描、指定獨立 reviewer ≤2輪；branch＋PR、recipe 手機／桌面檢查、ready。接受與合併由 Herdr，非研究正式採用。 |

原 portable build/tag/release 不變。檔案圖索引沒有 portable 範圍，已讀實際 intake/build，未用圖的空結果宣稱完整。復原是停止執行本 CLI、移除可重建 .tmp 索引；已提交事件及失敗收據保留，錯誤只追加訂正。

## RS-25 接續計畫（2026-11-14，星期六）

RS-24 已由 PR #72 合入 entry，來源 `121f5cf`；首日為台北 2026-11-14，後兩日為 11-15、11-16。RS-25 只擁有 `portable/` 的小投影／checkpoint 工具、測試與本目錄交付紀錄，不改六契約、原事件、研究規則或其他 repo。

決定採獨立 `jcv-pilot-a` candidate 投影，不升通用 portable 方法包，因為本票只交主題 A 的白名單狀態，沒有新方法核准。來源仍遵循 `build.py`：annotated tag 固定已進 entry 的來源、程式與模板同版、Git 普通檔案白名單、固定 ZIP metadata、逐檔 hash、重建一致；任務分支只能驗候選，不能繞過主線 gate 出版。此來源先入主線的依賴必須在實際發包前解決。

| 單位 | 檔案邊界、前提與預期行為 | 正負驗收與復原 |
| --- | --- | --- |
| U5 同源小投影 | `portable/pilot_projection.py`、對應測試、`pilot-v2/` 公開摘要及操作模板；只讀已提交事件，兩網站上傳同一個文字檔 | 六陳述只取 RS-24 六欄；帳本／盲點取固定代碼映射，任意事件文字不外送；未知欄位、來源漂移、tag 缺失／錯指、缺檔／額外檔拒絕。重建全部 bytes 一致。保留舊版，不移 tag、不覆寫發包目錄。 |
| U6 checkpoint 收件 | `portable/intake.py` 與測試；新增獨立 schema 分流，舊 feedback 不變 | 已查／未查恰好覆蓋六 ID、下一步指向未查項、引用同版 hash／來源、無未知欄位；錯版、混版、交集、漏項、敏感字、重送及同 ID 異內容有真收據。原 bytes 留私密收件區；已提交去敏狀態才交另一端，候選不變成研究採用。 |
| U7 三日核對 | 本目錄新增事件及逐日報告；11-14 沿 RS-24 已提交結果 | 11-15、11-16 各用實際台北日執行 daily 並提交原輸出；未到日子只列 pending，不產未來結果。不設正式 timer、不補抓。晚醒缺日明列缺件，不倒填日期。 |
| U8 本人操作與交付 | 一頁中文雙向腳本、成本帳、proof、PR | 正反向各有上傳檔、逐步提示、停點、收件／提交／再交付及預估分鐘（合計60–90）。本機樣本標明合成，平台真操作待本人。`npm run verify:research`、秘密掃描、Herdr 指定 reviewer 最多兩輪、手機／桌面 proof。12 agent 小時及第一週40小時硬上限；新增購買0，native usage unknown。 |

RS-25 開工圖索引檢查確認 portable 在已安裝索引範圍外，所以直接讀 `build.py`、`intake.py`、`pilot.py` 與測試。共用環境核對第一次因 sandbox 鎖檔唯讀失敗；提升權限重跑未取得完成結果，已取消等待，限制記在來源準備收據。本張只做來源工作，沒有環境操作。

以上為拆單前的完整需求分解；下列最新裁示取代本張的交件邊界。

### Assistant 拆單裁示（2026-11-14，星期六）

來源：本任務收到的 `hc from=t2d` 訊息。**不在同一張單分兩段**；RS-25 收斂為來源準備，完成指定 review、專案檢查、秘密掃描、收據與 proof 後，照正常 Herdr ready／合入 entry 流程交件。本張不自行合併、不造來源 tag、不製包、不預填未來結果。

- **RS-25**：交 U5／U6 的來源程式與合成工程測試、U8 的操作卡草稿、成本與來源準備收據；來源／tag gate 的真拒絕是本張證據，不是待放寬的條件。
- **RS-26**：本張正常合入 entry 後，固定來源 tag、真版本製包／重建／指紋、checkpoint 樣本收件與讀回、本人雙向操作腳本定稿。平台實測仍須本人操作，不代登入或上傳。
- **RS-27／RS-28**：分別在台北 11-15／11-16 的20:00排程核對。此處只記 Assistant 告知的排程安排；本張沒有查證排程服務實況，也沒有產生當日結果。

完成條件：RS-25 來源範圍通過 checks 與獨立 reviewer，明列後續任務及未證明項目，proof 可在手機／桌面讀取，最終 commit 有 review 紀錄。實際平台讀回、三日連續、人工分鐘、閱讀量／token節省與整體 pilot 成功不在本張宣稱。環境或 GitHub 的即時狀態未驗時如實記錄；不因此操作其他環境或改寫來源規則。

## RS-26 製包與操作定稿計畫（2026-11-14）

本張沿 RS-24／25 已接受的主題與分享裁定，只擁有本目錄的 release、合成 handoffs、報告與操作文件；不改 `portable/` builder、六契約、原事件或研究規則。RS-25 已由 PR #73 合入 entry，RS-26 開工時本機 HEAD 與 origin entry 均為 `a5ecb2a327ee882eac588ad30da29fea9db61c80`；遠端與 tag 的當次結果另留收據，不用本機 ref 冒充遠端見證。

| 單位 | 檔案邊界、前提與行為 | 驗收與復原 |
| --- | --- | --- |
| U9 固定來源製包 | `releases/0.1.0-candidate/`；RS-25 同版 builder、已合入 entry 的來源、全新 annotated `portable-src/pilot-a-0.1.0-candidate` | 只用既有 `pilot_projection.py`／`build.py`，另目錄重建逐 byte 比對、逐檔 hash、兩端單一附件；額外檔與漂移拒絕。不覆寫目的地、不移動既有 tag。 |
| U10 合成樣本讀回 | `handoffs/rs26-local-*/`、`reports/rs26-*.json`；原 bytes 在忽略的 `.tmp/` | 正反向各一組 local-example 暫停／完成；intake 真收件、人工核對、提交父狀態後才收完成狀態；錯 hash、未提交父狀態及重送有收據。這些不是平台回件。錯誤只追加，不改既有收據。 |
| U11 本人一頁腳本 | `TWO-PLATFORM.md`、本目錄 README；GitHub 固定來源附件與操作連結 | 四個新聊天、同一版附件、四段可直接貼的提示、每步交件與分鐘；本人只整段貼回並說平台與包版本。目標75分鐘，實際未證；平台登入／上傳由本人。 |
| U12 驗證與交付 | 報告、成本；proof 與操作紀錄在 `.tmp/rs26/` 不入 Git | `npm run verify:research`、release verify／重建、秘密樣式掃描、分支＋PR、指定唯讀 reviewer 至多2輪、proof 手機／桌面。Herdr ready 依本張 Merge:on 設定自動合入 entry，本 agent 不合併。 |

成本硬上限8 agent小時（含 reviewer），第一週40小時；新增購買0、不取行情、不連 FinMind。沿用既有成本收據，其他工作單完整總額缺件就記 unknown，不把 checkpoint 當最終費用。共用環境檢查沙箱因鎖檔唯讀失敗，已提出授權重試；未得到完成結果前不宣稱通過，也不做 VM／服務操作。程式圖索引的 portable 範圍 freshness=missing，已直接讀來源。

完成只代表固定 candidate 包、真本機樣本收件、可用操作腳本與交付證據齊備；兩網站原生讀取／接手、本人分鐘、三日核對、節省或研究品質仍各自未證。11/15與11/16由 RS-27／28 當日處理，本張不代跑、不預填。

## RS-56 收尾

沿用 v2 §11.1 的成功門檻、APP-44 第五件與草稿 5。RS-56 交裁示與維護入口，原試點逐項判定。操作選項由本人決定。

| 單位 | 工作與驗收 |
| --- | --- |
| U13 盤點既有回件 | 唯讀核對 `a5e5086`、RS-41／48／49 和 `42e6518`。逐步比對固定包、父三筆、六筆清單、缺口代碼與更正。核對原件 SHA，逐段比對可取得的完整送件。缺網頁原件只列該步的補驗。 |
| U14 一次合格的 CLI 接手回放 | 沿用網頁 ChatGPT 已提交的反向停點。只跑反向接手，封存實際 CLI 輸入，逐段比對固定附件和操作卡。驗收父三筆原樣、六筆齊全、舊缺碼另列更正且新筆帶碼。首輪查出舊停點另有附件歸因錯誤，保留內容停點失敗，再用已核實的 CLI 父件補跑一次 step 4，均標 `cli-proxy-run`。 |
| U15 交裁示及查核 | 在既有 README 提供入口，收尾報告列 L1～L4、兩種操作的時間／搬運／成本、D6–7 門檻與可選方案。沿用 RS-40 的獨立核實，沒有可採候選就交空集合。跑專案檢查與獨立複審，交單一 proof。 |

本票只加收尾報告與新回放收據，更新 PLAN 與 README。舊包、鎖定事件及歷史回件保留原樣。CLI 受阻就保留失敗收據，網頁登入、上傳與補驗由本人依裁示操作。工作樹的 shared-context 檢查遇到唯讀鎖，交 Assistant 外層代跑。

## RS-57 網頁交接候選

本人於 2026-11-21（星期六）否決以開發機代跑作日常交接。網站用各自的程式環境核件，再經官方連接器把候選存檔寫回私密收件匣。開發機只做開發、固定樣本驗證和事後抽查。

| 單位 | 檔案與行為 | 驗收和退回方式 |
| --- | --- | --- |
| U16 查讀寫與交接入口 | `web-inbox/PLATFORMS.md` 查方案、Google Drive、Notion、GitHub 與專案檔案。以 Google Drive 裡的 Google 文件傳同一份可驗文字。 | 官方文件附讀取日。帳號、權限、完整文字進程式及雙向寫後讀回留一次實測。缺能力時用同一個可下載檔搬一次。 |
| U17 自核及出件 | `portable/web_handoff.py`、候選包與操作卡。沿用 intake、投影及 autorun 規格。驗放在同個收件匣的父件、指定方向與版次、分母、缺口代碼及父 findings，再出同 schema 存檔和收據。 | 同件重送讀回原件，同一交接步另有內容、父件漂移或核件失敗就停。固定包、舊回件、鎖定事件不動，撤回時停用候選操作卡。 |
| U18 本機回放與交付 | 固定用 RS-49／56 回件及負件跑候選邏輯，做本人操作卡、Assistant 抽查格式及 Herdr proof。 | 重播好件、A-03 錯誤歸因、錯方向、缺碼，並跑 `npm run verify:research`。用本機證據交指定 reviewer，實際平台及本人搬運時間仍待驗。 |

操作卡候選入口見 [web-inbox/README.md](web-inbox/README.md)。發布前請 Assistant 外層代跑 `python3 /home/chenkuichen/.config/jcv-development/shared-context.py check`，回填 revision 與結果，工作樹沙箱無法取得共用鎖。
