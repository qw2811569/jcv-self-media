# 自媒體正式內容（self-media）HA 操作卡｜RS-73

給 HA 安裝、初始化、啟用 build、回退用。對應 Ops 契約 `tools/handoff/live-edit-ops-contract-20261203.md`（v1）與 OPS-54 的 `store.run_adapter`。P5 不提供網址、服務、token、launchd；這些都歸 Ops。

**本版只留本機 commit（12/3 HA 裁決）**：不做 GitHub `live` 首推、不開日同步、不排程。每次修改由連接器在 `/Volumes/JCV-Projects/runtime/live-edit/content/self-media` 留本機 Git commit；開發端需要時照第 7 節依映射手動取回。舊版說明裡的 `verify --remote`、`verify --ops-config` 遠端查證**不是上線前置**，本版不用。

## 0. 路徑（12/3 起，Mac mini 內碟不放任何 repo 的東西）

正式路徑以 `tools/prod-requests/jcv-self-media-RS-73-private-live-edit.md`「12/3 路徑已搬到 SSD」為準。本卡命令一律用下列變數；舊版的 `~/app/jcv-live/self-media`、`~/.local/share/jcv-live-edit/adapters/self-media` 已停用（內碟舊副本已刪），不要再照舊命令裝回內碟。

```bash
LE=/Volumes/JCV-Projects/runtime/live-edit
ROOT=$LE/content/self-media                    # 自媒體正式內容根（內容 git）
DEST=$LE/selfmedia-adapters/self-media         # 自媒體受信工具（repo clone，內容根外）
APP=$LE/ops-app                                # Ops router／MCP 程式（deploy.py 在這）
CONF=~/.config/jcv-live-edit                   # Ops 設定，留內碟（見下）
```

**每段命令都在 `set -euo pipefail` 的新 shell 裡先貼上面變數再跑**；`git -C ""` 會落到目前目錄的 repo（可能是內碟），所以變數沒設好就不得往下。各段開頭的 `set -euo pipefail` 與檢查不要拿掉。

| 類別 | 放哪 | 說明 |
|---|---|---|
| repo clone、內容 git、成品、`node_modules` | SSD `$LE/...` | 上面四個變數；只要是 repo 或從 repo 來的檔都在 SSD |
| Ops 設定 `config.json` | 內碟 `~/.config/jcv-live-edit/` | 設定不是 repo 內容；SSD 的 Owners 是 Disabled，設定與秘密放內碟較安全 |
| 全域鎖 | 內碟 `~/.local/state/jcv-live-edit/locks/global.lock` | Ops 執行狀態，不是 repo 內容 |
| 課程站設定與秘密 | 內碟 `~/app/jcv-course-site/{etc/site-install.json,secrets/,private/}` | 課程線的事（課程 adapter 寫死預設路徑，要移走得先改程式走 PR）；自媒體不碰 |
| 工具鏈 | 內碟 node（`NODE_CANDIDATES`）、`~/Library/Caches/ms-playwright`、`~/Library/Fonts`、`/opt/homebrew/bin/python3` | 系統工具與字型，不是 repo |

- **只搬「設定／秘密」留內碟，不能把整個 `~/app/...` 或 `~/.local/share/jcv-live-edit/` 目錄照搬回來。** 內碟出現 repo clone、內容 git 或成品就是錯的。
- SSD 是 case-sensitive APFS，內容 git 已設 `core.ignorecase=false`；重新 init 後也要設（見第 2 節）。
- `manifest.json` 的 `_purpose` 仍寫舊內容根 `~/app/jcv-live/self-media`，只是說明文字、不影響行為（內容根一律由 `--content-root` 或 Ops 的 `root` 給）；本卡不改 manifest、工具程式或既有 SHA／收據。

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

位置改在 SSD（OPS-54 `config.json.example` 的 `~/.local/share/...` 是舊位置，不用）。`$DEST` 必須不存在或是空目錄：

```bash
set -euo pipefail
DEST=/Volumes/JCV-Projects/runtime/live-edit/selfmedia-adapters/self-media
SRC=/Volumes/JCV-Projects/app/jcv-self-media        # 本機開發 repo（GitHub clone 曾逾時，12/3 用本機來源）
APPROVED_SHA='填已審 main 的完整 40 碼 SHA'
[[ "$APPROVED_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "APPROVED_SHA 不是 40 碼"; exit 1; }
if [ -e "$DEST" ] && [ -n "$(ls -A "$DEST")" ]; then echo "DEST 非空，改走下方換版"; exit 1; fi
git -C "$SRC" fetch origin
git clone --no-checkout "$SRC" "$DEST"
git -C "$DEST" remote set-url origin https://github.com/qw2811569/jcv-self-media.git
git -C "$DEST" fetch origin
git -C "$DEST" checkout --detach "$APPROVED_SHA"
[ "$(git -C "$DEST" rev-parse HEAD)" = "$APPROVED_SHA" ] || { echo "SHA 不符，停"; exit 1; }
(cd "$DEST" && npm ci --ignore-scripts)
echo "CLONED：接著用下方換版段（同一個 APPROVED_SHA）核版並自檢，印出 TOOL_OK 才算裝好"
```

- 首裝段**不跑** adapter：內容比對與自檢一律在下方換版段做，首裝後馬上用同一個 SHA 跑一次。

- 換版／回退工具（`$DEST` 已有 repo 時）用下面整段，**每一步失敗都 `exit 1`，整段沒跑到最後一行 `TOOL_OK` 就不得做任何驗收**；另開 shell 單獨跑 `--selfcheck`／`--list-targets` 的輸出不算數。`--selfcheck` 成功**不代表版本對**；工作樹乾淨、索引旗標也不算證明。版本以本段 `verify_pinned` 直接比對磁碟上的受信檔案與核准 commit 的內容為準：執行任何 adapter（含自檢）、啟用新版或退回舊版前都必須先過。工具在上次 `TOOL_OK` 之後若可能被動過，正式驗收前用同一個 SHA 重跑整段。不要另 clone 到內碟。
- 另外由 HA 人工確認 `config.json` 的 `adapter` 正好是 `$DEST/live-edit/adapter.py`（受信工具就是這個 repo 的工作檔）；不是就停。

```bash
set -euo pipefail
DEST=/Volumes/JCV-Projects/runtime/live-edit/selfmedia-adapters/self-media
APPROVED_SHA='填要換到的已審 SHA 完整 40 碼'
[[ "$APPROVED_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "APPROVED_SHA 不是 40 碼"; exit 1; }
[ -d "$DEST/.git" ] || { echo "DEST 不是 repo，停"; exit 1; }
TOP=$(git -C "$DEST" rev-parse --show-toplevel) || { echo "git 查詢失敗，停"; exit 1; }
[ "$TOP" = "$DEST" ] || { echo "DEST 不是 repo 根（$TOP），停"; exit 1; }
tool_clean() {                                         # 0＝乾淨；有改動或 git 出錯都回非 0
  local st
  st=$(git -C "$DEST" status --porcelain --untracked-files=all) || { echo "git status 失敗"; return 2; }
  [ -z "$st" ] || { echo "受信工具有不明改動："; echo "$st"; return 1; }
  git -C "$DEST" ls-files --error-unmatch live-edit/adapter.py live-edit/render.mjs >/dev/null || { echo "工作檔不是受追蹤檔"; return 2; }
}
verify_pinned() {                                      # 直接比對磁碟檔案與核准 commit；無法證明就回非 0
  local flags tree line meta path mode oid got
  flags=$(git -C "$DEST" ls-files -v) || { echo "ls-files 失敗"; return 2; }
  if printf '%s\n' "$flags" | grep -qE '^([a-z]|S) '; then
    echo "有 assume-unchanged／skip-worktree 旗標，停（不清除旗標，交人工）"; return 1
  fi
  tree=$(git -C "$DEST" -c core.quotePath=false ls-tree -r "$APPROVED_SHA" -- live-edit package.json package-lock.json) \
    || { echo "讀不到核准 commit 的檔案清單"; return 2; }
  [ -n "$tree" ] || { echo "核准 commit 沒有受信檔案"; return 2; }
  while IFS= read -r line; do
    meta=${line%%$'\t'*}; path=${line#*$'\t'}; mode=${meta%% *}; oid=${meta##* }
    case "$mode" in 100644|100755) : ;; *) echo "核准版 $path 不是普通檔（$mode）"; return 1 ;; esac
    { [ -f "$DEST/$path" ] && [ ! -L "$DEST/$path" ]; } || { echo "$path 在磁碟上不是普通檔"; return 1; }
    got=$(git hash-object --no-filters -- "$DEST/$path") || { echo "$path 讀不到"; return 2; }
    [ "$got" = "$oid" ] || { echo "$path 內容和核准版不同"; return 1; }
    if [ "$mode" = 100755 ] && [ ! -x "$DEST/$path" ]; then echo "$path 少了執行權限"; return 1; fi
  done <<< "$tree"
  # live-edit/ 底下不得有核准版以外的檔或連結（python 會先從這裡 import、node 會先找這裡的 node_modules）
  if ! diff <(cd "$DEST" && find live-edit ! -type d | LC_ALL=C sort) \
            <(printf '%s\n' "$tree" | cut -f2 | grep '^live-edit/' | LC_ALL=C sort) >/dev/null; then
    echo "live-edit/ 有核准版以外的檔（例如 __pycache__、同名模組、node_modules），停（不刪，交人工）"; return 1
  fi
}
deps_pinned() {                                        # npm ci 後：實際載入的 playwright 必須來自核准 lock
  { [ -d "$DEST/node_modules/playwright" ] && [ ! -L "$DEST/node_modules/playwright" ]; } || { echo "node_modules/playwright 不在或是連結"; return 1; }
  /opt/homebrew/bin/python3 -B - "$DEST" <<'PY' || return 1
import json, sys, pathlib
d = pathlib.Path(sys.argv[1])
lock = json.loads((d / "package-lock.json").read_text())["packages"]
hidden = json.loads((d / "node_modules/.package-lock.json").read_text())["packages"]
bad = []
for k in ("node_modules/playwright", "node_modules/playwright-core"):
    want, got = lock.get(k), hidden.get(k)
    if not want or not got or want.get("version") != got.get("version") or want.get("integrity") != got.get("integrity"):
        bad.append(k)
    else:
        real = json.loads((d / k / "package.json").read_text()).get("version")
        if real != want["version"]:
            bad.append(k)
if bad:
    print("相依版本和核准 lock 不符：", ", ".join(bad)); sys.exit(1)
PY
}
OLD=$(git -C "$DEST" rev-parse --verify HEAD) || { echo "讀不到舊 SHA，停"; exit 1; }
echo "OLD=$OLD"                                        # 記進收據
tool_clean || { echo "換版前不乾淨，停；不 checkout、不清除，交人工"; exit 1; }
git -C "$DEST" fetch origin || { echo "fetch 失敗，停"; exit 1; }
git -C "$DEST" checkout --detach "$APPROVED_SHA" || { echo "checkout 失敗，停"; exit 1; }
NOW=$(git -C "$DEST" rev-parse --verify HEAD) || { echo "讀不到新 SHA，停"; exit 1; }
[ "$NOW" = "$APPROVED_SHA" ] || { echo "SHA 不符，停"; exit 1; }
tool_clean || { echo "checkout 後不乾淨，停"; exit 1; }
verify_pinned || { echo "checkout 後內容和核准版不符，停；不覆寫、不清除，交人工"; exit 1; }   # 先核 lock 再裝
(cd "$DEST" && npm ci --ignore-scripts) || { echo "npm ci 失敗，停（工具已在新 SHA 但相依不完整）"; exit 1; }
NOW=$(git -C "$DEST" rev-parse --verify HEAD) || { echo "讀不到 SHA，停"; exit 1; }
[ "$NOW" = "$APPROVED_SHA" ] || { echo "npm ci 後 SHA 不符，停"; exit 1; }
tool_clean || { echo "npm ci 後工作樹被改，停"; exit 1; }
verify_pinned || { echo "npm ci 後內容和核准版不符，停"; exit 1; }
deps_pinned || { echo "npm ci 後相依和核准 lock 不符，停"; exit 1; }   # 都核過才跑任何 adapter
/opt/homebrew/bin/python3 -B "$DEST/live-edit/adapter.py" --selfcheck || { echo "selfcheck 失敗，停"; exit 1; }
/opt/homebrew/bin/python3 -B "$DEST/live-edit/adapter.py" --list-targets || { echo "list-targets 失敗，停"; exit 1; }
echo TOOL_OK
```

- `verify_pinned` 涵蓋 adapter 會執行或讀取的受信檔：`live-edit/` 全部（`adapter.py`、`render.mjs`、`fonts/`、`init_live.py`、`manifest.json`、`LIVE-GUIDE.md`）與 `package.json`、`package-lock.json`，逐檔比對內容雜湊、型別與執行權限，並拒絕 `live-edit/` 裡多出來的任何檔。`node_modules/` 不在 Git 裡，無法逐檔比對核准 commit：本段只在核准過的 lock 上跑 `npm ci`（npm 會依 lock 的 integrity 核對套件包），再核 `playwright`、`playwright-core` 的版本與 integrity 和核准 lock 一致。這是**已知限制**：沒有逐檔證明 `node_modules` 的內容。
- 不明改動（含未追蹤檔、索引旗標、內容不符）一律停，**不 `checkout --force`、不 `reset`、不 `clean`、不 `stash`**，那可能是別人的工作；交人工確認。`node_modules/` 由 `.gitignore` 排除，不列入。
- 換版或回退中途停下時：工具可能停在半新半舊狀態。先照第 6 節停用 self-media build、重載 MCP，回報 `OLD` 與停在哪一步，不做驗收、不自行重試。
- `$DEST` 不得在內容根裡，連接器也不得可寫；adapter 會拒絕重疊（`bad_content_root`）。
- `--selfcheck` 只檢查：`render.mjs`、`node_modules/playwright`、node 執行檔、隨附字型、三個系統字型檔在不在。**不啟動 Chromium、不讀內容根**；Chromium 能不能跑、成品對不對，以第 5 節實際 build 為準。
- Node 不靠 PATH（OPS-54 給 adapter 的 PATH 固定 `/usr/bin:/bin`，裡面沒有 node），依序找 `/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin/node`、`/opt/homebrew/bin/node`、`/usr/bin/node`。nvm 換版本時要改 `NODE_CANDIDATES` 走 PR。
- Chromium 用 `~/Library/Caches/ms-playwright`（Playwright 1.62.1 對應的 `chromium_headless_shell-1234` 已在）。缺的話 `npx playwright install chromium`（這步要連網，HA 決定）。
- 圖卡的 Noto Serif TC／Noto Sans TC 改用本機字型：`~/Library/Fonts/SourceHanSerifTC-Bold.otf`、`-Heavy.otf`、`NotoSansTC-VariableFont_wght.ttf`。`--selfcheck` 會列出找不找得到。

## 2. 初始化正式內容根（HA，一次性，只在空目錄）

起版 SHA 一律用**已核准**的值：首版是 12/3 init 收據的 `source_main`（`6dcc8c7314f3956052d506ef80df23de1c1d3539`）；重建（第 6 節）沿用同一個值。**不取當下的 `origin/main`**；要換起版基準先交助理開票，拿到新核准 SHA 再填。

```bash
set -euo pipefail
T=/Volumes/JCV-Projects/runtime/live-edit/selfmedia-adapters/self-media/live-edit
ROOT=/Volumes/JCV-Projects/runtime/live-edit/content/self-media   # 必須不存在或是空目錄
SRC=/Volumes/JCV-Projects/app/jcv-self-media        # 只讀 Git 物件，不 checkout、不改 main
RECEIPT=/Volumes/JCV-Projects/tools/prod-requests/self-media-live-init-receipt-$(date +%Y%m%d-%H%M%S).json
SHA='填核准起版 SHA 的完整 40 碼'                    # 見上；不是當下 origin/main
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "SHA 不是 40 碼"; exit 1; }
[ ! -e "$RECEIPT" ] || { echo "收據檔已存在，停"; exit 1; }
if [ -e "$ROOT" ] && [ -n "$(ls -A "$ROOT")" ]; then echo "ROOT 非空，停（重建走第 6 節）"; exit 1; fi
git -C "$SRC" fetch origin
git -C "$SRC" cat-file -e "$SHA^{commit}" || { echo "來源沒有這個 SHA，停"; exit 1; }
python3 "$T/init_live.py" plan --source-repo "$SRC" --ref "$SHA" --main-ref origin/main
python3 "$T/init_live.py" init --source-repo "$SRC" --ref "$SHA" --main-ref origin/main --expect-sha "$SHA" \
  --content-root "$ROOT" --receipt "$RECEIPT"
chmod 600 "$RECEIPT"                                 # 原始收據含絕對路徑與完整對照表，私有
git -C "$ROOT" config core.ignorecase false          # SSD 分大小寫
python3 "$T/init_live.py" verify --content-root "$ROOT" --source-repo "$SRC" --approved-sha "$SHA"   # 要 "local_root_tree": "match"
```

- **init 不推任何遠端**，本版也沒有任何首推。`--test-bare-remote` 只接受本機 bare repo 絕對路徑，URL、`host:path`、非 bare 一律回 `test_remote_only`，只給隔離測試；隔離測試必須另給一個**不在** `/Volumes/JCV-Projects/runtime/live-edit/` 底下的空 `--content-root` 和另一個收據路徑，不可在上面範例直接加旗標（那樣仍指向正式 `$ROOT`）。
- 原始收據 JSON 只留在 `/Volumes/JCV-Projects/tools/prod-requests/`（私有，不進任何 repo、不貼聊天或 PR）；它含內容根絕對路徑與完整排除清單。驗收紀錄只抄白名單欄位：`source_main`、根提交 OID、tree、檔數、bytes。
- 收據檔名不可和既有 `self-media-live-init-receipt.json`（12/3 首版）相同；工具不覆蓋既有檔。
- 一次性：內容根已有任何檔 → `content_root_not_empty`，什麼都不寫。內容根本身或上層經過 symlink → `bad_content_root`。收據不得落在來源 repo、工具目錄或內容根，也不覆蓋既有檔（`bad_receipt_path`）。
- 重疊判斷用檔案系統身分：既有的部分逐段比 `(st_dev, st_ino)`（大小寫別名、Unicode 別名在不分大小寫的磁碟上是同一個 inode），尚未建立的末段以「不分大小寫＋NFC」保守比較。注意 mac-mini 系統碟不分大小寫，`/Volumes/JCV-Projects` 這顆 SSD 分大小寫。
- 首版 tree 不經 `git add`：從來源 SHA 取 blob、以 `--no-filters` 寫入並核對 blob 相同，再直接組 tree；git 在隔離設定下跑（不讀系統／全域設定、不吃 replace、關換行轉換與 hooks）。提交後再把 tree 的每條路徑與 blob 和「來源 SHA＋受信任 manifest＋受信任 guide」重算的結果比一次。
- 根提交帶 `Source-Repo: self-media`、`Source-Main: <SHA>`、`Live-Manifest: v1 sha256:…`、`Live-Guide: <blob>`。`verify` 的根提交 OID 只由 Git 歷史（`rev-list --max-parents=0`）決定，訊息裡只解析上面四個標記名稱（重複就 `bad_root_commit`，`root:` 之類其他欄位一律忽略）；期望值由 HA 給的 `--approved-sha`（init 收據的 `source_main`，記在 prod-requests）重算，**不採根提交自己的標記**：標記不是核准 SHA 回 `source_not_approved`；標記對但 tree 不符回 `tree_mismatch`。只核根提交，之後的合法改稿不影響。要用同一版工具核（manifest／guide 換過回 `manifest_changed`／`guide_changed`）。
- 和 `main` 沒有共同歷史，開發端取回時不會變成「刪掉其他 main 檔」的 diff；誤 merge 會被 Git 以 unrelated histories 擋下。
- 收據 JSON 列每個檔的 `source_path → live_path`、blob、bytes 和排除原因；這張對照表是私有的，**不等於公開授權**。

### 首版範圍（manifest v1，main `157ca1f` 實測）

帶 161 檔、約 109 MB（都是 main 上已有的 blob）：報告來源 `report.html`、圖卡來源 `social/post.html`、`assets/` 圖與字型、成品 `exports/*.pdf|png|txt|html`、`social/*.png`、研究底稿 `corpus/*.md`、DCF `*.xlsx`、`stock-reports/*/*.md`、`feigu/`、`legacy/` 存檔、`report-workflow-system.md`。

不帶 923 檔：程式 149（`render.mjs`、`build_*.py`、`render-lab.py`…）、模板 3（`*.template.html`）、控制檔 5（`.gitignore`）、研究原始資料 762（`corpus/pipeline|receipts|market-wide|evidence-closure|sep-dec-outlook|admission/`）、未列 4（兩份 `MIGRATION-RECEIPT.json`、8/10 的 `sector_*.json`）。`podcast/`、`lecture/`、`research/` 整個不帶。

## 3. Ops 設定（HA 填 `~/.config/jcv-live-edit/config.json`，照 OPS-54 操作卡；設定檔本身留內碟）

```json
"repos": {
  "self-media": {
    "root": "/Volumes/JCV-Projects/runtime/live-edit/content/self-media",
    "public": false,
    "adapter_python": "/opt/homebrew/bin/python3",
    "adapter": "/Volumes/JCV-Projects/runtime/live-edit/selfmedia-adapters/self-media/live-edit/adapter.py",
    "adapter_timeout": 900,
    "adapter_path_env": "/usr/bin:/bin",
    "targets": {"build": ["wafer-report", "wafer-social", "ase-3711-report", "innolux-3481-report", "sanjirui-6862-report", "power-inductor-sector-report"]}
  }
}
```

- `root`、`adapter` 一律寫 SSD 絕對路徑；改完 `python3 -B "$APP/deploy.py" check-config "$CONF/config.json"` 要 OK。六個 target 與 `public: false` 不變。
- 本版不設 `sync.repos.self-media`（或維持 `enabled: false`），內容 git 不加 GitHub remote。自媒體私有，沒有公開站、沒有網址。
- `init_live.py verify` 仍保留 `--ops-config` 的唯讀遠端查證程式，但本版不用、也不是上線條件；它的 `PRIVATE` 查詢與實際 `ls-remote` 目的地尚未綁定（第三輪 minor，未修）。日後若要推 GitHub，須另開票處理。

## 4. build 契約

- stdin：`{"version":1,"op":"build","target":"<ID>","content_root":"<絕對路徑>"}`，多一個鍵都拒絕。
- 成功：exit 0，`{"ok":true,"artifacts":[內容根相對路徑…],"public_paths":[]}`。
- 失敗：exit 2（請求錯）或 1（產生失敗），`{"ok":false,"error":"<碼>"}`；stderr 最多一行短說明。碼：`bad_request`、`unsupported_version`、`op_not_supported`（publish／qr）、`unknown_target`、`bad_content_root`、`path_outside_root`、`missing_input`、`resource_missing`、`toolchain_missing`、`font_missing`、`qa_failed`、`page_count_mismatch`、`render_failed`、`render_timeout`、`output_blocked`、`install_failed`、`install_rollback_failed`、`install_cleanup_failed`、`page_mapping_mismatch`、`internal_error`。
- 路徑固定：每個 target 的案資料夾、來源 HTML、輸出資料夾都是寫死的相對路徑，從內容根逐段 `lstat`，任何一段是 symlink 就回 `path_outside_root`（案資料夾也不能指到別案）。輸出位置是檔案或連結回 `output_blocked`。
- 成品檢查在安裝前：同案以外、外部網址、找不到的資源一律 `resource_missing`；`<img>` 與 CSS 背景圖都要能解碼；字型（`font_missing`）掃每個有文字的元素實際用到的 family＋字重，對照 adapter 內的受信任 face 清單：圖卡 `Noto Serif TC` 只有 700、900 兩個 face，用到哪個就要那個 face 已載入（缺 700 時不能拿 900 或替代字頂）；`Noto Sans TC` 是可變字型 100–900；Gloock、PlexMono、PlexMonoB 是單一 face（`.pn small` 繼承 900 時本來就由 PlexMono 合成粗體）。清單外的網頁字型也算失敗。
- 向量 PDF（7/19、8/09、8/10）：截圖前先在列印版面核「稿件第 i 頁正好在第 i 張列印頁」——每個 `.page` 頂端在 i×1527px、高 1527px，`.page` 以外沒有內容撐長版面，不符回 `page_mapping_mismatch`；PDF 完整輸出、不設頁碼範圍，adapter 再核實際頁數＝12。點陣 PDF（7/20、7/22）由逐頁 PNG 排成，一頁對一張。
- 檢查失敗（`resource_missing`、`font_missing`、`page_*` 等）時成品一個都沒動：先輸出到內容根外暫存，全部檢查過才安裝。
- 安裝階段：暫存檔排他建立（隨機名、`O_EXCL|O_NOFOLLOW`），一建立就登記；舊檔先改名備份再換上。任一步失敗就嘗試還原已換的舊檔、刪掉新加的檔與已登記的暫存、移除本次新建的輸出資料夾。**還原不保證一定成功**，結果用下列錯誤碼如實回報。
- 安裝失敗的三種結果：
  - `install_failed`：已確認回到 build 前。
  - `install_rollback_failed`：回退本身也有步驟失敗，**不宣稱已還原**。舊版留在同資料夾的 `.live-edit-tmp-*-bak-<檔名>`，逐檔狀態（`restored`／`backup_missing`（備份不見，沒有東西可還原，該檔可能是新版）／`restore_failed`／`remove_failed`／`not_installed`）、已登記的暫存與刪不掉的殘留暫存寫在 `.live-edit-tmp-*-recovery.json`；寫不出來時 stderr 標 `recovery=unwritten`。
  - `install_cleanup_failed`：新成品都已換上，只是舊版備份刪不掉。
- 經 OPS-54 呼叫時（正常路徑）：任何失敗 Ops 都會 `git reset --hard` 回交易起點並 `git clean`，成品都是已提交檔，通常會回到上一個 commit 的版本；恢復收據與備份屬未追蹤檔，也會被清掉。Ops 回不去時會凍結該 repo（`repo_needs_attention`），HA 照 Ops 操作卡處理。
- 直接呼叫 adapter（HA 手動）遇到 `install_rollback_failed`：**本卡不提供還原命令**。工作樹裡的成品可能同時被別人改過，現有工具無法證明同一檔沒有被別人改，所以：
  1. 記第一個錯誤碼、recovery JSON 路徑，存一份 `git -C "$ROOT" status --porcelain`。
  2. 原樣保留 recovery JSON、`.live-edit-tmp-*` 備份與暫存，以及所有成品；**不 `checkout`、不 `mv`、不刪、不 `reset`、不再 build**。
  3. 照第 6 節停用 self-media build、重載 MCP，回報助理，由人工逐檔核對誰改過什麼之後另案處理。不保證能還原。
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
- **已知風險（12/3 HA 裁決，不修）**：向量 PDF 只核列印版面的盒子位置與總頁數，沒有從成品 PDF 逐頁比對內容。稿件某頁若被列印樣式藏起來但盒子還在，PDF 可能出現空白頁而 build 仍成功。LIVE-GUIDE 已提醒 build 完開 PDF 看一眼。
- `page-010.png` 這種檔名是 7/19 原 `render.mjs`（`page-0${i+1}`）的實際輸出，保留以覆寫同一批檔。
- 7/19 報告不做跑版檢查：現行封面與第 2 頁本來就超出 5–7px，原產生器也沒查。7/20、7/22 加上 8/09 原有的跑版檢查（現稿通過）。
- 圖卡原本從 Google Fonts 和 `~/.claude/skills/canvas-design/canvas-fonts/` 取字。正式環境不取外部內容、不讀內容根外的私人路徑：前者換成本機思源宋體／Noto Sans TC（同一套字），後者換成 `live-edit/fonts/` 的同名字型。實測與 main 上的 `post-01.png` 肉眼無差。
- 每次 build 的 PDF 內含時間戳，內容沒變也會產生新提交；PNG 輸出穩定（沒改的頁 bytes 相同）。

## 5. HA 實機驗收（正式五項待 HA 在窗口外跑）

### 開跑前與停手條件（每一項都適用）

- **時段**：只在 prod-request 指定的安全空檔（12/4 起為 16:31 後），不與 EP78 或其他正式工作爭鎖；有衝突就回覆可跑的日期時間，不硬跑。
- **開跑前**：`git -C "$ROOT" status --porcelain` 必須無輸出、`git -C "$ROOT" log -1` 記下前 SHA；Ops 沒有 `repo_needs_attention`、沒有殘留 `.live-edit-tmp-*`。
- **專屬時段**：驗收前和本人／助理約好一段時間，期間只有本次驗收的人操作 self-media（其他聊天端、助理、排程都不寫這個內容根）。連接器與 Ops **沒有**跨步驟的原子鎖，下面的逐步核對只能「發現」並行修改、不能「防止」；本卡不宣稱有保證。
- **逐步核對預期 commit**：每一個會寫入的動作（`replace`、`build`、`undo`）**之前**，`git -C "$ROOT" rev-parse HEAD` 必須等於上一步記下的預期 commit；**之後**，新 HEAD 的唯一父提交必須是那個預期 commit（`git -C "$ROOT" rev-parse HEAD^` 相符、`git -C "$ROOT" rev-list --count <預期>..HEAD` 為 1；build 若無新提交則 HEAD 不變），並把新 HEAD 記為下一步的預期。任何一個不符＝有並行修改 → 立刻停，不 build、不 undo 他人的內容。
- **停手**：內容根不乾淨、本人正在編輯（`history` 出現非本次的新提交或本人告知）、上一步回退狀態未明、遇鎖或任何錯誤碼 → 停在該項，保留成果與第一個錯誤碼，不覆寫、不 `reset`、不強制解鎖、不刪 `.live-edit-tmp-*`，回報後等指示。
- **分工**：收據 1、2（五個 target 與 PDF 目驗）HA 可自己跑；收據 3、4、5（兩聊天端）**本人在場才驗**，與機器工作分開排，HA 或助理代跑不算數。

### 已驗（12/3，見 prod-request「結果」）

工具 `6dcc8c73` 已裝、`--selfcheck` `ok: true`、`--list-targets` 6 個；起版根提交 `4215baa7…`、`verify` `local_root_tree: match`；MCP `guide self-media` 可讀；`build ase-3711-report` 成功（commit `3ee211db6a70`）；`publish` 被拒（`invalid_arguments (repo)`）；搬 SSD 後 `verify` 仍 `match`。

### 尚缺五項（未驗，不得用開發端收據代打勾）

| # | 項目 | 狀態 |
|---|---|---|
| 1 | 其餘 5 個 target 實跑 | 未驗 |
| 2 | 三份向量 PDF 逐頁目驗 | 未驗 |
| 3 | Claude.ai 改稿＋build | 未驗 |
| 4 | ChatGPT 改稿＋build | 未驗 |
| 5 | 兩端 undo 回退 | 未驗 |

收據規則：只填下列表格欄位會用到的值：SHA／commit、target ID、實跑時間、成功／失敗與錯誤碼、PNG 張數、PDF 頁數、頁碼、各表格的結果值（OK／NG／空白頁／缺字／裁切／未看）、備註（只寫原因，例如「p7 空白」「p3 未看：時間不夠」「8/09 封面黑框，原產物就有」，以及「12/12 無空白」）、是否本人在場、內容根相對路徑；**不貼** 連接器網址、token、憑證、對話連結、私人稿件內文（改的句子只寫「第幾頁哪一段」）。收據寫在 prod-request 尾端 `## 結果`；開發端 `.tmp/` 的收據不算正式。

#### 收據 1：其餘 5 個 target（經 MCP `build <ID>`）

| target | 實跑時間 | 成功／失敗（錯誤碼） | 前 SHA | 後 SHA（無新提交記「無變更」） | PNG 張數（應 12／圖卡 5） | PDF 頁數（應 12；圖卡填 —） | `public_paths` 空 | 本機開過 PNG／PDF |
|---|---|---|---|---|---|---|---|---|
| `wafer-report` |  |  |  |  |  |  |  |  |
| `wafer-social` |  |  |  |  |  | — |  |  |
| `innolux-3481-report` |  |  |  |  |  |  |  |  |
| `sanjirui-6862-report` |  |  |  |  |  |  |  |  |
| `power-inductor-sector-report` |  |  |  |  |  |  |  |  |

（`ase-3711-report` 已於 12/3 驗過，兩端改稿時會再跑。）每個 build 前核 HEAD＝前 SHA，build 後核「後 SHA 的父＝前 SHA」或「無變更」；不符就停，該列填失敗並記原因，後面的 target 不跑。

#### 收據 2：向量 PDF 逐頁目驗（各 12 頁）

在 mac-mini 本機用預覽開 `"$ROOT"/<下表內容根相對路徑>`，逐頁看：非空白、內容與同號 PNG 一致、無缺字／豆腐、無被裁切。已知 8/09 原檔封面標題後有黑框（原產物就有，不算新 NG，但要記）。

| PDF | 開的是哪次 build（後 SHA） | 頁數＝12 | p1 | p2 | p3 | p4 | p5 | p6 | p7 | p8 | p9 | p10 | p11 | p12 | 備註 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 7/19 `stock-reports/2026-07-19-wafer-silicon-sector/exports/矽晶圓四雄-族群完整研究.pdf` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| 8/09 `stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis/exports/三集瑞-KY-6862-高功率電感族群完整研究.pdf` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| 8/10 `stock-reports/2026-08-10-6862-3357-power-inductor/exports/高功率電感-AI伺服器供電-族群完整研究.pdf` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |

每格只填 OK／空白頁／缺字／裁切／NG／**未看** 其中一個；選空白頁、缺字、裁切、NG 或未看時，備註寫頁碼與原因（不寫稿件內文）。12 格全是 OK 才在備註寫「12/12 無空白」；有任何一格是未看或空白，該份 PDF 就是**未過**，不得寫成已驗。不得以 PNG、頁數或開發機結果代替實際 PDF 目驗。

#### 收據 3、4、5：兩聊天端改稿、build、回退

步驟（Claude.ai、ChatGPT 各做一輪，兩端不要同時改）：

每一步都照上面「逐步核對預期 commit」：寫入前 HEAD＝預期、寫入後父提交＝預期，不符就停。

1. 記下起點 S＝`git -C "$ROOT" rev-parse HEAD`。連接器 `guide self-media` 讀到 LIVE-GUIDE。
2. 核 HEAD＝S 後，`replace` 改 `stock-reports/2026-07-20-ase-3711/report.html` 第 N 頁（`.page` 的序號，記下 N）的一句；核 R 的父＝S，記 commit R。
3. **build 前**核 HEAD＝R（R 之後有任何別人的提交就停，不 build）；`build ase-3711-report`，回 13 個相對路徑、`public_paths` 空；核 B 的父＝R，記 build commit B（訊息 `live-edit: build ase-3711-report`）。
4. 連接器 `read` 讀回 `report.html` 改過那段，確認是新字。連接器不讀二進位：HA 本機 `open "$ROOT"/stock-reports/2026-07-20-ase-3711/exports/日月光投控-3711-個股完整研究.pdf`（12 頁、第 N 頁看到新字）與**第 N 頁的 PNG** `exports/page-NN.png`（兩位數補零，例如第 2 頁是 `page-02.png`）。
5. 在**同一個聊天端**經連接器依序回退：**undo B 前**核 HEAD＝B，退後核新提交的父＝B，記為 U1；**undo R 前**核 HEAD＝U1，退後核父＝U1，記為 U2。任何一步不符就停（見第 6 節），不退他人的內容。收據 5 只認連接器 undo；本機 `git revert` 只做事故回退，不能代打勾。
6. 回退後在同一聊天端看連接器 `history`：依序看得到 R、B、U1、U2（兩筆 undo 是新增提交，R、B 都還在）。連接器 `read` 讀回 `report.html` 是改前字；HA 本機再開 PDF 第 N 頁與 `page-NN.png` 確認不再有新字。
7. HA 本機用實際 commit 核對（命令成功**且**內容無差異才算過；只看 stdout 是空的不算）：

```bash
set -euo pipefail
ROOT=/Volumes/JCV-Projects/runtime/live-edit/content/self-media
S='起點 S 完整 SHA'; R='R 完整 SHA'; B='B 完整 SHA'; U1='U1 完整 SHA'; U2='U2 完整 SHA'
for c in "$S" "$R" "$B" "$U1" "$U2"; do
  [[ "$c" =~ ^[0-9a-f]{40}$ ]] || { echo "SHA 不是 40 碼：$c"; exit 1; }
  git -C "$ROOT" cat-file -e "$c^{commit}" || { echo "repo 裡沒有 $c，停"; exit 1; }
done
parent_is() {                                          # $1 的唯一父提交是 $2
  local got
  got=$(git -C "$ROOT" rev-parse --verify "$1^1") || { echo "讀不到 $1 的父，停"; exit 1; }
  [ "$got" = "$2" ] || { echo "$1 的父是 $got，不是 $2，停"; exit 1; }
  if git -C "$ROOT" rev-parse --verify --quiet "$1^2" >/dev/null; then echo "$1 是 merge，停"; exit 1; fi
}
parent_is "$R" "$S"; parent_is "$B" "$R"; parent_is "$U1" "$B"; parent_is "$U2" "$U1"
HEAD_NOW=$(git -C "$ROOT" rev-parse --verify HEAD) || { echo "讀不到 HEAD，停"; exit 1; }
[ "$HEAD_NOW" = "$U2" ] || { echo "HEAD 不是 U2（之後有別的提交），停"; exit 1; }
CASE=stock-reports/2026-07-20-ase-3711
rc=0; git -C "$ROOT" diff --quiet "$S" "$U2" -- "$CASE/report.html" "$CASE/exports/" || rc=$?
case $rc in
  0) echo "UNDO_OK：稿件與 PNG／PDF 都回到 S" ;;
  1) echo "有差異，未過"; git -C "$ROOT" diff --stat "$S" "$U2" -- "$CASE/report.html" "$CASE/exports/"; exit 1 ;;
  *) echo "git diff 出錯（rc=$rc），未過"; exit 1 ;;
esac
```

| 端 | 本人在場 | 起點 S | 改的頁 N | guide OK | R commit | 讀回見新字 | B commit | artifacts 13／public 空 | PDF／PNG 第 N 頁見新字 | undo B commit U1 | undo R commit U2 | 步驟 7 印出 UNDO_OK | 讀回回原字 | PDF／PNG 回改前 | 結果 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Claude.ai |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| ChatGPT |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |

收據 3、4、5 每格填 OK／NG／未看，commit 欄填完整 SHA；NG、未看要在「結果」寫原因。收據 3＝Claude.ai 列的改稿＋build 欄；收據 4＝ChatGPT 列的改稿＋build 欄；收據 5＝兩列的 undo、diff、讀回、PDF／PNG 回改前四欄都填 OK 才算過；任一欄空白或 NG 就是未過。

### 每次重裝或改設定後的回歸

`--selfcheck` `ok: true`；`publish` 對 self-media 被拒（12/3 已驗）；`qr` 對 self-media 被拒（**未驗**）；`python3 "$T/init_live.py" verify --content-root "$ROOT" --source-repo "$SRC" --approved-sha "$APPROVED"`，其中 `APPROVED` 是起版收據的完整 `source_main`（12/3 首版為 `6dcc8c7314f3956052d506ef80df23de1c1d3539`；重新 init 過就用新收據的值，不是當下的 origin/main），`$T` 須是同一版 manifest／guide 的工具（換過回 `manifest_changed`／`guide_changed`）；不帶 `--ops-config`，回 `local_root_tree: match`，`remote_live.status: not_checked` 是本版正常值；`ps` 確認 MCP 從 `$APP`（SSD）啟動。

## 6. 回退

- 停用 build：從 `config.json` 的 `repos.self-media.targets.build` 拿掉 ID（或整個清空），`python3 -B "$APP/deploy.py" check-config "$CONF/config.json"` 要 OK，再 `launchctl kickstart -k gui/$(id -u)/com.jcv.live-edit.mcp` 重載 MCP 服務。要連 adapter 一起撤，另外拿掉 `adapter`，同樣重載 `com.jcv.live-edit.mcp`。router（`com.jcv.live-edit.router`）不涉及自媒體，不用動。
- 改壞內容：連接器 `undo`／`history`，或 `git -C "$ROOT" revert --no-edit <commit>`；都是新增提交，不改歷史。改稿＋build 要倒著退：先 build，再 replace。
  - **不覆寫別人的改稿**：退之前 `git -C "$ROOT" status --porcelain` 要無輸出；`git -C "$ROOT" log --oneline <commit>..HEAD -- <該 commit 動到的路徑>` 要無輸出（之後沒人再改同檔）。任一有輸出就停，交助理判斷，不 revert、不 checkout、不 reset。
  - revert 衝突時 `git -C "$ROOT" revert --abort` 回到退前，回報，不手動解衝突。
- 初始化要重來（先交助理取回本人改稿、核准後才做；起版 SHA 沿用核准值，換基準要開票）：
  1. 先停用 self-media build 並重載 MCP（上面第一點），確認沒有進行中的 build／改稿。
  2. 搬走舊根前，先把舊根身分記在**正式根外**（`tools/prod-requests/`），再搬（同在 SSD，不搬到內碟；不要 `rm`）：

```bash
set -euo pipefail
ROOT=/Volumes/JCV-Projects/runtime/live-edit/content/self-media
TS=$(date +%Y%m%d-%H%M%S)
BAK="$ROOT.bak-$TS"
MOVE_REC=/Volumes/JCV-Projects/tools/prod-requests/self-media-reinit-move-$TS.txt
RECDIR=/Volumes/JCV-Projects/tools/prod-requests
for x in "$BAK" "$MOVE_REC"; do
  { [ ! -e "$x" ] && [ ! -L "$x" ]; } || { echo "$x 已存在或是懸空連結，停"; exit 1; }
done
# 不得有尚未結案（最後一行 state=moved）的舊移動紀錄；有就先處理那一次
for r in "$RECDIR"/self-media-reinit-move-*.txt; do
  [ -e "$r" ] || continue
  [ "$(grep '^state=' "$r" | tail -n 1)" != "state=moved" ] || { echo "還有未結案的移動紀錄 $r，停"; exit 1; }
done
[ -d "$ROOT/.git" ] && [ ! -L "$ROOT" ] || { echo "ROOT 不是正常 repo 目錄，停"; exit 1; }
ST=$(git -C "$ROOT" status --porcelain --untracked-files=all) || { echo "git status 失敗，停"; exit 1; }
[ -z "$ST" ] || { echo "舊根不乾淨，停"; exit 1; }
OLD_HEAD=$(git -C "$ROOT" rev-parse --verify HEAD) || { echo "讀不到舊 HEAD，停"; exit 1; }
OLD_ID=$(stat -f '%d:%i' "$ROOT") || { echo "讀不到舊根身分，停"; exit 1; }
MOVED_EPOCH=$(date +%s)
printf 'format=2\nts=%s\nmoved_epoch=%s\nroot=%s\nbak=%s\nold_head=%s\nold_id=%s\nold_init_receipt=%s\nstate=moved\n' \
  "$TS" "$MOVED_EPOCH" "$ROOT" "$BAK" "$OLD_HEAD" "$OLD_ID" "填原 init 收據檔名" > "$MOVE_REC"
chmod 600 "$MOVE_REC"
mv "$ROOT" "$BAK"
[ "$(stat -f '%d:%i' "$BAK")" = "$OLD_ID" ] || { echo "搬後身分不符，停"; exit 1; }
echo "MOVED $MOVE_REC"
```

  3. 照第 2 節 init（新收據檔名）＋ `verify`。
  4. **init 或 verify 任一失敗就復位**（build 保持停用、不啟動服務）。從 `MOVE_REC` 讀回 `BAK`、`OLD_HEAD`、`OLD_ID`，**只用這一次的紀錄**，不挑其他 `.bak-*`。紀錄本身自洽還不夠，下面另用三個獨立條件確認它就是這一次：(a) 它是 `prod-requests/` 裡**唯一**未結案（最後一行 `state=moved`）的移動紀錄，且是最新的一份；舊的成功或已復位紀錄都已結案，填進來會被拒；(b) 檔名、`ts`、`bak` 三者的時間戳一致；(c) 若正式位置現有失敗根，它的建立時間不得早於這次的 `moved_epoch`（是這次 init 產生的）。任一不符就不搬、不重啟，所有根與紀錄原樣保留交人工：

```bash
set -euo pipefail
ROOT=/Volumes/JCV-Projects/runtime/live-edit/content/self-media
RECDIR=/Volumes/JCV-Projects/tools/prod-requests
MOVE_REC='填這次的 self-media-reinit-move-<TS>.txt 完整路徑'
{ [ -f "$MOVE_REC" ] && [ ! -L "$MOVE_REC" ]; } || { echo "移動紀錄不是普通檔，停"; exit 1; }
field() { sed -n "s/^$1=//p" "$MOVE_REC" | tail -n 1; }
[ "$(field format)" = 2 ] || { echo "不是本版格式的移動紀錄，停"; exit 1; }
[ "$(grep '^state=' "$MOVE_REC" | tail -n 1)" = "state=moved" ] || { echo "這份紀錄已結案（不是這一次），停"; exit 1; }
# (a) 必須是唯一未結案、且最新的一份
OPEN=0; NEWEST=""
for r in "$RECDIR"/self-media-reinit-move-*.txt; do
  [ -e "$r" ] || continue
  NEWEST=$r                                            # glob 依檔名（時間戳）排序，最後一個最新
  [ "$(grep '^state=' "$r" | tail -n 1)" != "state=moved" ] || OPEN=$((OPEN + 1))
done
[ "$OPEN" = 1 ] || { echo "未結案紀錄有 $OPEN 份，無法確認哪次，停"; exit 1; }
[ "$NEWEST" = "$MOVE_REC" ] || { echo "填的不是最新一份移動紀錄，停"; exit 1; }
# (b) 檔名、ts、bak 一致
TS=$(field ts); BAK=$(field bak); OLD_HEAD=$(field old_head); OLD_ID=$(field old_id); MOVED_EPOCH=$(field moved_epoch)
[ "$MOVE_REC" = "$RECDIR/self-media-reinit-move-$TS.txt" ] && [ "$BAK" = "$ROOT.bak-$TS" ] \
  || { echo "紀錄檔名／ts／bak 對不上，停"; exit 1; }
[[ "$OLD_HEAD" =~ ^[0-9a-f]{40}$ ]] && [ -n "$OLD_ID" ] && [[ "$MOVED_EPOCH" =~ ^[0-9]+$ ]] || { echo "移動紀錄不完整，停"; exit 1; }
# (c) 正式位置若有失敗根，必須是這次搬移之後才建立
if [ -e "$ROOT" ] && [ ! -L "$ROOT" ]; then
  BORN=$(stat -f '%B' "$ROOT") || { echo "讀不到失敗根建立時間，停"; exit 1; }
  [ "$BORN" -ge "$MOVED_EPOCH" ] || { echo "正式位置的根早於這次搬移，不是這次的失敗根，停（全部保留）"; exit 1; }
fi
# (1) 先保全失敗根：init 半成品或 init 成功但 verify 失敗，都先搬開
if [ -e "$ROOT" ] || [ -L "$ROOT" ]; then
  FAILED="$ROOT.failed-$(date +%Y%m%d-%H%M%S)"
  { [ ! -e "$FAILED" ] && [ ! -L "$FAILED" ]; } || { echo "$FAILED 已存在，停"; exit 1; }
  mv "$ROOT" "$FAILED"
  echo "FAILED_ROOT=$FAILED"                            # 記進收據
fi
# (2) 證明原位可安全回復，且備份就是這次搬走的那個
{ [ ! -e "$ROOT" ] && [ ! -L "$ROOT" ]; } || { echo "原位不空，停（兩邊都保留）"; exit 1; }
[ -d "$BAK/.git" ] && [ ! -L "$BAK" ] || { echo "備份不是正常 repo 目錄，停"; exit 1; }
[ "$(stat -f '%d:%i' "$BAK")" = "$OLD_ID" ] || { echo "備份身分和紀錄不同，停"; exit 1; }
NOW=$(git -C "$BAK" rev-parse --verify HEAD) || { echo "讀不到備份 HEAD，停"; exit 1; }
[ "$NOW" = "$OLD_HEAD" ] || { echo "備份 HEAD 和紀錄不同，停"; exit 1; }
ST=$(git -C "$BAK" status --porcelain --untracked-files=all) || { echo "git status 失敗，停"; exit 1; }
[ -z "$ST" ] || { echo "備份不乾淨，停"; exit 1; }
# (3) 全部相符才搬回
mv "$BAK" "$ROOT"
[ "$(stat -f '%d:%i' "$ROOT")" = "$OLD_ID" ] || { echo "搬回後身分不符，停"; exit 1; }
printf 'state=restored\nrestored_epoch=%s\nfailed_root=%s\n' "$(date +%s)" "${FAILED:-none}" >> "$MOVE_REC"   # 結案
echo "RESTORED"
```

     - 印出 `RESTORED` 後，再跑第 5 節回歸的 `verify --approved-sha <原核准 SHA>` 回 `match`，才把 build 加回 config 並重載 MCP。
     - 任何一步停下：保持 build 停用、不啟動服務，保留 `$BAK`、失敗根與 `MOVE_REC` 原樣，回報第一個錯誤，不再試、不刪。
  5. 成功才把 build 加回 config、`check-config`、重載 MCP；舊根 `$BAK` 留著，不刪。成功後在這次的 `MOVE_REC` 末尾補 `state=init_ok` 與新 init 收據檔名結案（`printf 'state=init_ok\nnew_init_receipt=%s\n' "<新收據檔名>" >> "$MOVE_REC"`），之後這份紀錄就不能再拿來復位。
     - 已知限制：12/4 以前沒有 `format=2`／`state=` 的舊移動紀錄一律不被接受；條件 (c) 依賴 macOS `stat -f %B`（建立時間）與系統時鐘；init 在建立根之前就失敗時沒有失敗根可比，只剩 (a)(b)。

## 7. 開發端手動取回改稿（只從本機 commit）

本版沒有遠端 `live`。需要把正式環境的改稿帶回開發時，由自媒體助理在 mac-mini 本機從內容 git 取，不推任何遠端。**本卡只把正式版檔案輸出到一個全新、獨占的交接目錄**，不提供直接寫進開發 worktree 的命令；要不要套用、怎麼合併，由該 worktree 的主人比對後自己改並開 PR。

```bash
set -euo pipefail
DEV=/Volumes/JCV-Projects/app/jcv-self-media
LIVE=/Volumes/JCV-Projects/runtime/live-edit/content/self-media
APPROVED='填 init 收據 source_main 的完整 40 碼'
LIVE_PATH='stock-reports/…/report.html'                  # 要取回的 live 路徑（內容根相對）
[[ "$APPROVED" =~ ^[0-9a-f]{40}$ ]] || { echo "APPROVED 不是 40 碼"; exit 1; }
case "$LIVE_PATH" in /*|*..*|"") echo "LIVE_PATH 不合法，停"; exit 1;; esac
rc=0; git -C "$DEV" show-ref --verify --quiet refs/live-local/self-media || rc=$?
case $rc in
  0) echo "refs/live-local/self-media 已存在，先確認是誰的再處理，停"; exit 1 ;;
  1) : ;;                                              # 確認不存在
  *) echo "查 ref 失敗（rc=$rc），停"; exit 1 ;;
esac
LIVE_HEAD=$(git -C "$LIVE" rev-parse --verify "live^{commit}") || { echo "讀不到正式 live，停"; exit 1; }
git -C "$DEV" fetch "$LIVE" "live:refs/live-local/self-media" || { echo "fetch 失敗，停"; exit 1; }
GOT=$(git -C "$DEV" rev-parse --verify "refs/live-local/self-media^{commit}") || { echo "讀不到本機 ref，停"; exit 1; }
[ "$GOT" = "$LIVE_HEAD" ] || { echo "取到的 ref 與正式 live 不同（期間有改動），停"; exit 1; }
python3 "$DEV/live-edit/init_live.py" diff --source-repo "$DEV" --live-ref refs/live-local/self-media \
  --approved-sha "$APPROVED" || { echo "diff 失敗，停"; exit 1; }
ENTRY=$(git -C "$DEV" -c core.quotePath=false ls-tree "$GOT" -- "$LIVE_PATH")   # 中文檔名不跳脫；其他被跳脫的路徑會在下面比對時停 || { echo "ls-tree 失敗，停"; exit 1; }
[ -n "$ENTRY" ] || { echo "live 沒有這個路徑，停"; exit 1; }
[ "$(printf '%s\n' "$ENTRY" | wc -l | tr -d ' ')" = 1 ] || { echo "路徑對到多筆，停"; exit 1; }
MODE=${ENTRY%% *}; REST=${ENTRY#* }; TYPE=${REST%% *}; REST=${REST#* }; OID=${REST%%$'\t'*}; EPATH=${REST#*$'\t'}
[ "$TYPE" = blob ] || { echo "不是檔案（$TYPE），拒收"; exit 1; }
case "$MODE" in 100644|100755) : ;; *) echo "不是普通檔案（mode $MODE，例如連結），拒收"; exit 1 ;; esac
[ "$EPATH" = "$LIVE_PATH" ] || { echo "路徑不一致，停"; exit 1; }
OUT=$(mktemp -d /Volumes/JCV-Projects/.task-tmp/self-media-live-pull-XXXXXX) || { echo "建交接目錄失敗，停"; exit 1; }
chmod 700 "$OUT"
mkdir -p "$OUT/$(dirname "$LIVE_PATH")"
git -C "$DEV" cat-file blob "$OID" > "$OUT/$LIVE_PATH" || { echo "讀取失敗，交接目錄作廢"; exit 1; }
[ "$(git hash-object --no-filters "$OUT/$LIVE_PATH")" = "$OID" ] || { echo "取出內容和 blob 不符，交接目錄作廢"; exit 1; }
echo "live=$GOT blob=$OID path=$LIVE_PATH out=$OUT/$LIVE_PATH"     # 交給 worktree 主人比對
```

- 交接目錄每次用 `mktemp -d` 新建，只放這次取出的檔；不寫進任何開發 worktree、不寫進主 checkout。
- 任何一步（ref 已存在或查不到、live 讀不到、fetch 或 ref 不一致、diff、路徑不存在、不是普通檔案 blob（目錄、連結、子模組）、讀取或雜湊不符）失敗就停，交接目錄作廢不用。只輸出到交接目錄，不寫正式根、不寫目的 worktree。
- worktree 主人用 `diff -u <自己的檔> "$OUT/<路徑>"` 比對，自己決定怎麼改；目的檔有未提交修改時由主人先處理，交接方不覆蓋。
- `diff` 只列映射路徑上的 `modified`、`deleted_in_live`、`added_in_live`（路徑與 main 相同，見 init 收據的對照表）。
- 不直接 merge 內容 git 的歷史；交接完 `git -C "$DEV" update-ref -d refs/live-local/self-media "$GOT"`（帶舊值，不符就不刪）。
