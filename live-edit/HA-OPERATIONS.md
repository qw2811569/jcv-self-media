# 自媒體正式內容（self-media）HA 操作卡｜RS-73

給 HA 安裝、初始化、啟用 build、回退用。對應 Ops 契約 `tools/handoff/live-edit-ops-contract-20261203.md`（v1）與 OPS-54 的 `store.run_adapter`／`daily_sync`。P5 不提供網址、服務、token、launchd；這些都歸 Ops。

## 檔案

| 檔 | 用途 | 放哪 |
|---|---|---|
| `live-edit/adapter.py` | Ops 呼叫的 build 入口（stdin 一個 v1 JSON） | 受信任工具目錄（內容根外） |
| `live-edit/render.mjs` | 受信任 renderer（Playwright／Chromium） | 同上，adapter 旁邊 |
| `live-edit/fonts/` | 圖卡用 Gloock、IBM Plex Mono（OFL，附授權檔） | 同上 |
| `live-edit/init_live.py` | 初始化／檢查／收回對照 | 同上，HA 手動跑 |
| `live-edit/manifest.json` | 起版時從 `main` 取哪些檔 | 同上 |
| `live-edit/LIVE-GUIDE.md` | 內容地圖原稿；init 時複製成內容根的 `LIVE-GUIDE.md` | 內容根 |

## 1. 安裝受信任工具（HA）

照 OPS-54 `config.json.example` 的位置：

```bash
DEST=~/.local/share/jcv-live-edit/adapters/self-media
git clone --no-checkout https://github.com/qw2811569/jcv-self-media.git "$DEST"
git -C "$DEST" checkout --detach <已審 main SHA>
cd "$DEST" && npm ci --ignore-scripts
/opt/homebrew/bin/python3 -B "$DEST/live-edit/adapter.py" --selfcheck   # 要 "ok": true
/opt/homebrew/bin/python3 -B "$DEST/live-edit/adapter.py" --list-targets
```

- `$DEST` 不得在內容根裡，連接器也不得可寫；adapter 會拒絕重疊（`bad_content_root`）。
- Node 不靠 PATH（Ops 給的 PATH 是 `/opt/homebrew/bin:/usr/bin:/bin`，mac-mini 那裡沒有 node），依序找 `/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin/node`、`/opt/homebrew/bin/node`、`/usr/bin/node`。nvm 換版本時要改 `NODE_CANDIDATES` 走 PR。
- Chromium 用 `~/Library/Caches/ms-playwright`（Playwright 1.62.1 對應的 `chromium_headless_shell-1234` 已在）。缺的話 `npx playwright install chromium`（這步要連網，HA 決定）。
- 圖卡的 Noto Serif TC／Noto Sans TC 改用本機字型：`~/Library/Fonts/SourceHanSerifTC-Bold.otf`、`-Heavy.otf`、`NotoSansTC-VariableFont_wght.ttf`。`--selfcheck` 會列出找不找得到。

## 2. 初始化正式內容根（HA，一次）

```bash
T=~/.local/share/jcv-live-edit/adapters/self-media/live-edit
SRC=/Volumes/JCV-Projects/app/jcv-self-media        # 只讀 Git 物件，不 checkout、不改 main
git -C "$SRC" fetch origin
SHA=$(git -C "$SRC" rev-parse origin/main)           # 釘住這個 SHA，記進收據
python3 "$T/init_live.py" plan --source-repo "$SRC" --ref "$SHA" --main-ref origin/main
python3 "$T/init_live.py" init --source-repo "$SRC" --ref "$SHA" --main-ref origin/main --expect-sha "$SHA" \
  --content-root ~/app/jcv-live/self-media --receipt /Volumes/JCV-Projects/tools/prod-requests/self-media-live-init-receipt.json
python3 "$T/init_live.py" verify --content-root ~/app/jcv-live/self-media --remote https://github.com/qw2811569/jcv-self-media.git
```

- 內容根已有任何檔 → `content_root_not_empty`，什麼都不寫。遠端已有 `live` 而又給了 `--push-remote` → `remote_live_exists`，不覆蓋、不 force。
- 結果是獨立 Git：分支 `live`、單一根提交，提交訊息帶 `Source-Repo: self-media`、`Source-Main: <SHA>`、`Live-Manifest: v1 sha256:…`。和 `main` 沒有共同歷史，所以推上去不會變成「刪掉其他 main 檔」的 diff；開發端誤 merge 會被 Git 以 unrelated histories 擋下。
- 首推建議交給 Ops 日同步（`self-media.allow_create_live: true` 只開第一次，推完改回 `false`），不另排程。也可在 init 加 `--push-remote <remote>`，只在遠端沒有 `live` 時建立分支。
- 收據 JSON 列每個檔的 `source_path → live_path`、blob、bytes 和排除原因；這張對照表是私有的，**不等於公開授權**。

### 首版範圍（manifest v1，main `157ca1f` 實測）

帶 161 檔、約 109 MB（都是 main 上已有的 blob，推 `live` 不會重傳）：報告來源 `report.html`、圖卡來源 `social/post.html`、`assets/` 圖與字型、成品 `exports/*.pdf|png|txt|html`、`social/*.png`、研究底稿 `corpus/*.md`、DCF `*.xlsx`、`stock-reports/*/*.md`、`feigu/`、`legacy/` 存檔、`report-workflow-system.md`。

不帶 923 檔：程式 149（`render.mjs`、`build_*.py`、`render-lab.py`…）、模板 3（`*.template.html`）、控制檔 5（`.gitignore`）、研究原始資料 762（`corpus/pipeline|receipts|market-wide|evidence-closure|sep-dec-outlook|admission/`）、未列 4（兩份 `MIGRATION-RECEIPT.json`、8/10 的 `sector_*.json`）。`podcast/`、`lecture/`、`research/` 整個不帶。

## 3. Ops 設定（HA 填進 `~/.config/jcv-live-edit/config.json`）

```json
"self-media": {
  "root": "~/app/jcv-live/self-media",
  "public": false,
  "adapter_python": "/opt/homebrew/bin/python3",
  "adapter": "~/.local/share/jcv-live-edit/adapters/self-media/live-edit/adapter.py",
  "adapter_timeout": 900,
  "targets": {"build": ["wafer-report", "wafer-social", "ase-3711-report", "innolux-3481-report", "sanjirui-6862-report", "power-inductor-sector-report"]}
}
```

## 4. build 契約

- stdin：`{"version":1,"op":"build","target":"<ID>","content_root":"<絕對路徑>"}`，多一個鍵都拒絕。
- 成功：exit 0，`{"ok":true,"artifacts":[內容根相對路徑…],"public_paths":[]}`。
- 失敗：exit 2（請求錯）或 1（產生失敗），`{"ok":false,"error":"<碼>"}`；stderr 最多一行短說明。碼：`bad_request`、`unsupported_version`、`op_not_supported`（publish／qr）、`unknown_target`、`bad_content_root`、`path_outside_root`、`missing_input`、`toolchain_missing`、`font_missing`、`qa_failed`、`page_count_mismatch`、`render_failed`、`render_timeout`、`output_blocked`、`install_failed`、`internal_error`。
- 失敗不動舊成品：先輸出到內容根外暫存，PNG 尺寸、張數、PDF 頁數都對才搬進內容根。
- 不執行內容根裡的任何程式。renderer 用假網域 `http://jcv-live.invalid/` 自己回應請求，只回同案資料夾內的檔（realpath 再核），外部網址一律擋；Chromium 另指向不存在的 proxy，頁面 JavaScript 關閉。

| target | 種類 | 來源 | 成品 | 取代的原產生器 | 實測 |
|---|---|---|---|---|---|
| `wafer-report` | 族群 | 7/19 `report.html` | 12 張 `exports/page-01…09.png`、`page-010…012.png`＋向量 PDF | `render.mjs` | 合成根通過 |
| `wafer-social` | 圖卡 | 7/19 `social/post.html` | `social/post-01…05.png` | `social/render-post.mjs` | 合成根通過 |
| `ase-3711-report` | 個股 | 7/20 `report.html` | `exports/page-01…12.png`＋點陣 PDF | `render.mjs` | 合成根通過 |
| `innolux-3481-report` | 個股 | 7/22 `report.html` | 同上 | `render.mjs` | 合成根通過 |
| `sanjirui-6862-report` | 個股 | 8/09 `report.html` | 同上，向量 PDF | `render.mjs` | 合成根通過 |
| `power-inductor-sector-report` | 族群 | 8/10 `report.html` | 同上，向量 PDF | `render.mjs` | 合成根通過 |

不支援 build（只存檔，可照常編輯、搬移、刪除）：9/15 `exports/valuation-lab.html`（原 `render-lab.py` 由模板＋`corpus/pipeline/data-lock.json` 產生，兩者都不帶；頁內連到 `corpus/pipeline` 的連結在正式根會斷）、`feigu/`（只有 PDF／JPG，沒有來源稿）、`legacy/`。

### 和原產生器的差異（都已實測）

- 8/09、8/10 原本 `build_report_6862.py`／`build_sector_report.py` 會用模板＋pipeline JSON 重寫 `report.html`。正式根以改過的 `report.html` 為準，不跑模板，避免改稿被蓋回。
- 7/20、7/22 原本用 pdfkit 把 PNG 疊成 PDF，但 pdfkit 不在 `package.json`。改用同一顆 Chromium 把剛截的 PNG 排成 PDF，仍是點陣 PDF（實測 10.5 MB，原檔 10.7 MB）。若改成 `page.pdf()` 向量輸出，macOS 預覽會在封面標題後畫黑框、`55.43×` 的 `×` 消失，所以沒改。
- 7/19、8/09、8/10 照原本 `page.pdf()` 向量輸出。main 上現有的 8/09 PDF 在 macOS 預覽也有同樣的標題黑框，這是原產物就有的情況，本票沒修。
- `page-010.png` 這種檔名是 7/19 原 `render.mjs`（`page-0${i+1}`）的實際輸出，保留以覆寫同一批檔。
- 7/19 報告不做跑版檢查：現行封面與第 2 頁本來就超出 5–7px，原產生器也沒查。7/20、7/22 加上 8/09 原有的跑版檢查（現稿通過）。
- 圖卡原本從 Google Fonts 和 `~/.claude/skills/canvas-design/canvas-fonts/` 取字。正式環境不取外部內容、不讀內容根外的私人路徑：前者換成本機思源宋體／Noto Sans TC（同一套字），後者換成 `live-edit/fonts/` 的同名字型。實測與 main 上的 `post-01.png` 肉眼無差。
- 每次 build 的 PDF 內含時間戳，內容沒變也會產生新提交；PNG 輸出穩定（沒改的頁 bytes 相同）。

## 5. HA 實機驗收（待 HA，P5 未在正式機跑）

1. `--selfcheck` 回 `ok: true`。
2. 連接器 `guide` 回 `LIVE-GUIDE.md`。
3. Claude.ai、ChatGPT 各做一次：`replace` 改 `stock-reports/2026-07-20-ase-3711/report.html` 一句 → `build ase-3711-report` → 打開 `exports/日月光投控-3711-個股完整研究.pdf` 看到新字 → `undo` 兩步回原樣。
4. `build wafer-report`、`build wafer-social` 各一次，看 PNG／PDF 能開。
5. `publish`／`qr` 對 self-media 被拒；`init_live.py verify --remote …` 回 `fast-forward` 或 `up-to-date`。

## 6. 回退

- 停用 build：從 Ops 設定拿掉 `targets.build` 的 ID 或 `adapter`，重載連接器（Ops 操作卡）。
- 改壞內容：連接器 `undo`／`history`，或 `git -C ~/app/jcv-live/self-media revert <commit>`；都是新增提交，不改歷史。
- 初始化要重來（尚未推遠端時）：`mv ~/app/jcv-live/self-media ~/app/jcv-live/self-media.bak-$(date +%Y%m%d-%H%M)` 再跑 init。不要 `rm`。已推遠端就不要重 init，照現有 `live` 續用；要換起版基準交助理開票。
- 遠端 `live` 分歧：`verify` 回 `remote_diverged`、Ops 日同步告警時，本地提交保留，不 force，交助理處理。

## 7. 開發端收回改稿

```bash
git -C /Volumes/JCV-Projects/app/jcv-self-media fetch origin live:refs/remotes/origin/live
python3 live-edit/init_live.py diff --source-repo /Volumes/JCV-Projects/app/jcv-self-media --live-ref origin/live
```

只列映射路徑上的 `modified`、`deleted_in_live`、`added_in_live`，再由開發端開 PR 把需要的改動帶回 `main`。不要直接 merge `live`。
