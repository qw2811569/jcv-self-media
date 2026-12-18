# 共用主張帳

用 Python 3.9 以上和 Git。兩個匯入命令都從指定的 Git commit 讀取來源物件。每次匯入一個來源檔案，依序重跑所有要匯入的集數或判斷包。

```sh
python3 research/brain/claims.py import-podcast --data-dir "$PRIVATE_DATA" \
  --repo "$PODCAST_REPO" --commit "$PODCAST_COMMIT" \
  --path podcast/ep901/published-calls.json

python3 research/brain/claims.py import-map --data-dir "$PRIVATE_DATA" \
  --repo "$COURSE_REPO" --commit "$MAP_COMMIT" \
  --path research/judgment/synthetic-a.json \
  --release-manifest "$RELEASE_JSON" --approved-copy "$APPROVED_COPY" \
  --release-receipt "$SWITCH_RECEIPT"

python3 research/brain/claims.py show --data-dir "$PRIVATE_DATA" "$CLAIM_ID"
python3 research/brain/claims.py stats --data-dir "$PRIVATE_DATA"
```

## 發布來源

- Podcast 以正式 Git 原件 `published-calls.json` 的 `calls[]` 為準。即使檔內缺發布版本或網址，點名仍入帳。出處保留原件的刊出標記原值、版本數與命中的版本號，供後續辨識不列為正式樣本的點名。版本與點名、卡片 SHA-256 都對得上時保留刊出網址。平台時間須另附逐句證明。
- 地圖從同一 commit 讀取 `judgment/<bundleId>.json` 和 `approvals/<bundleId>.json`。程式檢查 adopted 狀態及判斷包 SHA-256，再以原始 `imap.public-release/v1`、`jcv.imap-map-approved-copy/v1` 與上線收據校驗發布鏈。每個方向收四格因素，股票代號取自明列的代表股。

上線紀錄由掌管發布的人依實際切換收據整理。格式如下。兩個 SHA-256 要用原始 JSON 檔案的 bytes 計算。單純排程、產出或複製完成的時間無法證明上線。

```json
{
  "schema": "brain-claim-map-release/v1",
  "status": "switched",
  "releaseId": "synthetic-release",
  "releaseJsonSha256": "<sha256 of release.json>",
  "approvedCopySha256": "<sha256 of approved-copy receipt>",
  "published_at": {
    "value": "2026-01-03T12:00:00+08:00",
    "proof_kind": "release_receipt",
    "proof_ref": "Synthetic switch receipt, SWITCH_OK"
  }
}
```

## 時間與策略證據

選用 `--evidence` 匯入一份私有證明。以原件完整的 SHA-256 連結，Podcast 的 `entries` 以 `call_id` 為鍵，地圖以 `<方向 id>/<因素>` 為鍵。策略版本採已核對策略帳的原字串。原件沒有交代的策略關係留空陣列。

```json
{
  "schema": "brain-claim-evidence/v1",
  "source_sha256": "<sha256 of original Git blob>",
  "written_at": {
    "value": "2026-01-01T09:00:00+08:00",
    "proof_kind": "remote_observation",
    "proof_ref": "https://example.invalid/receipt"
  },
  "entries": {
    "synthetic-call": {
      "published_at": {
        "value": "2026-01-01T19:30:00+08:00",
        "proof_kind": "platform_observation",
        "proof_ref": "https://example.invalid/post"
      },
      "strategy_refs": [
        {"strategy_id": "synthetic-strategy", "strategy_version": "v1", "source_ref": "synthetic rule"}
      ]
    }
  }
}
```

- 上述網址由匯入人查證，程式離線檢查格式和原件指紋。`remote_observation` 要能證明該原件最遲當時已由遠端看到。Git 作者日期、提交者日期和工作檔 mtime 都無法單獨證明。程式會擋直接指向 Git 物件的常見網址，遠端事件內容仍由匯入人核對。Podcast 可收與點名核對過的 `rss` 發布時間；RSS 的 `pubDate` 屬發布方自報，無法單獨升 A。刊出聲明可傳 `source_report`，已知發布但缺時間時 `value` 可為 `null`。
- `first_available_at` 取最早有外部證明的時間。它嚴格早於原件明列的觀察窗起點才列 A，其他列 B。日級起點取台灣當日 00:00。證據查閱日、簽核有效期和排程時間都無法用來設定觀察窗。
- `stats` 分別列 A、B 件數，並在各級列出兩種外部時間證明均缺、時間欄缺值、觀察窗起點缺失的件數。
- `show` 的寫作、發布、匯入、首次可證四欄各有 `value`、`proof`，連同時間級、策略參照和檔案內的位置。缺證的值為 `null`。匯入時間記錄本機 UTC 時鐘，首次可證時間保留所採時間的證明。

## 私有資料

資料目錄須在 Git 工作樹外。匯入共用資料目錄下的 `.brain.lock`，透過原子替換保留帳本既有 bytes 並一次追加整批資料。每個 claim ID 由來源類型、原件雜湊前綴和原件順序構成。同一原件與證明重跑只另留一份匯入收據。

首次匯入前先附齊當時可得的證明。這一版對同一原件的事後補證會拒寫並點出衝突，原本判為 B 級的列因而維持 B。以不同原件更正時，在 evidence entry 內用 `supersedes` 連回舊列。對同一原件追加證明的修訂列另行支援。

`claims.jsonl` 存主張指紋及來源，`claim-texts/<text_sha256>.txt` 存原句。對沒有獨立原句的結構化欄位，存原件中構成主張的值。匯入收據寫在 `receipts/`。這些檔案以及私有證明和發布原件都留在私有資料區。

## IG 已發布貼文

IG 每篇記一列，不抽句，不推斷方向、觀察窗或關聯策略。只讀私有匯出檔，不連外。

```sh
python3 research/brain/brain.py claims ingest-ig --input-dir "$POSTS" \
  --published "$PUBLISHED_JSON" --data-dir "$PRIVATE_DATA"
```

- 三個路徑都放在 Git 工作樹外。資料目錄限本人存取。要試跑，請另用私有目錄，在裡面建立空白一般檔 `.staging` 並加上 `--allow-dry-run`。試跑會在該目錄寫入標記為 `dry_run` 的帳列、原文和收據，仍須有發布證明。
- `--input-dir` 直接放 UTF-8 的 `EP<集數>-<系列>-IG內文.md`。`--published` 接受 JSON 陣列或單筆物件，以完整檔名對應。時間用含時區的 ISO 8601，證明填已送出貼文的 ID。

```json
[
  {
    "file": "EP901-TEST-A-IG內文.md",
    "published_at": "2025-01-01T09:30:00+08:00",
    "proof": {"kind": "buffer_sent", "ref": "TEST-post-A"}
  }
]
```

- 沒有發布紀錄或時間和證明都為 `null` 的檔案，只在收據的 `unpublished` 列出檔名。時間與證明缺一、同檔多筆紀錄、紀錄找不到檔案時，整批拒寫。
- `source_ref` 記本機檔名、整檔 SHA-256、集數及空指標。原文從「（不貼）來源：」那行起切掉，移除 UTF-8 BOM，換行統一成 LF，去掉尾端換行再算 `text_sha256`。只把這份內文存入私有的 `claim-texts/`。收據和終端機都不印原文。
- 代號取內文獨立的四到六位數字，保留前導零並依出現順序去重。略過常見日期、數量和小數格式。離線只辨識字面格式，沒有「年」字的年份可能被誤認。不查上市名單，也不從公司名推代號。沒有代號時填 `null`。
- 發布與首次可得時間共用 `buffer_sent` 證明。寫作時間無證明，觀察窗留空，時間級為 B。
- 同一原件重跑且集數依據不變，或只改附記，內文和證明相同就略過。重送已入帳的舊原件也不會把現行版本切回舊版。證明、時間或試跑狀態不一致會整批拒寫。
- 同集不同系列依檔名各自串接。內文改版須有未使用過的發布 ID，且發布時間按秒比較必須晚於上一版，才追加一列並用 `supersedes` 連回上一版。沿用 ID、同秒或更早發布時整批拒寫，收據列檔名和 `published_proof_reused`。

### IG 集數依據

`source_ref.key` 保留檔名的集數。讀取時一併看 `key_status` 和 `key_basis`。
檔名直接標明集數時，發布紀錄省略 `episode_basis`，新列記為 `confirmed`、`null`。
若按發文前最近的 Drive 檔案推定集數，在該筆發布紀錄加上以下欄位。

```json
{
  "episode_basis": {
    "status": "inferred",
    "rule": "latest_drive_file_before_publish",
    "ref": "TEST-drive-A",
    "ref_created_at": "2025-01-01T09:00:00+08:00"
  }
}
```

新列記為 `inferred`，`key_basis` 只存上面四個欄位。前兩項固定，`ref` 填非空白的 Drive 檔案 ID，不附檔名或內文。`ref_created_at` 須含時區，且不得晚於發布時間。格式或時間不符時整批拒寫，回傳 exit 3 和 `invalid_episode_basis`。

同檔名、整檔 SHA-256、內文和發布證明都相同，只有確認狀態或推定依據改變時，沿用發布證明和時間。新列沿用原 ID 前綴、序號加一，`supersedes` 指向該檔最新列。確認與推定互換、更換推定檔案都照此辦理。再跑同一批不追加。

兩欄都沒有的舊列仍可讀取及檢查。重跑時只替補上推定依據的舊列追加修訂，其餘保留原樣。`claims.py stats` 和 `ingest-ig` 收據的 `by_ig_key_status` 統計整本帳未被取代的 IG 列，分為 `confirmed`、`inferred`、`legacy`（舊列）。舊列不能當作已確認。
