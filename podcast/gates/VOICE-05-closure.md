# VOICE-05 candidate＋receipt closure（A2）

日期：2026-08-17(Mon)

Base：`bec89f9c604fed0e1b6805c30e3896084ab252b3`（`feat/ep43-transcript-speakers` canonical audience framework）

狀態：**A2 MECHANICAL CLOSED／CLAIM-LIMITED**

這輪是在正確 base 的 canonical
`podcast/tools/lib/audience-tone-contract.mjs`、`podcast/tools/check-audience-tone.mjs`、
`podcast/audience-and-tone.md` 上原地加入 VOICE-05；沒有再移植一份 audience framework，也沒有把
錯 base 的 Biaotai child gate 帶進 aggregate。`check-all` 仍是 23 支 child、週三生效 gate count
仍是 20。

VOICE-05 的控制形狀是「deterministic candidate sensor＋final handoff validator」。Sensor 命中只代表
需要人判，不是 machine verdict；真正的阻擋點是 final handoff 的 current manifest、逐 candidate
雙 receipt、typed evidence 與一致 verdict。

---

## INVARIANT

自 EP47（`VOICE_05_SINCE_EPISODE = 47`）起：

1. Final handoff 固定從 current episode root 全量重掃，不信 submitted manifest 自己宣告的 universe。
   Candidate manifest 若是 stale、漏 surface、合法但 falsy 的 JSON（例如 `null`）或 schema 錯誤，
   一律 fail。
2. Scanner 成功時，candidate 數量不影響 exit code；有 candidate 仍 exit 0。只有參數、I/O、path、
   JSON／SRT parse 等 operational failure 才 exit 2。Zero candidate 是明確掃描結果，不能拿
   `DEFERRED` 冒充。
3. Candidate universe 只收已裁定的兩族：
   - 收窄反差 thesis：`表面`／`看似`／`你以為` 等前件，接 `其實`／`實際`／`實則`／`盤面` 等後件。
   - `NO-DIRECTIVE` (b)(c)：受眾代詞＋`不要`／`別`＋封閉交易動作，以及裸 imperative 的封閉形。
   廣義「不是 A，而是 B」不在本 gate；本 base 沒有 FAN-STACK，故本 closure 不宣稱另有 current gate
   已完整接手該族。
4. 每個 candidate 必須由至少兩名 reviewer **各自**交 structured judgment；每份 receipt 的
   candidate IDs 必須與 current set exact equality，不能漏、重複、多 stale 項或只填全域簽名。
5. Reviewer 必須是不同人、不同 known provider/model family。名字採 NFKC、去 Unicode
   `Default_Ignorable_Code_Point`、
   收斂空白及不分大小寫比較；`Claude` 與 `C\u200Blaude` 仍是同一人，不能用 zero-width 字元冒充雙審。
6. 每項 judgment 精確包含 `candidate_id / quote / disposition / decision / function / reason /
   contrast / structural_anchors`。Reviewer 判為 `current_audience_directive`、unsupported contrast、
   ASR garble 或任何 `decision=rewrite` 時，final handoff 必須 fail。
7. `supported_contrast_thesis` 必須是 `function=new_judgment`，並提供 typed `contrast_x`、
   `contrast_y` 與具體 relation；X/Y 解析到不同 current location，且至少一側落在 scan-time
   candidate unit。
8. `callback`／`recap`／`listener_orientation`／`transition` 的 retain 不能只填 enum：各自要有
   current typed anchor，且 anchor 不得吃到 candidate unit。Transition 必須在 candidate 同一 surface
   前後各距 1–2 review units。
9. 純文字逐字稿以非空 physical line 作 review unit；scanner 仍可跨相鄰行命中。Candidate location
   由 scan-time span 直接綁定，不再用 receipt 的 `match_text+occurrence` 二次猜位置；跨空段的 phantom
   occurrence 不能偷走 provenance。單一 typed anchor 橫跨多個 review units 時不成立，避免前一行＋
   candidate 合成一個假 external anchor。
10. `asr_garble` 要有 current SRT cue/time binding；`editorial_rule`、third-party quotation、
    `first_person_self_strategy` 分別要有 candidate 外的 `editorial_context`、`quote_source`、
    `self_strategy_context`，後者還要第一人稱策略 marker。
11. Final transcript、derived transcript 與 SRT 只在 exact normalized utterance、family、match text、
    occurrence 都相同時合併 representation；同一句的「不要買，也不要賣」仍是兩個 candidates，
    各自需要兩份 judgment。
12. Reason anti-copy canary 先以同一 normalization 去所有 reviewer 名（長名優先）、Unicode
    default-ignorable、空白與標點，再拒絕同 reviewer
    跨 candidate 或雙 reviewer 同 candidate 的 exact-normalized reason 重用。它不檢查
    `contrast.relation`，也不抓 paraphrase。
13. VOICE 與 Audience public walkers 對任意深度 exact `.git`／`node_modules` entry（file、dir、
    symlink）fail-closed；episode root symlink、public artifact symlink／hardlink也拒絕。任意深度
    `reviews` 走獨立 control-plane guard，拒絕 reserved namespace、公開產物、非 `.md/.json`、
    file/dir symlink 及 hardlinked review evidence。Receipt path 必須是 canonical
    `reviews/audience-tone/...`，不能用 `../../` 逃逸。
14. Zero candidate 仍要兩份 current `judgments: []` receipt、不同 reviewer、peer payload reference 與
    current subject；Audience `checks.VOICE-05.anchors=[]` 只在這個情況是明示例外。
15. Aggregate 的安全預設是 final `handoff`，EP46、EP47 都相同；錄音前只驗 brief 必須明示
    `--audience-phase brief`。不得根據可刪除的 binding 自動降級。
16. **「handoff 太晚」成立：這是 final-only control，不是錄音前 hard block。**它只能擋 final
    handoff，不能倒轉已經完成的錄音，也不能阻止操作者手動外發。

---

## DISCOVERY

Production contract：`podcast/tools/lib/voice-05-contract.mjs`。

- `CANDIDATE_RULES` 維持反差 thesis 收窄與 `NO-DIRECTIVE` (b)(c) 封閉動作邊界；沒有擴成泛 AI 味
  或完整指令 detector。
- `normalizeIdentityText` 保留 deterministic identity，同時移除可讓肉眼文字與 regex 分離的 Unicode
  default-ignorable code points。Raw artifact SHA 仍綁原始 bytes。
- Markdown 明示排除 front matter、fence 與 comment 這些內部區塊；`lint-ignore` 不能抑制其外的公開
  candidate，inline comment、rendered entity 與 inline HTML tag 也不會把兩側連續可見字拆開。
- HTML／HTM 以 deterministic rendered-text approximation 按文件順序掃描；inline styling／comment／
  entity 不製造假空白，相鄰 block 可形成跨行 thesis。Extractor 不解讀 CSS、`hidden` 或 JS 動態內容。
  SRT styling tag、cue 或同 cue 換行同樣不拆中文詞。
- `.txt` 掃描可跨相鄰實體行，但 review 定位保留 physical-line units。
- `shorts.json` 解析 public `title`、`type`、`opening_card`、`outro_card`、`card`、`evidence[]` 與未來
  新增的非 control string fields；只排除 `_source`／底線 metadata／`cuts`，且拒絕非 canonical
  大小寫檔名。Malformed JSON/schema 是 operational failure，不以空 candidate 放行。
- Final audio representation 去重 key 包含 family、match text、quote、occurrence；不同 hit 不會被一句
  quote 誤合併。
- Candidate IDs 與 artifact／visible／candidate-set hashes 由 canonical JSON deterministic 產生。

EP31–46 使用 current A2 scanner 對 canonical corpus
`/Users/chenkuichen/app/test/docs/self-media/podcast` 唯讀重跑：

| Episode | Artifacts | Candidates |
| --- | ---: | ---: |
| EP31 | 5 | 2 |
| EP32 | 3 | 1 |
| EP33 | 9 | 2 |
| EP34 | 4 | 4 |
| EP35 | 7 | 0 |
| EP36 | 6 | 7 |
| EP37 | 4 | 2 |
| EP38 | 5 | 5 |
| EP39 | 7 | 3 |
| EP40 | 3 | 0 |
| EP41 | 6 | 3 |
| EP42 | 12 | 3 |
| EP43 | 5 | 0 |
| EP44 | 8 | 1 |
| EP45 | 13 | 0 |
| EP46 | 3 | 1 |
| **合計／平均／中位數／最高** | **100** | **34／2.125／2／7（EP36）** |

Family 合計：`contrast_thesis=22`、`no_directive_b=5`、`no_directive_c=7`。納入 shorts、rendered
entity、中文跨行與受眾 modifier hardening 後 candidate 負擔為平均 2.125、最高 7；這只是歷史負擔校準，不是對 EP31–46
回溯啟用 VOICE-05 handoff。

---

## SURFACES

VOICE 與 Audience 的 public-text selector 現在對齊：

| Surface | Discovery／binding | 備註 |
| --- | --- | --- |
| 任意深度 `draft.md` | 掃描＋hash bind | 依 basename；錄音稿 heading／內部區塊仍按 extractor 規則處理 |
| 任意深度 `title-and-description.md` | 掃描＋hash bind | 公開標題與說明 |
| 任意深度 `caption.md` | 掃描＋hash bind | 包含 IG 子目錄 |
| 任意深度 canonical `shorts.json` | public／future non-control strings 掃描＋整檔 hash bind | `_source`／底線 metadata／`cuts` 不掃；非 canonical 大小寫拒絕 |
| basename 含「逐字稿」的 `.md`／`.txt` | 掃描；非「標註版」才可滿足 final transcript | 標註版仍掃 candidate，但不能單獨滿足 final |
| `.srt` | 掃描＋hash bind＋可滿足 final | cue/time parse fail-closed |
| 大小寫不拘 `.html`／`.htm` | rendered-text approximation 掃描＋hash bind | inline 與相鄰 block 規則如上；不解讀 CSS／JS visibility |
| `reviews/` | 不進 public walker | 由 strict review guard 單獨驗，避免 subject hash fixpoint |
| `recording-binding.json`、`voice05-candidates.json` | Audience hash bind | control-plane，不當公開 prose 掃 |

明示不支援：任意其他 JSON、圖片像素、音訊語意、CSS／`hidden`／JS 動態可見性、generic
`transcript.md`／`字幕.md`。後兩者是 brief phase 的 post-record marker，但不是 canonical final
transcript，也不進 VOICE transcript selector。

Phase wiring：

```text
錄前（明示）  check-all ... --audience-phase brief
               └─ VOICE-05=REPORT candidates=N surfaces=M
                  或 VOICE-05=DEFERRED(no-scannable-artifact)

錄後（預設）  check-all ... [--audience-phase handoff]
               └─ current final surfaces + manifest + 2 structured receipts
```

`REPORT` 是 visibility，不是 semantic PASS；`DEFERRED` 只表示沒有可掃 surface，不是 zero candidates。
`audit-script-progression.mjs` 是 report-only 手動工具，inventory 會確認它隨 repo 交付，但 aggregate／CI
沒有自動 caller。

Correct-base integration：

- `check-card-process-audience.test.mjs` 的 hermetic fixture 同步複製新增的 voice contract import。
- `podcast-canonical-wiring.test.mjs` 同時鎖住 safe default `handoff` 與 dynamic `audiencePhase` argv。
- `check-ep-deliverables.test.mjs` fixture 補上 correct base 已要求的 `segment_contract` 與 slot-specific
  第二段 heading；這是本輪第一次 full suite 暴露的 base fixture mismatch，不是新增 production gate。
- Gate inventory 增加一支 operator tool 與一個 module dependency；child gate 仍 23、
  `WED_GATE_COUNT=20`，沒有帶入錯 base 的 Biaotai child。

---

## BOUNDARY_MATRIX

| Claim | Machine 能證明 | Machine 不能證明 |
| --- | --- | --- |
| Candidate universe | current、支援 surface、deterministic rules 已重掃且 exact coverage | 所有 AI 味、所有隱性指令或未列 regex 的語意問題都被抓到 |
| Dual review | 兩份不同 identity/model-family receipt，各自 exact coverage，互綁 frozen payload SHA | 真正先獨立後互讀、時間先後、reviewer 誠實或理由語意為真 |
| Typed evidence | quote 在 current surface、single review unit、角色與相對位置 shape 合法 | anchor 在語意上真的支持 disposition／function |
| Anti-copy | exact-normalized `judgment.reason` 重用被擋，含 zero-width format controls | paraphrase、共同模板想法或 `contrast.relation` 重用 |
| Currentness | public artifact、candidate manifest、receipt SHA 與 current tree 一致 | append-only 歷史；全刪 marker 後無法證明過去曾錄音或簽核 |
| Containment | reserved namespace、root/public symlink、public/review hardlink、review traversal fail-closed | 外部服務、手動複製或其他 repo 的發布權限 |
| Brief seam | current tree 有 nested binding/signoff/manifest/reviews/transcript marker即拒絕 brief | 錄音前 hard block；marker 全刪後的歷史事實 |
| Final handoff | final artifact 上每個 candidate 都有 current、收斂、無 rewrite 的雙 receipt | 倒轉既有錄音、阻止手動外發、代表 external publish lock |

Machine PASS 的最窄合法說法：

> current 支援 surface 的 deterministic candidate set 已被完整覆蓋；兩名 reviewer 留下 current、
> 具必要 evidence shape、彼此收斂且沒有 human-declared rewrite 的 receipt。

不得擴寫成「機器證明文案沒有 AI 味／沒有指令／reviewer 判對了」。

---

## MUTATION_EVIDENCE

A-round 的 Qwen mutation 4/4 KILLED 是設計 provenance；它對應錯 base 的舊 exact subject，**不當成
A2 current subject 的 mutation campaign**。本輪未宣稱重新完成外部 mutation campaign或取得舊
Qwen／Claude approval；A2 hardening 由 current regression tests 直接見證，包括：

- full-discovery 不信 submitted manifest；falsy JSON manifest 不能 vacuous PASS。
- 每位 reviewer exact candidate coverage、同句雙 hit 不 dedupe、zero candidate 仍要雙 receipt。
- TXT physical-line anchors、跨行 candidate、scan-time provenance、phantom occurrence 與跨 candidate
  anchor killers。
- nested draft/title/caption/shorts、Markdown/HTML rendered entity、HTML/HTM inline/cross-block、
  SRT styling／cue、TXT physical line、Unicode default-ignorable scanner killers。
- anti-copy 的跨 candidate／跨 reviewer zero-width killers；reviewer identity zero-width duplicate killer。
- root/nested symlink、public/review hardlink、receipt traversal、任意深度 `.git`／`node_modules` 與
  `reviews` reserved-under-control-plane killers。
- EP46／EP47 safe-default handoff、explicit brief、nested post-record marker、canonical wiring 與
  correct-base fixture killers。

本輪驗證（2026-08-17(Mon)）：

- `npm ci`：exit 0；added 8、audited 9。npm 回報 1 high severity vulnerability；未擅自跑
  `npm audit fix`。
- Focused correct-base＋VOICE integration：76/76 PASS。
- Gate inventory：9/9 PASS。
- `npm test`：**211/211 PASS**；此 script 只跑 Node test glob，未宣稱 Python 29/29。
- Calibration：EP31–46 current scanner 共 34 candidates，mean 2.125、median 2、max 7。
- `node tools/run-negative-fixtures.mjs` 曾跑至 fixture #22 後，因 base 缺
  `podcast/.tmp-fixtures/pack-good.json` 以 `ENOENT` 中止；本 closure 不宣稱 negative fixture suite
  全綠。這不屬 brief 指定的 `npm test`，但保留為已知驗證缺口。

最後誠實邊界再明列一次：**「handoff 太晚」成立：這是 final-only control，不是錄音前 hard block。**
它只能阻擋 local final handoff；不能倒轉已錄音、不能證明 reviewer 真獨立、也不能阻止手動外發。
