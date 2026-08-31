RENDERER_REBASELINE_REVIEW: v1
REVIEWER: Codex
REVIEW_SUBJECT_SHA256: 198d136367a2930ed5f1470fc20347480ddc705c71c8e4e02c97a0156e9b13d0
DECISION: PASS

# EP50 renderer rebaseline current-state review

本次只接受三組已重建且完成具名視覺／製程複核的 current 圖卡，不改寫舊 receipt 的歷史：

- `上週大小事開獎`：Jackson Hole 尚未公布的項目已獨立標為 `preview／待驗收`，不計入已發生件數；五張 1080 與 240px 均實看無裁切、重疊或錯誤分組。
- `下週族群風向`：封面 footer 改為「四象限看位置，不是買進排序」，caption 第一行明講 ABF 與四象限是兩本帳；七檔名稱、代號、四格、日期與卡面 exact。
- `每週台股大小事`：四張 release 卡已由 Codex 與 Claude R7 複核，MSCI、Broadcom、就業三個事件的台股傳導與時間邊界完整。

Current gate readback：

- `check-card-process.mjs ep50`：三個 scope PASS。
- `check-visual-signoff.mjs ep50`：13/13 PASS。
- `check-card-qa.mjs ep50`：三組 PASS。
- `check-weekly-taiwan-watch.mjs ep50 --slot fri --stage release`：兩系列／九張 PASS。
- source-alignment 新流程 76/76 tests PASS；普通 record、path 增刪、present↔absent、role remap、card/source/font drift、review replay 與 gate failure 都 fail closed。

Probe 前後 `card-render-receipt.json` SHA 均為 `0dace48aea884a2f28894b545ad4cd19f6deade247a634fab093cbbae4b5e01f`，證明沒有 evidence 時 exit 2 且未半寫 receipt。本 review 只授權 subject 所列的 current renderer hash transition；不聲稱工具能單靠 receipt 證明重 render，也不替整集 audience/tone 或主持人 sign-off 背書。

SIGN-OFF: Codex | PASS | exact subject only
