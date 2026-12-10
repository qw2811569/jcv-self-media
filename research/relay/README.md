# AI 互傳研究中繼（RS-59 開發段）

一條指令就讓 Claude、ChatGPT（用官方 CLI）與本機 Gemma 各自盲寫研究主張，程式逐字核引文、匿名互審、對帳、登記預測，再導出兩份候選檔。不用有人開聊天視窗。

**現況：只在開發機寫與測。沒有部署、沒有排程、沒有發布。** 產出一律是未核實候選。

## 流程

```
資料包（shared-research/v1）
  → 驗指紋、砍掉截止日之後的資料、挑小包
  → 盲寫（同一份提示同時給每家，互相看不到）
  → 逐字核引文（不符整條作廢）
  → 匿名互審一輪（不審自己的、不給作者、不給作者的機率；輪流站多方／空方）
  → 程式對帳：同意／衝突／只一邊有（衝突不合併，各自登記）
  → 預測登記簿（到期由程式用行情判，算 Brier）
  → 出口：研究層包檔、產業地圖候選證據列
```

## 指令

從 repo 根目錄執行；執行期資料在 `.tmp/relay/`（不進 Git），可用 `--state` 換位置、`--config` 換設定。

```bash
python3 research/relay/relay.py doctor                         # 看各家在不在（不呼叫模型）
python3 research/relay/relay.py packet --packet 包.json --chains advanced-packaging   # 驗包、看會挑哪些
python3 research/relay/relay.py run --packet 包.json --chains advanced-packaging      # 跑一輪
python3 research/relay/relay.py run --packet 包.json --mode replay --cutoff 2026-10-02  # 重播（不計入命中率）
python3 research/relay/relay.py resolve --finmind-env-file ~/.config/jcv-self-media/finmind.env   # 判到期題（讀 0600 憑證檔，鍵名 FINMIND_TOKEN；預設 ~/.config/jcv-self-media/finmind.env，可用 RELAY_FINMIND_ENV_FILE 或 --prices 替代）
python3 research/relay/relay.py score                          # 命中率與 Brier
python3 research/relay/relay.py adjudicate --prediction P-… --outcome 0|1|void --reason '…' --by 代稱   # 人工判定
python3 research/relay/relay.py repair                         # 登記到一半當掉時，照收據補登記
python3 research/relay/relay.py export-research --run 輪次 --packet 父包.json --p1-repo /Volumes/JCV-Projects/app/portfolio-dashboard
python3 research/relay/relay.py export-map --run 輪次
python3 research/relay/relay.py map-retract --run 輪次 --reason '為什麼'   # 或 --row 列、--to-version 版本
python3 research/relay/relay.py trigger --finmind-us NVDA --packet 包.json --out 觸發.json   # 只判斷，不寫已觸發
python3 research/relay/relay.py run --packet 包.json --trigger 觸發.json     # 該輪成功才記成已觸發
python3 research/relay/relay.py deck-measure --dir 本機簡報資料夾              # 離線收件檢查與整頁／逐行量測（不印原文）
npm run test:research-relay                                    # 離線測試
RELAY_REQUIRE_P1=1 RELAY_REQUIRE_PACKETS=1 npm run test:research-relay      # 開發機：加跑 P1 真驗證器與 P3 真包
```

結束碼：0 成功；2 被程式擋下（印固定代碼）；3 這輪沒有任何可用主張（留失敗收據，可重跑）。

## 轉接器（入口插座）

設定在 `config.json`，每一家都能關；不在線、沒登入、額度用完就記「略過」，流程照走。

| 名稱 | 怎麼叫 | 限制 |
| --- | --- | --- |
| claude-cli | `claude -p --output-format json --json-schema …`，`--tools ""`、不載使用者設定／MCP／技能、不留 session | 暫存目錄、環境變數白名單；登入變數只給自己 |
| codex-cli | `codex exec -s read-only --output-schema …`，關掉 shell、plugins、apps、hooks、memories 等功能 | 事件流只准出現回答、推理、錯誤三種；其他一律當動了工具，整份不收 |
| ollama | `POST http://127.0.0.1:11434/api/chat`，關思考、帶 schema | 只准 loopback；content 空（只有思考）或被截斷算失敗。`gemma4-64k` 要 17～18 GB 記憶體，只在開發機當測試用；16 GB 的機器（Mac mini）不要裝，服務不在就自動略過 |
| openrouter-free | 只留設定位，打開也只回略過 | 沒有金鑰、沒有連線程式 |

claude-cli、codex-cli 開著就必須寫完整模型名；`sonnet` 這種別名會跟著官方換代，命中率就混到不同模型。認人用 CLI 回報的實際模型，沒回報才用設定值。

不在這四種裡的類型、Gemini、Vertex、`google/*`、Ollama 的 `-cloud` 模型，建立時就拒絕。

回傳形狀固定：`status`（ok／skipped／failed）、`reason`（固定代碼）、`payload`、用時、用量、回報的模型、原文指紋。

## 幾個刻意的規則

- **引文**：只容許空白與全半形標點不同，而且要是原文裡完整的一句（或連續幾句）。只比子字串不夠：截一段就能把「不會供不應求」變成「會供不應求」、拿掉「若客戶延後」的條件、或把「公司否認『…』」裡那句單獨拿出來。句界只認 。！？； 和空行；引號、括號裡的不算，硬換行和英文句點也不算（縮寫分不乾淨）。「"」「'」這類開關同字的引號，第一個到最後一個之間都不切。句尾的句號、分號可以省略，問號、驚嘆號不行。提示詞直接給切好的整句，導出一律用資料包的原文並補回句尾。程式只保證「原文真的有這一整句」，不保證這句支持那個主張，那是互審和 RS-40 的事。
- **自己不能當證據**：中繼導出過的紀錄不會再進小包，否則模型會引用自己上一輪的話。
- **短天期**：每家至少要交一題七天內到期、行情可判的題目，否則整份退。這裡看的是有沒有寫出格式合格的題：欄位、日期或文字不合契約而作廢的不算出題；格式合格、之後才因引文被作廢的算出題，不會連累同份其他題。
- **同意**：要兩個**不同模型**各自盲寫同一題、同方向才算。行情題要同一檔、同一個量、同一天期，而且由判定條件加機率推得出多空（模型自填的多空不當票）；人工題要同一個對象、判定條件一字不差，沒有代號的（只寫地圖方向也算）不跟別人比。審查者點頭不算，因為他看過主張；同一個模型開兩個轉接器也只算一票。
- **衝突**：同題方向相反、同一題一個說會一個說不會、對同一個地圖欄位一個說支持一個說削弱、審查者不同意或說引文其實相反，任一個就算，不投票、不合併。
- **判定**：報酬從登記當日（含）的最後收盤算到到期日前最後交易日。不用前一日當起點，因為盤中登記時模型可能已經看到當天大跌。沒看到到期日的大盤行情、沒查過除權息就先不判；期間有除權息、單日跳動超過 10.5%、缺價超過十天才轉人工，用 `adjudicate` 判；到期超過十天還沒判的（例如行情源一直缺那天）也能人工判。程式判過的不准改。
- **計分**：同一個模型、同一天、同一題只計一次，先登記的算；審查時另外登記的同題不重複進帳。
- **機率**：只留在登記簿，主張文字裡有程式認得的機率寫法就整條作廢（認不得的寫法還是可能漏，審閱時要看）。decision-calibration 規定沒有當日封存進 main 就不能對外報機率，所以導出檔在滿 20 題前只寫題數與「樣本不足」，滿了才寫命中數與 Brier，並標 `not-formally-sealed`。這本登記簿不是 `research/forecasts/registry`，不能拿來宣稱已校準。命中率會被簡單題灌水，比較模型時要一起看題型與 Brier。
- **登記簿防竄改的範圍**：只改一行、只刪尾、只刪 HEAD（沒有把整條鏈一起重算）當場擋；`score`、`resolve` 另外跟每輪收據兩邊對（收據裡的題都要在帳上，帳上每一列都要在它那輪裡一字不差、而且是同題最早的那筆），所以預測帳整條鏈重算、換編號、多塞一列、整本刪掉也抓得到；結果帳抓得到最近一輪之前的改動。抓不到：最近一輪之後才判的結果被刪或被改、有寫檔權限的人把鏈和收據一起重算。
- **重跑**：指紋＝小包＋轉接器設定＋提示版本＋日期＋模式＋P4 快照＋觸發＋審查角色＋attempt。同指紋不再叫模型、不再寫檔；中途當掉，下一次跑輪會先補登記，補的也是零重複。任何一輪收據列出的檔（小包、快照、主張、預測、各家原始回覆）被改過或不見，或收據本身不見，新輪就不跑（`run_file_changed`／`run_file_missing` 會印是哪一輪），要先把那輪還原。收據自己的內容不在核對範圍。要同日重跑用 `--attempt 2`。
- **每日上限**：先記帳再叫；額度用完當天不再叫那一家；帳本壞掉就全部不准叫。
- **不可信資料**：資料與模型輸出都不當指令；模型文字去控制字元與雙向覆寫字元、壓成一行、限長度，疑似金鑰整份不收；資料裡的 `<` 會跳脫，偽造不出結束標籤。錯誤印固定代碼，另附輪次、檔名這類定位；例外是 P1 拒收時附 P1 的最後一行錯誤。`trigger` 會印新聞標題原文。

## 簡報收件與整頁證據引文核對（簡報模式，第 1 項）

針對法說會簡報這類排版多變、沒有固定句號的資料，新增 `relaylib/deck.py` 與 `citations.py` 的簡報模式（`mode="deck"`、`find_in_deck`、`check_deck`）；既有的文章模式行為不變。

- **收件檢查（`deck.ingest_dir`）**：唯讀掃描本機資料夾，略過並計數 `00-` 開頭索引檔，拒絕任何符號連結。必須同時具備公司代號、文件日（且與檔名、標題、網址內日期一致）、原件 SHA-256、頁數與連續頁碼標記；來源網址目前僅接受單一公開資訊觀測站完整格式 `https://mopsov.twse.com.tw/nas/STR/<代號><YYYYMMDD>M<三位數>.pdf`（固定主機、無帳密／port／query／fragment／百分比編碼，其餘來源留待第 4 項需要時再加），缺一或不符即拒收並回固定代碼。檔頭若重複出現來源網址、SHA-256 或頁數（`deck_duplicate_header_field`）、缺少檔頭分隔線 `---`（`deck_missing_header_divider`），或分隔線與第 1 頁之間夾帶任何文字（`deck_preamble_outside_pages`），亦一律拒收。
- **尚未持有原件的限制**：僅收文字檔而不見原始 PDF 時，即使檔頭有寫 SHA-256，也一律標記 `original: "not_on_hand"` 與 `eligible: false`，**只能離線測試、不得進候選**，待第 4 項抓回原件並驗過 SHA 後才可放行。每頁一律標 `text_source: "unknown"`，預留 `text_layer`／`image_ocr` 介面由第 4 項填入。
- **整頁當證據、引文只指位置**：**不再判斷段落邊界或切段**。簡報模式核對時 `page_number` 必填；通過後一定帶整頁原文 `evidence_text`、`context_required: true`，以及該頁所有符合的起迄位置 `highlights`（同時保留頁碼、頁標題、`page_text_sha256`、`original`、`eligible`、`text_source`）。任何輸出路徑都不會只給引文、不給整頁。
- **逐行精確定位規則**：引文必須是該頁內完整的一行，或連續幾個完整的行（空白行不算中間行）。只容許空白與全半形標點差異（沿用 `normalize`），不准省略或補標點；半行、改字、漏掉中間行、跨頁、跨文件、缺頁碼或指紋不符一律不收；同頁出現多次完整匹配時，`highlights` 會全部列出。
- **頁尾註解提示（`footnote_candidates`）**：僅依簡單關鍵字（註、備註、資料來源、Note、Source、`*`、※ 等）列出候選行與原文起迄位置，寧可多列。附帶明確聲明「可能漏列或多列，以整頁原文（`evidence_text`）為準；候選為空不代表沒有註解」，絕不輸出「沒有註解」這類結論。
- **離線量測（`deck-measure`）**：只輸出件數、頁字數分布、完整行核對率、截首／截尾字擋下件數、頁碼、檔名、`doc_id`、`stock_code`、`doc_date` 與指紋，**絕不輸出任何簡報原文**。
- **判讀界線**：通過簡報引文核對**只代表「原文真的有這幾行」，不代表這一段支持該結論，也不代表圖片辨識（OCR）認對了字或數字**。

## 出口

重播（`--mode replay`）只是測試：兩個出口都改寫到 `exports/samples/`、`map-samples/`，日期用真正跑程式那天，不會混進可用的資料夾。

**研究層**：`exports/research/<輪次>.merged.json`，是「資料包全部 records＋本輪候選」。不能只發中繼那幾筆，因為 P1 發布會換掉 `latest`，看板會少掉原本的研究；同理要併在當下最新的包上，該輪引用過的紀錄在新包裡必須一字不差，否則拒絕導出、要重跑。`--p1-repo` 會用 P1 自己的 `publish-shared-research.mjs --dry-run` 驗，不連網、不寫入。未來到期日不放 `window`（P1 規定不能晚於 `as_of`），寫在 `next_check`。

**產業地圖**：`map-candidates/candidate-evidence.json`，每列照 `schema/map-candidate-evidence-v1.schema.json`，指向 `factors.轉／缺／漲／財`、`valuation`、`catalyst`，帶出處（模型、版本、指紋）、是否衝突、命中率、P4 判斷包指紋，以及 `basedOn.current`（P4 當時的值，只供對照）。**不含建議等級、分數或 from/to**，`scoreChange` 固定 null。列的身分＝輪次＋主張＋欄位，P4 換判斷包也不會長出新列。`changes.jsonl` 只增不改並有雜湊鏈，可退一列、退一輪、退到某版；退過的列重跑不會自己回來。P4 目前沒有吃這個格式的程式。

兩邊要採用都得先過 RS-40 獨立回原件核實，再走 P1／P4 自己的匯入與批准。

## P4 快照

`pins/p4-map.json` 是 `relay.py pin-map` 用 `git show` 從 P4 讀的唯讀快照（20 方向、代表股、當時的值），加上本 repo `research/docs/imap/rotation/pools/candidates.json` 的已核准候選池。每輪會把當時的快照一起存下來。P4 換判斷包時要重取；`relaylib/pins.py` 的 `JUDGMENT` 路徑也要跟著改。

## 觸發

`triggers.json`：台股單日 7%、美股 8%、大盤 3%，加新聞關鍵字。公司名認設定檔的別名，加上地圖代表股與候選池的代號和名稱；「創意」「南亞」這種會撞詞的只認代號。只判斷與列範圍，不排程。

- 行情看每檔最後一個交易日（最多落後四天），所以台北早上抓得到美股昨晚的大跌；同一天同一檔只觸發一次。
- 新聞看今天和昨天（台北時間），沒帶時區的略過並計數；一則新聞拆成「公司 × 類別」一個一個事件，「辭職」「請辭」同類；標題多帶一家公司，只會多那一家的事件。
- 事件輪一天最多兩輪（`max_event_rounds_per_day`，叫模型之前先記，失敗或叫到一半當掉都算；全部略過才退回，同指紋重跑不算），額度留給每日輪；超過的整筆列在 `deferred` 給人看，還在時窗內的隔天會再出現。改上限或多開一家時，`config.json` 的每日額度要一起調（每家至少 2×（事件輪上限＋1）次）。
- 對不到公司的新聞、不在地圖上的個股大漲跌、資料包沒有料（沒有相關紀錄、太長、切不出可引的句子）的事件列在 `needs_human`，不開輪、不占每日輪；看過用 `--seen` 標。
- 事件輪與每日輪分開記；正式輪成功才記成已觸發，失敗的下次還會出現，重播不記。
- 只有大盤大跌這類沒有特定方向的事件，照每日輪替挑方向。

門檻與「輝達對到哪些方向」是開發段初值，待研究 owner 核。

## 部署正式機要另外核准

見 RS-59 交件的核准清單。本目錄沒有任何部署腳本、systemd 檔或 timer。
