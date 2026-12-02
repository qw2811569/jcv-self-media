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
/opt/homebrew/bin/python3 -B "$DEST/live-edit/adapter.py" --selfcheck   # 要 "ok": true（只代表下列相依檔在）
/opt/homebrew/bin/python3 -B "$DEST/live-edit/adapter.py" --list-targets
```

- `$DEST` 不得在內容根裡，連接器也不得可寫；adapter 會拒絕重疊（`bad_content_root`）。
- `--selfcheck` 只檢查：`render.mjs`、`node_modules/playwright`、node 執行檔、隨附字型、三個系統字型檔在不在。**不啟動 Chromium、不讀內容根**；Chromium 能不能跑、成品對不對，以第 5 節實際 build 為準。
- Node 不靠 PATH（OPS-54 給 adapter 的 PATH 固定 `/usr/bin:/bin`，裡面沒有 node），依序找 `/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin/node`、`/opt/homebrew/bin/node`、`/usr/bin/node`。nvm 換版本時要改 `NODE_CANDIDATES` 走 PR。
- Chromium 用 `~/Library/Caches/ms-playwright`（Playwright 1.62.1 對應的 `chromium_headless_shell-1234` 已在）。缺的話 `npx playwright install chromium`（這步要連網，HA 決定）。
- 圖卡的 Noto Serif TC／Noto Sans TC 改用本機字型：`~/Library/Fonts/SourceHanSerifTC-Bold.otf`、`-Heavy.otf`、`NotoSansTC-VariableFont_wght.ttf`。`--selfcheck` 會列出找不找得到。

## 2. 初始化正式內容根（HA，一次性，只在空目錄）

```bash
T=~/.local/share/jcv-live-edit/adapters/self-media/live-edit
SRC=/Volumes/JCV-Projects/app/jcv-self-media        # 只讀 Git 物件，不 checkout、不改 main
git -C "$SRC" fetch origin
SHA=$(git -C "$SRC" rev-parse origin/main)           # 釘住這個 SHA，記進收據
python3 "$T/init_live.py" plan --source-repo "$SRC" --ref "$SHA" --main-ref origin/main
python3 "$T/init_live.py" init --source-repo "$SRC" --ref "$SHA" --main-ref origin/main --expect-sha "$SHA" \
  --content-root ~/app/jcv-live/self-media --receipt /Volumes/JCV-Projects/tools/prod-requests/self-media-live-init-receipt.json
python3 "$T/init_live.py" verify --content-root ~/app/jcv-live/self-media --source-repo "$SRC" --approved-sha "$SHA"   # 要 "local_root_tree": "match"
```

- **init 不推任何遠端。** 正式首推只走第 3 節 Ops 日同步（專用 remote、`PRIVATE` 檢查、一次性 `allow_create_live`）。`--test-bare-remote` 只接受本機 bare repo 絕對路徑，URL、`host:path`、非 bare 一律回 `test_remote_only`，只給隔離測試。
- 一次性：內容根已有任何檔 → `content_root_not_empty`，什麼都不寫。內容根本身或上層經過 symlink → `bad_content_root`。收據不得落在來源 repo、工具目錄或內容根，也不覆蓋既有檔（`bad_receipt_path`）。
- 重疊判斷用檔案系統身分：既有的部分逐段比 `(st_dev, st_ino)`（大小寫別名、Unicode 別名在不分大小寫的磁碟上是同一個 inode），尚未建立的末段以「不分大小寫＋NFC」保守比較。注意 mac-mini 系統碟不分大小寫，`/Volumes/JCV-Projects` 這顆 SSD 分大小寫。
- 首版 tree 不經 `git add`：從來源 SHA 取 blob、以 `--no-filters` 寫入並核對 blob 相同，再直接組 tree；git 在隔離設定下跑（不讀系統／全域設定、不吃 replace、關換行轉換與 hooks）。提交後再把 tree 的每條路徑與 blob 和「來源 SHA＋受信任 manifest＋受信任 guide」重算的結果比一次。
- 根提交帶 `Source-Repo: self-media`、`Source-Main: <SHA>`、`Live-Manifest: v1 sha256:…`、`Live-Guide: <blob>`。`verify` 的期望值由 HA 給的 `--approved-sha`（init 收據的 `source_main`，記在 prod-requests）重算，**不採根提交自己的標記**：標記不是核准 SHA 回 `source_not_approved`；標記對但 tree 不符回 `tree_mismatch`。只核根提交，之後的合法改稿不影響。要用同一版工具核（manifest／guide 換過回 `manifest_changed`／`guide_changed`）。
- 和 `main` 沒有共同歷史，推上去不會變成「刪掉其他 main 檔」的 diff；開發端誤 merge 會被 Git 以 unrelated histories 擋下。
- 收據 JSON 列每個檔的 `source_path → live_path`、blob、bytes 和排除原因；這張對照表是私有的，**不等於公開授權**。

### 首版範圍（manifest v1，main `157ca1f` 實測）

帶 161 檔、約 109 MB（都是 main 上已有的 blob，推 `live` 不會重傳）：報告來源 `report.html`、圖卡來源 `social/post.html`、`assets/` 圖與字型、成品 `exports/*.pdf|png|txt|html`、`social/*.png`、研究底稿 `corpus/*.md`、DCF `*.xlsx`、`stock-reports/*/*.md`、`feigu/`、`legacy/` 存檔、`report-workflow-system.md`。

不帶 923 檔：程式 149（`render.mjs`、`build_*.py`、`render-lab.py`…）、模板 3（`*.template.html`）、控制檔 5（`.gitignore`）、研究原始資料 762（`corpus/pipeline|receipts|market-wide|evidence-closure|sep-dec-outlook|admission/`）、未列 4（兩份 `MIGRATION-RECEIPT.json`、8/10 的 `sector_*.json`）。`podcast/`、`lecture/`、`research/` 整個不帶。

## 3. Ops 設定與首推（HA 填 `~/.config/jcv-live-edit/config.json`，照 OPS-54 操作卡第 4、6 節）

```json
"repos": {
  "self-media": {
    "root": "~/app/jcv-live/self-media",
    "public": false,
    "adapter_python": "/opt/homebrew/bin/python3",
    "adapter": "~/.local/share/jcv-live-edit/adapters/self-media/live-edit/adapter.py",
    "adapter_timeout": 900,
    "adapter_path_env": "/usr/bin:/bin",
    "targets": {"build": ["wafer-report", "wafer-social", "ase-3711-report", "innolux-3481-report", "sanjirui-6862-report", "power-inductor-sector-report"]}
  }
},
"sync": {"repos": {
  "self-media": {
    "enabled": false,
    "remote_name": "live-github",
    "remote_url": "https://github.com/qw2811569/jcv-self-media.git",
    "github_repo": "qw2811569/jcv-self-media",
    "allow_create_live": false,
    "exclude_globs": []
  }
}}
```

首推（確認 mapping、私有後才做）：

1. 和助理確認目的 repo 是 `qw2811569/jcv-self-media`、`gh repo view qw2811569/jcv-self-media --json visibility` 回 `PRIVATE`、遠端沒有 `live`（有就停，不覆蓋）。
2. `git -C ~/app/jcv-live/self-media remote add live-github https://github.com/qw2811569/jcv-self-media.git`（與 `remote_url` 一字不差，不設 `pushurl`）。
3. 暫設 `allow_create_live: true`、`enabled: true`，手動跑 `python3 -B "$APP/daily_sync.py" --config "$CONF/config.json" --repo self-media`，結果 `pushed` 才算好。
4. 立刻把 `allow_create_live` 改回 `false`；之後只有 fast-forward。告警代碼見 OPS-54 操作卡第 6 節，一律保留本地提交、不推、不刪。
5. `python3 "$T/init_live.py" verify --content-root ~/app/jcv-live/self-media --source-repo "$SRC" --approved-sha "$SHA" --ops-config "$CONF/config.json"`：
   - `local_root_tree: match` 只代表本地根提交符合核准 SHA。
   - `remote_live.status: verified`（`relation: up-to-date`，`sha` 等於本地 HEAD）才代表遠端 live 已核。它照 Ops 的同一組前提：內容 git 的 `live-github` URL 與 config 一字不差、沒有 `pushurl`、協定在允許清單、`visibility_command` 回 `PRIVATE`，再 `ls-remote` 讀 `refs/heads/live`。不 fetch、不推、不碰來源 repo。
   - 這一步用 HA 平常的 git 環境（credential helper 照常），工具不讀、不印憑證；其他 git 操作都在隔離設定下。
   - 任何一步查不到都回非零與原因：`mapping_unclear`、`mapping_mismatch`、`visibility_unknown`、`remote_not_private`、`remote_unreachable`、`live_missing`、`remote_commit_unknown`、`diverged`，不算成功。

## 4. build 契約

- stdin：`{"version":1,"op":"build","target":"<ID>","content_root":"<絕對路徑>"}`，多一個鍵都拒絕。
- 成功：exit 0，`{"ok":true,"artifacts":[內容根相對路徑…],"public_paths":[]}`。
- 失敗：exit 2（請求錯）或 1（產生失敗），`{"ok":false,"error":"<碼>"}`；stderr 最多一行短說明。碼：`bad_request`、`unsupported_version`、`op_not_supported`（publish／qr）、`unknown_target`、`bad_content_root`、`path_outside_root`、`missing_input`、`resource_missing`、`toolchain_missing`、`font_missing`、`qa_failed`、`page_count_mismatch`、`render_failed`、`render_timeout`、`output_blocked`、`install_failed`、`install_rollback_failed`、`install_cleanup_failed`、`page_mapping_mismatch`、`internal_error`。
- 路徑固定：每個 target 的案資料夾、來源 HTML、輸出資料夾都是寫死的相對路徑，從內容根逐段 `lstat`，任何一段是 symlink 就回 `path_outside_root`（案資料夾也不能指到別案）。輸出位置是檔案或連結回 `output_blocked`。
- 成品檢查在安裝前：同案以外、外部網址、找不到的資源一律 `resource_missing`；`<img>` 與 CSS 背景圖都要能解碼；字型（`font_missing`）掃每個有文字的元素實際用到的 family＋字重，對照 adapter 內的受信任 face 清單：圖卡 `Noto Serif TC` 只有 700、900 兩個 face，用到哪個就要那個 face 已載入（缺 700 時不能拿 900 或替代字頂）；`Noto Sans TC` 是可變字型 100–900；Gloock、PlexMono、PlexMonoB 是單一 face（`.pn small` 繼承 900 時本來就由 PlexMono 合成粗體）。清單外的網頁字型也算失敗。
- 向量 PDF（7/19、8/09、8/10）：截圖前先在列印版面核「稿件第 i 頁正好在第 i 張列印頁」——每個 `.page` 頂端在 i×1527px、高 1527px，`.page` 以外沒有內容撐長版面，不符回 `page_mapping_mismatch`；PDF 完整輸出、不設頁碼範圍，adapter 再核實際頁數＝12。點陣 PDF（7/20、7/22）由逐頁 PNG 排成，一頁對一張。
- 失敗不動舊成品：先輸出到內容根外暫存，全部檢查過才安裝。安裝時先排他建立暫存檔（隨機名、`O_EXCL|O_NOFOLLOW`），舊檔先改名備份再換上；任一步失敗就還原已換的舊檔、刪掉新加的檔、移除本次新建的輸出資料夾。輸出資料夾不在時，失敗不會留下空資料夾。
- 安裝失敗的三種結果：
  - `install_failed`：已確認回到 build 前。
  - `install_rollback_failed`：回退本身也有步驟失敗，**不宣稱已還原**。舊版留在同資料夾的 `.live-edit-tmp-*-bak-<檔名>`，逐檔狀態（`restored`／`restore_failed`／`remove_failed`／`not_installed`）與殘留暫存寫在 `.live-edit-tmp-*-recovery.json`；寫不出來時 stderr 標 `recovery=unwritten`。
  - `install_cleanup_failed`：新成品都已換上，只是舊版備份刪不掉。
- 經 OPS-54 呼叫時（正常路徑）：任何失敗 Ops 都會 `git reset --hard` 回交易起點並 `git clean`，所有成品都是已提交檔，會回到上一個 commit 的版本；恢復收據與備份屬未追蹤檔，也會被清掉。Ops 回不去時會凍結該 repo（`repo_needs_attention`），HA 照 Ops 操作卡處理。
- 直接呼叫 adapter（HA 手動）遇到 `install_rollback_failed`：先 `git -C ~/app/jcv-live/self-media status` 看哪些成品被改或刪，`git checkout -- <路徑>` 從上一個 commit 取回；或照 recovery JSON 把 `restore_failed` 那列的備份檔 `mv` 回原名。處理完刪掉 `.live-edit-tmp-*`。不保證磁碟本身壞掉時還能還原。
- 不執行內容根裡的任何程式。renderer 用假網域 `http://jcv-live.invalid/` 自己回應請求，只回同案資料夾內的檔（realpath 再核）；Chromium 另指向不存在的 proxy，頁面 JavaScript 關閉。

逐項執行收據（固定 head、mac-mini 本機、Ops 式呼叫）：`.tmp/RS-73/targets/<target>.json`，彙整在 PR 說明。

| target | 種類 | 來源 | 成品 | 取代的原產生器 | 實測 |
|---|---|---|---|---|---|
| `wafer-report` | 族群 | 7/19 `report.html` | 12 張 `exports/page-01…09.png`、`page-010…012.png`＋向量 PDF | `render.mjs` | 見收據 |
| `wafer-social` | 圖卡 | 7/19 `social/post.html` | `social/post-01…05.png` | `social/render-post.mjs` | 見收據 |
| `ase-3711-report` | 個股 | 7/20 `report.html` | `exports/page-01…12.png`＋點陣 PDF | `render.mjs` | 見收據 |
| `innolux-3481-report` | 個股 | 7/22 `report.html` | 同上 | `render.mjs` | 見收據 |
| `sanjirui-6862-report` | 個股 | 8/09 `report.html` | 同上，向量 PDF | `render.mjs` | 見收據 |
| `power-inductor-sector-report` | 族群 | 8/10 `report.html` | 同上，向量 PDF | `render.mjs` | 見收據 |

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

1. `--selfcheck` 回 `ok: true`（只代表相依檔在）。
2. 連接器 `guide self-media` 回 `LIVE-GUIDE.md`。
3. Claude.ai、ChatGPT 各做一次：
   1. `replace` 改 `stock-reports/2026-07-20-ase-3711/report.html` 一句，記下這筆 commit（`history` 看得到，記為 R）。
   2. `build ase-3711-report`，回 13 個相對路徑、`public_paths` 空；記下 build commit（訊息 `live-edit: build ase-3711-report`，記為 B）。
   3. 連接器的 `read` 不讀二進位檔：HA 在 mac-mini 本機開檔確認，`open ~/app/jcv-live/self-media/stock-reports/2026-07-20-ase-3711/exports/日月光投控-3711-個股完整研究.pdf`（12 頁、封面看到新字）與 `exports/page-01.png`。
   4. 依序回退：先 `undo` B，再 `undo` R（或 `git revert B` 後 `git revert R`），確認 `report.html` 與成品回到改前內容，`git log` 多兩筆 revert／restore，舊提交都還在。
4. 其餘 5 個 target 各 `build` 一次，HA 本機開 PDF／PNG：報告 12 張 PNG＋1 份 12 頁 PDF，圖卡 5 張 PNG。
5. `publish`／`qr` 對 self-media 被拒；`verify --approved-sha … --ops-config …` 回 `local_root_tree: match` 與 `remote_live.status: verified`。

## 6. 回退

- 停用 build：從 `config.json` 的 `repos.self-media.targets.build` 拿掉 ID（或整個清空），`python3 -B "$APP/deploy.py" check-config "$CONF/config.json"` 要 OK，再 `launchctl kickstart -k gui/$(id -u)/com.jcv.live-edit.mcp` 重載 MCP 服務。要連 adapter 一起撤，另外拿掉 `adapter`，同樣重載 `com.jcv.live-edit.mcp`。router（`com.jcv.live-edit.router`）不涉及自媒體，不用動。
- 改壞內容：連接器 `undo`／`history`，或 `git -C ~/app/jcv-live/self-media revert <commit>`；都是新增提交，不改歷史。改稿＋build 要倒著退：先 build，再 replace。
- 初始化要重來（遠端還沒有 `live` 時）：`mv ~/app/jcv-live/self-media ~/app/jcv-live/self-media.bak-$(date +%Y%m%d-%H%M)` 再跑 init。不要 `rm`。已推遠端就不要重 init，照現有 `live` 續用；要換起版基準交助理開票。
- 停日同步：`sync.repos.self-media.enabled: false`。遠端 `live` 分歧（`verify` 的 `remote_live` 回 `diverged`／`remote_commit_unknown`、Ops 告警 `diverged`）時，本地提交保留，不 force，交助理處理。

## 7. 開發端收回改稿

```bash
git -C /Volumes/JCV-Projects/app/jcv-self-media fetch origin live:refs/remotes/origin/live
python3 live-edit/init_live.py diff --source-repo /Volumes/JCV-Projects/app/jcv-self-media --live-ref origin/live --approved-sha <init 收據的 source_main>
```

只列映射路徑上的 `modified`、`deleted_in_live`、`added_in_live`，再由開發端開 PR 把需要的改動帶回 `main`。不要直接 merge `live`。
