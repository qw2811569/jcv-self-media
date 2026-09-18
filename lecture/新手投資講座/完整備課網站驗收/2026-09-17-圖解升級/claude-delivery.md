# 交付：課程圖解與白話升級（Claude 主筆）

2026-09-17（四）。**未 commit、未 push、未部署。** 待 root 驗收後再由我 interactive 發布原生私人頁。

---

## 1. 實際改到的檔（全部在 gitignore 的 `/docs/self-media/` 或 `.tmp/` 底下，沒有動到任何受版控檔案）

| 檔案 | 改了什麼 |
|---|---|
| `課堂主稿.json` | 唯一內容來源。同步 9/16 價與 9/17 研究；7 檔個股白話段；20 方向逐一列出＋五維評分；新增 4 張課後卡；12 處 figure 掛點；新增 3 題問答 |
| `build-course-materials.mjs` | 新增受控 figure 欄位、尺寸階層解析、`--figures inline\|link`、`--require-figures`、圖片來源白名單斷言、header 雙日期 |
| `奎叔完整備課-2026-09-15.html` | 產出物（私人頁，1,781,202 bytes） |
| `分享教材/classroom.html` | 產出物（投影，1,115,918 bytes，21 頁） |
| `分享教材/after-class.html` | 產出物（課後講義，1,690,400 bytes） |
| `分享教材/source-manifest.json` | 新增 `market_as_of_note` / `figure_mode` / `figures` / `pending_figures` |
| `9月20日-奎叔備課新版入口.md` | 順位、價格日、頁數、圖片契約、**未部署**狀態 |
| `9月20日資料使用索引.md` | 同上＋圖片來源與重建指令兩列 |
| `assets/industry-ink/display/*.jpg` + `display-manifest.json` | **新增**：root 原檔的顯示尺寸副本（7 檔，1,168,829 bytes）。**root 的 `*.png` 原檔與 `*.jpg` web 檔未被修改** |
| `.tmp/course-illustrated-20260917/` | design-decision.md、build-display-tier.sh、兩支測試、本檔 |

## 2. 產生指令

```bash
cd docs/self-media/lecture/新手投資講座
node build-course-materials.mjs                      # 預設 inline，三頁自足
node build-course-materials.mjs --figures link --out <dir>   # 圖片改成獨立檔部署
node build-course-materials.mjs --require-figures    # 缺圖就 exit 1（root 最後 QA 用）
../../../../.tmp/course-illustrated-20260917/build-display-tier.sh   # 重建顯示尺寸圖（sips，WIDTH=1100 QUALITY=55）
```

## 3. 檢查與結果

```
node .tmp/course-illustrated-20260917/claude-figure-guard.test.mjs    → 19 passed, 0 failed
node .tmp/course-illustrated-20260917/claude-content-check.mjs        → 51 passed, 0 failed
zsh  .tmp/course-illustrated-20260917/claude-gate-calibration.sh      → baseline green, mutant KILLED
```

**figure guard（兩側都校準過）：** 良性真圖能過並 inline 成 data URI；`../`、絕對路徑、子目錄、`https://`、
`//`、`data:`、`javascript:`、空 alt、未知欄位、非物件、slide 穿越、extension 遠端 —— 12 種全部 throw。
寫進自由文字 HTML 的 `<img onerror=...>` 被既有 sanitizer 丟掉（`img` **沒有**加進白名單）。
缺圖時頁面印可見佔位、manifest 記 `pending_figures`、`--require-figures` 轉成 exit 1。

**content check：** 舊 9/15 數字（51.35%／32.79%／22.12%／30.71%／47.46%／42.50%／+0.17%／
3,115／1,510／159.50／6,035）只允許出現在明確標「上一版／9月15日」的對照句裡，否則紅。
這條規則不是逐個數字列舉，是「必須有對照標記」的通則。**mutation 實測：** 塞一句沒有標記的
「華邦的基準空間是51.35%」進 decision-models，gate 由綠轉紅並指名該數字；還原後回綠。
基準線先確認是綠的才下 mutant，避免每支 mutant 都看起來被殺。

其他已驗：配時 11 列逐格未動、主講合計 75 分鐘；公開兩頁不含講師備忘／私人筆記／秘密卡；
私人頁 localStorage 鍵值 `kuishu-notes-20260915-v1` 未變（既有筆記不會消失）；
三頁所有 `<img>` 都是 inline data URI 且都有 alt；16／4／47／52／57／60／34／1,975 全部寫在頁面上且與
`theme-cases.json`、`extra-challengers.md` 逐碼核對通過。

## 4. 給 root 的三個判斷點

**(a) 私人頁 1.78 MB，可能超過 Claude Artifact 上限。** 前一版 V20 是 181,373 bytes，現在是 1,781,202。
純文字部分只增加約 40 KB，其餘是 7 張 inline 圖。
- 縮小的旋鈕在 `build-display-tier.sh`：`WIDTH=1100 QUALITY=55`（現在每張約 135–185 KB）。
  改成 `WIDTH=900 QUALITY=45` 每張約 100 KB，三頁各省約 0.5 MB。
- **私人頁不能改用 link 模式**，Claude Artifact 沒有同源 assets 目錄，改了就不是離線單檔。
- 參考：link 模式下 private 222,861 / classroom 45,261 / after-class 132,059 bytes ＋ 1.1 MB assets 目錄。
  公開兩頁要走這條的話要動 nginx 與部署清單，那是你的範圍，我沒碰。

**(b) 奇鋐那篇 stockfeel 需要你核查。** 我把它的每一列都標了來源等級寫進 `avc-evidence` 卡：
公司年報揭露（AWS／Google／Meta／OpenAI 供應鏈）、公司預告（VR200 2026Q3 出冷板）、
公司目標聲明（每個 ASIC 專案目標市占 >50%）、法人預估（TPU v8 份額 40–45%、430 萬顆、
Trainium 3 Q4 小量、Compute Tray 產值 +40–50%）、TrendForce 市調（滲透率 33→53→60%）。
**你若推翻任何一列，改那一列即可，不必重寫整段。** 我沒有拿任何未核實市占去乘營收。

**(c) 檔名沒改。** `奎叔完整備課-2026-09-15.html` 被 4 份文件與你的部署／QA 腳本引用，
本輪改名等於在你正在跑的流程底下抽地毯。改成在頁面抬頭與兩份入口明寫「檔名是固定識別碼，
不是價格日」。要改名的話由你決定時機，我再一次改完所有引用。

## 5. 尚缺（沒做的就寫沒做）

1. **未部署、未發布原生頁。** 固定網址與 Claude Artifact 都還是前一版。
2. **未做真人計時彩排。** 配時逐格沒動，但 sectors 段從 5 張投影變 6 張，13 分鐘的口條密度我只用
   `coach` 欄配了秒數（順位1＋緯創2＋智邦2＋奇鋐2＋華邦AES2＋聯茂光聖1.5＋反例1.5＋問答1），沒有實際計時。
3. **未在真裝置（含 375px）看過。** 圖片 CSS 有寫 `max-width:100%` 與投影 `max-height:52vh`，但沒實機驗。
4. **順達 3211、昇達科 3491 仍無同窗模型**，頁面照實標「待補」，沒有假裝 57 檔都排名過。
5. **PB 教學例仍是 9/15**，因為本輪研究沒有金控的 9/16 數值。頁面上明講了為什麼。
6. **`build-display-tier.sh` 依賴 macOS `sips`**，在 Linux VM 上跑不了。目前不影響部署
   （`build-course-materials.mjs` 本身不 resize，只讀已存在的 display 檔），但若 VM 要重建圖片階層需另補。

---

## 6. 逐條回應 root 的 `root-evidence-for-claude.md`（14 點，13 採納 / 1 附反證）

| # | root 指出 | 我的處置 |
|---|---|---|
| 1 | TPU 是 Google 設計的 ASIC，講「輝達GPU與Google TPU等客製ASIC平台」，不能三個獨立籃子 | **採納**。正文與 `avc-evidence` 改用這個說法，加 Google 官方文件連結。gate 斷言「不是第三個籃子」 |
| 2 | 不要複製 StockFeel 大量文字或未溯源數字，客戶市占不必進講稿 | **採納，且做得比要求更狠**。原本我是「標明是法人預估」，現在是**整組拿掉**：40–45% 份額、430 萬顆、Compute Tray +40–50% 全部不進教材，並在卡片上寫明「刻意不帶進課堂」的理由。gate 斷言這些字串不得出現 |
| 3 | 元大原始報告已取得，日期是 2026-04-22，不是「4 months」 | **採納**。改引元大原始 PDF 連結與真實日期，明寫「四月的預測不能當成九月已經發生」；並引用其第 9 頁「Rubin 集採可能壓低冷板價」當作看多報告內部的反例 |
| 4 | 9/12 具名媒體轉述財務長／事業處副總：ASIC 最快 2027 收入占比超 GPU | **採納**，放在「公司展望」層，註明未取得錄音逐字稿 |
| 5 | 不要新造「九月營收低於 340 億就下修」硬閾值 | **附反證，保留**。這不是我造的：`challengers-research.md:70` 原文「若九月低於340億、Q3毛利退到18%左右、後续客戶拉貨轉弱，基準盈利橋需下修」，`challengers-models.json` 也含 340／390／0.18。它是模型自己的下行對照（基準九月假設 390 億）。我在頁面上把出處寫出來，並在 build 前加了 provenance 斷言：若這句話不在凍結研究裡，腳本直接 throw。**如果你仍要拿掉，說一聲，我改。** |
| 6 | PB 維持 9/15 並另標日期是對的 | 已如此，未動 |
| 7 | 優先用 .jpg／WebP，避免每頁數十 MB；避免同頁同張重複 | **採納**。renderer 解析順序 display → web → original，**永遠不會內嵌 3 MB 的 PNG**。我另建 `display/` 階層（1100px q55，每張 135–185 KB，比你的 jpg 更小）。另加斷言：同一頁不得內嵌同一張圖兩次（實測 0 重複） |
| 8 | 用 `image-manifest.json` 的 `verified_alt`，我原本的 alt 與實際圖不符 | **採納**。12 個掛點的 alt 全部換成你逐圖視看的 `verified_alt` 原文，並加斷言：缺 `verified_alt` 就 throw |
| 9 | 公司「預告」仍是展望，不是已發生 | **採納**。證據表由兩層改成**三層**：已發生（財報／官方資料）／公司展望（法說與具名轉述）／外部研究。加 gate 斷言「展望不是實績」在頁面上 |
| 10 | 藥證核准、歷史股價不是盈利證據；PB／淨值也不是 | **採納**。藥品／CDMO 與金融的「盈利證據」由 2 降為 1，理由改寫成營收／財報口徑，並在評分卡的維度定義表明列「什麼不算」 |
| 11 | 族群評分其實採代表公司，需明列 | **採納**。每一列加「評分代表案例：XXX」，評分卡第一條限制就寫「同方向其他公司沒有被這個分數涵蓋」 |
| 12 | 評分只叫「研究支持度」，不能假市場勝率，待補不是 0 | **採納**。全面改名為「研究支持度」，標題與內文都否認勝率；待補與 0 的差別獨立成一段 |
| 13 | 分數不能純計完成度讓做得深的必贏 | **採納**。評分卡第二條限制明寫「跨層級不能比分數，否則你比的是我們的工時，不是機會」；排序改用證據層級，同層級內才互比 |
| 14 | 加可展開的 34 列官方分類覆蓋表，母體日期仍 9/15 不可混寫 | **採納**。`all-sector-decisions` 底下加 `<details>` 展開 34 列上市／上櫃檔數；**加了算術斷言：34 列加總必須等於 1,975，實測相符**。卡片開頭明寫「全市場母體仍是 2026-09-15 的橫斷面，候選更新到 9/16 不代表全表也更新」 |

### 因為這輪修正而改掉的 gate

原本 gate 斷言的是我自己的舊措辭（「法人預估標明」「TPU本來就是ASIC的一種」），
改完正文後它們變紅——**紅得有道理，因為它們釘的是我的句子，不是規則**。
已改成釘 root 的規則：未溯源市占字串不得出現、三層必須齊、展望不是實績、
元大日期、代表案例、跨層級警語、母體日期、34 列加總＝1,975。
檢查數由 51 增至 **68**，全綠；stale-number mutation 仍被殺。
