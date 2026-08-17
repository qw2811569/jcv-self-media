# Initial review 檔（先獨立完成並凍結 SHA-256）

REVIEWER: __FILL__
REVIEW_SUBJECT_SHA256: __FILL__

## Findings

- 逐份列出讀過的 current artifact 與具體 finding。
- 至少涵蓋主角／衝突／新觀眾背景／股票或財務 payoff／next checkpoint／奎叔口吻。
- 績效、估值、圖卡或短影音若適用，分別列出結論。

> 這份 initial review 完成後先凍結 SHA-256；不得覆寫 initial review 冒充互讀。

---

# Cross-review 檔（讀過對方 frozen initial 後另建）

REVIEWER: __FILL__
REVIEW_SUBJECT_SHA256: __FILL__

## Concede

- 寫出採納對方哪一項 finding，並附 `peer_sha256=<對方 initial SHA-256>`。

## Refute

- 寫出不同意哪一項、依據哪個 current artifact；沒有分歧也要明寫。

SIGN-OFF: __FILL__ | PASS | unresolved=none

---

# `VOICE-05` structured receipt（EP47 起，每名 reviewer 各一份 JSON）

不能用共用 receipt 或上面的全域 `PASS` 代替逐 candidate 裁處。先各自讀
`voice05-candidates.json` 與 current artifacts，獨立建立
`reviews/audience-tone/<reviewer>-voice05.json`：

任意層級 exact `reviews/` 是 control-plane namespace，只能放 canonical review `.md`／`.json`。
不要放卡 HTML、shorts、draft／caption／binding／candidate manifest、transcript-like 檔，也不要放
file／directory symlink；`findReviewDirectoryViolations` 會讓 init 與 direct handoff fail-closed。
Public scanner／output detector 仍跳過 reviews 內容，所以 guard PASS 不代表內文已被公開 artifact
scanner 讀過。Namespace 嚴格只允許 `.md`／`.json`；其他 extension 會被拒絕，但不代表它們已受
全域 public detector 支援。

任何層級 exact `.git`／`node_modules` 都是 reserved namespace，不得放 receipt 或 episode artifact；
file、directory、symlink 都會讓 VOICE 與 Audience operational fail-closed。這與 git tracking 無關。
正常 canonical transcript 請放 episode root。`reviews` 之外也不要用 symlink 放任何 episode
artifact；automatic discovery 會 fail-closed，init 不會留下 candidate manifest／signoff。

`review_subject_sha256` 要填 audience signoff 的 current subject；production 路徑透過 artifact
manifest 裡 `voice05-candidates.json` 的 file SHA 間接綁住 candidate manifest。`reviewer.model` 必須
寫成能唯一解析到 known provider family 的 anchored 名稱（例如 `claude-...`、`qwen-...`、
`gpt-...`）；`sol`、`luna` 這類 unknown shorthand 或同時命中多 family 的含糊字串會被拒絕。

```json
{
  "schema_version": "voice05-review/v1",
  "reviewer": { "name": "__FILL__", "model": "__FILL__" },
  "review_subject_sha256": "__FILL__",
  "candidate_set_sha256": "__FILL__",
  "peer_initial_reviews": [],
  "judgments": [
    {
      "candidate_id": "VOICE05-__FILL__",
      "quote": "__FILL__",
      "disposition": "quoted_label_or_recap",
      "decision": "retain",
      "function": "recap",
      "reason": "__FILL__（至少 12 字，說明這筆 current candidate 的裁決）",
      "contrast": null,
      "structural_anchors": [
        {
          "role": "recap_source",
          "rel": "draft.md",
          "quote": "__FILL__（另一行／另一段 current quote）",
          "occurrence": 1
        }
      ]
    }
  ]
}
```

`disposition` 依 candidate family 選：

- 反差 thesis：`supported_contrast_thesis`（retain）或
  `unsupported_contrast_thesis`（rewrite）。前者必須 `function=new_judgment`，並填
  `contrast.x_anchor`／`y_anchor`／至少 12 字的 `relation`；anchor 形狀同上，role 分別填
  `contrast_x`／`contrast_y`，X/Y 必須解析到兩個不同的 current location，且至少一側落在
  candidate 自己的 current unit。
- 疑似指令：`current_audience_directive`（rewrite）、`quoted_label_or_recap`（retain）、
  `asr_garble`（rewrite）、`editorial_rule`（retain）、`first_person_self_strategy`（retain）或
  `third_party_quotation`（retain）。

結構性 `function` 不得只填 enum：`callback` 要 `callback_target`、`recap` 要
`recap_source`、`listener_orientation` 要 `orientation_target`；`transition` 同時要
`transition_from`／`transition_to`，且在 candidate 的同一 representation 分居前後、兩側各距
1–2 units。
`editorial_rule` 要 `editorial_context` 的另一 unit；`third_party_quotation` 要
`quote_source`；`first_person_self_strategy` 要 candidate 外另一 unit 的
`self_strategy_context`，而且該 quote 必須帶可檢查的第一人稱策略 marker（例如「我目前不做…」）。
Machine 只驗 currentness／位置／evidence shape，不替人判語意；符合 transition 的位置形狀不代表
它在語意上真是 transition。

Reason 有 anti-copy canary：同一 reviewer 不得跨 candidate 重用去 reviewer 名、空白與標點後完全
相同的 reason；同一 candidate 的兩名 reviewer 也不得提交相同的 normalized reason。它只擋逐字／
格式性複製，**不證明獨立完成、語意不同或理由正確**；請勿靠換同義字把同一模板洗過。

Canary 只涵蓋 `judgment.reason`，**不涵蓋 `contrast.relation`**。若同一句 candidate 在不同
occurrence 重複出現，reason 請寫出該 occurrence 的前後文、段落用途或 source anchor 差異；不要只加
「第一處／第二處」、序號、標點或 reviewer 名製造裝飾性差異。兩位 reviewer 結論相同時，也各自寫
自己實際核到的 context 差異，不要改寫同一模板充數。

兩份獨立 receipt 都完成後，各自計算「不含 `peer_initial_reviews` 的 frozen payload SHA」：

```bash
node --input-type=module -e \
  'import fs from "node:fs"; import {voice05ReviewPayloadSha256 as h} from "./tools/lib/voice-05-contract.mjs"; const r=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); console.log(h(r))' \
  ep<N>/reviews/audience-tone/<reviewer>-voice05.json
```

互讀後，每份 receipt 的 `peer_initial_reviews` 精確填入其他 reviewer 的
`{ "name": "...", "sha256": "<frozen payload SHA>" }`。最後把兩份 current JSON 的
file SHA 填進 `audience-tone-signoff.json.voice_05.reviewer_receipts`。零 candidate 也要兩份
`judgments: []` 的 current receipt；不得用空集合省略雙審。Peer SHA 只證雙向引用與 payload
內容凍結，不證明兩份 receipt 的產出時序或 reviewer 實際先獨立後互讀。

只有 current candidate count 真為 0 時，signoff 的 `checks.VOICE-05.anchors` 才可明示為 `[]`；
其他 check 與非零 candidate 的 VOICE-05 check 仍須 current quote anchor。若 init 後 artifact 漂移，
刪除 current `audience-tone-signoff.json` 與 `voice05-candidates.json`，重跑 `--init-signoff`，並依新
subject 重做兩份 receipt；不得沿用舊 judgment 或 peer SHA。
