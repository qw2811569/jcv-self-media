# 日月光投控 3711 · 溢價拆帳（Phase 5）

**版本**：Draft R2 · 2026-07-20（星期一）· Codex R1 findings 修訂版
**輸入**：DCF（`dcf/`，四層 PASS）＋天地板（`pipeline/tiandi_3711.json`）＋組件橋（`pipeline/premium_bridge.json`）＋消息面（`news-contract-economics.md`）＋data-lock

> **先讀防誤用**：本頁是情境差距與證據缺口拆帳，不是目標價、支撐價、天花板或買賣指令。DCF Bear／Base／Bull 的終值占 EV 分別為 114.2%／96.7%／95.6%，三個值都高度依賴 2030 年後假設；河流值也只是歷史 proxy。下文任何「差額」都不是可觀測的敘事價值，任何組件也不得直接相加後當成公允價值；Bear 不直接決定倉位。

## 1 · 兩種方法的參考值：方法不同，但不是獨立確認

| 路徑 | 值 | 誠實讀法 |
| --- | ---: | --- |
| DCF Base | **250.25 元** | `OperatingIncome → NOPAT → UFCF → EV → EV−net debt` 的現金流情境；不使用歷史股價，但營收仍是核心輸入，TV 佔 96.7%。 |
| 重估前河流 floor P90 | **184.51 元（約 185）** | 73 筆月頻 price／TTM-revenue proxy，截至 2025-09；是 percentile 參考，不是支撐。 |
| 全窗河流 floor P90 | **210.70 元（約 211）** | 82／88 筆觀測，已包含重估期；selector 選到 2025-01-22（星期三）同一筆 proxy。 |
| 重估前單點最高 | **210.70 元（約 211）** | 也選到 2025-01-22（星期三）同一筆 proxy；它是單點 max，不是第二個 percentile check。 |

因此，DCF 250 與河流帶是**兩種計算方法、共享營收基礎的參考值**，只能說量級可比較，不能說互為獨立確認。兩個 211 相等，純粹是全窗 P90 與重估前 max 選到同一筆觀測；重估前帶自己的 P90 是 185。

現價 597 元（TWSE 2026-07-20（星期一））相對 185／211／250.25 分別高約 222.7%／182.9%／138.6%。這三個百分比只描述**價格比較差距**，不把差距命名為「敘事溢價」，也不合併成「可守區間」。

## 2 · 天地板可重現性與 cutoff audit

Canonical 重跑命令：

```bash
node docs/research/ase-3711/pipeline/build_tiandi_3711.mjs \
  --data-dir .tmp/ase-3711-data/data
npx vitest run tests/lib/podcast-valuation.test.mjs
```

產生器直接引用 `scripts/lib/podcast-valuation.mjs` 做 P/S parity；`tiandi_3711.json` 已落 `generator`、完整命令、六份 raw input＋corporate-action snapshot 的 SHA-256、selector、expected／actual、`missing_months`、選中觀測與 corporate-action audit。實際缺月是 **2023-01 至 2023-06** 六個月，不是 2019 資料縫。82／88 是河流觀測數；PE 歷史樣本另計，不得混稱。

股數／除權息 audit 的結論是：視窗內查無股票股利與減資，現金股利逐年列在 JSON；參與分派股數由 43.25 億至 44.71 億，最大差約 3.37%。Canonical P/S proxy 沿用 raw month-end close／TTM revenue，沒有逐月股數或總報酬還原，所以河流值保留近似限制，不能升格為精確公允價值。

### Cutoff 規則與敏感度

R1 的 2025-06 截點是人工選擇，不能倒推成 ex-ante 規則。R2 起採固定、可機械重跑的 prospective rule：針對 2025 起的本輪重估候選期，第一個月頻 proxy 創此前全窗新高，且其後連續兩個觀測仍高於 break 前高，才確認結構 break；pre-break cutoff 取 break 前一月。此規則辨識出 2025-10 為第一個確認 break，故 cutoff 改為 2025-09。

| 截至 | 觀測數 | floor P90 隱含價 | 單點最高 | 判讀 |
| --- | ---: | ---: | ---: | --- |
| 2024-12-31（星期二） | 64 | 180.88 | 203.88 | break 前較早視窗 |
| 2025-03-31（星期一） | 67 | 184.51 | 210.70 | 已納入 2025-01 高點 |
| 2025-06-30（星期一） | 70 | 184.51 | 210.70 | R1 人工截點 |
| 2025-09-30（星期二） | 73 | 184.51 | 210.70 | R2 rule 的 pre-break cutoff |
| 2025-10-31（星期五） | 74 | 185.22 | 277.84 | 納入第一個確認 break 月，max 跳升 |

局部 cutoff 不會推翻 185／211，但 211 只是單點最高；敏感度表的用途正是阻止把它神化。

## 3 · 溢價組件：Base-relative one-at-a-time bridge

> **以下為模型情境敏感度，非可執行公允價值**（呼應頁首防誤用框）。

`pipeline/build_premium_bridge.py` 只改指定參數，其餘維持 DCF Base；結果由 `pipeline/premium_bridge.json` 落檔。下表的「增量」是**相對 Base 250.25 元的模型敏感度**，不是公司指引，也不是可直接相加的資產價值。

| 組件 | base_denominator／模型映射 | One-at-a-time 增量 | overlap／haircut | 可驗證證據與撤銷觸發 |
| --- | --- | ---: | --- | --- |
| LEAP 2026 >US$3.5bn 兌現 | Base 已含 US$3.5bn | **0.00 元** | 公司目標非合約；兌現是 Base 前提，不是額外加項 | 2026-07-30（星期四）法說維持／上修；下修或 Q3 指引轉弱則 Base 前提受損 |
| LEAP 2027 US$6.5bn vs Base US$5.6bn | 只改 2027 LEAP，2028–2030 與其餘 Base 不動 | **+0.91 元** | 單年敏感度；無量化公司指引 | 首次具體 2027 指引；增速語句轉保守則撤銷 |
| 台積電 CoW 委外（SPIL 6–8 萬片） | **LEAP 內部來源；相對 DCF Base／Bull 增量＝0**，除非先上修總 LEAP 假設 | **0.00 元** | CoW-only ASP 查無；不得在 LEAP 上再疊加 | 正式工具、具名片量與 CoW-only ASP 出現；若仍只證來源歸因，不新增總額 |
| 漲價／mix／營運槓桿 | 只把 EBITDA margin path 換成 Bull 路徑，其餘 Base 不動 | **+75.43 元** | 這是 margin proxy，混合漲價、mix 與槓桿，**不能排他稱為漲價價值** | ATM margin 實績與價格／mix bridge；margin 未跨 Base path 則撤銷 |
| FOPLP | 模型無獨立收入、margin、capex 與時程 bridge | **defer，不加** | 試產→量產→營收三關；專案投資額查無 | 具名客戶、獨立投資額與量產營收 bridge 齊備後再建參數 |
| 權益法投資帳面 250 億 | Operating DCF 未顯式橋接該資產或權益法收益 | **defer，不加** | 不能用「已在淨資產」宣稱已包含；須逐項處理可歸母價值、稅、處分成本與 holding discount | 完成逐項 operating FCF／收益映射後，只加未反映的經濟價值 |
| 投資性不動產 appraisal uplift 150.7 億 | 租金現金流是否已進 EBIT／TV、是否為 excess property 均未完成映射 | **defer，不加** | 未稅、未折現、未實現；不得機械加每股 3.4 元 | 完成租金剝離／稅後可實現價值 mapping 後再估 |

### 加總 sanity

- 只合併可量化的「2027 LEAP 6.5bn＋Bull margin proxy」，其餘維持 Base，重跑值為 **326.68 元**。
- Additive bridge：`250.25 + 0.91 + 75.43 + 0.08 interaction = 326.68`；interaction 已另列，沒有把 CoW、FOPLP 或 SOTP 偷加進去。
- Naive multiplicative check 約 **326.87 元**，與重跑 combined case 差 **0.19 元**；差異來自模型交互作用，故正文採重跑值 326.68，不採乘法拼值。
- DCF Bull **373.19 元**另同時改 2H26 run-rate、LEAP、傳統業務成長、EBITDA margin、capex、NWC、稅率與 terminal growth，**不是**上表組件的 all-on sum。

現價 597 與 component-combined case 的差額是 **270.32 元／股**；與 DCF Bull 的差額是 **223.81 元／股**。兩者都只能稱「超出指定情境輸出的價格殘差」：它可能混合模型漏項、參數誤設、期間錯配、風險偏好、供需與倍數變化，資料無法排他歸因，故不命名為「純動能／純敘事」或「2028 後超級循環價值」。

## 4 · 一句話結論（R2）

日月光的 LEAP、margin 與先進封裝證據可以逐項追蹤，但 DCF 與河流都高度依賴營收／終值假設，且組件橋只量到 Base 250.25、兩項可映射參數（2027 LEAP＋margin/mix/槓桿 proxy +75.43）合併為 combined 情境 326.68；Bull 373.19 是另一個多參數情境，不是四張開獎牌全開。597 與上述情境的差額目前不可排他命名，後續只觀察證據是否讓模型參數改變。各情境值（重估前 P90 185、全窗 P90 211、Base 250、combined 327、Bull 373、Bear 75）皆為情境輸出，不寫成支撐、天花板、加碼點或部位上限。

## 5 · 已知限制與 defer 出口

1. CoW-only ASP、正式訂單工具與 LTA 條款查無；CoW 現階段只作 LEAP 內部來源歸因，增量為 0。
2. 天地板缺 2023-01 至 2023-06 六個月月末價格；raw input 仍以 SHA-256 鎖定，補齊後必重跑全窗與 cutoff sensitivity。
3. SOTP 權益法投資與不動產的 operating FCF／租金／稅後可實現價值 mapping 未完成，明文 **defer：暫不加**，不寫「已包含」。
4. FOPLP 缺獨立投資額、具名客戶與收入 bridge，明文 **defer：暫不加**。
5. 月營收門檻回測仍 defer；Phase 4 維持 ACCEPTED-PARTIAL，不能把查無條款升格成 backlog。
