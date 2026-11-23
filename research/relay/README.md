# AI 互傳研究中繼（RS-59 開發段）

一條指令就讓 Claude、ChatGPT（用官方 CLI）與本機 Gemma 各自盲寫研究主張，程式逐字核引文、匿名互審、對帳、登記預測，再導出兩份候選檔。不用有人開聊天視窗。

**現況：只在開發機寫與測。沒有部署、沒有排程、沒有發布。** 產出一律是未核實候選。

## 流程

```
資料包（shared-research/v1）
  → 驗指紋、砍掉截止日之後的資料、挑小包
  → 盲寫（同一份提示同時給每家，互相看不到）
  → 逐字核引文（不符整條作廢）
  → 匿名互審一輪（不審自己的、不給作者、不給作者的機率；輪流站多方／空方）
  → 程式對帳：同意／衝突／只一邊有（衝突不合併，各自登記）
  → 預測登記簿（到期由程式用行情判，算 Brier）
  → 出口：研究層包檔、產業地圖候選證據列
```

## 指令

從 repo 根目錄執行；執行期資料在 `.tmp/relay/`（不進 Git），可用 `--state` 換位置、`--config` 換設定。

```bash
python3 research/relay/relay.py doctor                         # 看各家在不在（不呼叫模型）
python3 research/relay/relay.py packet --packet 包.json --chains advanced-packaging   # 驗包、看會挑哪些
python3 research/relay/relay.py run --packet 包.json --chains advanced-packaging      # 跑一輪
python3 research/relay/relay.py run --packet 包.json --mode replay --cutoff 2026-10-02  # 重播（不計入命中率）
herdr-secret run FINMIND_TOKEN -- python3 research/relay/relay.py resolve             # 判到期題（或 --prices 本機資料夾）
python3 research/relay/relay.py score                          # 命中率與 Brier
python3 research/relay/relay.py export-research --run 輪次 --packet 父包.json --p1-repo /home/chenkuichen/app/test
python3 research/relay/relay.py export-map --run 輪次
python3 research/relay/relay.py map-retract --run 輪次 --reason '為什麼'   # 或 --row 列、--to-version 版本
python3 research/relay/relay.py trigger --finmind-us NVDA --date 2026-11-20 --out 觸發.json
python3 research/relay/relay.py run --packet 包.json --trigger 觸發.json
npm run test:research-relay                                    # 離線測試
```

結束碼：0 成功；2 被程式擋下（印固定代碼）；3 這輪沒有任何可用主張（留失敗收據，可重跑）。

## 轉接器（入口插座）

設定在 `config.json`，每一家都能關；不在線、沒登入、額度用完就記「略過」，流程照走。

| 名稱 | 怎麼叫 | 限制 |
| --- | --- | --- |
| claude-cli | `claude -p --output-format json --json-schema …`，`--tools ""`、不載使用者設定／MCP／技能、不留 session | 空目錄、環境變數白名單 |
| codex-cli | `codex exec -s read-only --output-schema …`，關掉 shell、plugins、apps、hooks、memories 等功能 | 事件流裡出現任何工具動作就整份不收 |
| ollama | `POST http://127.0.0.1:11434/api/chat`，關思考、帶 schema | 只准 loopback；content 空（只有思考）或被截斷算失敗 |
| openrouter-free | 只留設定位，打開也只回略過 | 沒有金鑰、沒有連線程式 |

不在這四種裡的類型、Gemini、Vertex、`google/*`、Ollama 的 `-cloud` 模型，建立時就拒絕。

回傳形狀固定：`status`（ok／skipped／failed）、`reason`（固定代碼）、`payload`、用時、用量、回報的模型、原文指紋。

## 幾個刻意的規則

- **引文**：只容許空白與全半形標點不同。另外要求頭尾落在標點邊界，因為中文截一段就能把「不會供不應求」變成「會供不應求」、把「5.3%」變成「5」。導出一律用資料包的原文，不用模型打的版本。
- **短天期**：每家至少要交一題七天內到期、行情可判的題目，否則整份退。
- **同意**：要兩個**不同模型**各自盲寫同方向才算。審查者點頭不算，因為他看過主張；同一個模型開兩個轉接器也只算一票。
- **判定**：報酬用最後已知收盤（15:00 前登記用前一日）到到期日前最後交易日；沒看到到期日的大盤行情就不判；期間有除權息、單日跳動超過 10.5%、缺價超過十天，都轉人工，不猜。
- **機率**：只留在登記簿。decision-calibration 規定沒有當日封存進 main 就不能對外報機率，所以導出檔只寫命中率分母與「樣本不足／未正式封存」。這本登記簿不是 `research/forecasts/registry`，不能拿來宣稱已校準。
- **重跑**：指紋＝小包＋轉接器設定＋提示版本＋日期＋模式。同指紋不再叫模型、不再寫檔；中途當掉會補登記，補的也是零重複。要同日重跑用 `--attempt 2`。
- **每日上限**：先記帳再叫；額度用完當天不再叫那一家；帳本壞掉就全部不准叫。
- **不可信資料**：資料與模型輸出都不當指令；去控制字元與雙向覆寫字元、限長度、疑似金鑰整份不收；log 只有代碼與數字。

## 出口

**研究層**：`exports/research/<輪次>.merged.json`，是「父包全部 records＋本輪候選」。不能只發中繼那幾筆，因為 P1 發布會換掉 `latest`，看板會少掉原本的研究。`--p1-repo` 會用 P1 自己的 `publish-shared-research.mjs --dry-run` 驗，不連網、不寫入。未來到期日不放 `window`（P1 規定不能晚於 `as_of`），寫在 `next_check`。

**產業地圖**：`map-candidates/candidate-evidence.json`，每列照 `schema/map-candidate-evidence-v1.schema.json`，指向 `factors.轉／缺／漲／財`、`valuation`、`catalyst`，帶出處（模型、版本、指紋）、是否衝突、命中率、P4 當時的值與判斷包指紋。**沒有等級、分數或 from/to**，`scoreChange` 固定 null。`changes.jsonl` 只增不改並有雜湊鏈，可退一列、退一輪、退到某版；退過的列重跑不會自己回來。P4 目前沒有吃這個格式的程式。

兩邊要採用都得先過 RS-40 獨立回原件核實，再走 P1／P4 自己的匯入與批准。

## P4 快照

`pins/p4-map.json` 是 `relay.py pin-map` 用 `git show` 從 P4 讀的唯讀快照（20 方向、代表股、已核准候選池、當時的值）。P4 換判斷包時要重取；`relaylib/pins.py` 的 `JUDGMENT` 路徑也要跟著改。

## 觸發

`triggers.json`：台股單日 7%、美股 8%、大盤 3%，加新聞關鍵字與公司別名。只判斷與列範圍，不排程。對不到公司的新聞列在 `unmapped_events` 給人看。門檻與「輝達對到哪些方向」是開發段初值，待研究 owner 核。

## 部署正式機要另外核准

見 RS-59 交件的核准清單。本目錄沒有任何部署腳本、systemd 檔或 timer。
