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
