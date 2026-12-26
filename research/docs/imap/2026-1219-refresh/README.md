# 產業地圖 12/19 課堂版：三方向證據重驗（JSM-15）

判斷包 `2026-12-12-a`，接在已核准的 `2026-10-09-c` 後面，用 2026 規則檔 `2026-10-09-negval`。只改緯創、奇鋐、聯茂三個方向的轉／缺／漲／財／估值，加上三個標題。狀態：**PENDING，等本人簽**。

**EPS 口徑**：往後四季 2026Q3–2027Q2，跟 10/9 相同；只把 2026Q3 換成已公布實績（歸母淨利 ÷ 原模型股數）。第一版（commit `07ec639`、`121e36c`）誤用已公布的過去四季，**已作廢**；那兩個 commit 的判斷包 SHA 不能拿去簽。

**標題**：HA 12/10 裁示改寫。commit `da1a7a4` 的包跟這一版只差三個標題，分數席位相同；簽核以這一版的 SHA 為準。標題講到「未知」的因子時，那一句必須是否定句，有測試守著。

要簽什麼、簽了會怎樣：[`OWNER-SIGN-2026-12-12-a.md`](OWNER-SIGN-2026-12-12-a.md)。

## 檔案

| 路徑 | 內容 |
| --- | --- |
| `bytes/judgment/2026-12-12-a.json` | 新判斷包 |
| `bytes/proposals/2026-12-12-a.open.json` | 74 個欄位的舊值、新值 |
| `bytes/approvals/2026-12-12-a.PENDING.json` | 核准檔草稿（`status: open`、`reviews` 空白） |
| `judgment-inputs.json` | 人的判斷：等級、理由、倍數、標題 |
| `evidence/financial-facts.json` | 11 份合併財報抽出的數字，附網址與 SHA |
| `evidence/deck-readings.json` | 三份法說簡報的頁碼、短引、查不到的項目 |
| `evidence/mops-online-readings.json` | 12/10 的 7 次 MOPS 取件與判讀（上限 10） |
| `evidence/eps-model.json` | 10/9 三個 EPS 的重算、換 Q3 後的值、敏感度、作廢版的值 |
| `evidence/simulation-20261209.json` | 正式機程式用 12/9 行情的離線實算；`afterYearEnd` 是 2027-03-19 會怎樣 |
| `read_originals.py` | 從原件抽數字 |
| `eps_model.py` | 重跑 10/9 凍結模型，逐季一字不差才換 Q3 |
| `build_bundle.py` | 產判斷包、提案、核准檔草稿 |
| `make_sim_roots.py`、`simulate_release.mjs` | 離線實算與核准關卡模擬 |
| `test_refresh.py` | 測試，不需要外部檔案 |

12/10 取得的財報與公告原件、取件程式、請求帳本都在收據 `jcv-self-media-imap-1219-20261210` 的 `online/`，不進 repo。上網額度已關帳，這個目錄沒有任何連網程式。

## 重建與測試

```bash
python3 -m unittest discover -s research/docs/imap/2026-1219-refresh -p 'test_*.py'
python3 research/docs/imap/2026-1219-refresh/build_bundle.py build --base <2026-10-09-c.json> --output <新目錄>
```

三個凍結模型檔在 `stock-reports/2026-09-15-wave-candidates/`，SHA 寫死在 `eps_model.py`，跟 10/9-c 的出處紀錄相同。`--base` 的 SHA-256 必須是 `52f78cfe…6c4c9c`，不符就不產。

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

## 掛過年的限制

這一版預計掛到新流程上線（估 2027-03-19 左右），但規則檔 `effectiveTo`、核准檔草稿 `validUntil`、三個方向的催化都是 2026-12-31。12/31 之後用這個包重產會被 `G-ENG-02`、`G-ENG-03` 擋；已上線的頁面分數席位不會自己變，但過了 `status.json` 的 `nextExpectedAt`（預期更新期限），或重產被關卡擋下，頁面狀態就會顯示「停更」；課程庫（t10）會另外處理成「續期中」標示，不在本包。要在 2027 年重產，得另外核准新的效期，而且催化到期會讓 CCL、ODM 掉回觀察席。

學員頁的「近四季」標籤由課程庫的頁面程式改，判斷包的 `eps.window` 維持 `four-quarter`。上線前要確認頁面版本含這個修正。

## 沒有證明的事

- 12/10 之後的行情。緯創收盤高於約 199.3 元、聯茂高於約 583.7 元，就掉出優先席。
- 2026Q4–2027Q2 的預估還準不準。那是 9/17 凍結的數字，沒有依 Q3 實績、10 月和 11 月營收重估。
- 本人核准、非作者的 Claude 審查、正式機採用。模擬用的是假簽核，只證明格式走得通。
- 倍數 15、25、30 沒有重新評估，只是沿用。
- 緯創、聯茂的 11 月公告列表是 11/21 取得，沒有查 11/21 之後的。
