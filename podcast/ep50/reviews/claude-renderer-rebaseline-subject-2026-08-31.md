RENDERER_REBASELINE_REVIEW: v1
REVIEWER: Claude CLI
REVIEW_SUBJECT_SHA256: 198d136367a2930ed5f1470fc20347480ddc705c71c8e4e02c97a0156e9b13d0
DECISION: PASS

# EP50 renderer rebaseline production review

## Probe readback

Claude CLI 獨立執行不含 evidence 的 probe，subject 與交辦 SHA exact 相符。`card-render-receipt.json` 前後 SHA `0dace48aea884a2f28894b545ad4cd19f6deade247a634fab093cbbae4b5e01f`、mtime 與 inode 都未變；沒有 evidence 時 exit 2 且不半寫收據。reason 不進 subject，因此不同 reviewer reason 得到同一個狀態 SHA，符合 subject 綁狀態而非敘述的設計。

## Current gate readback

- `check-card-process.mjs ep50`：PASS，三個 scope，audited 16／49／13 筆。
- `check-visual-signoff.mjs ep50`：PASS，13/13 具名簽核且未再變動。
- `check-card-qa.mjs ep50`：PASS，三份 HTML／13 張、1080x1080。
- `check-weekly-taiwan-watch.mjs ep50 --slot fri --stage release`：PASS，兩系列／九張。
- `node --test tools/check-card-source-alignment.test.mjs`：76 pass / 0 fail。
- 普通 `check-card-source-alignment.mjs ep50`：如預期 exit 1，指向本次需審的 renderer/current artifact transition。

## Subject boundary

Claude 重算 shared 與 episode-local renderer fingerprint，只有三筆 transition：

- `tools/lib/weekly-taiwan-watch.mjs`：`240609941ed473c6` → `4e86cfc1315e1c61`
- `tools/lib/weekly-taiwan-watch-render.mjs`：`41d236ac23153e6a` → `bc0065379f367fd3`
- `下週族群風向/shot.mjs`：`e9dfaf498609c615` → `34274f9df68908c3`

Shared 9 條、episode-local 3 條的 path set exact 相同；兩個 absent shared path 前後也同為 absent。13 張 PNG 與 `deliverables.json` role mapping exact 一對一；font guard 在 evidence 之前已驗零漂移。Affected roles exact 為 `weekly_taiwan_watch`、`weekly_event_review`、`friday_carousel`。

## Current artifacts and named review

- `每週台股大小事`：HTML 只把 review status 更新為 approved；四張 PNG bytes 不變，editorial 有 Claude CLI 與 Codex 具名核准。
- `上週大小事開獎`：Jackson Hole 改為 `preview／待驗收`，五張 PNG 同步重建；editorial 有雙審，renderer 對 review/preview 分類雙向 fail closed。
- `下週族群風向`：footer 改為「四象限看位置，不是買進排序」，只變封面一張 PNG；R3 review 已逐字與像素複核。

Current PNG 與 HTML 分別由 `visual-signoff.json`、`card-process-receipt.json` 綁定，兩份 control receipt SHA 又直接進 subject，因此沒有把未雙審的 card/source drift 偷包進 rebaseline。

## Boundaries

1. 本 review 只授權 subject 列出的三筆 renderer hash transition；工具不能單靠 receipt 證明 current PNG 真由新 renderer 執行產生。
2. 兩份 control receipts 目前仍在 working tree，尚未進 git HEAD。
3. Reviewer family 是格式與文字身份，不是密碼學身份。
4. Gate child 沒有 timeout、`allowRendererHashDrift` 預設值缺獨立 mutation witness等非 blocker 邊界仍存在。
5. 本 review 不代簽整集 audience/tone、主持人 sign-off、shorts 或逐字稿。

SIGN-OFF: Claude CLI | PASS | exact subject only
