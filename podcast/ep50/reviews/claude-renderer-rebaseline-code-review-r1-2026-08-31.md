# EP50 renderer rebaseline code review R1

REVIEWER: Claude CLI
MODEL: opus
REVIEWED_AT: 2026-08-31
SCOPE: 唯讀審查 `podcast/tools/check-card-source-alignment.mjs` 與對應測試；未修改檔案，未執行 production `--record`。

## DECISION: BLOCK

阻擋原因只有一類：新授權路徑幾乎沒有敵意測試，所以那些看起來很嚴的檢查有沒有牙齒，這輪證明不了。工具本身的邏輯逐條追過，尚未找到可反證的正確性缺陷。

## 最小可反證 blocker

當時測試只新增普通 record 被擋與 happy path。下列 mutation 沒有 test 會踩到其 fail branch：

- 刪除兩個 current approval gate 呼叫，會失去「visual-signoff 與 card-process 都須 PASS」。
- 把 review `decision !== 'PASS'` 改成 false，會讓 BLOCK review 放行。
- 刪除 review subject SHA 比對，會讓舊 subject replay。
- 刪除 reviewer family 檢查，會讓同 family 冒充雙審。
- 刪除 no-op guard，會允許 renderer 未變也新增假 audit。
- 刪除 visible reason guard，會讓不可見理由通過。
- 刪除 renderer path-set 比對，會讓 path 增刪被當成 hash drift 放行。

要求補：no-op、缺 `--reason`、只給一份 evidence、兩份同 family、同一檔重複、subject SHA 竄改、`DECISION: BLOCK`、兩支 gate 各自 exit 1、rebaseline 同時增刪 renderer path、role remap，以及其他 source/font drift。

## 已逐項確認成立

- 普通 `--record` 同時封死 shared 與 episode-local renderer drift。
- 授權只對 renderer hash drift生效；card population、role remap、font 與其他 strict drift 仍由獨立 guard 阻擋。
- subject 綁 before/after renderer、affected roles、sources/templates/cards/card_roles，以及 `visual-signoff.json`、`card-process-receipt.json` SHA；subject 與 receipt writer 共用同一份已求值資料，未見 TOCTOU 縫。
- audit history 依 action 分派，font 與 renderer 各自鏈接，unknown action 直接判紅；git HEAD prefix oracle 仍擋重寫歷史。
- EP44/EP49 legacy 分支不進 strict renderer rebaseline；現有 61 個測試當時全綠。

## 額外邊界

1. rebaseline 不會自行證明「renderer 改動後確實重 render」；current PNG/source gate 只能證明 current artifacts 維持一致，最後授權強度仍依賴兩份具名 review。
2. `--reason` 同時被 font 與 renderer rebaseline 共用；兩旗標同時使用時兩筆 audit 會留下同一句理由。
3. 未 commit 前連續 rebaseline 後又改回原 fingerprint，會被淨零 guard 判紅；這是 fail-closed 誤報，可退回 receipt 解決。
4. 當時 shared renderer 檔被刪時，fingerprint 仍保留同 path 並記為 `absent`，可能被當成 hash drift 重簽；依本輪驗收應補成 path removal blocker。
5. reviewer family 由 review 文字辨識，不是密碼學身份；能防格式冒充，不能證明實際操作者身份。

SIGN-OFF: Claude CLI | BLOCK | hostile coverage and absent-path handling required
