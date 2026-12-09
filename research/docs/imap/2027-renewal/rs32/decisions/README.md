# RS-33 候選側裁示與提案紀錄（2026-12-06（星期日））

這裡是 P5 候選側的紀錄，**不是** P4 正本，也沒有登錄到 P4。依 P4 `f942faaa18e82f0306faf62e304ac0c044192e74` 的 `docs/specs/2026-10-08-industry-map-autoupdate.md:222-229`（§4.5）整理。三份檔都由 [`make_owner_validity_records.py`](../make_owner_validity_records.py) 從固定原候選（`0894509e`）和目前候選 bytes 產生，重跑逐 byte 相同（`test_build_rs33.py` 會核）。

| 檔案 | 內容 |
| --- | --- |
| `2026-12-06-owner-rulings.jsonl` | 本人 2026-12-06（星期日）03:5x 台北三項裁示，`owner-ruling/1` 欄位：W-A（3231 轉）、F-A R=2027-03-31（原 20 方向財）、無期限例外。`owner_words` 是 HA 卡第 60–62 行的轉述，`owner_words_verbatim: false`；沒有分鐘、秒或裁決 ID。`p4Registered: false` |
| `2026-12-06-proposals.json` | `imap.proposal/v1`，60 筆：照 P4 `f942faaa` `lib/adoption-diff.mjs` `directionChanges` 的欄位表示（`directions[code=XXXX].factors.財.validUntil`／`.reason`／`.sources`，sources 整個陣列一筆），`from`／`to` 對 `0894509e`，`requiredRole: claude`（P4 `ownerField` 判定），`status: open`。P4 原檔 node 實跑 60 項全部精確配對；schema 用 P4 `proposal-v1.schema.json` 以 Ajv 8.20.0 離線驗過。只涵蓋本輪差異，整包對 P4 basedOn 的全差異屬整包採用，不在本票 |
| `2026-12-06-leaf-diff.json` | 80 個葉節點差異明細，只供審查對照，**不是可簽提案** |
| `2026-12-06-review-request.json` | 審查請求：判斷包 exact SHA、提案 SHA、欄位對裁示、20 列財推導、3231 轉現況。`signed: false`；不是批准 |

## 給 P4 的追加候件（未登錄）

權威帳本在 P4：`qw2811569/jcv-courses` `lecture/新手投資講座/industry-map/research/decisions/owner-rulings.jsonl`，`f942faaa` 時 32 行。若 P4 收件，候件是 `2026-12-06-owner-rulings.jsonl` 的 3 行，接在第 32 行後（第 33–35 行）；`id` 由 P4 依 `IMAP-R0xx` 指派，P5 的 `RS33-OR-20261206-*` 只是候選側編號。P5 沒寫 P4，也沒稱已登錄。

## 不涵蓋

全包 `ownerRuling`／`adopted`、R9、Q7-B exact 綁定、2882、financial-inputs 166 欄、EPS／BVPS／估值、其他因子。施工者不自簽；Claude 逐欄審與 Codex 工程審由父端安排。
