# EP50 audience／tone initial review（Claude · 獨立完成）

REVIEWER: Claude
REVIEW_SUBJECT_SHA256: bd6ea9b7ba793431697d32a8381a7ee87b1228b66b8efca13485df8381258065

- candidate_set_sha256：`6c9d2dd52599ed31dcede07260cd2917512c621c173faeb2bfafe4fee00cd65e`
- 本人 VOICE-05 receipt：`claude-voice05.json`，frozen payload SHA-256 = `348098aa9380823d7a74eb8f09ac2206aea9ae7554c5150d25d91a4c174320e2`
- 方法：讀完四份 canonical（`audience-and-tone.md` v1.6、`voice-profile-奎叔.md`、`card-format-system.md`、review template）＋ `audience-brief.json`＋`audience-tone-signoff.json` 綁定的 15 份 current artifact ＋ `recording-corrections.md`；三組 carousel 的 13 張 current PNG 逐張以 1080 實看，並另判 240px 縮圖。
- 未讀：`reviews/audience-tone/` 內任何 Codex initial／cross review（本輪要求獨立）。
- 機器輔證只作定位，語意裁決由本人負責。本輪實跑且為唯讀的：`tools/check-card-process.mjs ep50`、`tools/check-shorts.mjs ep50`、以及以 `validateVoice05Handoff` 對本人 receipt 做的本地形狀驗證。未跑、也未觸碰任何 `--init*`。

---

## Findings

### A. 逐份 current artifact

**A1 `draft.md`（46464d8a…，與 `recording-binding.json` 綁定一致）**
內部一致、口吻合格。第二段開場「EP48 卡上凍結七檔。這七檔只算研究成績，持股績效另外算。」把 tracking 與持股切乾淨，符合 PERF-02。三段結構、開場／結尾 IP 句、金居「先講理由再講結果」都到位。**但它記載的是錄音當時的舊尺**：「成績是一檔大中、兩檔中、四檔失準。」與 current effective（1 大中／2 中／1 平手／3 失準）不同。這一點本身不是錯——稿要對得上音檔——但它讓 `draft.md` 成為三個公開面裡唯一沒有平手的那一份，詳見 G 節。

**A2 `title-and-description.md`（4ed82204…）**
標題「EP.50｜上週七檔只中三檔，強茂那筆我站錯邊｜下週先追 ABF」三段式，具名主角＋認錯＋下一題，合 §14.5 的鉤子要求。第二段把 baseline 42.9% 與 effective 50.0% 並列，並且明寫「這是對我有利的事後改判，我直接講明」——這是本集最重要的一句誠實揭露，**必須保留**。
兩個問題：
- **長度／體例**：§14.5 定 4–6 行＝一句反差開頭＋3–4 個 bullet。current 是 1 句開頭＋5 段，且第 2、3、5 段都給了結論（「命中率由 42.9% 變 50.0%」「這種盤我只留一條主線」「獲利約兩成」）。§14.5 明寫「每個 bullet 是一個問題或一個懸念，不給結論」。目前描述比較接近摘要。
- **與 §13.5G 的張力**：「錄完後我把『看戲別當佈局』改成：個股還原總報酬 5%–10% 算平手」是在對觀眾解釋判定機制的改法，正是用戶當場退過的那一型（「別老是解釋過程」）。我的判斷是**這裡誠實優先於 §13.5G**，因為省略它就等於靜默受益；但這是規範衝突，不是我可以單方拍板的，列進 unresolved 交主持人裁。

**A3 `ep50-逐字稿.md`（4360923…，canonical final）**
內容忠實、口吻真實（「錄的跟屎一樣」「幹，這個東西不行」屬人設內）。三個實質問題：
- 開場說「大家好」，`voice-profile` §10 的 IP 開場是「各位好」，`draft.md` 也寫「各位好」。音檔已定，不可逆，只作記錄。
- **整集沒有任何 disclaimer**。`grep` 全文：非投資建議 0、觀念分享 0、明牌 0、韭菜之力 0、大戶座談 0。`draft.md` 三句都寫了，錄音時全部沒念。§13B 定「合規 disclaimer 整集只在收尾一次」——一次不是零。見 B/VOICE-04。
- 檔頭 blockquote 印了 `tools/build-transcript.mjs`、`ep50/EP50.srt` 與一個「——」破折號。這份檔案被綁進公開 artifact manifest；§13A 禁破折號、`CARD-COPY-06`（狀態仍是 `planned`，所以沒有 gate 會擋）禁內部 token。嚴格說這是產生器 banner 不是奎叔文案，嚴重度低，但上架前要決定它跟不跟著出去。

**A4 `ep50-逐字稿-標註版.md`（18f621a9…）**
末句已對到 `[22:41.16] 下禮拜三見。`，與正式 MP3 時間軸吻合。**舊的「標註版尾句在正式 MP3 無對應」finding 在 current 檔上已不成立，不得沿用。** 短影音區塊標示（🎬 短影片 #1／前 3 秒字卡／⟵ 主角／⟵ 前 8 秒答案）齊全；#1 的主角 07:36.66 與答案 07:43.66 相距 7.0 秒，落在 `AUD-03` 的 8 秒 machine gate 內。

**A5 `EP50.srt`（2fa175ae…）／A6 `EP50.逐字稿.txt`（2f426085…）**
與 canonical 逐字稿同源，cue 4 起於 21.66s 承載本集第一個市場命題。用作 VOICE-05 anchor 面時 unit 邊界清楚（cue 級），是三個 representation 裡最適合掛 contrast anchor 的一份。

**A7 `EP50.raw.srt`（2795ae46…）／A8 `EP50.raw.逐字稿.txt`（068ffb2a…）**
ASR 原始版，與 `asr-correction-receipt.json`／`asr-corrections.local.json` 對應。raw 與 current 的 cue 編號差 3（raw 102–132 ↔ timing.i 99–131；raw 304–337 ↔ timing.i 301–334），`shorts.json._source` 已明寫這個位移，`recording-corrections.md` §0 用 timing.i、§1 用 raw cue。**這是本集最容易被下一位讀者搞錯的一件事**：兩張表用兩套編號，只靠散文說明。我逐筆對過，映射正確（§1 raw 305「南電〔聽不清〕」＝ timing.i 302，正是 #2 唯一刪除的那一 cue）。

**A9 `recording-binding.json`（926e75cb…）**
17 個 target 中 3 個漂移，見 G 節。另外 `editorial-intake-sources/late-start/*.html` 被標成 `kind: "card_html"`——它們是公開資訊觀測站的法說會清單原始抓檔，不是卡。標籤錯會讓後續讀者以為那兩份是卡面。

**A10 `shorts.json`（2306cecd…）**
`check-shorts.mjs ep50` current 實跑 PASS：#1 79s−17s=62s、#2 63s−1s=62s。#1 的 7 個 whole-cut（108／104／114／119／120／111／112）精確覆蓋 `recording-corrections.md` §0 全部五筆 ⚠ timing.i cue；#2 的唯一 cut（302）覆蓋 §1 唯一落在窗內的未解 cue。剪完之後 #1 只留下豐泰、富喬、強茂三筆失準，與 effective 的 3 失準恰好對上——這個收斂是對的。詳見 C 節的但書。

**A11 `title`/`draft` 以外的公開稿：無 `caption.md`。** manifest 沒有 caption 面，IG 三組輪播目前沒有對應的 caption 文字 artifact 進 handoff。若實際發文會另寫 caption，那份文字不在本輪 subject 內，等於沒被審。

**A12 `voice05-candidates.json`（c1a1c8b1…）**
以 current tree 重跑 scanner 比對：manifest 與 current scan **完全一致**（`validateVoice05Handoff` 沒有回 "candidate manifest 與 current artifacts／scanner 結果不一致"）。所以它是 current、不是 stale。三筆 candidate 是同一句在 SRT／衍生 txt、標註版、canonical 逐字稿三種 representation 的 occurrence，逐筆裁決見 `claude-voice05.json`。
**但 candidates=3 不等於「沒有指令風險」**：scanner 的 `NO-DIRECTIVE-B/C` 只認「不要／別＋動作」句型，抓不到「大家可以關注一下 X」。current 逐字稿有 7 處（見 B/VOICE-02），全部在 scanner 盲區。零 directive candidate 是 pattern 沒中，不是內容乾淨。

**A13 `editorial-intake-sources/late-start/mops-conferences-otc-202608.html`（7258484c…，可見文字 39,322 字）／A14 `…-sii-202608.html`（9565afa5…，80,585 字）**
公開資訊觀測站法說會清單原始頁，`<title>` 就是「公開資訊觀測站」，內容是民國紀年表格（115/08/18…）。零奎叔文案。它們被綁進「公開 artifact manifest」也進了 VOICE-05 掃描 universe，造成兩個後果：(1) 12 萬字第三方樣板稀釋掃描面，讓 `surfaces` 數字看起來很大但語意含量為零；(2) 民國年在 current 卡面上沒有外洩——我逐張比對過三組卡的每個日期，全部是 `YYYY-MM-DD(Www)` 且星期由 datetime 算出，`E.1` 這條沒有被違反。這是結構問題不是本集錯誤，但下一集之前該讓 intake source 退出公開 manifest。

**A15 三份卡面 HTML**（`上週大小事開獎`daecf381…／`下週族群風向`b7f55073…／`每週台股大小事`a7ac6714…）見 F 節。

---

### B. 21 個 check 逐項

| ID | 裁決 | 依據（current artifact） |
|---|---|---|
| `AUD-01` | pass | brief `audience_evidence` 有 observed／inferences／unknowns／forbidden_inferences 四層，未把人口或知識程度寫成事實。 |
| `AUD-02` | pass | primary `newcomer`／secondary `loyal`，`minimum_context_for_newcomer` 有寫「EP48 曾把七檔依事前條件凍結」。 |
| `AUD-03` | **fail** | `每週台股大小事` 封面 h1＝「先拆尾盤量，再驗 AI 傳導」，240px 只看得到題材片語，沒有主角。同一集姊妹卡做得到（「台光電除息後漲回，廣度卻只剩三成六」）。§10／§G「封面不是目錄」。短影音端則 pass（#1 7.0s、#2 2s 內先答）。 |
| `AUD-04` | **fail** | `下週族群風向` 首次點名七檔，卡上沒有任何一句交代這份名單從哪來、跟節目主張是什麼關係；而節目正好在說「下週先追 ABF」。新觀眾與熟客都會把兩者合成一本帳。詳見 F4。 |
| `JOB-01` | pass | 公開面沒有出現四題／五關／框架／QA 語言；`.rule`、`.q-sig`、`.q-cash`、`.quad-take` 在 current HTML 的 DOM 內都不存在（`q-sig` 僅殘留於 CSS），`CARD-STRATEGY-PRIVATE-01` 的公開面要求成立。 |
| `JOB-02` | partial | `每週台股大小事` 卡 03 是本集最好的一頁：ABF 白話定義＋六檔對照＋需求門檻＋撤回條件。但卡 02（MSCI）整頁沒有任何個股、沒有任何數字，科普完就結束——而節目裡 MSCI 正好綁著金居出場與南電／景碩沒升上去，最具體的鉤子沒被用。 |
| `VOICE-01` | pass | 逐字稿問完即答（「四檔失準是哪裡?」下一句就給豐泰）；數字後有 verdict（「十三個百分點」接「籌碼警告有用」）。 |
| `VOICE-02` | **fail** | current 逐字稿 7 處「大家可以…」，其中三處綁具名個股：`[09:09] 大家可以稍微關注一下強茂這支個股`、`[10:15] 大家可以去看一下健策跟高力`、`[22:30] 所以大家可以稍微留意一下`（承景碩）。`draft.md` 這七句**一句都沒有**，全是臨場加的。§4「不要對讀者下指令」＋§9「不命令」。卡面側則乾淨：三份 HTML 的「我／我們／你」計數皆為 0，`CARD-CARRIER-01` 通過。 |
| `VOICE-03` | pass | 全公開面 `——` 僅 1 次且在逐字稿產生器 banner；沒有連續對仗、疊格言或否定式起手。卡面 footer 的判讀句（「事件有截止日，判斷也要有期限」）一頁一句，未成格言牆。 |
| `VOICE-04` | **fail** | 邊界不是「只講一次」，是**一次都沒有**：音檔全程零 disclaimer（見 A3），而本集具名超過二十檔個股、給了進出場與撤回條件。卡面 footer 有「觀念分享 · 非投資建議」、上架描述有一次，唯獨聽眾聽到的那個載體沒有。另有一處輕度自保：`每週台股大小事` 卡 03「目前已知　確切台灣公布時間以公司公告為準」——時間精度對判斷不構成影響，屬 §13B 該刪的那類。 |
| `VOICE-05` | **fail（unresolved，非 candidate 本身）** | 三筆 candidate 我全判 `supported_contrast_thesis`／`retain`，逐筆理由與 anchor 見 `claude-voice05.json`；就 candidate set 本身沒有需要 rewrite 的項。fail 的是**覆蓋面**：scanner 對「大家可以關注 X」型指令零召回（A12／VOICE-02），所以 `candidates=3` 不能當作 VOICE-05 語意 PASS。 |
| `CHAN-01` | **fail** | `下週族群風向` 這一組與音檔完全脫鉤（G 節），等於把一份 forecast 帳本放進一個沒有提過它的節目週期。另外 §11 定短影音每集 3–4 支，current 只有 2 支。 |
| `VIS-01` | partial fail | 13 張逐張看過。240px 下主標全部可讀；**但 `下週族群風向` 卡 03 的主結論是「位置」欄（①埋伏股／②已發動／③雙賣風險／④法人分歧），在 240px 約 3–4px，完全不可讀**，該頁縮圖只剩「下週 7 檔籌碼」六個字。§H「縮圖看不懂，等於沒過」。 |
| `VIS-02` | partial fail | `每週台股大小事` 末頁（深底）用「9 月 7 日 ABF 載板三檔仍贏大盤」回扣封面的「再驗 AI 傳導」，成立。`大小事後來呢` 封面問「真正留下哪條線？」，末頁只回答「市場仍集中」，**整組五張沒有一次講到 ABF**，封面拋的問題沒被自己的輪播回答。色彩節奏三組都是淺…淺→深，末頁深底，`CARD-RHYTHM-01` 成立。 |
| `PERF-01` | pass | 開獎在卡 02（系列 role lock 的 proof-before-promise 位置），score strip 先給「1 大中 2 中 3 失準 1 平手」與「3 中／7 檔」，分母與失準項全列、未刪輸家。**注意：不要因為封面沒放成果就判 PERF-01 fail**——`§4.1` 封面主標鎖死「下週誰先表態？」，`audience-and-tone` 開頭明寫已 LOCK 的系列結構不因通用視覺原則被推翻。 |
| `PERF-02` | pass（附條件） | 口徑誠實：footer「本週實際窗 2026-08-24(Mon)→2026-08-28(Fri) · 漲跌幅已納入除權息」，大聯大與興勤都標「含除息還原（盤面原始…）」，判定只用四詞，沒有勝率、沒有「我賺了」。我另外核了混尺是否會在卡面產生可見矛盾：Q1–Q3 沿原契約（相對大盤）、Q4 用錄後新尺（個股還原總報酬），但同為「別追」語意的四筆排出來是 領先1.0pp→中、領先3.2pp→平手、領先9.6pp→失準、領先13.3pp→失準，**單調、無可見反例**，讀者不會讀出矛盾。附條件在 G 節（卡與音檔的計數差）。 |
| `VAL-01` | **fail** | 本集最強的公開主張是「下週先追 ABF」，而 ABF 三檔剛走完一週 +12%。current 公開面沒有任何一句回答「漲過了現在還能不能追」。「本益比／估值」在 draft 與逐字稿各出現 3 次，**全部是總經論證**（長債壓力是高估值電子股的天花板），沒有一次落到南電、欣興、景碩任何一檔。 |
| `VAL-02` | **fail** | brief 的 `valuation.method_by_subject` 只寫旺矽，但旺矽在 current 公開面上**完全沒有估值敘述**——它只在卡 03／04 出現代號、−8.0% 與「① 埋伏股」。反過來，真正需要估值答案的南電／欣興／景碩不在 brief 的 valuation scope 裡。`audience-and-tone` §11 明寫「宣稱不適用但成品實際在講，直接 BLOCK」；這裡是 applies=true 但宣告的主體與成品講的主體對不上，同一條的另一面。也沒有任何估值 as-of 日與績效截止日的分離標示。 |
| `VAL-03` | partial | 沒有「歷史低檔＝便宜可買」這類誤譯（本集根本沒給倍數），這一半 pass。財報品質檢查有做但只做半套：南電「營業利益率回到兩成以上」、欣興「本業每做一百塊留下十五塊」、景碩「三百億資本支出、需求晚到成本先跑」都是獲利品質語言，缺的是把它接回價格位置。 |
| `MEAS-01` | pass | brief 有單一 hypothesis 與單一 primary metric（Podcast 完成率），公開面沒有任何流量因果宣稱。 |
| `READ-01` | pass | 逐字稿就是實際念出來的樣子，句子長度、語助詞、臨場中斷（`[400–401] 讓下來……下週`）都保留，不是書面稿。反過來說，VOICE-02 那 7 句正是「唸出來才有」的證據，這條 check 本身健康。 |

---

### C. 短影音

- `check-shorts.mjs ep50` current PASS，兩支各 62s。#1 前 8 秒答案到位（7.0s），#2 2 秒內。標題「七檔成績有夠爛」直接取自 `[07:43] 那個成績真的有夠爛的`，是本人原話，不是後製金句。
- #1 開場字卡「EP48 七檔開獎｜七檔只中三檔」與 current effective 相容（大中＋中＝3），也與 baseline 相容，這個收斂是對的。
- **但要把話講明白**：#1 刪掉的 cue 裡包含 `[08:27] 然後興勤放在看戲那邊` ＋ `[08:29] 結果它大贏`。那正是主持人當下看起來最難看的一筆，而它被刪的理由（避免舊尺重新發布）正當，**淨效果卻是最高觸及的那個載體變得比錄音溫和，而且沒有任何一句提到興勤已改判平手**。上架描述有揭露、短影音沒有。建議：#1 收尾字卡補一行「興勤錄後改判平手，命中率 42.9%→50.0%（對我有利）」，讓揭露跟著觸及走，而不是留在最少人看的那一面。
- 只有 2 支，§11 定 3–4 支。逐字稿 `[02:05]–[02:25]` 主持人自己講了為什麼常常沒出短影音；這是內容節奏問題不是合規問題，但要記一筆。

### D. 績效

`research.md` 的口徑寫得完整（baseline 42.9%、effective 50.0%、平手不進分母、興勤改判對主持人有利、不回寫 EP48 契約），`reveal-adjudication.json` 的 `authority_provenance` 留了主持人原話，ruling 套用 EP48 全部 Q4 calls 而不是只挑興勤——這是正確的做法，避免單檔改判。公開面上：卡 02 只顯示最終判定（合 §4.1「公開卡不印改尺製程」），上架描述負責揭露改判。**唯一結構性缺口是 D↔G 的接縫**：卡說 3 失準、音檔說 4 失準，兩個最多人消費的載體對不上，中間那座橋只有上架描述一個地方。

### E. 估值

見 B 的 `VAL-01`／`VAL-02`／`VAL-03`。一句話：**本集把「值不值得追」問題留給了下週的 Broadcom，但 §9.2 要的是「現在」的價格位置回答**。而且 §9.2 第 5 點給的出口很便宜——三組白話結論（估值還能談／等財報證明／價格先跑）——南電、欣興、景碩剛好可以各配一個，卡 03 的「六檔對照」列旁邊就有空間。

### F. 視覺（13 張 current PNG，1080 實看＋240px 判讀）

**F1 `大小事後來呢` 5 張**：封面 h1 具名台光電＋已驗證衝突，240px 完全可讀，是三組裡最強的封面。頁序＝已公布事實→盤面反應→目前判斷→下一個檢查點，`§4.2` 逐項成立；公開用語零違規（無開獎／命中／勝率／說對說錯）；末頁深底＋footer 免責。
兩個問題：(a) **卡 04（Jackson Hole）是未發生事件**——演說在 2026-08-28(Fri) 22:00，資料截止就是同一天，所以一組叫「後來呢」的回顧輪播裡有一頁是純事前條件。brief 自己記了這個例外，但 IG 讀者在演說之後才滑到它，看到的是過期的條件句。建議：出貨前重繪該頁，或把它移進 `每週台股大小事`。(b) 封面問「真正留下哪條線？」全組沒答（見 VIS-02）。
另記：資料夾與 PNG 檔名仍是 legacy slug `上週大小事開獎`，`§4.2` 的豁免原文只寫給 EP48；公開文案已正確用「大小事後來呢」，但檔名會跟著圖被轉出去。

**F2 `每週台股大小事` 4 張**：卡 03 是全集最好的一頁（ABF 白話定義、六檔具名對照、需求門檻、撤回條件），末頁深底且有 callback。問題在封面（AUD-03）與卡 02 空心（JOB-02），以及卡 03 那句自保尾巴（VOICE-04）。

**F3 `下週族群風向` 4 張**：色序淺淺淺深、浮水印 表態／開獎／籌碼／表態、封面主標鎖字、kicker「兩市僅 36% 上漲之後」合半鎖公式（含數字＋句尾之後＋≤14 字）、`截至 2026-08-28(Fri)`與`下週＝2026-08-31(Mon)–2026-09-04(Fri)`都由 script 從 `data-date` 用 datetime 算出（§E.1 成立）。卡 04 四格等高、空格留空、不加大數字不加虛線框——**這是 LOCK 要的樣子，不要當成排版缺陷退回**。
三個實質問題：
- **F3a 封面 footer 與卡 03／04 互相拆台。** footer 固定字「看籌碼方向，不是買進排序」，但 2026-08-30 新策略已經定「籌碼只能對 Q1 降低信心或否決，不得提名」。卡 03 第一列就是旺矽：外資 +198、投信 **−1,649**、週報酬 −8.0%，位置「① 埋伏股」。照 footer 教的讀法讀下去，讀者會得到「投信在倒貨的股被放進埋伏格」這個看不懂的結論。footer 是 2026-07-03 鎖的，策略 2026-08-30 換了，這條字沒跟著換。這不是能靠公開解釋機制解決的（機制是內部資產），要改的是 footer 那句話本身。
- **F3b 卡 03 的主結論在 240px 不可讀**（VIS-01）。
- **F3c 卡 02 下方約 35% 版面全空**（表格在 y≈62% 就結束），§H「底部不可留大空白」。卡 03 也有較輕的同樣情形。
另記三點，都**不算 EP50 的退回理由**，但要留痕：(i) 卡面用了 `#C9A24B`（金）與 `#8C4A3B`（磚紅）兩個不在 §4.5A 授權色票裡的顏色，並讓四格各有一個 accent 色，與 §10「橘色只作當頁唯一語意錨點」不合；我比對過 `ep48/下週族群風向` 的 HTML，**色票完全相同**，所以這是既有系列慣例、不是本集新增，EP48 已公開且 append-only，應另案裁決不要卡在 EP50。(ii) 卡 03 footer 只寫「上市／上櫃普通股 · 單位：張」，`§4.1` 全市場籌碼鐵律第 1 條要的是「上市 N＋上櫃 N」的實際檔數。(iii) 卡 02 的判定詞「大中」與卡 03／04 的個股「大中 6435」在同一組輪播裡撞名，讀者掃過去會頓一下；股名不能改，但值得知道。

**F4 跨組最重要的一件事：`下週族群風向` 是孤兒。**
`recording-binding.json.out_of_scope` 明寫「下週族群風向：錄後追加素材，音檔未逐檔背書」。我對 `draft.md`、`ep50-逐字稿.md`、`EP50.逐字稿.txt`、`title-and-description.md`、`shorts.json` 五個面做過字串核對：**旺矽、精材、玉晶光、沛亨、穎崴、信驊 出現次數全部為 0**，「埋伏」「四象限」也全部為 0。也就是說，這一集的節目從頭到尾沒有提過這份名單一個字。
同時，`每週台股大小事` 卡 03 的撤回條件與 `下週族群風向` 的觀察窗**用同一個結算日 2026-09-04(Fri)**，各自有一組完全不重疊的個股。公開面上沒有任何一句告訴讀者這是兩本帳。brief 的 `current_conflict` 有寫「ABF 是節目的產業主張，不是下週族群榜的提名來源」——**但那句話只活在 brief 裡，觀眾看不到**。
所以 F4 不是「卡面把 ABF 與七檔錯接」，而是相反：**兩條線被並排出貨、共用同一個開獎日，卻沒有任何公開面說它們無關**。預設推論（奎叔說下週追 ABF，所以這張下週的卡應該就是那件事）會自己成立，不需要卡面去暗示。

### G. Recording binding drift

`recording-binding.json` 17 個 target，我逐一重算 SHA-256 與 bytes：

| target | bound | current | 結果 |
|---|---|---|---|
| `draft.md` | 46464d8a… | 46464d8a… | 一致 |
| `title-and-description.md` | 27237dd5…（1,809B） | 4ed82204…（2,091B） | **漂移** |
| `rundown.md` | f6f1b71c…（8,098B） | 30c71cb3…（8,502B） | **漂移** |
| `research.md` | e8ef730c…（16,959B） | 4722c88c…（17,490B） | **漂移** |
| `EP50.mp3` ＋ 其餘 13 個 target（2 份 intake HTML、9 張 PNG、2 份卡 HTML） | — | — | 全部一致 |

`audience-and-tone` §11 對這件事寫得很直接：「`recording-binding.json` 內的本集音檔、draft／title targets 也會重算 SHA，缺音檔、換檔或稿件漂移直接 BLOCK。」所以 **provenance 面上這是硬 BLOCK**。

回答 brief 問的那個分界：

- **對 `rundown.md` 與 `research.md`：純 provenance，不是 audience／tone 問題。** 兩份都不是公開稿，也不在 signoff 的 15 份 artifact 裡；它們漂移只影響「錄音當時看的是哪一版」這個可追溯性。
- **對 `title-and-description.md`：也是 provenance，而且不能靠回退舊版洗綠。** current 版新增的正是 42.9%→50.0% 與「這是對我有利的事後改判」那段揭露。回退到 27237dd5 會刪掉揭露、讓觀眾只看到改判後的好數字——那才會變成 audience／tone 問題（PERF-02 的隱瞞面）。正確做法是**重跑 binding 讓它指向 current 稿並註記錄後修正**，不是動稿。
- **真正踩到聽眾誠信那一條的，不是 binding 本身，是 binding 揭露出來的東西**：`draft.md`＋音檔說「四檔失準」，卡 02 說「3 失準 1 平手」，兩者之間唯一的橋是上架描述。exact artifact＝`ep50-逐字稿.md`（`[07:51] 然後四檔它失準。`、`[08:16] 那四檔失準是哪裡?`）對上 `下週族群風向/EP50-下週族群風向-02-上週開獎.png` 的 score strip。理由：先聽節目再看卡的人（也就是熟客，本集的 secondary entry state）會直接撞到一個沒被解釋的差異，而 §4.1 又禁止在卡上解釋。這個缺口要主持人選一個公開位置補一句，不是靠 binding 修。

另有一件相關的：`每週台股大小事` 與 `上週大小事開獎` 的 9 張 PNG 與 2 份 HTML 都在 binding 內且一致，唯獨 `下週族群風向` 整組被宣告 out_of_scope——但它同時在 signoff 的公開 artifact manifest 裡、也在 `audience-brief.carousel_scopes` 裡。**一份被明文宣告「音檔未背書」的素材，正以本集旗艦 forecast 卡的身分出貨。** 這是 F4 的機制來源。

### H. 卡面製程收據（機器實跑）

`node tools/check-card-process.mjs ep50` current 結果：

```
❌ 上週大小事開獎  CARD-AUD-01 audience snapshot 與 current brief／canonical 指紋不一致
❌ 下週族群風向    CARD-AUD-01 audience snapshot 與 current brief／canonical 指紋不一致
❌ 每週台股大小事  CARD-AUD-01 audience snapshot 與 current brief／canonical 指紋不一致
FAIL: 製程收據不完整
```

我把失敗定位到具體欄位，免得下一個人去重畫卡：`card-process-receipt.json` 三個 scope 的 `audience.brief_sha256` 都是 `310e91da…`，current `audience-brief.json` 是 `166f7dba…`。三份 canonical SHA-256 則**完全正確**（`57228af7…`／`961a7e5f…`／`95db3c11…`，與現檔重算一致），而且三個 scope 的 `named_subject`／`current_conflict`／`stock_or_financial_payoff`／`next_public_checkpoint`／`audience_binding` **逐欄與 current brief 一字不差**。
所以這是**單純的 brief 指紋過期，零語意漂移**。修法是對 current brief 重簽卡面收據，不是改卡也不是改 brief。

---

## INITIAL-DECISION: BLOCK

擋下的理由，按嚴重度：

1. **VOICE-04 — 音檔零 disclaimer。** 具名超過二十檔、給了進出場與撤回條件，`voice-profile` §13B 要求收尾一次。這是合規線，不是文風偏好。
2. **VOICE-02 — 7 處臨場的「大家可以關注／留意 <個股>」，`draft.md` 一句都沒有。** 其中三處綁具名個股。現行 gate 完全掃不到。
3. **VAL-01／VAL-02 — 本集最強的公開主張（下週先追 ABF）在漲完 12% 之後沒有回答價格位置；brief 宣告的估值主體（旺矽）與成品實際在講的主體（南電／欣興／景碩）對不上。**
4. **Recording binding drift（3 個 target）。** §11 明文 BLOCK。修法是重綁指向 current，**不得**回退 `title-and-description.md`。
5. **`check-card-process ep50` FAIL ×3（CARD-AUD-01）。** 已定位為 brief SHA 過期、零語意漂移，重簽即可。
6. **AUD-04／CHAN-01 — `下週族群風向` 與音檔零交集，卻與 ABF 主張共用 2026-09-04 結算日、且沒有任何公開面說明兩者無關。**
7. **AUD-03／VIS-01／VIS-02 — `每週台股大小事` 封面無主角；`下週族群風向` 卡 03 主結論 240px 不可讀；`大小事後來呢` 封面問題全組未答，且卡 04 是未發生事件。**
8. **F3a — 封面 footer「看籌碼方向，不是買進排序」與卡 03 旺矽（投信 −1,649）＋「① 埋伏股」互相拆台。**

VOICE-05 candidate set 本身**不是**擋下的理由：三筆全部 `retain`，無 rewrite。

## Unresolved

1. **上架描述的改尺揭露 vs `voice-profile` §13.5G。** 「錄完後我把『看戲別當佈局』改成…5%–10% 算平手」是對觀眾解釋判定機制，正是用戶退過的那型；但刪掉它就等於靜默受益。我傾向誠實優先、保留該句，但這是主持人層級的規範衝突，我不代簽。
2. **音檔沒有 disclaimer 要怎麼補。** 三個選項：補錄一段 tail 併進 MP3、接受 disclaimer 只活在上架描述與卡面、或重錄結尾。屬不可逆／需本人決定。
3. **卡 02（3 失準）與音檔（4 失準）的公開橋樑要放哪。** §4.1 禁止在卡上寫改尺製程，所以位置只能在描述、caption 或短影音字卡三選一。
4. **短影音 #1 要不要補一行「興勤已改判平手」字卡**（讓揭露跟著觸及走）。
5. **`下週族群風向` 卡 04 的「④ 歷史 12 筆：8 中、1 平手、3 失準」是用哪一版尺算的？** 2026-08-29 的新平手帶如果回溯套用，這 12 筆該重算並說明；如果不回溯，它與同一張輪播卡 02 的判定就不是同一把尺。公開卡不能解釋，但內部要先有答案。
6. **`大小事後來呢` 卡 04（Jackson Hole，未發生事件）是重繪、移組、還是照出。**
7. **`下週族群風向` 封面 footer 那句要換成什麼。** 舊字描述的是已退役的籌碼提名尺。
8. **`editorial-intake-sources/*.html` 該不該留在公開 artifact manifest 與 VOICE-05 掃描 universe 內**（本集無實害，但結構上錯位，且 `recording-binding` 把它們標成 `card_html`）。
9. **卡面 `#C9A24B`／`#8C4A3B` 與四格多 accent 色**（與 EP48 相同、已公開）要不要另案回頭裁。
10. **本集只有 2 支短影音，§11 定 3–4 支。**

> 本份 initial review 至此凍結。未讀任何 peer review，未預填 peer SHA，未更動 `audience-tone-signoff.json`。
