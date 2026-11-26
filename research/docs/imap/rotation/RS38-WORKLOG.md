# RS-38 執行與驗收紀錄

本票記錄本人已簽內容，並交付 Q7-B 待簽草案，不啟用輪替。範圍限 `research/docs/imap/rotation/`；本人原件是本票 brief 轉錄的 Assistant 選項卡，不能推定未提供的精確分鐘、裁示編號或工程授權。

## 計畫與驗收

| 單位 | 檔案與預期結果 | 正負驗收與復原 |
| --- | --- | --- |
| S1 簽核紀錄 | `OWNER-RULINGS.md`、README 附錄、pools 核准欄位及生成文件附錄；逐項對到 R1 規則／名單、R2～R8、Q4／Q7／Q8／Q9／Q11，R9 未簽 | 核准 metadata 以外的 JSON 還原後須與 RS-35 原 SHA 完全相同；原文保留；不能新增 seed／研究／啟用批准 |
| S2 Q7-B 草案與交接 | `Q7-B-DRAFT.md`、P4-HANDOFF 附錄、qa 採用狀態欄；沿 P4 原 U0～U8，不另拆工程計畫 | B 選擇已簽與 exact 綁定未簽分開；白名單／上限／期限／直接可審文字／U2、U4 影響齊全；候選部分保留 |
| S3 檢查與交付 | pools 原驗證器及生成器必要相容調整、本票核對、日期及專案 research checks、獨立 reviewer、recipe proof | 假核准／改提名／開啟競賽／切片改可用皆拒收；限定路徑 commit；Herdr 接受與合併另處理 |

撤回本票提交即可復原研究紀錄與工具，本票不改 runtime。既有提案段落與歷史工作紀錄不重寫；新增附錄說明其時點，qa 修訂表只加本輪簽核狀態，不改原提案文字。

## 開工證據與限制

- 日期：2026-11-17（星期二）。physical cwd 與分支符合 brief，開工 tracked／staged 均乾淨；host 為 jcv-code-dev。
- 已依序讀研究入口、PLAYBOOK、RS-34、RS-35 名單及 RS-36 Q1～Q11。共用頁為 revision 139；本輪 `shared-context.py check` 因 `.shared-context.lock` 唯讀而 exit 3，沒有冒稱 PASS，也沒有做環境操作。
- 使用受限版 ce-plan／ce-work，固定 mode: return-to-caller；standalone_shipping_skipped: true。文稿使用 qu-ai-qiang；差異自查用 ce-code-review；外層獨立審查只用 brief 指定 reviewer。
- codebase-memory 名單沒有本工作樹的索引；P4 計畫使用既有 jcv-courses coverage 再直接讀來源，未重建索引。工具相容調整直接讀 pools 的 verify／render／evidence 原件。
- 記憶只協助定位 RS-36 與精度／carry 邊界，內容均以本輪原件重驗。沒有寫持久 memory、AGENTS 或 skills。

## 檢查入口

```bash
python3 -B research/docs/imap/rotation/pools/verify.py --negative-checks
python3 -B research/docs/imap/rotation/pools/render.py --check
python3 -B research/scripts/research/validate_ledger.py --dates research/docs/imap/rotation/OWNER-RULINGS.md research/docs/imap/rotation/Q7-B-DRAFT.md research/docs/imap/rotation/README.md research/docs/imap/rotation/P4-HANDOFF.md research/docs/imap/rotation/pools/README.md research/docs/imap/rotation/pools/R1-SIGNOFF.md research/docs/imap/rotation/qa/README.md research/docs/imap/rotation/RS38-WORKLOG.md
npm run verify:research
git diff --check
```

實際輸出、原文保留及路徑核對收據留 `.tmp/rs38/`，不進 commit。未證明：40 股完整研究、seed 生效／基準、Q7-B exact 授權、P4 實作與 consumers、OPS-11 確認、資料額度、真影子、R9、採用、部署與啟用。

## 本輪實際檢查

- `pools/verify.py --negative-checks` exit 0：20 方向／40 股的原提名 SHA 還原一致，核准 metadata 對齊；42 份業務／身分、84 份行情原件與原有歷史讀回均過。9 個負件拒收，包括假批准、少方向、缺 ownerRef、非布林批准、改提名、開競賽、切片擅改可用、改 raw SHA、錯市場指數。
- `pools/render.py --check` exit 0；生成文件保留原文，再加核准附錄。日期 lint 首次抓到說明中的一個裸日期，補星期後 PASS，驗 22 個完整日期。
- `.tmp/rs38/check-delivery.py` 的 17 組核對 PASS：四份原文件原文保留、qa 原提案只加狀態欄、15 項裁示定位、核准與停用欄位、94 個本機 Markdown 路徑、兩份 P4 來源、Python 語法、文稿及範圍。首次檢查腳本誤把另一表的分隔列當修訂表，已限縮到指定表後重驗，沒有為了通過改原提案。
- `npm run verify:research` exit 0；最後 portable suite 80 tests OK。既有 wafer legacy 預期失敗與 KNOWN GAP 維持原揭露，不能當成本票新研究或 P4 runtime 通過。
- 本次沒有新增需要持久規則的領域教訓，未執行會寫學習提案的 ce-compound。fresh review／proof／ready 的最終收據由 Herdr 保存，不把尚未發生的接受、合併或部署寫成完成。
- 第一輪受審 `a39f87b48940d6a0bdfea80db7f5cf0996cc2ff4`：blocker 0、major 0、minor 1。reviewer 指出 U3「持續 carry 五勝」例與最多三曆日矛盾；接受此 finding，改成期限內 carry、到期仍缺件轉待補，而合格新人 replacement 繼續累積至五，不改三日上限或任何授權。reviewer 自行通過原文／SHA／94 路徑、pools 9 負件、render、22 日期及 diff 檢查；npm log 明列為施工者收據，未冒稱自行實跑。
