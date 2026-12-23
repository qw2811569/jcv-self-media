# `rk` 研究工具箱入口說明

`rk`（`research/relay/rk.py`）把既有的 MOPS 原件抓取（4a）、PDF 取字與圖片辨識（4b）、原件收件核對（4d）、整頁檢索（search）與財報取數（4c）串成單一命令列入口。

**設計邊界**：
- 只使用 Python 標準函式庫，**不呼叫任何 AI、不產出摘要或「支持／不支持」判斷**。
- 只把相關簡報頁全文、近兩季財報數字與可點回原件的出處印出來。
- macOS 限定的步驟（`PDFKit + Vision` 取字、`rk page` 轉圖片開啟）在其他作業系統會直接報錯（結束碼 `2`），絕不默默略過。

---

## 資料夾位置（`RK_HOME`）

預設為 `~/rk-data`，可用環境變數 `RK_HOME` 或 `--home <路徑>` 覆寫。所有資料皆可由 `rk get` 重建，不寫入 Git 庫或 Obsidian。

> **刪整個資料夾前先備份 `company-names.json`**：它是本人自己維護的對照檔，放在 `RK_HOME` 裡、`rk get` 不會重建。刪掉 `RK_HOME` 後先把它放回去，再跑 `rk get`，結果才會跟刪之前一樣（測試就是這樣驗的）。

```text
$RK_HOME/
  fetch/                  # 4a 原件倉 blobs/<sha256>.(pdf|html)、url_index.json、receipts/
  pdftext/                # 4b 取字快取 <sha256>.pdftext.json（relay-pdftext/v1）
  pdftext-cache/          # macOS Swift 編譯快取（pdftext 與 rk-render-page）
  verified/               # 4d 已驗過原件簡報 <代號>-<日期>-<sha12>.json（relay-deck/v2）
  verified-receipts/      # 供 T2 verified-manifest 驗證之單列 4a 收據
  verified-manifest.json  # T2 search.build_index 用的驗過原件清單（relay-verified-manifest/v1）
  decks-md/               # 舊格式相容目錄（僅未支援 verified_manifest 之舊版 search 使用）
  index/                  # search.py SQLite FTS5 索引與 rk-index-meta.json
  financials/<代號>/      # 4c 單季財報抽取結果 <期別>-<raw_sha12>.json
  pages/                  # rk page 轉出之單頁 PNG
  runs/last_get.json      # 最近一次 rk get 摘要（只記件數、狀態與指紋）
  companies.json          # 從已收簡報檔名自動學到的代號↔名稱對照
  company-names.json      # 本人可自行維護的對照檔（程式只讀不寫）
```

> 跨程序 MOPS 請求限額與 5 秒間隔帳本沿用 4a 的 `~/.local/state/jcv-self-media/mops-fetch-ledger/`。

---

## 公司名稱與代號對照

解析優先序：`company-names.json`（本人維護）＞ `companies.json`（從收過的簡報檔名 `<代號>-<公司名>-<YYYYMMDD>.(pdf|md)` 自動學習）＞ 已收簡報 ＞ `research/relay/pins/p4-map.json`（名稱比對亦照此階層優先解析，高層命中不再被低層過時別名混成模糊）。

- 名稱比對沿用 `deck.normalize_company_name`（支援全半形、`-KY`／`-DR`／`-創`、`*`）。
- 找不到名稱、名稱對到同層兩家以上公司、或 `rk get` 傳入對照表尚無公司名稱的新代號時，程式一律在出網前立即停止（結束碼 `2`）並列出候選或提示寫入 `company-names.json`，絕不猜測也不浪費請求額度。
- `company-names.json` 支援三種寫法：
  - `"3231": "緯創"`
  - `"3231": ["緯創", "緯創資通"]`
  - `"3231": {"name": "緯創", "aliases": ["緯創資通"], "company_type": "general"}`（金控可指定 `"financial_holding"`）

---

## 操作指令

| 指令 | 做什麼 |
| --- | --- |
| `rk get <公司>... [--months N]` | 一次查整年 MOPS 法說列表（不逐月查）、下載視窗內中文簡報 PDF（預設最近 6 個月）與最近兩季合併財報、取字、收件、抽數並重建索引。結束必列「要你看一眼」清單。 |
| `rk ask <公司> <格子> [--cutoff YYYY-MM-DD] [--budget N]` | 產出一頁包：第 1 行必印截止日（預設今天）、最近兩季合併財報數字、依格子（`轉`／`缺`／`漲`／`財`／`催化`）排名的相關頁全文與出處。 |
| `rk find <詞>... [--cutoff YYYY-MM-DD] [--budget N] [--per-company N]` | 跨公司找已收簡報裡的命中原文，每頁附公司、日期、頁碼、原件 SHA 與網址。 |
| `rk diff <公司> [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--cutoff YYYY-MM-DD] [--budget N]` | 離線比對兩份已收簡報，並排顯示更動的舊行與新行。 |
| `rk num <公司>` | 列出單季合併財報小表（一般公司：營收、營業利益、歸屬母公司淨利、基本 EPS；金控：淨收益、本期淨利、歸屬母公司淨利、基本 EPS），每筆附期別、單位與原件出處。 |
| `rk page <公司> <頁碼> [--date YYYY-MM-DD] [--sha 原件SHA前12碼] [--no-open]` | 將驗證過的原始 PDF 指定頁轉成 PNG 並開啟（限 macOS）。同一天有兩份簡報時用 `--sha` 指定哪一份。 |
| `rk check 筆記.md` | 核對筆記裡逐行列出的引文和數字，附可查回原頁的出處。 |
| `rk status` | 顯示資料夾內公司、最新簡報日期、財報期別、索引狀態、上次 `rk get` 結果與今日 MOPS 帳本餘額。索引檔不在或帳本讀不出來時列在「資料錯誤」並回結束碼 `2`。 |

### 一頁包（`rk ask`）規則

1. **首行與出處**：第 1 行必印 `截止日：YYYY-MM-DD｜公司：...｜格子：...｜預算：約 N token`；每頁開頭必印 `## <代號> <公司名>｜<日期>｜第 <N> 頁｜原件 SHA：<前12碼>｜<原始網址>`。
2. **Token 估算與截斷**：不呼叫 AI，以字數估算：`ceil(CJK字元數 × 1.5 + 非CJK字元數 × 0.25)`，預設 `--budget 2000`。首行、財報段、每頁內容、對不上的數字清單、末尾警告與省略說明全部算進預算。超過上限即停止加入後續頁面；連第 1 頁都超過時，依序保留頁首、`rk page` 提示與「還有幾組數字沒列」，再用剩下的預算列差異、最後才放內文；財報段太長時只列放得下的行並提示用 `rk num` 看全部。只有預算小到連首行與這些必要行都放不下時才會超過，最後一行固定寫明 `還有 K 頁沒列，加 --budget 看更多`（若略過頁有待核數字或無內建文字亦會標明並回結束碼 `3`）。
3. **數字核對（HA 12/13 02:0x 裁示）**：圖片辨識與 PDF 內建文字先做 NFKC 正規化、按空白切分，再核對含數字的整串，以及前後各一串裡含 Unicode 標點或符號（`P`、`S`）的整串，字串或次數不符就要人看。
   - 對不上時，頁末列出兩邊有差異的字串，標記 `[要人看，用 rk page <代號> <頁碼> --date <日期> --sha <原件SHA前12碼> 看原頁]`，這些數字不可直接引用。
   - 整頁無 PDF 內建文字：同樣於頁尾標記要人看原頁。
4. **檢索截斷**：T2 一次最多回 200 頁。T2 說有截斷時一頁包一定加註；在 T2 已知排序（`keyword-neighbor-none/v1`：命中頁→相鄰頁→未命中頁）下、被截掉的只可能是未命中頁時，註明「被截掉的都是沒命中關鍵字的頁」、不因此回 `3`；排序版本不認得或可能截到命中頁時，註明「可能有命中頁沒列出」並回 `3`。
5. **截止日隔離**：簡報須 `doc_date <= cutoff`；合併財報須該季法定公告期限（Q1 `05-15`、Q2 `08-14`、Q3 `11-14`、Q4 次年 `03-31`）`<= cutoff`。

### 跨公司找簡報（`rk find`）

```sh
rk find 漲價 缺貨 --cutoff 2026-12-12
```

- 只讀 `RK_HOME`，搜尋截止日（預設台北今天，含當日）以前已驗原件的索引。任一詞命中就能列出。最多列每家公司 2 頁，可用 `--per-company` 調整（1 至 50）。
- 首行印截止日與查詢詞。每頁印出命中原文，並按 `rk ask` 的規則核對整頁數字。數字不符或沒有 PDF 內建文字時，頁尾附 `rk page` 指令供核對。
- 預設約 2,000 token，首行、頁首、原文、數字提醒及省略通知一併計入。放不下的頁整頁省略，末行列省略頁數及其中需要核對的頁數。可加大 `--budget`。單次檢索上限為 200 頁，超過時另行提示。預算極小時仍會印首行與必要提示。
- 沒有已收簡報時提示先跑 `rk get`。有資料但這次找不到，會印「找不到符合的簡報頁」。有要人看的頁、檢索達上限而有遺漏，或沒有可列結果時回結束碼 `3`，參數或資料錯誤回 `2`。

### 新舊簡報（`rk diff`）

- `rk diff 南亞` 比較今天（台北時間）以前最新一份與前一份，含截止當天。`--to` 指定新版日期，`--from` 指定舊版日期，兩者都須落在 `--cutoff` 以內。只給 `--to` 時往前找一份，只給 `--from` 時以截止日前最新一份為新版。所選日期有多份簡報時，改選日期以消除歧義。
- 只讀 `RK_HOME` 裡已驗收的 PDF 和取字快取。頁面先按相同內容、唯一同標題配對，再按文字相似度配對。印出改動行與未配對的新增頁、刪除頁，忽略空行及行首尾空白。每段附公司、兩版日期、各自頁碼、原件 SHA 前 12 碼與網址。
- 優先用 PDF 內建文字，沒有內建文字時用快取的圖片辨識。含數字的改動行特別標出，沿用 `rk ask` 的數字核對規則。列出的頁面若使用圖片辨識，或兩種來源的數字不符，會標「要人看」。頁面文字相同但圖片辨識數字有差異時，待確認頁排在改動後面。
- 預設 `--budget 2000`，沿用 `rk ask` 的字數估算。省略時列出還有幾處改動或幾筆待確認資訊。預算極小時仍保留首行與提示。全域 `--json` 另附已列、未列的改動數及報告文字的估計 token 數。
- 兩版文字相同會顯示「兩份簡報的比對文字一樣」。缺少第二份或有頁面要人工看時回 `3`，日期有歧義、參數錯誤或選定原件／取字快取無法核對時回 `2`。

### `rk check`

**定版：rk-check/v1**

`rk check 筆記.md` 只讀筆記和 `RK_HOME` 已收件的簡報與取字紀錄，不上網、不呼叫 AI。
每行從 `> ` 開始，行尾用 `〔3231〕`、`〔3231 第5頁〕` 或 `〔3231第5頁〕` 標出代號。只有代號時查該公司所有已收簡報。
有頁碼時查包含該頁的最新簡報。若同一天有多份符合，查該日各份的指定頁，找到多處即回 `quote_ambiguous`。
已收的簡報都沒有該頁時回 `page_unknown`。

每筆列出筆記行號、`ok`／`要人看`／`不符`、原因和可定位的公司、簡報日期、頁碼、原件 SHA-256 前 12 碼、網址。
找到引文後，筆記裡含數字的引文還要對到同頁 PDF 內建文字的一個完整行。全部核對通過才標 `ok`，數字或位置對不上時標「要人看」。
空引文當行列為「略過：引文是空的」。未標代號的其他引用行列在末尾「略過：沒標代號」。有具體差異時列出待核字串或說明該頁缺少 PDF 內建文字。輸出上限約 2,000 token，截斷時列出還有幾筆。

**給地圖工具的接口**

- CLI 用 `rk check --json --input <檔案>`，結果寫到 stdout。
- Python 用 `from relaylib.toolbox import check_items`，呼叫 `check_items(items, data_dir=None)` 回傳同樣的 dict。傳 `items` 陣列即可，`data_dir` 省略時照 `RK_HOME` 規則。

輸入 `rk-check-input/v1`

```json
{"schema": "rk-check-input/v1",
 "items": [{"id": "3231-缺-1", "stock_code": "3231", "quote": "合成引文 63,066",
            "page": {"original_sha256": "64 碼", "page_number": 5}}]}
```

`page` 可省略。指定時只查該原件的該頁。省略時查該公司所有已收簡報，找到兩處以上回 `quote_ambiguous`。

輸出 `rk-check/v1`

```json
{"schema": "rk-check/v1", "data_dir_fingerprint": "…",
 "items": [{"id": "3231-缺-1", "ok": false, "code": "number_mismatch",
            "original_sha256": "…", "url": "https://mopsov.twse.com.tw/nas/STR/…pdf",
            "doc_date": "2026-11-11", "page_number": 5, "page_text_sha256": "…",
            "numbers": [{"text": "63,066", "in_image_ocr": true, "in_text_layer": true}],
            "needs_human": true}],
 "summary": {"ok": 0, "failed": 1, "needs_human": 1}}
```

- `code` 固定為 `verbatim`、`quote_not_found`、`quote_not_whole_sentence`、`quote_cross_page`、`quote_ambiguous`、`page_unknown`、`original_missing` 或 `number_mismatch`。引文沿用 `citations.py` 的整行或連續完整行比對。無法定位的出處欄位填 `null`。
- `data_dir_fingerprint` 反映已收件清單、原件是否在庫和取字紀錄的指紋，與這次要核哪些引文無關。
- 找到引文後，按 `rk ask` 的規則核對字串次數，並記錄圖片辨識是否也有該次出現。引文含有須核對的字串時，還要與同頁 PDF 內建文字逐行比對。兩邊按 `\n` 切行，移除不在須核對字串裡的標點和符號以及空白。引文須對到一個完整行，或同樣分行的連續完整行。須核對的字串仍須在對應位置整串相同。任一數字檢查失敗時回 `number_mismatch`、`ok: false`、`needs_human: true`。全部通過時回 `verbatim`、`ok: true`。
- `numbers` 只列引文自己的字串。`numbers[].in_text_layer` 記錄該串在整頁 PDF 內建文字裡的出現次數是否足夠，整筆引文是否通過自動核對要看 `ok`。
- 同一頁兩行字完全一樣時，分不出引文對的是哪一行。多行引文的換行位置（含中間的空行）須與 PDF 內建文字一致。數字比對使用 NFKC，會視部分字形為同一字。中文數字如「五」不會觸發數字比對，與數字相隔兩串以上的記號也不納入數字核對。
- 地圖工具看 `ok` 即可，其他欄位供帶回出處和指紋。
- 結束碼 `0` 表示全部通過，`3` 表示至少一筆未通過，`2` 表示輸入格式錯。輸入錯誤寫到 stderr。

---

## 串接縫說明（T2／T3 並進期間）

1. **收件公司名稱**：4a 抓檔收據不含中文公司名，由 `rk` 從對照表或簡報檔名帶入 `deck.ingest_verified`。
2. **財報整份收據（T3 已合併）**：`rk get` 直接把整份 `relay-fetch/v1` 收據傳給 `financials.extract_report`，不再自行挑單列；只有簡報收件（`deck.ingest_verified`）與 T2 `verified-manifest` 仍在 `verified-receipts/` 保留各別單列收據，以相容同日多場次分享同一份 PDF SHA-256 的情況。
3. **檢索索引**：`rebuild_search_index` 會檢查 `search.build_index` 是否支援 `verified_manifest`（T2 已合併）：
   - 支援時採 `verified_manifest` 模式：直接把每份已驗過 PDF、4b `pdftext`、4a 單列收據與公司名稱寫進 `verified-manifest.json` 交給 `search.build_index`，並於 `rk ask` 以 `schema="v2"`（含命中頁前後相鄰頁）＋ `eligible_only=True` 檢索，再由 `search.read_page` 取回原文與 `pdf_text_layer` 核對數字。
   - 若已驗簡報的單列收據遺失，`rk get` 會在「要你看一眼」列出 `verified_receipt_missing`。可還原原收據後重跑。如果收據當初沒寫出來，依前述方式用新資料夾重建。索引拒收的簡報也會列入待確認清單。`rk ask` 遇到截止日內的未索引簡報會提示並回 `3`。
   - 若接舊版 `search` 模組（無 `verified_manifest` 參數），自動退回 `legacy_md_mirror` 模式（轉存保留原件 SHA 與網址的 `.md` 至 `decks-md/` 建索引），兩種路徑皆有離線測試驗證。

---

## rk card｜一檔公司的證據卡

`rk card 9991 --as-of 2026-09-15 --offline` 會列出短線、波段與動能、中長期的數字與出處，最後並列各指標方向。代號也可換成公司名稱。過去的日期（`YYYY-MM-DD`）以台北時間當天 `23:59:59` 為截止點；若 `--as-of` 只給今天的日期（台北時間），`rk card`、`rk scan`、`rk evidence` 與 `rk market fetch` 會改用當下台北時間作為截止點，並將該時間寫入輸出。已明確帶時間的參數（例如 `2026-09-15T17:30+08:00`）維持原樣。

市場資料的上市（TWSE）與上櫃（TPEx）籌碼單位皆已核對（含上市與上櫃的 `sbl_sell`），`rk market unit-check` 會同時比對兩者配對計數且不印代號、日期與數字。查不到市場的列仍維持單位未確認遮罩，並沿用較晚的公布時間。日頻資料（股價、還原價、報酬指數、產業指數、三大法人、融資融券、借券、當沖、外資持股、估值）若在公布時間前抓到一律不存且不標為已抓；快取中若已有抓取時間早於公布時間的舊列，讀取時視同缺少。

舊快取中被單位遮罩的列，須帶 FinMind 憑證重抓才會補回（沒有憑證時只查官方不會重打歷史區間，那些欄位維持缺值）。要匯入策略大腦的 `rk evidence` 清單，`--as-of` 請用過去的日期（`YYYY-MM-DD`），大腦目前不收帶時間的 `as_of`。連網執行且 `--as-of` 只給今天日期時，該輪剛抓到的更正列要到下一次執行才會超過開跑時的截止點而顯示。

加 `--json` 可取得完整的 `rk-card/v1`，包含指標用到的資料列、財報原表與簡報出處。財報採用截止前已收件且已過公告期限的版本，簡報列截止前已收件的最新一份。缺資料會列出項目與原因，結束碼為 `3`。同一份輸入和截止時間產生相同的 `card_sha256`，產生時間放在指紋以外。

公司名稱可當查詢條件。卡上的名稱取截止前已驗簡報，查無名稱就留空。來源若擋下請求回 `42`，達當日上限回 `43`，其餘缺件回 `3`；其餘資料照常列出。同時發生時以 `42` 優先。重跑未來的截止點時，期間陸續可得的資料也會納入。

卡片也會寫入 `<市場目錄>/cards/<代號>/<截止時間>-<指紋前12碼>.json`。目錄依序取 `--market-dir`、`RK_MARKET_DIR`、`$RK_HOME/market`，須位於 Git 工作樹外，整條路徑都使用實體目錄。macOS 的 `/tmp` 是 symlink，臨時私有目錄可設在 `/private/tmp` 下。`--offline` 只用快取。

量能指標若引用不含鉅額交易的成交量，證據卡會在該行出處標「不含鉅額」。舊快取無法確認口徑時，出處標「鉅額口徑未知」。JSON 的價格列引用保留 `volume_scope`，可逐日核對。

當沖出處分列尚未定案、來源沒有與未抓的日數。尚未到公布時間的日期只列在出處；後兩項才按日數列入缺件。

## rk scan｜多檔公司並列表

`rk scan 9992,9991 --as-of 2026-09-15 --offline` 按輸入順序列出各週期的主要數字與每張卡的完整指紋，也可傳入每行一檔的 UTF-8 清單檔。短線看外資連續淨買賣天數、量比與當沖比；波段看 20 日報酬及相對大盤、產業的報酬差；中長期看營收年增率、EPS 季變化與五年本益比分位。加 `--json` 取得欄位 ID 與每檔資料。加 `--sort swing.ret_20d` 依該指標的數字由大到小排列，缺值放最後，同值保留原順序；指定其他數值指標時，表格會加列該欄。

## 結束碼

| 結束碼 | 意義 |
| --- | --- |
| `0` | 全部成功，且沒有需要人確認的項目 |
| `2` | 輸入／參數／名稱解析／資料損毀／平台不支援（非 macOS）或存檔錯誤 |
| `3` | 有項目要人看（`rk get` 只要查過法說列表即固定為 `3`；`rk ask` 有數字對不上或無內建文字頁；`rk diff` 缺少第二份或有待看頁；`rk num` 遇重編衝突、版本衝突或無單季欄；`rk check` 至少一筆未通過） |
| `42` | 遭 MOPS 擋頁／403／429 熔斷或當日冷卻中（沿用 4a） |
| `43` | 達今日 MOPS 請求上限（沿用 4a） |
