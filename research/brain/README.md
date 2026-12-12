# 策略大腦 B1

匯入 Step1 的策略與 Podcast 歷史開獎帳。檢查格式、歷史帳完整性、樣本標示和來源歧異。程式只用 Python 3.9 標準函式庫。

## 私有資料

建議存放在 `/Volumes/JCV-Projects/runtime/strategy-brain/`，等本人核定後使用。驗收暫用 `/Volumes/JCV-Projects/runtime/strategy-brain-staging/b1/`。兩個指令都要求 `--data-dir`，並檢查原始路徑、解開 symlink 後的路徑和上層目錄。Git 工作樹、Worktree 的 `.git` 指標與 bare repo 路徑均拒絕寫入。

| 私有檔案 | 內容 |
| --- | --- |
| `strategies/<strategy_id>.json` | 策略、版本、採納／啟用／停用日期及原件出處。未知日期填 `null` |
| `settlements.jsonl` | 逐筆開獎，保留觀察窗、原判定、原件指紋和程式 commit |
| `claims.jsonl` | 主張及四個時間欄 |
| `hypotheses/<hyp_id>.json` | 登記時封存的假說與裁示 |
| `receipts/<date>-<action>-<sha12>.json` | 每次匯入或檢查的結果，含逐條對照、來源差異與檔案指紋 |

私有資料及完整收據限私人環境。公開 CI 只用合成測試資料。CLI 只印筆數及收據檔名。

## 指令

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
- `candidate_pools[]` 以相同來源引用列出復盤 CSV。收據逐筆列出缺席與判定差異。
- `strategy_version` 沿用 Step1 的結算分組標籤。缺少對應或同集有多個候選時，版本及 `rule_ref` 填 `null`，收據記入 `conflicts`。各版保留原始 Step1 契約文字及取得的凍結發行尺。發行、開獎及事後改判的出處各自保留。收到衝突時，由本人裁示。
- `settled_n` 逐版、逐策略對帳，包含中、大中、失準及平手。大中算一筆中，未知及未出席不算結算。歷史匯入的統計以原始帳為準。

## 五級狀態

| 值 | 意義 |
| --- | --- |
| `none` | 尚無設計或可驗證的成果 |
| `designed` | 有寫明規則、版本或操作方式 |
| `replica_run` | 用副本執行過，留有輸出或收據 |
| `production_used` | 正式工作流程有實際使用的證據 |
| `output_improved` | 有可對照的改前、改後量測 |

使用 `none` 以上的級別時，附路徑、commit 或收據。匯入先以 Step1 原文件作設計證據。依 RS-69 暫以同版同尺、具事前證據的 20 個有輸贏週窗作為樣本門檻，同週多檔合計一窗。未達門檻寫「樣本不足」，省略勝率結論。

## 只增不改

初次成功的匯入或檢查建立私有指紋基準。後續檢查核對既有策略、版本、假說及帳本的既有列。帳本更正用新 ID，`supersedes` 指向前一筆有效列，保存更正前後的記錄。策略可在末尾新增版本，契約變更須帶本人裁示，以供檢查確認規則放寬有據。相同來源重跑時驗證既有內容，只有新列才寫入。匯入與檢查共用目錄鎖，兩份 JSONL 也各用 `flock` 協調寫入。
