# Claude final review — r97 南電季度獲利橋（root 修後 research.md §6／§7、README 反駁段、story.md 價格句）

日期：2026-09-20(Sun)。範圍：只審 root 本輪修的文字推論與其一致性；不重做研究、不抓新資料。本輪只跑 `python3 check.py`；`model.py` 未重跑（`model.json`／`model.py`／`tables.md`／`check.py` sha256 與 `root-verification.json` 記錄相同，上一輪已實跑）。

## 裁決：NO-GO（文字層，四句要改；計算層無新問題）

可 GO 的範圍上限只會是「研究情境，供 observer 展示」，不含正式入選／+40% 通過或排除／全市場最強。但下列句子仍在 root 自己列的三個未關閉 class 裡，改完前不簽：

1. `README.md` L40：「為了湊倍數而把窗移到 2027 曆年；正確做法是在 basis 寫『現價已折現到窗外』。」——這句斷言市場在買窗外年度，直接違反同檔 L50「未證明市場一定在買某個遠期年度」與 `research.md` §6.3、`story.md` L37。這就是 root 的 `unidentified_market_pricing_horizon`，只是漏改了一處。改法：刪掉引號句，或改成「在 basis 註明：現價用同窗 EPS 解釋需要 35–78 倍，原因未識別」。
2. `story.md` L20：「把一條線的 +30% 當整家公司的 +30%，是這個數字最大的問題。」——把「我們倒算出的隱含季增≈PCB +30%」升格成「投顧就是這樣算的」。原文沒寫投顧方法；`research.md` §4.3 自己寫「這不是說投顧錯，是說 7.36 隱含的整體季增沒有出處」。改成後者的句型。
3. `README.md` L24：「投顧 Q4 7.36 隱含整家公司 Q4 季增 +28%～+34%」——`research.md` §4.3 與 `story.md` L47 都帶條件（GM 33%、H1 費用率、兩檔稅率、兩檔業外），README 這句沒有。這是 root 第三個 class（`incomplete_exclusive_variable_claim`）的同型：拿掉條件就變成無條件陳述。補上「在 GM 33%＋本次費用／稅率／業外假設下」。
4. `research.md` L18「Q4 營收季增四檔」與 L55「三個具名情境」：加了 +30% 壓力軸後實際是五檔（0／+10／+20／+30／美林殘差；3×3×5×3×2×2＝540）與四個具名情境（表內就有四列）。印錯的數目，`check.py` 綁不到（它只綁數值，不綁計數詞）。

另兩處 stale 但不涉推論：`README.md` L3「等 root 複驗」（root 已複驗）；`claude-response-to-root-review.md` L46 同句（本檔是歷史 round，可不改，但 README 要改）。

## 對 root 修後四個推論：逐點

- **較近 EPS 窗不必然低估**（`research.md` §6 首句與 §6.5）：接受。條件句寫對了——「後期獲利更高且倍數等固定」才有較低價；沒有這兩個條件就沒有方向。
- **價格不能識別市場在買哪一年**（§6.3、`story.md` L37）：接受。但同一 class 在 `README.md` L40 漏網，見上。
- **能翻正號的不只兩個變數**（§6.5）：接受；§6.5 把收入／毛利／費用／業外／稅率／股數／倍數全列出來，且寫明「回到相應輸入重算」。`README.md` L24 是同 class 殘留。
- **H1>H2 不違反全年成長，只不符另設的單調條件**（§6.4、§7.1）：接受。我核過存在性規則：Q1≥7.36 且 Q1≤Q2≤Q3≤Q4 且 Q1+Q2＝s·FY 的路徑存在 iff s·FY≥14.72 且 s≤0.5（必要：Q2≥Q1≥7.36、H2≥2Q3≥2Q2≥H1；充分：Q1＝Q2＝H1/2、Q3＝Q4＝H2/2）。15 列旗標與 `model.json#/root_challenge_cross_read/rows` 相符，`check.py` L79-82 已重驗。§6.4 引的 +17.2%／+20.1% 對應 42.43／44.11 的 50% 列，數字相符。
- **目標價除 EPS 的隱含倍數不能窮盡估值方法**（§7.3、README 反駁 3）：接受；「不是二選一」已寫進去。

## 我反駁／審視 root 的一點

`root-verification.json`（19:29）記的 `research.md`／`story.md`／`README.md` sha256 與現檔（19:30 改）**不符**：

```
CHANGED research.md   recorded a6a5dffa…  (current differs)
CHANGED story.md      recorded b06692f3…
CHANGED README.md     recorded 34f43225…
```

root 先寫收據再改檔。收據宣稱 `frozen_teaching_unchanged` 與「三項未關閉」時綁的是舊 bytes，對現在這三份檔沒有證明力。要求：root 改完文字後重生 `root-verification.json`（含本檔與 `final-review.md` 的 hash），否則「複驗過」這件事沒有可反證的收據。這不是文字 nit——上一輪我就是因為 hash 只證原件未變、不證抽取正確被退回（root 初審第 4 點），同一把尺。

另一個審視：root 複驗寫「48 個文件數字核對通過」，但 `check.py` 的 48 條全是數值字串，計數詞（四檔／三個）與方向句（L40）都在它的盲區。root 把 check.py PASS 當文字層通過，是把 gate 覆蓋範圍講大了。

## 計算層

`python3 check.py` → `PASS 48 quoted figures bound to model.json across 3 docs; 40% share == 0 within grid; root rows: H1<=H2 and existence flags verified`，exit 0。無新 finding。

## 邊界

只新增本檔；未改任何既有檔、未跑 model.py、未 commit／push／deploy、未動 root-primary／講稿／簡報／Artifact／observer。上述四句改完＋root 收據重生後，我可簽「研究情境供 observer 展示」；不簽入選、40%、全市場最強。
