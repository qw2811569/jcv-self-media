# RS-52 過期證據複核紀錄

11 月 20 日的 118 筆過期證據中，研究端建議用新原件更新 3 筆、撤出當期引用 2 筆，113 筆列出要等的原件或核實。P4 已讀回同一份結果，本人目前不用操作。

- [給 P4 讀入的結果檔](disposition.json) 採 `imap.expired-evidence-disposition/v1`，SHA-256 `e3ccc70a03bc76378a0fe19a685fec4b2f12713b2bc8df8f840a82cc7436b19c`。
- [逐筆複核帳](review-ledger.json) 可按方向、代號及欄位查舊判斷地址、原主張、舊來源、新資料索引、獨立核實人、待件與影響。SHA-256 `f1b1a8067cafcbdba310320baeb35f093f374efcdf6ba7994e6c7555703c2bcc`。

## 開工紀錄

| 檢查 | 讀回 |
| --- | --- |
| 工作樹與入口 | `task/52-118`，基底 `research/entry-20261112`，開發機 `jcv-code-dev`。工作樹及 canonical 根目錄沒有 `CLAUDE.md` 或 `AGENTS.md`，依本票、`RESEARCH.md`、`research/PLAYBOOK.md` 及 RS-40 規則。 |
| 共用環境 | 沙箱建立 `.shared-context.lock` 得到 `Read-only file system`。外層 Assistant t1h0 本次代跑為 exit 0、PASS、revision 139，state SHA-256 `bf7e7fffc494317493b09fc732270e21fac74889465cb899cdafd282db0daaba`。 |
| APP-44 候選母體 | [候選清冊](candidate-population.json) 以 `directionId + code + field` 對帳，118 個唯一鍵，8 份日報相同。來源批次 manifest、OPS 讀回與選定日報 SHA 相符。OPS 讀回定位是 `ops28-receipts/20261120T104416Z-04e0054d/stdout.txt` 的 `reportSha256`。該日報狀態是 `interrupted`。 |
| P4 交辦母體 | P4 JC-97 用日報程式重算，和 118 個候選鍵逐一吻合，增加 0、減少 0、換鍵 0、舊效期差異 0。EPS 獨立 18 鍵，用父估值的效期。當期引用用舊 rubric 及 Q1→Q2 財因子。RS-33 的 2027 續期另走 Q2→Q3。依據為 P4 commit `216cec64682e4de1241c6a3d3bd38aec428e66bd` 的 `docs/specs/imap/2026-11-21-rs52-expired-evidence-intake.md` 第 1–3 節。 [原請求](P4-REQUEST.md) |
| 舊判斷與舊規則 | 同批 4 份 adoption-intent 內嵌的判斷及 rubric 原 bytes，和 P4 Git 固定版各自同 SHA。每一個候選欄位都能以相同方向、代表股和舊效期回對判斷包。 |

## 已有原件與缺件

日報有 60 筆轉、缺、漲，20 筆財，20 筆估值及 18 筆 EPS。EPS 隨估值的來源及效期讀回，仍保留自己的逐筆鍵。逐筆複核帳由 `reconcile.py` 重建。

| 來源 | 對得上的範圍與限制 |
| --- | --- |
| RS-29 [歷史清冊](../../2027-renewal/inventory.json) | SHA-256 `c306c2bc76d5d51d62adf5906b7ffcad5cd44e225acfdcb6a9ae18e0553c5e14`。舊 c 的 80 個因子與 20 個估值有原欄定位，另有 18 筆 EPS 用各自估值的子欄定位。催化不在本日報 118 鍵內。RS-29 建議保留舊 bytes，2027 另找新原件。 |
| P4 固定 Git 舊財報 | 20 家各有 Q1、Q2 合併財報，白名單目錄共 63 條定位，按 SHA 去重是 40 份。以原 HTML 標題確認公司、季度與合併範圍。Q1→Q2 屬舊 rubric，不能以 Q3 新資料覆蓋舊期間主張。 |
| P4 舊估值底稿 | 固定 `migration/industry-map/p2-value-provenance.json`，SHA-256 `791941a76c1e95e2f6dc1f5de5dfb9c700a325fbbc1fc8852e7a3bf4a23d2766`。底稿的 38 個值指向 13 份檔，逐份 SHA 已核。18 筆 EPS 與倍數、凱基金 PB 的自家與同業每股淨值，都有原模型欄位。昇達科的 `method=none` 保留原理由。 |
| RS-32 [財務欄位原件索引](../../2027-renewal/rs32/bytes/2026-11-16-financial-pass1/financial-inputs.json) | 固定 SHA-256 `9c8927ccc79119aeb066b1640241bcbaa1d78064d3afb75e4a6d1db233b5a224`，原擷取收據 SHA-256 `223aaa2ed4e8194a0801e817d5d8f3a3ae75d782ed770776922a5b40adb7d91c`。既有程式由原件重建成功，40 份財報、158 個欄位、19 個 Q2→Q3 財因子提案。整包效期仍空，2027 判斷包仍有 301 個 schema 錯誤。 |
| RS-32 估值及產業因子 | 18 筆 EPS 都有單季財報數據可當建模輸入，仍缺同窗口模型與可比性。凱基金 PB 另缺兩家同期間財報與同日股價。公司或 IR 入口、舊研究模型和重跑財報都沒有補足 60 筆轉、缺、漲的逐欄證據。 [原件讀回表](../../2027-renewal/rs32/bytes/2026-11-16-financial-pass1/collection-readings.json) |
| RS-33 | 本次讀 Herdr 原工單為排程中，2026-12-01（星期二）開工、2026-12-15（星期二）交件；尚未有最終原件包。凱基金、國泰金及 AES-KY、國巨依該工單在 2026-11-30（星期一）以後回查申報或補正，不把日期寫成公司保證公告日。 |
| RS-51 [Q7-B 期限工作單](../../../../improvement/portable/q7b/README.md) | 三股 3231、3017、3037 的公司與方向對上 18 個鍵，工作單處理年報法定期限，沒有同欄更新。候選表 SHA-256 `dd08af62df521c4cb989ebdf26c7ced9c56d333d91a687d2e11e3573fd5e0994`；提案 SHA-256 `d73ebff307f29d92d4f30a1b5dbe6714f17e5a245cff903c9d79013fd0c41990`。 |
| P4 10 月 20 日原件批次 | commit `f51689803b3b03a80fbfc51ad957e2eb940df95a` 的 `docs/specs/imap/earnings/2026-10-20-batch1/package-manifest.json` SHA-256 `fd413e55406957fe23073fdf7be1aefcf9874cc82db9f2b1c649e68ed4016942`。批次涵蓋南亞、台積電、凱基金、藥華藥與視陽，45 筆提案未採用。台積電 normalized、南亞情境重建、凱基金及國泰金同季 BVPS（每股淨值）仍要補。藥證及公司澄清沒有補齊新業務獲利或供給缺口的逐欄數據。 |
| 本票 Moli 結果 | [官方來源查詢紀錄](fresh-source-checks.json) 保留 URL、查詢日、頁次、原件 SHA 及讀到的範圍。外層 APP Assistant t1h0 用 Claude Code 獨立向發行者下載南亞與華邦電 PDF，原件 SHA 相符。台積電法說只有部分證據。凱基金 Q3 查詢回「檔案不存在」，公司財報清單當時 Q3 欄無連結，另取得的 Q3 PDF 屬凱基證券 6008，均未補齊 2883 金控集團原件。 |

## 處置結果

| 處置 | 筆數 | 內容 |
| --- | ---: | --- |
| 可用新原件更新 | 3 | 南亞的轉因子維持 1。公司 Q3 自結已披露電子材料營收占比、單季營業利益及另列權益法收益。華邦電的缺、漲各維持 0.5，引用 Q3 法說的高容量 NOR Flash 展望，舊 90–110% 報價推估不帶入。法說未提供同規格成交價或具名未交量。 |
| 建議撤出當期引用 | 2 | 南亞估值及其 EPS。舊持平情境的 Q3 營收輸入為 917.75 億元，核閱財報為 955.97 億元，公司自結為 956.0 億元。當期估值先撤出舊情境結果，歷史試算仍可回查。 |
| 等原件或核實 | 113 | 轉、缺、漲各 19 筆，要補逐產品的獲利、供給或價格原件。財 20 筆，要重查已定位的 Q1／Q2 單季原表、更正與來源效期。估值 19 筆、EPS 17 筆，要補同窗模型、倍數／PB 或股數與每股盈餘口徑。 |

3 筆更新逐筆提議效期至 2026-11-24（星期二），各有原件、重驗理由及待簽核標示。南亞自結若有更正、核閱報表提供同分部口徑，或華邦電公布實際同規格合約、未交量或交期，就提前重驗。JC-97 第 6–7 節說明當期可逐筆提議重驗日，通用效期算法若要變更須另提案簽核。

## 複核與交接

| 工作 | 驗收 |
| --- | --- |
| 固定與對帳 | 依 APP-44 原始日報、manifest、同批日報與 P4 回覆重建。母體如有差異，在此頁列出，不覆寫候選原件。 |
| 複核 | 每鍵留舊位置、原主張、相關來源、缺口、預計重查點及影響。可更新由 RS-40 獨立方回原件，核期間、口徑、SHA 和效期。撤出引用須有欄位層原因，保留原件。缺證留等原件。 |
| 交接 | 按 JC-97 固定契約投影結果，合計等於實際母體。驗 F6 支援的伴隨檔與逐筆 frames，再請 P4 使用真結果檔讀回其 SHA、鍵與各處置數。若重作交件，另產新版本與 SHA，保留舊收據。 |

從本 repo 根目錄重建逐筆複核帳、P4 結果檔與 frames 對照。P4 Git、帳本收件匣及財報封存目錄只讀。原 PDF 的網址和指紋另見擷取紀錄，frames 重驗要把同 SHA 原件放到 `.tmp/rs52/sources/`。加 `--check` 會和指定的既有輸出逐 byte 比對。

```bash
mkdir -p .tmp/rs52
python3 -B research/docs/imap/expired-evidence/rs52/reconcile.py \
  --p4-repo /home/chenkuichen/app/jcv-courses \
  --batch /home/chenkuichen/.local/share/jcv-imap-ledger-inbox/batch-20261121T001515+0800-b8cb4562 \
  --financial-archive /mnt/data/jcv-archive/rs32-20261116/financial-first \
  --output .tmp/rs52/review-ledger.json \
  --frames-output .tmp/rs52/review-frames.json \
  --result-output .tmp/rs52/disposition.json
python3 -B research/improvement/portable/frames.py --summary check --input .tmp/rs52/review-frames.json
npm run verify:research
```

研究端用 JC-97 修正版 `c6918875f7b5bb1b7d7751f94121ffec969ab027` 的唯讀程式與 schema 跑兩次，結果均為 PASS，收據逐 byte 相同。frames 共 119 項，4 項檢查新原件主張，115 項檢查待原件或重建缺口，0 frame 錯誤、0 批次問題。

P4 Assistant t64 在 2026-11-21（星期六）從開發機用同一修正版唯讀讀回兩次，exit 0、PASS。兩份原收據與研究端重跑收據逐 byte 相同，SHA-256 `a7d46d5cb2e9c86f8393cbc7a8383fa6758c1352ed32ac6686141f6b5c63b9c2`。P4 實讀的結果檔與清冊也逐 byte 對上。檢查程式 SHA-256 `5fdcb3ef3033964ab009c69353d4cd90e7dc68f2cfe530667dc1ed4c3ceb60ff`，schema SHA-256 `2202e7cf0f70aa2584374b5b60be9aa89e9814c6cbd2ef7b985fbf4baeccd4aa`。收據記錄缺鍵 0、多鍵 0、重複鍵 0、驗證錯誤 0。 [P4 原收據副本](p4-readback-receipt.json)

JC-97 修正版擋住「撤出父估值卻更新 EPS」的組合。南亞兩列均撤出，三筆更新均為因子。修正版讀回時仍是候選 commit，若 P4 合併時變更程式或 schema，由 P4 再讀回。第一版讀回收據留在 RS commit `9125ec9545980cc6e12353a862481eb1b8011581`。

RS 獨立審查第一輪發現來源原效期可能被覆蓋，取證者也可能被當成獨立驗證者。修正後，實測來源效期 11 月 23 日、候選重驗 11 月 24 日時，結果與來源都保留 11 月 23 日。用原取證者身分或同平台驗證時，產生器拒絕更新。修正後產出的結果檔和 P4 讀入的第二版逐 byte 一致。

本票當期處置表用 P4 JC-97 固定 schema 及 P4 實際讀回驗收。外層 APP Assistant 已按 JC-97 契約確認這項分工。RS-42 F6 固定 P4 commit `40628ac954ebaa8eb59998205f5b9aa6d8d666a8`，用於 RS-33 的 2027 完整規則、判斷與來源伴隨檔。實跑 RS-32 中間件得到 exit 1、REJECTED、1830 處問題，符合該中間包已知的缺欄與效期限制。處置表未送進 2027 F6。採用、部署、下一份正式日報及地圖引用變動未驗。
