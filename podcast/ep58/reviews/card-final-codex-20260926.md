# EP58 三組圖卡最終內容複讀（Codex）

狀態：Codex 內容與 12 張 PNG 已複讀；Claude 對下列新 SHA 的 E-1／E-2／E-3／W-1 四項定點覆核均 ACCEPT（收據 `.tmp/ep58-sector-closure/final-fix-confirm-claude.md`）。此處不冒充來源收據或發布回執。

當版 HTML SHA-256：
- `上週大小事開獎/EP58-上週大小事開獎.html`：`1a5109a6e6f828853de66deeb489b2e31430b12391c7cc3bbbd3169ce86a9555`
- `每週台股大小事/EP58-每週台股大小事.html`：`eeccc437ea76345109cdaae8ac1b6729b7203c17ad6c7ed11d5d72b8f43c31e0`
- `下週族群風向/EP58-下週族群風向.html`：`0fcceb4b4fa4fed16b8b443265e5cfb10323428a1e4480b570f629c0531618a7`

## 上週大小事開獎

- 封面用同窗健策 +25.25% 對奇鋐 +3.64% 提問，沒有把法說後與法說前價格窗混作一段。
- 卡②只說國巨兩場的 MOPS 掛檔仍是 9/8 簡報，另列 9/11 新北、9/16 台北兩場早已掛同份檔；「先漲、暫不升級」是編輯判斷，不聲稱讀過無效 PDF 或知道論壇口頭內容。原料對照見同夾 `source-map.md`。
- 卡③將奇鋐降回觀察，明示這是上週預先寫的「差距不縮就降級」條件：與雙鴻自 9/11 比的差距從 7.04 擴至 20.25 個百分點；第三季毛利率低於 30% 或伺服器占比下修，任一發生就撤獲利改善判斷。
- 卡④列三檔 9/18–9/24 同窗漲幅，以「同層各漲各的」取代「不是整層一起漲」；不追雙鴻的理由同時交代第三季獲利尚未公布，沒有把它寫成奇鋐主線讓位。
- 四張原圖無截字；卡②、③、④原本孤字已縮短。Claude 已對新 SHA 定點核 MOPS 行、撤回條件與圖面文字。

## 每週台股大小事

- 卡②已把「三個產業」改為「載板」，避免總外資賣超直接替載板、液冷與電源下同一結論。與原錄音稿「三條線一起降級」不同的取捨，卡面及貼文都明標「錄後更新：載板不因此跟著降級」。欣興、南電、景碩九月營收檢查線分別約 170、54、47 億，取各自七八月平均，並明說是十月公布時驗。
- 卡③④分別以 PCE、ISM 的公布時點和對台股估值的影響作檢查點；沒有把未發布結果說成既成事實。四張原圖無截字。

## 下週族群風向

- 卡②按 EP56 已發布六檔對原契約開獎；埋伏格沒有如期發行，明文更正舊卡「0 檔」的誤記。卡③④顯示正式五檔的籌碼與四象限，不把風險格硬包裝成買進推薦。
- 9/28 休市，下一觀察窗自 9/29 第一個交易日開始；開獎與本週籌碼日期在卡面分開。四張原圖無截字。
- 一次性 `render-postfreeze-correction.mjs` 已完成補圖用途，Claude 沙箱實測發現其防覆寫仍有漏網路徑；已移除，避免已發布後被它重新出圖。正式出圖仍受既有 renderer 與來源收據約束。

## 目前 gate 狀態

- `node tools/check-card-qa.mjs ep58`：PASS，三組 4+4+4 張。
- `node tools/check-visual-signoff.mjs ep58`：PASS，12 張 PNG SHA 已綁。
- `node tools/check-forecast-contracts.mjs ep58`：PASS，5 檔與窗口完整。
- `check-card-process`、`check-visual-signoff`、`check-card-qa`、`check-card-source-alignment` 已對當版重簽並 PASS；來源擴充 subject `ad5f280ecfe29c7118381ffa2bd96a0a4a76a1e86cff8018aa8d250a6f499dc4`，Codex／Claude 分別簽於 `reviews/scope-extension-*-20260926.md`。`data/card-jobs/ep58/manual-{codex,claude}-review.md` 也已由各自審核者簽當版 CARD_SUBJECT 與 CARD_SOURCE 雙雜湊。然而 `run-podcast-card-job.mjs --check` 仍回舊的 `REVIEW_REQUIRED`：當前是播出日後，正式 job 非 check 模式會回 `NOT_DUE`，還沒做 post-deadline 的 job tick 對帳。不能宣稱已發佈或整條 job 已完成。

## 播出日後回執對帳（2026-09-26 補記）

上段「還沒做」是當時狀態；現在已由顯式 `--verify-reviewed ep58` 補對帳。執行前先驗當版 source-freeze、研究主線漏發的 index／settlement exact bytes、三組各四張、雙方簽名；執行時只跑 `check-card-source-alignment`、`check-card-process`、`check-visual-signoff`、`check-card-qa`，四項 exit 0，模型呼叫 0。`data/card-jobs/ep58/latest.json` 已寫 `CARDS_VERIFIED`，`attempts` 維持 2，審核路徑為 `manual-claude-review.md` 與 `manual-codex-review.md`。同命令再跑回 `ALREADY_VERIFIED`，不重買模型。

這證明本機三組圖卡的當版回執；不證明 IG／Threads 已發布。`--check` 是唯讀盤點，現行會顯示 `PRESENT_UNVERIFIED` 而非重跑四 gate，不能拿它覆蓋上述正式 job 回執。

## 凍結研究來源複驗（同日補記）

Claude 的 runner seam 反證指出，逾時補驗原先跳過了 current research checker，卻沒有逐筆替代驗法。我以已消費 brief 為基準補上：非方法原料 250 筆逐檔重算 bytes／SHA 全同，方法原件 15 筆改驗同集快照；`post_close_witness` 也在那 250 筆內，後集覆寫會擋。唯一不同的是結算後重算的 `selection_validation_report`：原 SHA `f37db091…`、現 SHA `300fdac9…`，已用 `selection-validation.mjs --check --episode ep58` 從現有原料重算通過，且當版卡源仍須雙方簽名。這是「現版報告重新核對」，**不是**聲稱其 bytes 與當初研究時相同。收據 `bound_research_verification` 明列三種情況。

一個新負例在首次補驗前修改 brief 已綁的 `market-pack.json`、讓兩方重簽：修前錯回 `ALREADY_VERIFIED`，修後 `INPUT_BLOCKED`；同集但偽造的新結算報告亦先紅、接上來源重算後擋下。這兩個負例都加在現有一支補驗測試內，沒有為了數量再開一排測試。當版圖卡套件 52/52 通過。舊 `check-cowork-brief --check` 會依現在的來源重建當期 brief，已不是原已消費版本；因此它的紅燈與上述凍結版本複驗是不同問題，不能互相冒充。

## 再審更正（同日，覆蓋上段的測試歸因）

Claude 對真實 EP58 研究 brief 的獨立複查發現：上段 market-pack 負例的 fixture 人工把 market-pack 加進 brief，與真實 EP58 不同。真實卡片還有 22 條 card-only 來源；先前「直接比對凍結輸入已封住全部原料漂移」的推論錯誤，已撤回。修後同一支測試刻意不把 market-pack 綁入 brief：補驗前已存在的卡片來源換版，僅重簽總來源 SHA 會停在 `REPAIR_REQUIRED`；兩位審核者各自逐檔簽 `CARD_SOURCE_CHANGE_ACK` 後才可續驗。結算報告是另一路例外，必須通過原料重算，測試同時覆蓋拒絕與允許。

另一個實測漏洞是先前只看最新 receipt `status=CARDS_VERIFIED`；一次失敗 gate 會把它改成別的狀態，沖掉已驗收來源基準。現在 `last_verified_source_digest` 跨失敗回執保留，producer 持鎖不改寫 receipt；若來源在已驗收後漂移，唯讀 `--check` 與逾時正常輪均回 `INPUT_CHANGED_REVIEW_REQUIRED`。真 EP58 唯讀 `--check` 現回 `ALREADY_VERIFIED`，不是上段舊記錄的 `PRESENT_UNVERIFIED`；未跑可能改動真 receipt 的第二次補驗。這些是 runner 防護，不等於社群發布或原生排程的未來一輪已實跑成功。

## 第二輪獨立反證與收斂（同日）

Claude 再以 11 個 fixture witness、7 個 mutation 與真 EP58 唯讀檢查覆核，報告在工作區 `.tmp/ep58-sector-closure/final-seam-r2-claude.md`。它找到第一次補驗快照錯誤會遺失基準、基準缺席時免簽、截止後新增來源免簽三個同根缺口；前版對「新增可不簽」的判斷已撤回。Codex 已修為：快照錯誤也保存原先來源 map；沒有來源 map 時收據標 `MISSING_ACK_ALL`，所有未由機械驗證證明的當版來源都要雙方逐檔簽；新增、改版、刪除都納入差異。機械免簽僅限逐 byte 驗過的 brief 原料、方法快照、重算報告、index 驗過的 settlement。

在現行 runner 上實跑 Claude 四個合法補驗反例：4/4；同一圖卡套件 52/52，週五事件／主筆／交付／升格／演練 175/175，selection validation 聯跑 72/72；`selection-validation.mjs --check --episode ep58` 回 `SELECTION_VALIDATION_PASS ep58 DO_NOT_PROMOTE`。真 EP58 只跑唯讀 `--check`，回 `ALREADY_VERIFIED`，三組卡名齊；真 receipt 未重新補驗或覆寫。

剩餘界線：這些本機檢查不等於乾淨 checkout 可部署。Claude 證實 runner／tick 的靜態 import 閉包還有多個未追蹤依賴；本輪把新增的 selection-validation 靜態 import 改為用到才載入，只修正「runner 載入即崩」這一點，不能宣稱整條部署鏈已綠。既有已驗收回執若在 gate 例外時停在 `CHECKING_INPUT`，仍可能給出不精確的營運訊息，但不會使錯誤來源驗收通過；需後續獨立處理。磁碟實查剩約 11 GiB，勿再複製整棵 repo 做全量副本。
