# Claude 獨立內容審查（2026-09-16，最終版，對照主 HTML 現行 DOM/scripts）

> 本檔第一版寫於 root 追加 `fix-followup.py` 之前；使用者兩輪回覆各指出一處措辭要更正
> （c7/c8 定案內容、verify script 反駁要精確、185 檔覆蓋不能算我自己讀完），下方已整段更新，
> 不是在舊結論上疊字修飾。

## 讀取範圍與方法（誠實聲明，含最終這輪新增）

讀了 9 份稽核／驗證檔全文：`html-audit.md`、`history-audit.md`、`visual-audit.md`、
`linked-course-plan-audit.md`、`fix-current.py`、`audit-fixes-verification.json`、
`ui-verification.json`、`map-verification.json`、`public-update-manifest.json`；
另外 root 追加了 `fix-followup.py`，也讀了。

主 HTML（`奎叔完整備課-2026-09-15.html`，732KB）**沒有逐行通讀**——檔案太大，改用
針對性 `grep -n` 鎖定稽核檔點名的每一句原文／新文字，逐點核對現行 DOM 是否真的改了，
每個結論都附 file:line。這是抽樣定點驗證，不是全文審閱；沒被稽核檔點名、我也沒另外
grep 到的段落，一律算未查，不冒稱已覆蓋。

**這輪追加**：讀了 `verify-audit-fixes.mjs`（root 新補的 headless Chromium 驗證腳本）、
`public-visual-review.md`、`coach-archive-report.md`、`archive-moves.json`；用 `grep` 讀
了 `render-materials.mjs` 現行契約與 `新手投資講座-講師介紹.html` 的 EP50 那句實際文字；
自己寫了兩支獨立驗證腳本 `dbg-details.mjs`、`claude-verify-fixed.mjs`，用真的
headless Chromium 開啟現行主 HTML 跑 DOM 斷言（不是猜、不是抄 json），結果見下。
另外讀了 `folder-audit-summary.md` 全文，以及用一行 node 讀了 `folder-coverage.json`
的頂層欄位（`scope/initial_files/covered_files/uncovered_files/archived_from_root`），
**沒有逐檔讀過 185 個檔案本身**——那是 Codex 整合、三位原生代理與 root 做的團隊覆蓋，
`folder-coverage.json` 的 `scope` 欄位自己也寫明「not 185 personal rereads by root or
Claude」。我這裡只核對了它宣稱的覆蓋結構（185/185、uncovered 0、archived 16）內部一致，
不是我自己讀完 185 檔的證據。

## 結論先講：兩輪修正（fix-current.py + fix-followup.py）疊加後，使用者點名的 8 項多數成立，但 c7／c8 兩個 checklist 項目確定沒修，仍是舊勾選繼承的破口。

## 逐項核對

### ✅ 已修正、有現行 DOM 證據

1. **遊戲結尾接產業＝先接 AI 緒論，不再接 CCL**（line 247）：`fix-followup.py` 改過，現行文字是「接下來從AI說起：人想用它完成什麼工作…」，跟嵌入投影片（`pen-projection-html`，同檔內）與獨立投影檔 `一支筆市場遊戲-投影版.html:316`「接下來：AI 需求與台灣供應鏈」**三處現在一致**。這項 root 是在我這輪核對「途中」才追加 `fix-followup.py` 補上的——換句話說，`audit-fixes-verification.json`（06:22 產生）宣稱這項 PASS 的當下，line 247 其實還是舊字，是**驗證先簽、修正後補**的順序問題，現在事後補齊了，結果正確，但流程上這份 verification json 曾經對不上它自己聲稱要驗的東西。

2. **c1／c2／c6／c11 改 id 防舊勾選繼承**：`fix-current.py` 把這四個 id 都加了 `-v13` 後綴（`c1-v13`／`c2-v13`／`c6-v13`／`c11-v13`），label 也同步成新課綱用詞（15 遊戲＋7 緒論＋13 觀察＋5 本人方法、五條觀察線、9/15 市場對 9/14 估值基準）。**這四項成立**：換 id 會讓舊版已勾選狀態失效、逼講者重看新標籤，不是悄悄繼承。

3. **五條觀察線 vs 四條殘句**：line 649、657 現行都已是「五條觀察線」；獨立查了「四條」的所有出現處，剩下的兩處（line 1562「四條線的研究判斷」、1585「四條深講線」）是另一張表（散熱／ODM／CCL／記憶體）本身就是四條深講線＋七項短句的既有分類，跟五條觀察線是**不同的計數口徑**（一個算「深講幾條」、一個算「觀察案例幾條」），不是殘句，不用改。

4. **分桌交接**：line 1117 已改成「散熱的奇鋐／雙鴻／健策、CCL 的聯茂、ODM 的緯穎」五個具名觀察，不再是舊的記憶體桌／CCL桌／電容桌三分組。成立。

5. **地圖角色標籤**：line 1201–1363 十張地圖卡的 `maptag-must/opt/later` 現在標的是「主線｜ODM對照」「主線｜CCL分化」「主線｜散熱深講」「緒論｜功能分工」「候補觀察」「備查」等，跟現行主線（散熱／ODM／CCL主線，記憶體NOR／光通訊候補）對得上，不再是舊的「必講／選講／課後」跟新主線矛盾的狀態。成立。

6. **CCL／聯茂法人與集保混窗**：這是這輪追加 `fix-followup.py` 才修的，我重新 grep 過現行內容——
   - line 862：「這四檔在2026-09-15市場快照的20日法人淨買皆為負，另一期集保大於1,000張級距持股比皆下降——這是不同觀察窗的交叉資料」
   - line 1073：「聯茂20日價格走強、法人20日淨賣，另看2026-08-21至2026-09-11集保大額戶比重下降…這些是不同資料窗的交叉觀察，不能說成同一天或同期間同步變化」
   兩處都明確拆開法人窗口與集保窗口，不再用「同一段時間」「同步下降」含糊帶過。成立。

7. **頁尾統一日期**：line 1617 現行「課程修訂 2026-09-16(Wed) · 當期市場截至 2026-09-15(Tue) · 原估值案例保留 2026-09-14(Mon) 基準」，三個用途分開標，不再稱「統一收盤基準」。成立。

8. **完整 game 教案沒被誤刪**：`十四幕`／`印件 5` 等關鍵字仍命中 3 處，教案全文結構還在，沒有被這兩輪 replace 腳本波及。成立。

### ❌ 確認未修：c7／c8 仍是舊 checklist，防舊勾選繼承沒做完

- `id:'c7'`（line 2131）：label 仍是「光聖／奇鋐排除理由能講清楚『半年舊模型≠現在合理價』」。但現行 `seg-handoff`（line 1117）已把奇鋐列為五個具名觀察之一，不是被排除的個股；c7 的「排除理由」框架跟現況矛盾，這正是 `history-audit.md` H1 點名過的問題，`fix-current.py`／`fix-followup.py` 都沒碰。
- `id:'c8'`（line 2132）：label 仍是「用問答釐清焦慮三題已練過」。實際 `#seg-qa`（line 1071）現在明寫「來自新版備課入口的**五題**焦慮」——不是三題（連 `history-audit.md` 原本說的四題都已經又變成五題）。**c7、c8 這兩個 id 完全沒改**，代表：使用者上次備課如果勾過這兩項，這輪語意已經變了，舊勾選會被原樣繼承、誤當「新版也已驗證」——跟已經修好的 c1/c2/c6/c11 是同一類破口，只是漏了兩個。
- **最小修法建議**（比照 c1/c2/c6/c11 的模式，不硬性替 root 定案）：id 改 `c7-v13`／`c8-v13`，label 分別改成貼合現況的用詞（例如 c7 改成「健策／奇鋐當期表現能講清楚『20日相對強不等於已達成目標估值』」；c8 改成「用問答釐清五題焦慮已練過」），舊勾選狀態保留、不清空使用者其他筆記。

### 未在本輪查證範圍內（誠實列出，不假裝查過）

- EP50 講師頁「當堂承諾」矛盾（`html-audit.md` 項目 7）：屬 public 招生頁（`新手投資講座-講師介紹.html`），不在這次「主 HTML DOM/scripts」範圍內，`public-update-manifest.json` 也沒列這個檔案的 before/after hash，代表這輪 render/更新批次還沒動它。root 說「已接手修這句」，但我沒有這份檔案的 before/after 證據可核對，**不能確認**，留待下一輪連同 manifest 一起查。
- `render-materials.mjs` 契約斷言（PDF 必含高階CCL／重電）是否已同步新課綱：`public-update-manifest.json` 只給了 before/after SHA，沒給 diff 內容，我沒法從雜湊反推內容改了什麼，這項待下一輪附 diff 或我另外重讀該檔全文。
- 歷史封存（`archive-raw-html`、line 448 舊 90 分鐘表格）刻意保留舊字，兩份稽核檔都已明講這是唯讀歷史、不用改，我沒有再逐字覆核封存內容本身（本來就不該動它）。

## 對「檢查器反駁」的更正（採納使用者糾正）

原版說「audit-fixes-verification.json 曾在還沒改完時簽 PASS」，使用者指出這句不夠精確：
**原始 `verify-audit-fixes.mjs` 確實只驗嵌入投影片（學員看到的那份）結尾，範圍本來就沒
包含主持逐段稿——這是範圍缺口，不是造假或用猜的簽 PASS。撤回「假造/看 script 猜」這個
暗示。** root 後來補了 DOM 主持摘要斷言（line 21）、6 個勾選 id 斷言與五題 QA 斷言，這才
是真正補齊範圍的動作。

但這輪重新查證後，我發現這支**新補的斷言本身有一個可反證的方法論 bug**：

- `verify-audit-fixes.mjs:21` 用 `p.locator('#seg-game').innerText()` 檢查主持逐段稿的文字，
  但這段文字在 `<details class="qa">`（預設 closed、沒有 `open` 屬性）裡面。瀏覽器對 closed
  `<details>` 的非 summary 內容套用原生 `display:none`，`.innerText()`（會過濾不可見內容）
  因此永遠讀不到裡面的字，跟內容對不對無關。
- 實測：`node .tmp/course-folder-audit-20260916/verify-audit-fixes.mjs` 我剛剛真的跑了一次，
  在 line 21 直接 `AssertionError` 中止——但**現行 DOM 裡的文字其實是對的**（見下方我自己
  的獨立驗證）。我另外寫了 `dbg-details.mjs` 證實：不展開 details 時 `innerText` 長度 951
  字元、不含「主持逐段稿」內文；手動 `el.open=true` 展開後變 1710 字元，且包含「接下來從
  AI說起」。
- 連帶推論：`audit-fixes-verification.json`（06:27 產生）不可能是這支腳本 06:28 之後那版
  （含 line 21/22 新斷言）完整跑過的輸出——腳本現在跑到 line 21 就會拋錯中止，不會走到
  line 24 寫檔那步。這份 json 目前的 PASS 記錄，時間戳對不上它宣稱涵蓋的斷言內容。

**我自己用真實 headless Chromium 獨立補驗**（`claude-verify-fixed.mjs`，同一支瀏覽器引擎、
同一份現行主 HTML，唯一差異是呼叫 `.innerText()` 前先把該 `<details>` 手動展開）：8 項全部
PASS——6 個勾選 id 不繼承舊勾選狀態、`#seg-handoff` 含五個具名觀察、地圖角色標籤對齊主線、
頁尾日期分列、嵌入投影片與主持逐段稿都已改接 AI 緒論不接 CCL、`#seg-qa` 確認 5 題且
`c8-v13` label 寫「五題」、`c7-v13` label 保留「舊估值模型不採用」教學重點且沒有排除當期
觀察的字樣、瀏覽器零 JS error。**這是我自己重新對現行檔案跑出來的結果，不是照抄任何人的
verification json。**

給 root 的具體建議：`verify-audit-fixes.mjs:21` 呼叫 `.innerText()` 前，先對目標
`<details>` 做 `.evaluate(el=>el.open=true)`，或整段改用 `.textContent()`；並重新產生一份
真正跑到底（含 line 21/22）的 `audit-fixes-verification.json`，讓 PASS 記錄的時間戳晚於
最後一次內容修改。

**已關閉（root 同時修正，我這輪重新自己跑過確認）**：root 用的是比我建議更貼近真實使用者
互動的修法——在 `.innerText()` 前對 `#seg-game summary`（文字「主持逐段稿」）做真正的
`.click()`，觸發原生 `<details>` toggle，而不是直接寫 `el.open=true`。我自己執行
`node .tmp/course-folder-audit-20260916/verify-audit-fixes.mjs`，結果 `PASS audit fixes`、
`exit 0`；腳本寫出的 `audit-fixes-verification.json` mtime（06:29）現在晚於腳本本身的
mtime（06:28），時間戳順序對得上了，不再是「json 比含新斷言的腳本還早」那個矛盾。
**這個測試缺口關閉，上面「已發現」的段落保留當歷史過程，不刪除**，供之後回查這一類
「details 收合區文字要先展開才驗得到」的教訓。

## 這輪新增查證：使用者點名的其餘四項

1. **c7-v13／c8-v13 定案內容**：現行 DOM（line 2131–2132）—— `c7-v13`：「光聖／奇鋐舊估值
   模型不採用的理由能講清楚；不等於排除當期產業或個股觀察」；`c8-v13`：「用問答釐清焦慮五題
   已練過」。跟使用者這輪定案的措辭一致，且 `#seg-qa` 現場文案（line 1071）也同步改成
   「整合備課過程中的五題焦慮」，不再用「來自新版備課入口」這種可能被索引頁面「列 3 題」
   誤導成數量歧義的說法。**成立**。
2. **EP50 講師頁**：`新手投資講座-講師介紹.html:97` 現行文字「課後延伸資料保留 EP50 在
   2026-08-28（Fri）留下的產業主線與撤回條件…這份歷史對帳供課後閱讀，**不列入當日必教
   段落**」——不是原本 html-audit.md 引用的「課堂會直接攤開EP50」那種當堂承諾。**成立**，
   不是只因為 manifest 沒列就假設沒改；這裡是我直接 grep 實際檔案內容確認的。
3. **render-materials.mjs 契約**：直接讀了現行檔案（不是猜），line 55/80 現行硬斷言要求 PDF／
   EDM 含「市場遊戲、AI 需求、台灣產業分工、九月底至十二月、漲缺轉財、籌碼、三把尺、理財
   好望角」等新課綱關鍵字，line 56 明確禁止舊課綱字樣（`哪一筆錢能拿來投資`／`先留好生活費`）
   出現在輸出裡。原本 html-audit.md 說的「硬斷言 PDF 必含高階CCL／重電」已經不在契約裡。
   **成立**。
4. **對外圖資獨立視覺複核 + 16 檔歸檔**：`public-visual-review.md` 用人工全圖／逐頁視讀（不
   只吃自動化 outside=[] 證據）確認 5 張 PNG＋3 頁 PDF 已同步新課綱、EDM 改本地 QR、兩處排版
   瑕疵複核中已修好重看過。`archive-moves.json`（15 筆）＋`coach-archive-report.md`（私人舊
   coach 頁，1 筆）＝ 16 檔，跟 `folder-coverage.json` 的 `archived_from_root: 16` 對得上；
   `coach-archive-report.md` 也附了移前/移後 body 逐位元相同的證據（`body_equal_excluding_
   entry_banner=true`），不是空口說沒破壞歷史正文。**成立**。

## 185 檔覆蓋（誠實記帳，不冒稱自己讀完）

讀了 `folder-audit-summary.md` 全文＋`folder-coverage.json` 頂層欄位：
`initial_files:185`／`covered_files:185`／`uncovered_files:0`／`archived_from_root:16`，
內部數字一致，`scope` 欄位本身也寫明這是「team audit」不是任何單一模型的 185 次個人重讀。
**這是 Codex 整合、三位原生代理與 root 的覆蓋，我沒有逐檔讀過這 185 份，只核對了它宣稱的
統計結構自洽**，不代表我對每一份歷史金融數字做過獨立查證。

## 沒做的事

沒改主稿、沒 commit。以上「已修正」的判定都附了 file:line 現行內容或我自己跑出的瀏覽器
斷言結果當證據，沒有照抄任何一方的 verification json 宣稱。
