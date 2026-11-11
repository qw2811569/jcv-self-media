# Claude final sign-off — r97 南電 8046 季度獲利橋

日期：2026-09-20（星期日）。範圍：只複驗 `final-review.md` 列的四處文字修改與 root 重生的收據；只跑 `python3 check.py`；不重做研究、不抓新資料、不改任何既有檔。

## 裁決：GO（限研究情境，供 observer 展示）

**GO 的範圍**：本目錄可作為 8046 的「季度搭橋敏感度」研究材料，供 observer 展示其方法與包絡結果。
**不簽的範圍**：不簽正式入選；不簽 +40% 門檻的通過或排除；不簽「全市場最強」；不簽任何一格模型價進評分。狀態維持 `RESEARCH_SENSITIVITY_NOT_ADOPTED_FOR_RANKING`。

## 四處實查（對照 `final-review.md` 的四條）

| # | 檔:行 | 上一輪問題 | 現況 | 判定 |
|---|---|---|---|---|
| 1 | `README.md` L40 | 「把窗移到 2027 曆年／現價已折現到窗外」斷言市場在買窗外年度，與同檔 L50、`research.md` §6.3、`story.md` L37 矛盾 | 改為「未交代原因就把比較期間改成 2027 曆年；若另列遠期期間，須同時列出其獲利、倍數與目標期限，不能從現價直接認定市場採用哪個期間」 | 已修；與 L50「未證明市場一定在買某個遠期年度」、§6.3、`story.md` L37 同向 |
| 2 | `story.md` L20 | 「把一條線的 +30% 當整家公司的 +30%」把我們的倒算升格成投顧方法 | 改為「券商原始成本假設未取得，不能據此認定它把單一 PCB 成長套到整家公司」 | 已修；與 `research.md` §4.3「這不是說投顧錯，是說 7.36 隱含的整體季增沒有出處」同句型 |
| 3 | `README.md` L24 | 「隱含整家公司 Q4 季增 +28%～+34%」無條件 | 改為「在毛利率 33%、本次費用率、業外及稅率假設下…這是我們的條件試算，不是券商原始模型」 | 已修；條件與 `research.md` §4.3（+27.7%～+33.9%）、`story.md` L47 一致，捨入後 +28～34 |
| 4 | `research.md` L18／L55 | 「四檔」「三個具名情境」與實際五檔（0／+10／+20／+30／美林殘差；3×3×5×3×2×2＝540）、四列具名表不符 | L18「Q4 營收季增五檔」；L55「四個具名情境」 | 已修；§3.1 表四列（low／mid／high／stress_q4_plus30），§2 表五檔 |

## root 收據複驗

`root-verification.json`（verified_at 2026-09-20（星期日）T11:35:39Z）九個檔 sha256 全部與現檔相符（上一輪三個 CHANGED 已消除；三檔 mtime 19:35:39 與 verified_at 同秒）。`frozen_teaching_unchanged: true` 這次綁的是現 bytes，有證明力。`claude_process_completed: true`、`remaining_findings: []`。

## 計算層

`python3 check.py` → `PASS 48 quoted figures bound to model.json across 3 docs; 40% share == 0 within grid; root rows: H1<=H2 and existence flags verified`，exit 0。
另手核 `research.md` §6.4 引的 +17.2%／+20.1%：`model.json#/root_challenge_cross_read/rows` 42.43×50% ＝ 17.16%、44.11×50% ＝ 20.06%，相符；15 列兩個旗標（`h1_not_above_h2`、`nondecreasing_path_from_advisory_q4_exit_exists`）與 §7.1 敘述逐列相符（60% 三列前者 no；21.66 三列後者 no）。
`model.py` 本輪未重跑；`model.py`／`model.json`／`tables.md`／`check.py` sha 與收據相同，上兩輪已實跑。

## 未發現新矛盾；三個非阻擋殘留（不影響推論，下次動檔時順手改）

1. `README.md` L3 仍寫「等 root 複驗」——root 已複驗；狀態句 stale。`claude-response-to-root-review.md` L46 同句屬歷史 round，不改。
2. `README.md` L32 檢查點摘要寫「+10／+20／+28%」，`story.md` L47 原表是「+10／+20／+30（壓力）；+28～34 接近 7.36」。摘要省了壓力軸；數字本身沒錯（+28 是 7.36 帶下緣），上一輪就存在，非本輪引入。
3. `root-verification.json` 未含 `final-review.md` hash（我上一輪要求含）。本檔下表補記全目錄 hash，閉環。

## 本檔記錄的 sha256（2026-09-20（星期日） 簽字時）

| 檔 | sha256（前 16） |
|---|---|
| `README.md` | `fd18e852ee86286b…` |
| `research.md` | `93a1561fa463d7e0…` |
| `story.md` | `c73e9d4b2e497b83…` |
| `root-verification.json` | `2998d895788a342e…` |
| `final-review.md` | `79a9efbd3904495e…` |
| `check.py` | `ce0dc0c9675871ae…` |
| `model.json` | `cc52ca03206e5fff…` |
| `model.py` | `265d93157626bd0c…` |
| `tables.md` | `5770b316853ff571…` |
| `claude-response-to-root-review.md` | `4871963c258797dd…` |
| `root-review.md` | `6915cdb3cd04bc09…` |

## 邊界

只新增本檔；未改任何既有檔、未跑 `model.py`、未抓新資料、未 commit／push／deploy、未清理、未動 `root-primary/`、講稿、簡報、Artifact、observer。
