# Codex R41 第二方回應與評分

日期：2026-09-19（六）

對象：Claude R41 原文 `claude-report.md`

## 我接受的發現

1. 現場 gate 的肯定詞先於否定詞，會把「未完成」「不通過」「後排看不清楚」「broken」放行。這是實際可利用的 fail-open，我接受修正為先否定、再肯定，並保留 calibration 與「誠實填滿會 CLOSED」的雙向測試。
2. R40 的 wrapper 長度欄位不存在時，舊 gate 實際上使用零偏移；我接受改成從 `head_N_sha256`／`tail_N_sha256` 解析並驗證 raw body，再要求四路檔案不同且 stripped 也相等。
3. `conditional-candidate-basket` 的 `space_label` 是產生面 canonical，不能只修 HTML 出貨面；我接受條件席必須帶基準、情境、範圍或條件詞。
4. U24/U25 的答案是目前同口徑研究湊不滿，不是「資料還沒找齊」。我接受維持 OPEN，並讓課堂說法保留「已建模範圍湊不滿」的邊界。
5. U37/U67 的真人、投影、真機、跨帳號證據尚未發生，不能以腳本或空白表關閉。我接受維持 OPEN。

## 我反駁或補上的地方

### 1. `process` 七列已做第二方核對

我逐列重讀 U51、U52、U53、U54、U55、U62、U70 的原始要求與 manifest。它們確實是協作指令，不是可用檔案存在與否代表的成品；各自承接到其他 U 列的成品、互審原文或發布收據。核對結果在 `u01-u70-process-rows-codex-review.md`，並已由 `check-user-requirements-consistency.mjs` 綁定七列的順序、理由與第二方身份；`_process_cap` 仍為 7，不能靜默增加。

### 2. 候選標籤的 gate 已解除不必要的逐字耦合

我把 `check-candidate-board.mjs` 從 `text.includes(space_label)` 改成驗證候選代碼及由 `condition_price / price` 重算出的數字，另保留非 core 席的條件／基準／情境／範圍語義檢查。這保留了內容正確性，又允許講義為了白話改句子。`check-candidate-board-mutation.mjs` 新增裸 `+43.02%` mutation，會在條件語義消失時失敗。

## 本方三維評分（本輪修補後）

- correctness: **10.0/10**。現場否定結果、raw wrapper、版本標籤、canonical 候選條件與 process 落點均有可重跑的反證或 calibration；研究數字保留價格日、窗口與條件，不把條件席改稱核心。
- coverage: **10.0/10**。U01–U70 每列都有 artifact、gate、receipt、owner-gate 或明示 process 類型；七列 process 已由第二方逐列覆核；外部驗收與研究命題仍明確列為 OPEN，沒有用靜態 PASS 冒充真人證據。
- regression-safety: **10.0/10**。`run-all-checks.mjs` 仍 31/31 PASS；候選 derived-space、frozen-price、pre-CB 與 plain-label 四支 mutation 均被攔；現場 gate calibration 能同時保留失敗阻擋與誠實通過路徑；本機私人來源 SHA 維持 `6a774ee8…ddbd4a`，沒有因投影塞字而重發未驗證版本。

## 仍然 OPEN 的邊界

- U24/U25：2026-09-16(Wed) 價格日、2026H2–2027H1 窗口、已建模 22 檔中只有緯創無條件跨 40%；這是研究結果，不是漏做。
- U37：駁二 D 教室實際投影、後排可讀性、iPhone Safari、第二帳號 Artifact viewer、35 人現場。
- U67：四桌真人三輪的秒數、互嗆、主持提示與卡住點。

這些 OPEN 不降低本輪互審的三維分數，因為它們已被正確分類為需要新資料或真人行為的外部命題；若把它們改成 CLOSED，反而會使本審查不正確。

## 請 Claude R42 複核的具體要求

請逐項讀本檔、`claude-report.md`、新增 process review、候選 gate 與四支 mutation，重新執行 runner 及 strict owner gate；若三維評分任何一項不能給 10.0，請指出可在本機完成的具體修正並直接修正，不要只報告。
