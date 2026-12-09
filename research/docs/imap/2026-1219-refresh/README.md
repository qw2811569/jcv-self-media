# 產業地圖 12/19 課堂版：三方向證據重驗（JSM-15）

判斷包 `2026-12-12-a`，接在已核准的 `2026-10-09-c` 後面，用 2026 規則檔 `2026-10-09-negval`。只改緯創、奇鋐、聯茂三個方向的轉／缺／漲／財／估值。狀態：**PENDING，等本人簽**。

要簽什麼、簽了會怎樣：[`OWNER-SIGN-2026-12-12-a.md`](OWNER-SIGN-2026-12-12-a.md)。

## 檔案

| 路徑 | 內容 |
| --- | --- |
| `bytes/judgment/2026-12-12-a.json` | 新判斷包 |
| `bytes/proposals/2026-12-12-a.open.json` | 74 個欄位的舊值、新值 |
| `bytes/approvals/2026-12-12-a.PENDING.json` | 核准檔草稿（`status: open`、`reviews` 空白） |
| `judgment-inputs.json` | 人的判斷：等級、理由、倍數 |
| `evidence/financial-facts.json` | 11 份合併財報抽出的數字，附網址與 SHA |
| `evidence/deck-readings.json` | 三份法說簡報的頁碼、短引、查不到的項目 |
| `evidence/mops-online-readings.json` | 12/10 的 7 次 MOPS 取件與判讀（上限 10） |
| `evidence/simulation-20261209.json` | 正式機程式用 12/9 行情的離線實算 |
| `read_originals.py`、`build_bundle.py` | 抽數字、產判斷包 |
| `make_sim_roots.py`、`simulate_release.mjs` | 離線實算與核准關卡模擬 |
| `test_refresh.py` | 測試，不需要外部檔案 |

12/10 取得的財報與公告原件、取件程式、請求帳本都在收據 `jcv-self-media-imap-1219-20261210` 的 `online/`，不進 repo。上網額度已關帳，這個目錄沒有任何連網程式。

## 重建與測試

```bash
python3 -m unittest discover -s research/docs/imap/2026-1219-refresh -p 'test_*.py'
python3 research/docs/imap/2026-1219-refresh/build_bundle.py build --base <2026-10-09-c.json> --output <新目錄>
```

`--base` 的 SHA-256 必須是 `52f78cfe…6c4c9c`，不符就不產。

## 簽完之後（HA、P4）

1. HA 把本人原話寫進 `owner-rulings.jsonl`。編號草稿用 `IMAP-R032`（12/10 查 jcv-courses 工作分支，最後一筆是 `IMAP-R031-C1`），scope 是 `evidence-refresh-20261219`。`owner_words_verbatim` 要是 `true`、`status` 要是 `current`，`owner_words` 和 `evidence`（原話出處）都不能空白，不然關卡會擋。
2. 把簽好的簽核單放進 P4 repo，結論行改成 `結論：PASS`。
3. P4 找**不是作者**的 Claude 審「從 10/9-c 到新包只有這 74 欄不同」，寫一份含 `結論：PASS` 的審查。關卡要求這份綁 10/9-c 的 SHA。
4. 產正式檔：

   ```bash
   python3 research/docs/imap/2026-1219-refresh/build_bundle.py adopt --root <P4 repo> \
     --owner-review <簽核單在 P4 repo 的路徑> --migration-review <審查在 P4 repo 的路徑> \
     --decided-at <實際簽核日> --ruling-id IMAP-R032 --output <P4 repo>/lecture/新手投資講座/industry-map/research
   ```

5. producer 的 `judgmentBundleId` 改成 `2026-12-12-a`。

`validFrom` 寫 2026-12-10，是因為關卡拿**行情日**來比。寫成簽核日的話，P4 用更早的行情產預覽會被擋（10/9 就是這樣才多出 `*-dates-v2`）。用 12/9 行情跑完整組版會被擋，這是預期的。

## 沒有證明的事

- 12/10 之後的行情。緯創剛好 50 分，收盤高於約 173.04 元就掉出優先席。
- 本人核准、非作者的 Claude 審查、正式機採用。模擬用的是假簽核，只證明格式走得通。
- 緯創 2025 全年 EPS 9.04 只有簡報（第 12、13、17 頁），沒有抓該年度財報；前三季兩個數字有財報對過。
- 其他方向的 EPS 仍是 10/9 的模型估算，榜單上兩種算法並存，名次不能直接比。
- 倍數 15、25、30 沒有重新評估，只是沿用。
- 緯創、聯茂的 11 月公告列表是 11/21 取得，沒有查 11/21 之後的。
