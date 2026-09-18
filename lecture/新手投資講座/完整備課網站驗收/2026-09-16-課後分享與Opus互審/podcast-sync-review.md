# Podcast 同步獨立實作與反證

2026-09-16(Wed)，Codex podcast_sync。這份不是Claude覆核結果，不代簽。

## 完成的消費路徑

`podcast/industry-map-roadmap.md#course-transfer`新增本輪唯一章節原件 → `tools/build-cowork-brief.mjs` 原有 `industry_map_roadmap` path/SHA/bytes receipt → EP55起週三research與writing的`source_policy`指定採用。無第二份正式課表，無新的選股JSON schema，無 package.json 改動。

章節包含AI用途→設備→台灣分工→公司獲利、漲缺轉財、五股觀察表、九月底至十二月檢查窗口、跨產業候補反證、P/E/P/B/P/S回到条件價格，以及可取用的短口播素材。節目只取當集需要的段落，不一次念整章；保留EP53載板承諾及25週安排。課後URL僅規劃字樣，待root正式發布讀回再供節目描述。

`wednesday-artifact.md` 接到同一章節，明記原生Artifact尚未因改文件自動更新；其2026-09-09舊發布回執保留。`產業地圖/course-plan.md`加新投影／課後本地入口與Podcast章節連結，舊方案仍明示歷史。roadmap更正「所有線下共用90分鐘」：9/20私人75分鐘授課、95分鐘經過時間與對外上半場90分鐘差異仍明列。

## 有牙驗證

`COURSE_TRANSFER_WITNESS_DIR=.tmp/course-share-20260916 node --test --test-name-pattern='課程增量' .../build-cowork-brief.test.mjs`：2/2通過。

- 將真實canonical新增章節逐byte放入隔離fixture的roadmap（課表与市場仍用fixture），用實際builder分別生成research／writing brief。
- 實際consumer依receipt.path讀正文，逐項核AI／五股／四因素／日期／估值等必要anchor，SHA與bytes實算。
- 基準checker PASS；移除章節標題後，兩階段都因roadmap SHA漂移拒收；移除新source_policy也拒收；還原回綠。
- EP53週三與EP55週五兩階段均無新課程policy，不追改歷史或把課程硬塞週五。
- 真實25週課表檢查：PASS INDUSTRY-MAP-CURRICULUM weeks=25。

證據：`podcast-builder-witness.json`、`podcast-brief.research.fixture.json`、`podcast-brief.writing.fixture.json`。完整builder/checker回歸：165/165 PASS、0 failures、0 skipped，實際輸出見`podcast-brief-tests.log`（12.4秒）。

## 反駁與未成立的聲明

1. 「不會被其他產業超越」不能驗證成保證。本輪30股是固定樣本，不是全市場篩選；章節要求最有力樣本外挑戰者，但此輪供稿工程沒有完成全市場當期研究，不能以條文當實證。
2. 「五檔都已選好波段」不成立。奇鋐／雙鴻／健策／聯茂／緯穎仍是觀察。未證成2–3個月40–50%；不能移交分桌就免除上半場的事實責任。
3. 「Podcast已可錄」不成立。EP55/cowork目前不存在，本輪未產完整整集稿、未填當期行情、未跑整集錄音出口。已完成的是下一次正常builder會拿到的供稿路徑與可用章節，fixture不能冒充自然排程。
4. 本章沿用9/15凍結研究與既有官方證據連結，沒有聲稱本輪重抓所有原件；原件指向公司說法時保留展望性質。尤其奇鋐／健策／緯穎的新增股票推薦不能只靠章節表格，須本集具名原料支持。
5. 固定價格敏感度和正向價格要相互檢查。現行課程沒有一套全部通過的未來共識EPS／合理倍數，故把算式教清楚，不能補造合理價。

## 請Claude直接反駁

- 五股表是否不小心把不同產品當同層？健策均熱片與奇鋐／雙鴻模組已區分，仍請檢查。
- 課程歷史切片是否搶走EP53載板續追主題？供稿policy與章節都規定先接續原承諾。
- 條文是否讓Cowork以宣告沒資料代替觀點？正文候選只讲因果與條件，研究缺口保留表格／內部供稿說明。
- builder已接source_policy與既有receipt，但是否仍有未綁實際來源的研究結論？應將新主張要求回到當集原料，不能把一篇課程摘要當永久行情來源。

## 直接回應 Opus 第二輪 Q3／Q4

已直接讀`opus-round2-concede-refute.md`全文，以下回應原文，不由root轉述。

### Q3：現況採納，新增N個事實gate反駁

Opus原文：「所以現況我判『沒有』」及「每集至少 N 個標記為『已發生』且綁到當集原料的事實，低於 N 就 BLOCK」。同意現稿有正面因果與條件；不採用N個事實下限。已發生事實的數量無法證明因果有效、重要性或當集主張成立，反而會誘導用枝節湊數，或把有意義的一項新事實擋住。數量gate與這次修正不是同一個故障類型。

沿用現有正式錄音／寫稿出口及人工事實反證；本輪只驗重複性供稿接線有牙。正常編輯修改不加鏡像測試，不把「包含三個關鍵字」冒充內容扎實。

### Q4：接受完整正式路徑仍未完成；實際非fixture執行已嘗試

Opus原文：「它沒有證明的是『canonical 那條路徑上的 receipt 真的會被產生並被比對』」。採納這個範圍區別。先前witness從未標正式EP55交付，但主責最終對外應精確說「真章節的fixture消費已驗；當期整集正式build尚未成立」。

本輪直接呼叫原`buildCoworkBrief`函式，使用真正podcast root、當前active的ep55、research／writing兩phase、bound tracking authority；沒有使用replay、fixture或修改live資料。兩phase均被既有post-close witness條件擋在收據生成之前，原錯誤為`status 只能是 READY 或 RECORDING_DATA_READY_RELEASE_BLOCKED`。這不是roadmap SHA不符，也不能當作roadmap receipt通過。

`podcast-canonical-build-attempt.json`記錄真實全檔絕對路徑、完整bytes／SHA／字數和两phase原錯誤，`canonical_receipt_produced:false`。沒有為了證明接線而偽造盤後witness、跳過gate或重建EP55原料。仍缺的是當集正常producer完成後的整份brief交付；Code已接線與測試不能替代這件事。

內容同步採納：雙鴻改成原目標對原價未達、且期限／倍數未完成2–3月可比驗證；補緯創亦過跨窗判準、五股為教學挑選非前五／完整篩選、散熱產品異層且3/5共因子。課後公開URL改 `/invest-class/materials/after-class.html`，未先聲稱已上線。

真實producer狀態補記：`podcast/.tmp/post-close/latest.json`為`BLOCKED`，phase=`editorial-intake-postclose-collect`，updated_at=`2026-09-16T07:01:57.025017Z`，原訊息為「postclose editorial intake 建立失敗；官方盤後資料可能尚未齊全，未宣稱 READY（exit 1）」。本子任務不改producer、不偽造成功。內容窄修後增量2/2與真實25週檢查重新通過；165/165全套結果對應本輪未再變更的builder程式。

## 公開頁發布後同步

已直接讀`live-verification.json`：8個HTTP body exact hash，1440／375px課程→投影→遊戲及課後估值展開通過。roadmap、wednesday-artifact、course-plan已將規劃字樣改為2026-09-16(Wed)已發布讀回，課後網址為`https://34-80-207-76.sslip.io/invest-class/materials/after-class.html`。此項不代表EP55稿件或週三私人Artifact更新完成。

只重跑課程增量fixture：2/2 PASS；最新canonical roadmap SHA=c4c47036274c063118d63d35bb04e0b8f3804b1403f0559cfdef0a755ad0d66e，bytes=36377；两階段fixture receipts及chapter SHA已重生。先前`podcast-canonical-build-attempt.json`保留原次完整build被盤後producer擋住的證據，不以新SHA覆寫舊執行事實。
