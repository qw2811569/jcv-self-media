# decisions/ — 本人裁決的唯一累積載體

## 為什麼有這個目錄

2026-09-11 本人逐題裁決 31 項口吻規則，全部發生在對話裡。**對話不是可交付物**——
那批裁決一度只存在單集 `review.md` 裡，排程 session 完全讀不到（見 §13.19）。
這個目錄的存在，是為了讓「下一次本人再裁決二十項」時，不必再靠人手動搬運。

## `owner-rulings.jsonl`

**Append-only。** 已寫入的行永不改寫、永不刪除；改變心意時新增一筆，用新筆的 `supersedes` 指向舊 ID。反向 `superseded_by` 由讀取端推導，不回寫舊行（2026-09-14 修正原文自相矛盾）。

每行欄位：

| 欄位 | 意義 |
|---|---|
| `id` | `R0xx`，永不重用 |
| `date` | 裁決日期 |
| `topic` | 一行主題 |
| `owner_words_verbatim` | **`true` = 下欄是本人自由輸入的原話；`false` = 本人從選項中挑選，下欄是選項文字** |
| `source_type` | 選填。`cowork-inference`＝Cowork 由資料推定，**非本人裁決**；`cowork-correction`＝只更正前筆的 `operationalized`。**有此欄的筆，`owner_words_verbatim` 的兩種解釋都不適用**，一律不得引用為本人裁定（2026-09-14 新增，因 R034 被誤標） |
| `owner_words` | 本人的話或所選選項；`source_type` 存在時此欄為「（無）」 |
| `operationalized` | 寫稿端可執行的寫法（由 Cowork 轉寫，可能被修正） |
| `evidence` | 證據路徑（review 章節等） |
| `status` | `current`／`done`（已由程式落實）／`proposed`（尚待本人確認）／`superseded` |
| `supersedes` / `superseded_by` | 新筆可填 `supersedes`；`superseded_by` 為讀取端反查的唯讀衍生值，不回寫 jsonl 舊行 |

## 使用紀律

1. **`owner_words` 不得改寫。** `operationalized` 可以修正，修正時新增一筆而非改舊筆。
2. **`owner_words_verbatim: false` 的不要當成本人原話引用。** 那是選項，不是他講的話。
   **帶 `source_type` 的更不可以**——那連選項都不是，是 Cowork 的推定或更正（見 R037、R038）。
3. 與 `production-guideline.md`／`ep-planning-checklist.md` 衝突時，先照裁決寫，把衝突寫進當集 review 交 Code 裁決，**不自行改規範檔**。
4. 濃縮版在 `voice-lexicon-奎叔.md` G 區（已綁進 brief）。本檔是完整版與追溯來源。

## 誰可以動這個目錄（R039，2026-09-14）

R036 只涵蓋詞庫、`pre-write-transcript-review.md` 與 `tools/` 三支工具，未涵蓋本目錄。補上：

1. **`owner-rulings.jsonl` 雙方都可 append。** 裁決可能發生在任一邊的對話，誰聽到誰記。
2. **本人原話／選項由直接接收者記錄**（填 `owner_words` 與 `owner_words_verbatim`，不得代填或推定）。
   **雙方都可以記自己的推定、更正或協作提案**，但必須填 `source_type` 標明來源，**不得冒充本人裁決**。
   *（2026-09-14 依 Codex 反證改寫：原文一面禁止未聽到者填 `source_type`、一面又要求他填，自相矛盾。）*
3. **任何一方都不得改寫或刪除既有行**，包含不回填 `superseded_by`。更正一律 append 新筆並填 `supersedes`。
4. **本 README 由 Cowork 維護，但任一方發現事實或邏輯錯誤可直接修**，修時在文內註明日期與原因。
   （依據：2026-09-14 Codex 直接修掉原文「永不改寫」與「在舊筆填 `superseded_by`」的自相矛盾，正確且即時——純粹的所有權劃分不如「可直接修但要留痕」。）
5. 綁定、測試與 gate 接線仍屬 Code，與 R036 一致。

## 待辦

- A 已依 2026-09-14 本人 R042「好A先做」提前接入 `build-cowork-brief.mjs`，EP55 起週三／週五 research／writing 綁定本檔 path／SHA／bytes；EP54 不追綁。（Code 依 R039 第4條更新排期事實，未改 Cowork 維護規則。）
- C 研究熟包仍等首次自然排程的實際回執保存、若失敗先歸因並修復，再實作 C 並獨立驗收；不能只憑日期已到就開始。第二件錄後候選已接線，實跑及第一／三件規格意見見 [`../review/long-term-memory-2026-09-14.md`](../review/long-term-memory-2026-09-14.md)。原裁決檔不改寫，EP54 brief 不追綁。
