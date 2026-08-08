# 日月光投控 3711 完整分析 — ase-3711

**建立**：2026-07-20（星期一）· PLAYBOOK v1.7 全 pipeline 首個個股案例（Phase 0-6 全數三方雙簽）· 審修軌跡 [`reviews.md`](./reviews.md)（已隨研究進版控）——**append-only 歷史軌跡，不是交付物**：舊輪次照原樣保留（含當時的裸日期與數字），依 PLAYBOOK 紀律 #4 排除在 `--dates` gate 之外。這段寫在這裡而不是寫進 reviews.md 檔頭——插行會把整份行號往下推，而該檔內部大量用 `:NNN` 互相引用。

## 📁 檔案

| 檔                              | 內容                                                                                                                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sector-overview.md`            | OSAT 產業層 Draft R3（雙簽）：二元週期／台積電委外分層／估值重估脈絡／90 天催化／§9 bear case                                                                                  |
| `company-deep-dive.md`          | 公司層四件套 Draft R2（雙簽）：VIPack 技術地圖／客戶具名層級／環旭三口徑裁定／隱藏資產                                                                                         |
| `news-contract-economics.md`    | 消息面合約經濟學（ACCEPTED-PARTIAL）：五事件六欄 ledger／SPIL CoW 橋 EPS 0.06-0.48 元／SoIC-CoWoS stack map                                                                    |
| `premium-decomposition.md`      | 溢價拆帳 Draft R2（雙簽）：情境參考值 185/211/250、one-at-a-time bridge combined 327、殘差不排他命名                                                                           |
| `chips-momentum.md`             | 籌碼量價（雙簽）：換手＋沖出警報（2026-07-17（星期五））、外資近 10 日 −4.5 萬張、MA20 660.8                                                                                   |
| `coverage.md` / `entity-map.md` | Phase 0 防漏主檔（req×phase 勾稽／環旭三口徑）                                                                                                                                 |
| `dcf/3711-日月光投控-DCF.xlsx`  | DCF 三情境＋LEAP 2027 敏感度（四層驗證全綠）                                                                                                                                   |
| `pipeline/`                     | data-lock.json（9 鎖值）／sources.jsonl（條數以 `pipeline/sources.md` 的 anchored `ledger_count` 為準，不在這裡抄一份）／verify_report.json／tiandi＋premium_bridge 腳本與輸出 |

## 📊 估值快照（asOf 2026-07-20（星期一））

| 項                                        | 值                                                                                                          |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 現價／官方 P/E／P/B                       | 597 元／55.43×／7.47×（TWSE 同日）                                                                          |
| DCF Bear／Base／Bull                      | 75.46／250.25／373.19 元（TV 佔 96.7%，情境分析非估值結論）                                                 |
| 河流參考                                  | 重估前 P90 185／全窗 P90 211（PE 尺失效：現值＝7Y 中位 4.39×）                                              |
| Combined（LEAP 2027 6.5bn＋margin proxy） | 326.68 元                                                                                                   |
| 籌碼                                      | 換手＋沖出警報：近 10 日外資 −44,898 張、投信＋10,842 張承接；7/17 收 614 已破 MA20                         |
| 最近開獎                                  | 2026-07-27（星期一）Amkor 財報／**2026-07-30（星期四）15:00 Q2 法說**（LEAP／capex／毛利率／Q3 指引四開獎） |

一句話：LEAP 故事是真的、可量化的部分（185-373 全情境）裝不下 597；最後一段是倍數維持假設，且籌碼面邊際定價者已從外資換成投信＋融資。

## 🔁 重跑

`pipeline/` 各腳本，重跑需求**分兩層**：

- `build_models.py` / `verify_models.py` / `build_premium_bridge.py` — 只需要版控內的檔案 + 依 [`research/requirements.lock.txt`](../../../research/requirements.lock.txt) 建出的 Python 3.9.6 venv
- `prep_data.py` / `build_tiandi_3711.mjs` — raw snapshot 已版控於 `pipeline/raw/`，SHA 與原始查詢口徑見 `pipeline/raw-inputs.lock.json`

（原本這裡還列了 `.tmp/ase-3711-model/`「模型工作區」當必要輸入，**全 repo 沒有任何腳本讀它**——窮舉 sweep 抓到。）

validator：`python3 research/scripts/research/validate_ledger.py stock-reports/2026-07-20-ase-3711/corpus`；`verify_models.py` 另以同一支 validator 執行 `--dates`＋`--datalock`。

## ⚠️ 已知狀態（2026-07-31（星期五））

- **`pipeline/verify_report.json` 與 `premium_bridge.json` 已用當前的
  `verify_models.py` / `build_premium_bridge.py` 重新產生**，四層全 PASS。
  重跑用 Python 3.9.6 與 `research/requirements.lock.txt` 建出的
  `.venv-research/`（不進版控）。
  連跑兩次結果 bit-identical，`premium_bridge.verify_report_sha256` 等於
  tracked report 的 SHA——也就是這兩個 JSON 現在可以引用。

  （這一段在 2026-07-30（星期四）寫的是「是舊產物、本機沒有 venv、沒有重新產生」。
  重生之後那段變成假的，Codex 複驗時抓出來——**已被自己的動作推翻的狀態聲明
  留在文件裡，比沒有那段更糟**。）

- **三個估值輸入沒有 data-lock 錨**（2026-07-31（星期五）·三方 review R11 查出）：
  `value_case` 從 workbook 讀 B13 cash、B14 debt、**B19 group NCI**，
  而 `data-lock.json` 的九個 entry 沒有這三項
  （其中 `nci:usi:*` 是環旭口徑，**不是** group NCI）。
  這三格目前只被 provenance hash 鎖住——鎖的是「是哪份檔」，不驗值。
  **B19 是最嚴重的單點**：`parent_equity = (EV − net_debt) × (1 − nci)`，
  它是乘法因子，直接縮放每一個 per-share。
  補進 data-lock 需要實查申報文件取值（紀律 #2 禁憑記憶填數字），屬 research 工作，
  本輪未做。引用本研究的 per-share 數字時要知道這一層還沒鎖。
- **去識別政策**：本 corpus **不宣稱已去識別自然人**。經營層在公開場合（法說、
  股東會）的具名發言照實記錄，這是正常研究實務；已移除的是「案由＋審級＋精確日期」
  這類把人連到司法程序的組合——那個組合本身就是反推鍵，而且與本研究要回答的問題無關。
  查名字時**照司法／官方文件的職稱用詞查**，不要照自己以為的職稱 grep
  （2026-07-30（星期四）教訓：搜「前董事長／前總經理／前執行長」得到 0，
  而該案記載的職稱是「營運長兼發言人」）。
