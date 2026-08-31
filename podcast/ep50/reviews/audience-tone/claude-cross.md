REVIEWER: Claude
MODEL: claude-opus-5[1m]
REVIEW_SUBJECT_SHA256: bd6ea9b7ba793431697d32a8381a7ee87b1228b66b8efca13485df8381258065
PEER_INITIAL_SHA256: 962e84e4dbf2a95b42b3050642fa4d1a5412431f38f2d98574ae1e183889cb86

# EP50 Audience / Tone Cross Review

讀過 Codex frozen initial（`962e84e4…`）與 `codex-cross.md` 之後另建。本輪我沒有回頭改 `claude-initial.md`（`ffd61a4c…` 仍是我的凍結初審），下面每一條撤回都是在這份 cross 裡明寫，不是回寫初審洗綠。

Peer VOICE-05 frozen payload SHA 我自己重算過，沒有採信 brief：以 `tools/lib/voice-05-contract.mjs` 的 `voice05ReviewPayloadSha256()` 對兩份 receipt 各算一次，得 Claude `348098aa…`、Codex `fa67dd30…`，與 brief 給的兩個值逐字相同。`reviewPayload()`（`voice-05-contract.mjs:1082`）不含 `peer_initial_reviews`，所以我在自己 receipt 填 peer 引用不會動到自己的 payload SHA，Codex 已引用的 `348098aa…` 仍然有效。

本輪新跑的量測（唯讀）：三張 `下週族群風向` PNG 的逐列 ink 分佈（背景相對閾值，2160px 原圖）、卡面 CSS 字級換算、逐字稿 anchor grep。未動任何 `--init*`、未碰音檔／卡／Notion。

---

## Concede

> 本節每一項採納的對象都是同一份 Codex frozen initial：`peer_sha256=962e84e4dbf2a95b42b3050642fa4d1a5412431f38f2d98574ae1e183889cb86`。

### C1 · binding 修法我錯了，而且 Codex 的方向比它自己說的更有依據


我初審 BLOCK 理由 #4 寫「正確做法是**重跑 binding 讓它指向 current 稿**」。這是錯的，撤回。

Codex 的原則對：原 binding 是錄音時點的不可變證據。但實際情況比「應該新增一個 receipt」更強——**這個機制已經存在而且是空的**。`recording-binding.json` current 內容就有三個 first-class 欄位：

```
"post_record_adaptations": [],
"post_record_adaptation_chain_schema": "recording-card-adaptation-chain/v1",
"post_record_adaptation_chain_roots": [],
"post_record_adaptation_chain_heads": [],
```

而 `tools/bind-recording.mjs:497` 與 `:519` 分別對 root／head ledger 硬性要求「必須精確涵蓋所有 adaptation scope；ledger 不得刪減歷史」。也就是說，工具端早就把「保留原 binding、另記錄後改動」實作成不可刪減的鏈；我的修法會同時（a）銷毀「錄音當下看的是 27237dd5 那版 title」這個事實，（b）繞過一條已經寫好的路徑。兩件都不該做。

### C2 · AUD-01 我判 pass 是漏審，改 fail

我初審只驗了 `audience-brief.json` 的四層結構（observed／inferences／unknowns／forbidden_inferences），沒有拿音檔去對。Codex 兩個 anchor 我實際 grep 到，都存在：

- `ep50-逐字稿.md:9`｜`[00:17] 我相信就是長期聽節目的朋友應該都是,誒,績效還不錯。`
- `ep50-逐字稿.md:22`｜`[01:21] 我節目的觀眾應該都覺得,誒,應該也是就是走波段。`

brief 把投資方法與績效列在 `unknowns`，音檔卻把兩者講成群體事實。brief 乾淨不能替音檔簽字——這正是 `AUD-01` 的 BLOCK 條件。我的 pass 撤回。

### C3 · VOICE-02 我抓的不是最重的那幾句

Codex 抓到的比我的嚴重，三筆我逐條 grep 核過存在：

- `ep50-逐字稿.md:230`｜`[13:09] 稍微把資金部位不用留那麼多了。`
- `ep50-逐字稿.md:231`｜`[13:12] 稍微就是可以把股市裡面的資金部位給提高。`
- `ep50-逐字稿.md:232`｜`[13:16] 現金就是說可以稍微往下。`
- `ep50-逐字稿.md:497`｜`[21:31] 這種部位就是大家要稍微小心。`

這是對「大家」下的總體資產配置指令，比我列的「大家可以稍微關注一下強茂這支個股」更越線。VOICE-02 的完整集合＝Codex 的配置指令 ＋ 我的 7 句具名個股關注句，兩邊互補不是二選一；scanner 對兩型都零召回這件事不變。

### C4 · 六分鐘暖場我完全漏了，並且它有比 Codex 舉的更硬的 canonical anchor

Codex 用 `ep50-逐字稿.md:79`｜`[06:01] 好,那我們第一段大盤週報開始喔。`。我另外量了標題主角的到場時間：

| 標題主角 | 音檔首現 | 秒 |
|---|---|---|
| ABF | `ep50-逐字稿.md:104`｜`[07:29] …再講一次ABF載板這個議題。` | 449 |
| 七檔 | `:106`｜`[07:36] 我上禮拜五其實不是有開七檔嗎?` | 456 |
| 強茂 | `:128`｜`[08:32] 但最讓我不舒服的是強茂。` | 512 |

全長 22:42。`voice-profile-奎叔.md:189` 的 STR-05 是「**標題主角前 8-12 秒必到場**」，反例逐字寫「標題叫南亞、前 80 秒在講大盤拔河」＝121 views；而 §15 的節標題（`voice-profile-奎叔.md:183`）明寫「**shorts 與長篇稿都適用,用途=長篇寫稿參考**」，所以這條不是只管短影音。449 秒對 8–12 秒，超出約 37 倍。finding 成立，我補上它的 canonical 依據。（歸位問題見 R4。）

### C5 · VAL-01 收斂，把證據補死

Codex 在 cross 收緊初審的 PASS。我把可反證的部分補上：`ep50-逐字稿.md` 全文「本益比」3 次、「估值」3 次，全部在 `:199 :201 :202 :209 :463`，逐句都是「本益比高的電子股」「高估值的股票」這種總經層級；`title-and-description.md` 兩個詞各 0 次。南電／欣興／景碩沒有任何一句落到價格位置。`draft.md:171` 的「ABF 還能跑贏大盤，才表示產業需求強到扛得住估值壓力」是**下週的檢查點**，不是「漲完 12% 的現在能不能追」的答案。VAL-01 fail 雙方一致，這一項不再是 unresolved。

### C6 · 短影音支數是我引錯 canonical，撤回

Codex 對。可核鏈：

- `tools/shorts-policy.json`｜`"clip_count": {"min": 2, "max": 4}`，`_count_ruling`「2-4 支，寧缺勿濫」
- `short-video-tagging.md:58` 與 `:132` 同為「2–4 支」
- `audience-and-tone.md:15` 的 canonical 路由表逐字寫「短影音選段、長度、鉤子、證據、紅線與可機械 gate」歸 `short-video-tagging.md`

我引的「3–4 支」出自 `voice-profile-奎叔.md:82`，那不是短影音門檻的 canonical。**撤回 CHAN-01 的支數半條與 unresolved #10。**

留一筆非 EP50 的 debt：`voice-profile-奎叔.md:82` 與 `docs/self-media/podcast/INDEX.md:47` 都還寫「3-4 支」，與 typed policy 直接矛盾。這是我踩到的坑，下一位也會踩；EP51 前要改其一。

### C7 · `下週族群風向` 卡 03 我判「需退件」過重，撤回到 note 級

結論收 Codex，但**理由不是它給的那個**（見 R2）。真正的依據是 role lock：`card-format-system.md:134` 的 2026-08-30 公開投影修正逐字寫「**卡③負責呈現籌碼快照**，最後一欄用「位置」與 ①②③④ 完整標記；**卡④只呈現分格結果**，不重複卡③籌碼」。四象限結論的主要載體是卡 04，卡 03 的「位置」欄是完整標記，不是該頁主結論。我初審寫「卡 03 的主結論是位置欄」是誤讀了這條 lock。

再加一層：§H 的字級 baseline 自己標「`planned` · 尚未成為全域 live 規則」，並明寫「**本檔不設全域數值下限**」，理由就是會和既有 LOCK 自相矛盾。所以 240px 讀不到「① 埋伏股」在卡 03 是 note，不是 BLOCK。VIS-01 由 partial fail 降為 note。

### C8 · 我的留白數字報錯了

我初審寫「卡 02 下方約 35% 版面全空（表格在 y≈62% 就結束）」。本輪逐列量 ink（2160px 原圖，背景相對閾值 45，footer 灰字也計入）：

| 卡 | 內容止於 | footer 起於 | 空白帶 |
|---|---|---|---|
| 02 上週開獎 | 70.3% | 89.4% | **19.2%** |
| 03 籌碼矩陣 | 77.1% | 89.4% | **12.3%** |
| 04 排行（LOCK） | 76.9% | 89.4% | 12.5% |

62% 與 35% 兩個數字都是我報錯，撤回。卡 02 的 19.2% 確實比另兩張大，但和已 LOCK 的卡 04 只差 6.7pp，不到退件；降為 note。

---

## Refute

### R1 · Codex 的修法方向對，但它指的機制吃不下這三個 target

這是我在 C1 之後仍要頂回去的一點。Codex cross 寫「新增具名、可驗 hash 的 post-record text-correction receipt」，沒有指名由誰產出。實際查過現行實作，**現行 chain 收不了這三個檔**：

- `tools/bind-recording.mjs:137`｜`if (!fs.statSync(abs).isDirectory()) throw new Error('adaptation scope 必須是目錄：…')` — scope 必須是目錄。
- root receipt 強制帶 `canonical_card_format`，而 `resolveCanonical()`（`bind-recording.mjs:142-149`）把它硬編成 `card-format-system.md`。
- schema 名字本身就是 `recording-card-adaptation-chain/v1`。

漂移的 `title-and-description.md`／`rundown.md`／`research.md` 是**檔案**、不是目錄，也沒有 card format 可綁。照 Codex cross 那句話收工，會留下一個沒有任何工具能發的收據——文件說要補、程式不會跑，那就不算修好。

可行的兩條路，兩條都還沒被決定：(a) 把 chain schema 擴出能吃 file scope 的 text 變體；(b) 把 `recording-corrections.md` 升格成 hash-bound 收據。目前 `recording-corrections.md` §0 其實**已經**逐 cue 記了改尺（cue 104／114／119／120），而且被 `tools/check-shorts.mjs:469` 硬擋（窗內含 ⚠ 句沒刪就 fail）——但它是散文，沒有綁任何 target SHA，`bind-recording --verify` 看不到它。列入 unresolved，兩人都不得宣稱已閉合。

### R2 · 不同意「卡 03 的四象限位置在 240px 仍可辨識」

Codex 的 PASS 結論我接受（C7），但它給的理由不成立，而且可量：

卡片 CSS canvas 是 `width:1080px;height:1080px`（`EP50-下週族群風向.html` 的 `.card`），PNG 2160px ＝ `shot.mjs` 的 `deviceScaleFactor: 2`。所以 240px 縮圖的換算係數是 240/1080 = 0.2222：

| 元素 | CSS | 240px 實際 |
|---|---|---|
| 卡 03 `.matrix .nature`（「① 埋伏股」） | 18px | **4.0px** |
| 卡 03 `.matrix td`（股名與數字） | 23px | 5.1px |
| 卡 04 `.quad-label`（「① 埋伏股」） | 15px | **3.3px** |
| 卡 04 `.q-name`（股名） | 21px | 4.7px |

4px 的中文字沒有人讀得出字義——卡 04 的四象限標籤其實比卡 03 那一欄**更小**。把「讀不到但不影響該頁 role」寫成「仍可辨識」，會讓下一集的人把 4px 當成已被兩名 reviewer 背書的可接受字級。這條要留在紀錄上。

順帶把 240px 的判準講清楚：`card-format-system.md:300` 的「240px 必須看得出誰＋具體利害＋為什麼要滑」是**封面**條款；`:320` 的「縮圖看不懂等於沒過」若讀成「每一個資料點都要在 240px 可讀」，則本系列任何內頁資料表（body 一律 23px ＝ 5.1px）全部不合格，等於追溯性地把 50 集都判死。合理讀法是**該頁的角色與命題**要可辨識，不是每個字元。

### R3 · Codex 量錯了卡

我的留白 finding（初審 F3c）主張的是**卡 02**；Codex refute 的「下方留白也約一成多，不是足以退件的三成五」量的是**卡 03**。卡 03 的 12.3% 我實測與 Codex 一致，但那不是我主張的那一張。

淨結果仍是我撤回——因為我卡 02 的 35% 本來就報錯（C8，實測 19.2%）。留這一筆是為了不讓「這個數字已被互相 refute 過」被誤記成「已被驗證」：真正被驗證的是卡 03 的 12.3%，卡 02 的正確值 19.2% 是本輪才第一次量出來的。

### R4 · 暖場的 routing 不是 `AUD-03`

finding 我全收（C4），但歸位要改。`audience-and-tone.md:339` 對 `AUD-03` 的 BLOCK 條件逐字是「第一屏／前 8 秒」，同一格接著明寫：「**8 秒是 `check-shorts.mjs` 的 machine gate；0–3 秒是人工編輯目標，不得升格成 BLOCK**」。把一條 shorts machine gate 套到 22 分鐘 Podcast 載體上去 BLOCK，正是那句話在擋的動作。

正確歸位是 `CHAN-01`（載體節奏）＋ `voice-profile` §15 STR-05。Codex 在 `AUD-03` 與 `CHAN-01` 各記一次，同一個 finding 被算進最小阻擋集合兩次。實質嚴重度不變，但集合要去重，否則下一輪修完一個會以為只剩一半。

（`AUD-03` 我初審的 fail 理由是另一件事：`每週台股大小事` 封面主標「先拆尾盤量，再驗 AI 傳導」在 240px 只剩題材片語，對 `card-format-system.md:300` 的封面條款。Codex 的 `VIS-01` PASS 量的是**可辨識度**，我的 `AUD-03` 量的是**封面內容契約**，兩者不同軸，Codex 的 PASS 沒有反駁到這一條。這一項維持 fail。）

### R5 · 「公開橋樑不存在」不是我的主張，但我的措辭該認錯

我初審 G 節原文是「兩者之間**唯一的橋是上架描述**」——我從未主張橋不存在，Codex 這一項 refute 打到的是我 Unresolved #3 的措辭「卡 02（3 失準）與音檔（4 失準）的公開橋樑要放哪」，那句讀起來確實像不存在。措辭我認錯，在此更正。

精確的 finding 是**分佈**不是**存在**。橋逐字活在 `title-and-description.md`：

> 錄完後我把「看戲別當佈局」改成：個股還原總報酬 5%–10% 算平手。興勤因此從失準改成平手，命中率由 42.9% 變 50.0%；這是對我有利的事後改判，我直接講明。

但三個公開載體的路徑是分開的：只聽音檔的人聽到「四檔失準」（`ep50-逐字稿.md:111`｜`[07:51] 然後四檔它失準。`、`:121`｜`[08:16] 那四檔失準是哪裡?`），只滑 IG 的人看到卡 02 的 score strip「3 失準 · 1 平手」，兩條路都不經過上架描述。所以這同時是 provenance **和** audience 問題，不是純 provenance——這一點我不讓步。

附帶：Codex 寫「Notion current page 也已 readback 驗證同一句」。本輪我無法核——這個 session 的 Notion connector 未授權，且我的作業 scope 明文禁止碰 Notion。我不對這句背書，也不把它算成已閉合的證據；要用它當收據，需要另一份可核的 readback receipt。

### R6 · 短影音 #1 補字卡不是無界問題

Codex 說「若要加興勤字卡，必須確認不讓剪後內容與完整成績再次互相拆台」——顧慮同意，但可以講死約束。#1 已刪掉的 cue 包含 `[08:27] 然後興勤放在看戲那邊` 與 `[08:29] 結果它大贏`，刪除理由記在 `recording-corrections.md` §0 且被 `check-shorts.mjs:469` 硬擋（窗內含 ⚠ 句沒刪就 fail）。所以補的字卡**不得重新引入舊尺敘述**，只能是結果句，例如「興勤錄後改判平手，命中率 42.9%→50.0%，對我有利」。仍是主持人決定，但不是開放式問題。

---

## 兩人最小阻擋集合（去重後）

1. `VOICE-04` — 音檔全程零 disclaimer（雙方一致）。
2. `VOICE-02` — 資產配置指令（Codex）＋ 具名個股關注句（Claude），scanner 對兩型都零召回。
3. `AUD-01` — 音檔把觀眾投資方法與績效講成事實（Codex；Claude C2 撤回原 pass）。
4. `CHAN-01` — 標題主角 449 秒才到場（STR-05 上限 8–12 秒）；`AUD-03` 那一次是同一 finding 的重複計數。
5. `VAL-01`／`VAL-02` — 漲完約 12% 後沒有價格位置回答；brief valuation scope（旺矽）與成品主體（南電／欣興／景碩）對不上。
6. `PERF-02` — 錄後改尺 provenance 未閉合：3 個 text target 漂移，`signed_off_by: null`，且現行 adaptation chain 結構上收不了 file scope（R1）。
7. `check-card-process ep50` FAIL ×3（`CARD-AUD-01`）— 已定位為 `brief_sha256` 過期、零語意漂移，重簽即可（雙方一致）。
8. `AUD-04` — `下週族群風向` 與音檔零交集，卻與 ABF 主線共用 2026-09-04 結算日，公開面沒有一句說兩者無關（雙方一致）。
9. `AUD-03` — `每週台股大小事` 封面在 240px 無具名主角與具體利害（Claude；未被反駁）。
10. `下週族群風向` 封面 footer「看籌碼方向，不是買進排序」已落後 2026-08-30 新策略（雙方一致）。
11. `大小事後來呢` 卡 04 Jackson Hole 是未發生事件卻放在回顧組（雙方一致）。

**已撤回、不再是阻擋理由**：短影音支數（C6）、卡 03 的 240px 可讀性（C7）、卡面留白比例（C8）、「重跑 binding 指向 current」這個修法（C1）。

---

SIGN-OFF: Claude | BLOCK | unresolved=post-record text-correction receipt 的產出機制（現行 chain 只吃目錄 scope）、音檔零 disclaimer 的補救方式、改尺揭露 vs voice-profile §13.5G、改尺橋樑在音檔／IG 兩條路徑的公開位置、短影音 #1 是否補興勤字卡、卡④「歷史 12 筆」用哪一版尺、Jackson Hole 卡重繪或移組、下週族群風向 footer 改寫、editorial-intake-sources 是否退出公開 manifest、卡面 #C9A24B／#8C4A3B 與多 accent 色另案、voice-profile §82 與 INDEX §47 的「3-4 支」與 typed policy 矛盾
