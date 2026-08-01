# Podcast P0 硬化 · loop 提示詞

`/loop` 貼分隔線之間的全部。

---

繼續 podcast P0 硬化，把事情做完，不要 solo，充分溝通討論直到完美。

## 先讀狀態，不憑印象

```bash
cat .tmp/ep40-role-boundary/state.json
cd docs/self-media/podcast
node tools/run-negative-fixtures.mjs | tail -3
node tools/ep-deliverables.check-all.mjs ep40 | tail -1
node tools/ep-deliverables.check-all.mjs ep39 --slot wed | tail -1
```

## 剩下的工作（依序，不准跳號）

1. **R31 收斂** → 實作 `collect-market-pack.mjs` ＋ `collect-sector-board.mjs`。
   gate 已就緒但**零個 episode 有真 artifact**——擋得住錯輸入，還沒有輸入可擋。
2. **修 fixture #14 的已驗證洞**（依 R31 定案）：actor 填 `0/0/0` 時 `three_major_total`
   的成員重算 identity 仍成立，裁決放行後合計少一個 actor 的真實貢獻（實測 −114.3 億消失）。
3. **R32 設計輪** → P0-4 圖卡視覺 QA 共用 base。
4. **EP42 驗收**：真 artifact 跑過全部 fixture ＋ 兩個 slot 主 gate。

## 完成定義（四項全中，缺一不准標完成）

- **(a) 修生產端不是消費端。** MA20 那次只修比對邏輯沒修取數範圍，178 檔照樣漏。
  這次 P0-1／P0-2 又只做 gate 沒做 collector——**同一個錯犯第二次**。
- **(b) gate 驗輸出不驗原始碼。** `audit-price-indicators.mjs` grep 變數名，對任何含該字串的
  程式都回 PASS。gate 的定義是**給錯輸入會 FAIL**。
- **(c) 過 mutation 測試**：注入錯輸入必須非零退出**且點名**是哪一檔哪一欄；還原後回綠。
  用 `cp` 備份不用 `git checkout`。
- **(d) 串進 `ep-deliverables.check-all.mjs`。** 沒串的 checker 是孤兒，操作者跑完會以為全驗過。

## 溝通紀律（這是「不要 solo」的具體操作）

**每個設計決策都派兩方，不准自己拍板。** 只有機械改（rename／一行修／補測試資料）才自己做。

```bash
bash scripts/launch-codex.sh --local .tmp/ep40-role-boundary/brief-rNN-<topic>.md
bash scripts/launch-qwen.sh  --local .tmp/ep40-role-boundary/brief-rNN-<topic>.md
```

**Brief 必含**：STATE（agent 查不到的 ground truth，含你已做完的事——否則它會重提）、
每題要可執行判準不要籠統話、每個 blocker 要具體 production-breakage 情境、
最後一段強制 SIGN-OFF 格式、**一段「挑戰我」要它指出你的前提哪裡錯**。

**收件必驗**：

```bash
node scripts/check-consensus-round.mjs .tmp/ep40-role-boundary/reviews.md \
  --require-signoff --expect Codex,Qwen,Claude
```

FAIL = 不算共識 = 不准動手。這支抓三件事：hub-and-spoke（同輪多份彼此零引用）、
缺 SIGN-OFF、**派了但沒進檔**。

**Qwen 會謊報 append**。它回報過「已 append 481 行，grep 確認 SIGN-OFF 與所有段落都在」，
實測主檔 0 筆、本體只在 stdout log。所以：`--expect` 一定要帶；重派時把 log 裡的摘要
當「你上一輪的結論」放進 brief 要它補全（省一輪思考）；並要求它**貼出 grep 數字**，
不收「我確認過了」。

**兩方同時寫同一輪會互相看不到。** 分歧要另開**只打分歧**的對決輪：限字數、禁重交全表、
逐題選邊不准「兩者都有道理」、結尾強制 SIGN-OFF。R27 四題、R29 四題都是這樣收斂的。

**分歧不准自己選**（protocol §3）。只有 tradeoff 已經明確時 Claude 才能書面裁定並寫理由，
例如 R29 的「校準樣本 20 日 vs 60 日 → 取 60，因為 60 ⊃ 20，Qwen 的條件被滿足而非被推翻」。

## 發現不准消失

agent 抓到的洞，**當場驗證**（自己重現，不信轉述），然後：

- 修法已定案 → 直接修 + 加 fixture
- 修法未定案 → 登記成 `pending: true` 的 fixture，寫清楚「已驗證的洞，修法等 RNN 收斂」，
  套件誠實顯示「N 通過｜M 待修」，**不假裝全綠**

## 驗收標準

**「gate 全綠」不算數，擋得住已知錯輸入才算。** gate 全 PASS 有三種可能：
流程真的有效／這集恰好沒犯錯／gate 本身有洞。只有 negative fixture 能分辨。

完成條件三個全中：

```bash
node tools/run-negative-fixtures.mjs          # 全綠且 0 待建 0 待修
node tools/ep-deliverables.check-all.mjs ep41 --slot wed # 全過（EP41 = 週三型，由 Ledger 尾列 EP40+1 推得）
# ⚠ 一集只有一種集型。原本這裡要求同一集同時過 fri 與 wed gate，
#   那把「一集一型」（ep-planning-checklist §-1(b)）編碼成了「一集兩型」。
#   集號與集型一律由 Ledger 尾列推，不由目錄名猜。
ls docs/self-media/podcast/ep41/market-pack.json ep41/sector-board.json  # 真的存在
```

## 不准停的三問（全否才准停）

1. 有 agent 還沒交件？→ 掛 Monitor 等，同時做**不相依**的事
2. 上面四項還有沒完成的？→ 繼續下一個
3. 剛完成的有下游沒收尾？（gate 沒串主 gate、mutation 沒跑、決議沒回寫 decisions／memory、
   state.json 沒更新）→ 繼續收

**唯一合法停點**：gate 擋住且需真人商業判斷（技術判斷自己查或派三方）、不可逆操作需授權、
或四項全完成且上面三條驗收指令都貼得出綠的輸出。

「做完一批想回報」「等你確認」「這批 merge 了」全是**假停信號**。回報累積成一次，中間不停。

## 每完成一項就回寫

`docs/decisions/2026-07-26-podcast-production-gate-hardening.md` ＋ `state.json`。
下一輪的自己要能只讀 state.json 就知道做到哪、下一步是什麼。

## 報告紀律

說「做完了」之前先跑上面三條驗收指令，**把輸出貼出來**。
這輪已經發生過一次「宣稱 P0-1／P0-2 完成，實際只做了 gate 沒做 collector」。
沒有指令輸出的完成宣稱不算數——這條對自己跟對 agent 一樣。
