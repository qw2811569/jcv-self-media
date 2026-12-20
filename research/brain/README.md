# 策略大腦 B1

匯入 Step1 的策略與 Podcast 歷史開獎帳。檢查格式、歷史帳完整性、樣本標示和來源歧異。程式只用 Python 3.9 標準函式庫。

## 私有資料

HA 已核定正式私有資料目錄為 `/Volumes/JCV-Projects/runtime/strategy-brain/`，權限為 `0700`。驗收暫用 `/Volumes/JCV-Projects/runtime/strategy-brain-staging/b1/`。兩個指令都要求 `--data-dir`，並檢查原始路徑、解開 symlink 後的路徑和上層目錄。Git 工作樹、Worktree 的 `.git` 指標與 bare repo 路徑均拒絕寫入。

| 私有檔案 | 內容 |
| --- | --- |
| `strategies/<strategy_id>.json` | 策略、版本、採納／啟用／停用日期及原件出處。未知日期填 `null` |
| `settlements.jsonl` | 逐筆開獎，保留觀察窗、原判定、原件指紋和程式 commit |
| `claims.jsonl` | 主張及四個時間欄 |
| `hypotheses.jsonl` | 登記時封存的假說與裁示 |
| `receipts/<date>-<action>-<sha12>.json` | 每次匯入或檢查的結果，含逐條對照、來源差異與檔案指紋 |

私有資料及完整收據限私人環境。公開 CI 只用合成測試資料。CLI 只印筆數及收據檔名。

## 指令

匯入收據使用實際執行的 Git commit。執行匯入或含匯入測試的整組檢查前，先提交 `research/brain/` 的修改。

```sh
python3 research/brain/brain.py import-step1 \
  --step1 "$STEP1_STRATEGIES" \
  --podcast-repo "$PODCAST_REPO" \
  --sources "$STEP1_SOURCE_MANIFEST" \
  --data-dir "$PRIVATE_BRAIN_DIR"

python3 research/brain/brain.py check --data-dir "$PRIVATE_BRAIN_DIR"

npm run test:research-brain
```

`--step1` 指向單獨的策略目錄，匯入讀取 `strategies.jsonl`、`strategies.md`、`method.md` 和 `KNOWN-GAPS.md`。來源清單是私有 JSON，格式為 `brain-step1-sources/v1`：

- `strategy_by_quadrant` 對應象限字串和策略 ID。`strategy_by_profile_prefix` 可加特殊 profile 前綴的對應。
- `episodes[]` 每項為 `{ep, published, verdict, forecast?, reveal?}`。來源引用含完整 `commit`、Git 路徑 `path`，可加 `sha256` 核對原始位元組。匯入以 `git show` 讀固定物件。
- `shadow` 含 `strategy_id`、`report` 和 `issuances[]`。每筆影子席由 B、C 都保留的凍結名單與原判定核對。`call_id` 以 `-shadow` 標示，原呼叫 ID 留在 `source_evidence.source_call_id`。
- `step1_rule_checks[]` 指定可從 Markdown 抽取的結算尺或觀察窗項目。每項帶 `strategy_id`、`field`、`facet`、`document`、行範圍 `lines: [first, last]`，以及兩個對應的正規表示式 `jsonl_pattern`／`markdown_pattern`。兩邊各須唯一命中。分組內容經字形及空白正規化後比對。收據保存兩邊原文、行號與結果。每筆 `match` 只涵蓋指定的比較項目。無法可靠對位的欄位列為缺口。
- `candidate_pools[]` 以相同來源引用列出復盤 CSV。收據逐筆列出缺席與判定差異。
- `strategy_version` 沿用 Step1 的結算分組標籤。缺少對應或同集有多個候選時，版本及 `rule_ref` 填 `null`，收據記入 `conflicts`。各版保留 Step1 的共用契約原文（`contract_source: step1_jsonl_shared`）和能取得的個別凍結發行尺（`contract_source: podcast_forecast_contract`）。`unversioned` 是無分組資料的策略文件佔位字串，開獎帳仍用 `null`。發行、開獎及事後改判的出處各自保留。收到衝突時，由本人裁示。
- `settled_n` 逐版、逐策略對帳，包含中、大中、失準及平手。大中算一筆中，未知及未出席不算結算。歷史匯入的統計以原始帳為準。

## 五級狀態

| 值 | 意義 |
| --- | --- |
| `none` | 尚無設計或可驗證的成果 |
| `designed` | 有寫明規則、版本或操作方式 |
| `replica_run` | 用副本執行過，留有輸出或收據 |
| `production_used` | 正式工作流程有實際使用的證據 |
| `output_improved` | 有可對照的改前、改後量測 |

使用 `none` 以上的級別時，附路徑、commit 或收據。匯入先以 Step1 原文件作設計證據。依 RS-69，以同版同尺、具事前證據的 20 個有輸贏週窗作為樣本門檻，同週多檔合計一窗。本人 2026-12-13 裁示（RS-69 第 6 題 A）。未達門檻寫「樣本不足」，省略勝率結論。

## 只增不改

初次成功的匯入或檢查建立私有指紋基準。後續檢查核對既有策略、版本、假說及帳本的既有列。帳本更正用新 ID，`supersedes` 指向前一筆有效列，保存更正前後的記錄。策略可在末尾新增版本，契約變更須帶本人裁示，以供檢查確認規則放寬有據。相同來源重跑時驗證既有內容，只有新列才寫入。匯入、檢查及其他寫帳程式都以同一個 `<data-dir>/.brain.lock` 取得排他 `flock`。匯入用原子換名補上新帳列，保留已存在的內容。收據檔名日期用台北時間，內文記錄時間用 UTC。

開獎 ID 固定以 `EP<集>-<call_id>` 為根。歷史匯入的更正依序加 `-i2`、`-i3`，新算從 `-c1` 起，每次更正連向同來源的上一版。兩種來源都保留，查現行列時優先採最新的 computed。

未簽核的地圖判斷包匯入 staging 時，`brain.py claims ingest-map` 必須帶 `--allow-dry-run`，且 `--data-dir` 下已有管理者建立的空白一般檔案 `.staging`。
每個方向的漲、缺、財、轉與估值都須有 `YYYY-MM-DD` 格式的 `validUntil`，不得早於證據日 `asOf` 或本人簽核日（`decidedAt` 換算台北日期），當天仍有效，任一格不符就整包拒收，催化劑的事件日期不列入檢查。
正式簽核後請匯入正式主張帳。staging 保留試跑原列。將 `rk evidence --json` 的清單重導至私有檔案前，先設 `umask 077`。

## 假說事前登記

以下指令使用既有 B1 私有資料目錄與同一把 `.brain.lock`。

```sh
python3 research/brain/brain.py hyp check --data-dir "$PRIVATE_BRAIN_DIR" --import-protected "$REVIEWED_IDS"
python3 research/brain/brain.py hyp check --data-dir "$PRIVATE_BRAIN_DIR" --counts-only
python3 research/brain/brain.py hyp register --data-dir "$PRIVATE_BRAIN_DIR" --input "$PROPOSAL"
python3 research/brain/brain.py hyp list --data-dir "$PRIVATE_BRAIN_DIR"
python3 research/brain/brain.py hyp check --data-dir "$PRIVATE_BRAIN_DIR" --hyp-id "$ID" --observations "$RESULTS"
```

`check` 讀 B1 最近成功收據的候選差異，按 `settlement_id` 回查正式匯入帳。它把 22 席缺席、6 筆判定不同逐筆列入 `reconcile-rs69.jsonl`。首列保留空白。由對帳人追加同一筆 `item_id, kind, episode, strategy_id`，附 `reason, evidence_ref, filled_by, filled_at`。還有缺件時回傳 3，列出未完成的 ID。`--counts-only` 只列兩種缺件數及保護數。公開收據只回報計數。

`--import-protected` 讀取私有的兩列審查識別資料，每列含 `item_id`（EP<集>-<代號>）、`episode, strategy_id, pool_strategy_id, ref, reason, ruling`。審查出處寫入 `ref`。程式在鎖內寫入 `holdout-protected.jsonl`，以兩列共同的私有 `strategy_id` 找出要更正的策略，更正其頂層 `uses_exam_items, protected_ids`。重跑保留原列。首次 B1 匯入可先在私有目錄備齊審查清單；已有 B1 帳者用上述指令安裝。計算事前樣本或驗證假說時，依集數、代號排除已用考題，換用另一個策略名稱仍會被攔下。

私有的 `known-corrections.json` 是陣列，每列含 `subject` 和 `note` 兩個非空白字串，格式見 `schema/brain-known-corrections-v1.json`。匯入與檢查會把當次檔案內容寫入私有收據的 `known_corrections`。缺檔時照常執行，該欄填 `null`，`known_corrections_status` 標「未提供」。

`register` 驗證 `brain-hypothesis/v1` 與 `registered_at.proof` 後追加 `hypotheses.jsonl`。修訂須換 ID，`supersedes` 指向先前有效列。`list` 列出歷史 ID，包含舊的 `hypotheses/*.json`。新登記用 `kind` 區分 `monthly_rank`、`institutional_flow` 或一般假說 `other`。一般假說的 `frozen.test_cases` 是識別碼陣列，每筆含 `episode, stock_code, strategy_id`。

### 配對名單與計分輸入

- 月線用 `frozen.change` 的 `pre_R065`、`R065` 分別填舊版和現行版標籤。①法人埋伏用 `scan`、`official` 分別填掃描與正式名單標籤。`frozen.baseline_version` 填第一邊的標籤。
- `frozen.test_cases` 每週一列，凍結含時區的 `start, end`、當週 `rule_version` 與兩邊 `arms`。每邊附 `ref, produced_at, status, seats`。每席包含 `episode, stock_code, strategy_id, sig_avg_daily_turnover_100m`。版本、席次和出處由登記者提供，程式檢查時間和出處。兩邊產出時間不得晚於登記時間，且登記、產出都要早於觀察窗開始。
- R065 的 `ref` 含 `published_calls, frozen_calls`。舊掃描另附 `program_commit, input_sha256`。排序依第 2 題 A 及 `RS-69-r2.txt:607`。正式名單一般標 `issued`，明確空手標 `empty`。漏發、未取得分別標 `missed_issue, unavailable`，後兩種留衝突；三者均不參與輸贏計算。
- `frozen.scoring` 固定如下。成交額取各集原始掃描在訊號週的日均成交額，單位為億元。恰好 3.00 歸高層。程式直接使用原欄，不重建另一套平均期間。

```json
{"timing":"after_window","comparison":"paired_week","turnover_field":"sig_avg_daily_turnover_100m","high_min_100m":3,"improvement_requires":"high","turnover_source":"2026-10-11-r2/brief.md:15; RS-69-r3.txt:2440-2465"}
```

- `--observations` 接私有 JSON 陣列。每列含凍結的 `start, arm, episode, stock_code, strategy_id, rule_version` 及 `verdict`。觀察期滿才受理，逐席核對，兩層各列 hit、miss、void 及有輸贏的週數。大中以一筆 hit 計，平手以 void 計，空手與缺件均不計輸贏。
- 同版同尺未滿 20 個有輸贏週標「樣本不足」。第 3 題 A 要求高層改善，只有低層改善時應判「沒有改善」。目前裁示及 `method.md:14` 尚未定義比較兩邊的統計量，故即使滿 20 週仍列 `improvement_metric_unresolved`，等本人裁示後才可給改善結論。

配對假說必須在第一個觀察窗開始前實際登記，CLI 在鎖內核對目前時間；登記時間須帶時區。B1 指紋已封存的舊假說可繼續讀，新增假說一律經過登記。開獎歷史假說時，`superseded` 表示是否已有修訂版。正式空手或缺件的週缺少一邊可比，兩邊均不計輸贏，結果檔略過整週。已發行但結算為 `unknown` 的席次保留原判定，不進 hit、miss、void 或有效週數。

20 週門檻採 t9 對裁示單第 2 題 A、第 6 題 A 的解讀，仍待本人確認。依同一策略與當週同尺，高層兩邊在同一週均有 hit 或 miss 才算一個配對週。`strata[].informative_windows` 保留各臂的週數，`paired[].high_informative_windows` 才用於門檻。`conflicts` 同時列出這項解讀與尚未裁定的比較統計量。
