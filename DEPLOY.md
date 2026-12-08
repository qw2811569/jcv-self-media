# W2-3a 部署操作卡：自媒體正式路徑與工具鏈切換（`jcv-self-media`）

本文件供 mac-mini Home Assistant（HA）於本 PR 合併至 `main` 後執行實機換版與驗收。所有操作不碰真實憑證內容、不新增套件、不新增 launchd 排程、不修改系統設定。

---

## 1. 變更範圍與相依說明

### 本單涵蓋（W2-3a）
- `live-edit/adapter.py`：`NODE_CANDIDATES` 移除個人 nvm 路徑，改優先讀取環境變數 `LIVE_EDIT_NODE`（相容舊名 `JCV_LIVE_NODE`），預設改指 `/Volumes/JCV-Projects/runtime/_toolchains/node-v24.13.1/bin/node`，次選 `/opt/homebrew/opt/node@24/bin/node`、`/opt/homebrew/bin/node`、`/usr/bin/node`。
- `live-edit/init_live.py` 與 `live-edit/HA-OPERATIONS.md`：`init`／`verify` 的 `--content-root` 預設改為 `/Volumes/JCV-Projects/runtime/live-edit/content/self-media`（可用 `JCV_LIVE_CONTENT_ROOT` 覆寫），且 `verify` 同樣對 `--content-root` 執行不可經過 symlink 檢查（`bad_content_root`）。**不更動 `live-edit/manifest.json` 與 `live-edit/LIVE-GUIDE.md`**，確保既有 12/3 起版根提交 `4215baa728bd185308490cd39aa1482b21d8337e` 驗證相容。
- `research/relay/`（`relay.py`、`relaylib/prices.py`、`README.md`、`tests/`）與 `docs/maintenance.md`：移除舊 Linux 開發機硬碼與對外層工具金鑰注入的依賴，改為讀取 `0600` 憑證檔中的 `FINMIND_TOKEN`（支援 `--finmind-env-file`、`RELAY_FINMIND_ENV_FILE`、`FINMIND_ENV_FILE`、預設 `~/.config/jcv-self-media/finmind.env`，並拒絕 symlink、非本人擁有或群組／其他可讀寫權限）；`pin-map` 與測試預設路徑改指 `/Volumes/JCV-Projects/app/...`（可由 `RS_P4_REPO`、`RELAY_P1_REPO`、`RELAY_PACKET_GLOB` 覆寫）。
- `research/scripts/research/check_p4_handoff.py` 與 `research/docs/imap/p4-handoff-gate.md`：預設 `jcv-courses` 路徑改為優先讀 `RS_P4_REPO`，否則依序探測 `/Volumes/JCV-Projects/app/jcv-courses` 與相鄰 `jcv-courses` checkout。

### 不在本單範圍
- **W2-3b**（`jcv-ops` 內的 `imap-backup` 搬入 `runtime/`）由另張工單處理。
- **W2-9**（`jcv-courses` IMAP 三排程對齊單一 release 與 `_toolchains` Node）併入 2027 跨年續期執行。

### 跨工單相依
- **W2-1（建議前置）**：須先在 mac-mini 建立 `/Volumes/JCV-Projects/runtime/_toolchains/node-v24.13.1/bin/node`。本單程式碼可在 W2-1 之後立即換版；若尚未建立 `_toolchains`，`adapter.py` 會暫時退回 `/opt/homebrew/opt/node@24/bin/node` 或 `/opt/homebrew/bin/node`（若已安裝）。
- **W2-2（非阻斷，後續連動）**：待 `ops-app` 的 `store.py` 支援 `adapter_env` 白名單後，可在 `~/.config/jcv-live-edit/config.json` 的 `repos.self-media` 補入 `adapter_env`（顯式傳入 `LIVE_EDIT_NODE` 與 `PLAYWRIGHT_BROWSERS_PATH`）。在此之前，`adapter.py` 已可透過 `NODE_CANDIDATES` 直接使用 `/Volumes/JCV-Projects/runtime/_toolchains/node-v24.13.1/bin/node`。

---

## 2. 前置檢查（mac-mini 唯讀確認）

在 `set -euo pipefail` 新 shell 設定共用變數（不直接執行任何變更）：

```bash
set -euo pipefail
LE=/Volumes/JCV-Projects/runtime/live-edit
ROOT="$LE/content/self-media"
DEST="$LE/selfmedia-adapters/self-media"
APP="$LE/ops-app"
CONF="$HOME/.config/jcv-live-edit"
NODE_BIN=/Volumes/JCV-Projects/runtime/_toolchains/node-v24.13.1/bin/node
```

1. **SSD 掛載與工具鏈版本**：
   - 確認 `/Volumes/JCV-Projects` 已掛載且可讀寫。
   - 執行 `"$NODE_BIN" -v`，必須回傳 `v24.13.1` 且為一般可執行檔。
2. **唯讀檢查 Ops 設定（不印秘密值）**：
   - 檢查 `"$CONF/config.json"` 中 `repos.self-media.root` 是否為 `"/Volumes/JCV-Projects/runtime/live-edit/content/self-media"`、`adapter` 是否為 `"/Volumes/JCV-Projects/runtime/live-edit/selfmedia-adapters/self-media/live-edit/adapter.py"`。
   - 確認 `launchctl print "gui/$(id -u)/com.jcv.live-edit.mcp"` 狀態正常，且當前無進行中的 build。
3. **檢查內容根狀態與路徑純淨度**：
   - 確認 `"$ROOT"` 存在且 `python3 -c 'import os,sys; p=sys.argv[1]; assert os.path.realpath(p)==p' "$ROOT"` 通過（上層與本身皆無 symlink）。
   - 確認 `git -C "$ROOT" status --porcelain --untracked-files=all` 無輸出、無殘留 `.live-edit-tmp-*`。
   - 確認 `git -C "$ROOT" config --local --get core.ignorecase` 為 `false`。
   - 確認 `"$DEST"` 狀態乾淨：`git -C "$DEST" rev-parse HEAD`、`git -C "$DEST" status --porcelain --untracked-files=all` 無輸出。
4. **檢查 0600 FinMind 憑證檔（只檢查權限與擁有者，不讀、不印內容）**：
   - 決定使用既有 `~/.config/jcv-courses/imap.env`（若兩者共用 `FINMIND_TOKEN`）或建立獨立的 `~/.config/jcv-self-media/finmind.env`（僅含鍵名 `FINMIND_TOKEN`）。
   - 確認該檔為一般檔案（非 symlink）、擁有者為執行帳號、權限為 `0600`（`stat -f '%Sp %u' <檔案>`）。

---

## 3. 備份

1. **備份 Ops 設定（保留權限）**：
   ```bash
   BACKUP_CFG="$CONF/config.json.bak-w2-3a-$(date +%Y%m%d%H%M%S)"
   cp -p "$CONF/config.json" "$BACKUP_CFG"
   chmod 600 "$BACKUP_CFG"
   ```
2. **記下換版前 SHA（供秒級回退）**：
   ```bash
   DEST_BEFORE=$(git -C "$DEST" rev-parse HEAD)
   ROOT_BEFORE=$(git -C "$ROOT" rev-parse HEAD)
   printf 'DEST_BEFORE=%s\nROOT_BEFORE=%s\n' "$DEST_BEFORE" "$ROOT_BEFORE"
   ```
   （預期 `DEST_BEFORE` 為 `6dcc8c7314f3956052d506ef80df23de1c1d3539`。）
3. **若實機內碟尚存舊版內容根目錄**：
   - 絕對不可直接刪除；以 `mv` 改名保留於旁側（例如加上 `.bak-w2-3a-$(date +%Y%m%d)` 後綴），確保可即時回移。

---

## 4. 換版步驟

1. **更新 `$DEST` 受信任工具目錄至已合併的 `main` SHA**：
   ```bash
   TARGET_SHA='<本 PR 合併至 main 後的完整 40 碼 SHA>'
   git -C "$DEST" fetch origin main
   git -C "$DEST" checkout --detach "$TARGET_SHA"
   cd "$DEST"
   npm ci --ignore-scripts
   ```
   （若 `npm ci` 需要暫時指定正式 Node，可在執行時將 `/Volumes/JCV-Projects/runtime/_toolchains/node-v24.13.1/bin` 置於 `PATH` 最前。）
2. **確認或搬移內容根至 `/Volumes/JCV-Projects/runtime/live-edit/content/self-media`**：
   - 若 `$ROOT` 已在 SSD 且先前已初始化並有日常改稿 commit，保留原樣不動，僅核對 `core.ignorecase=false` 與 `realpath` 一致。
   - 若實機仍有尚未搬入 SSD 的內容根，先停下所有寫入，將原目錄以 `mv` 改名備份、再搬移至 `"$ROOT"`，確認非 symlink、無殘留 `.live-edit-tmp-*`，且 `init_live.py verify` 通過後再繼續。
3. **檢查並更新 Ops 設定與重載 MCP**：
   - 確認 `"$CONF/config.json"` 的 `repos.self-media.root` 與 `adapter` 指向 SSD 路徑。
   - （待 W2-2 `store.py` 支援 `adapter_env` 上線後）在 `repos.self-media` 加入 `adapter_env`：
     - `"LIVE_EDIT_NODE": "/Volumes/JCV-Projects/runtime/_toolchains/node-v24.13.1/bin/node"`
     - `"PLAYWRIGHT_BROWSERS_PATH": "/Volumes/JCV-Projects/cache/ms-playwright"`（須先確認該目錄內已有 Playwright `1.62.1` 對應的 `chromium_headless_shell-1234`，否則維持省略讓系統退回既有可用快取）。
   - 驗證設定檔並重載服務：
     ```bash
     /opt/homebrew/bin/python3 -B "$APP/deploy.py" check-config "$CONF/config.json"
     launchctl kickstart -k "gui/$(id -u)/com.jcv.live-edit.mcp"
     ```
4. **設定 `research/relay/` 與 `check_p4_handoff.py` 正式執行參數**：
   - 若獨立建立 `~/.config/jcv-self-media/finmind.env`，設定權限為 `0600` 並填入單行 `FINMIND_TOKEN=...`（不印內容、不進任何 repo）。
   - 若沿用 `~/.config/jcv-courses/imap.env`，執行 `relay.py resolve`／`trigger` 時帶入 `--finmind-env-file ~/.config/jcv-courses/imap.env` 或環境變數 `RELAY_FINMIND_ENV_FILE`。
   - 執行 P4 交件檢查時帶 `RS_P4_REPO=/Volumes/JCV-Projects/app/jcv-courses`（未設時程式亦會優先探測此路徑）。

---

## 5. 健康驗證（全部必過）

1. **工具鏈與目標清單**：
   ```bash
   /opt/homebrew/bin/python3 -B "$DEST/live-edit/adapter.py" --selfcheck
   /opt/homebrew/bin/python3 -B "$DEST/live-edit/adapter.py" --list-targets
   ```
   - `--selfcheck` 必須回傳 `{"ok": true, ...}`，且 `checks.node` 為 `"/Volumes/JCV-Projects/runtime/_toolchains/node-v24.13.1/bin/node"`。
   - `--list-targets` 必須回傳 6 個 target。
2. **內容根完整性驗證（測試預設 `--content-root`）**：
   ```bash
   /opt/homebrew/bin/python3 -B "$DEST/live-edit/init_live.py" verify \
     --source-repo /Volumes/JCV-Projects/app/jcv-self-media \
     --approved-sha 6dcc8c7314f3956052d506ef80df23de1c1d3539
   ```
   - 必須回傳 `"ok": true` 與 `"local_root_tree": "match"`。
3. **repo 測試與研究閘門實機驗收**：
   ```bash
   cd "$DEST"
   PATH="/Volumes/JCV-Projects/runtime/_toolchains/node-v24.13.1/bin:$PATH" npm test
   PATH="/Volumes/JCV-Projects/runtime/_toolchains/node-v24.13.1/bin:$PATH" RS_P4_REPO=/Volumes/JCV-Projects/app/jcv-courses RS_P4_GATE_REQUIRE_REAL=1 npm run verify:research
   PATH="/Volumes/JCV-Projects/runtime/_toolchains/node-v24.13.1/bin:$PATH" npm run check:biaotai-round6
   ```
   - 三者皆須 exit 0（含 `RealP4GateTests` 真實 P4 schema 差分測試，不可被 skip）。
4. **`live-edit` 6 個 target 實機 build 與 undo 驗收（對齊 `live-edit/HA-OPERATIONS.md §5`）**：
   - 於約定專屬時段，逐一核對前後 commit SHA 並執行 6 個 target（`wafer-report`、`wafer-social`、`ase-3711-report`、`innolux-3481-report`、`sanjirui-6862-report`、`power-inductor-sector-report`）。
   - 確認 3 份向量 PDF（7/19、8/09、8/10）12/12 頁無空白、PNG 張數與尺寸相符、`public_paths` 為空。
   - 確認 `publish` 與 `qr` 對 `self-media` 仍遭拒絕。
   - 完成至少一輪「改稿 → `build ase-3711-report` → 雙步 `undo` → `HA-OPERATIONS.md §5` 步驟 7 驗證印出 `UNDO_OK`」。
   - 將實測收據填入 prod-request 紀錄檔尾端（僅白名單欄位，不貼私人內文或網址）。
5. **`research/relay/` 無外層金鑰工具實機驗證**：
   - 確認權限錯（`0644` 暫存測試檔）回 `finmind_env_file_unsafe`（exit 2）；確認使用 0600 憑證檔跑 `relay.py resolve` 與 `test:research-relay` 通過。

---

## 6. 回退步驟

若換版後 `--selfcheck`、`verify`、`check-config` 或任一 target build 失敗：

1. **停手並保留現場**：不再發新的 build，保留所有 `.live-edit-tmp-*` 與 recovery JSON，記錄第一個錯誤碼與當前 SHA。
2. **切回舊版工具與設定**：
   ```bash
   git -C "$DEST" checkout --detach "$DEST_BEFORE"
   cd "$DEST"
   npm ci --ignore-scripts
   cp -p "$BACKUP_CFG" "$CONF/config.json"   # 若已新開 shell，請改填第 3 節記下的單一備份檔路徑
   /opt/homebrew/bin/python3 -B "$APP/deploy.py" check-config "$CONF/config.json"
   launchctl kickstart -k "gui/$(id -u)/com.jcv.live-edit.mcp"
   ```
3. **若本次曾搬移內容根目錄**：將改名保留的 `.bak-w2-3a-*` 目錄移回原位，確認 `realpath` 一致與 `git -C "$ROOT" status --porcelain` 乾淨。
4. **日常改稿內容錯誤**：不走程式退版，依 `live-edit/HA-OPERATIONS.md §6` 使用連接器 `undo` 或 `git -C "$ROOT" revert --no-edit <commit>`。

---

## 7. 自然驗收窗

- **排程與操作避險窗**：
  - 避開 **平日 15:00–23:00** 與 **每日 00:05**（IMAP producer / ledger-close 排程窗）。
  - 避開 **週三、週五 Podcast 放料窗**（依 `HA-OPERATIONS.md §5`，優先排於週一、二、四 **16:31 後** 之專屬時段，避免與其他正式作業爭鎖）。
- **觀察期與結案條件**：
  - 換版後 7 天內觀察 `com.jcv.live-edit.mcp` 無非預期重啟或 `toolchain_missing` 錯誤。
  - 完成至少 1 次日常改稿＋`build`＋`undo` 全流程（包含補齊 `HA-OPERATIONS.md §5` 尚缺之雙端／`qr` 拒收實機紀錄），確認與舊版行為一致即完成驗收。
