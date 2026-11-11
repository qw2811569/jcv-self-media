# 波段研究收錄入口

本案已整理為研究 repo 的歷史歸檔候選；合併 main 後才是正式引用版本。原始資料日期與研究缺口沒有因收錄而更新，現在只能當歷史參考。

- 收錄核對：2026-11-12（星期四），只驗檔案、遮罩、帳本格式與列明的重建範圍。
- 時效：自 2026-11-12（星期四）起，任何實際採用前都須重驗價格、籌碼、財報、公司事件與估值假設；新財報、重大公告或來源更正會提早觸發重驗。這不是新增全案 `phase_exit_status` 或研究終簽。
- [收錄盤點、來源、分類及重建方式](admission/README.md)；[逐檔來源與指紋](admission/source-files.json)；[本次檢查與尚未證明事項](admission/validation.md)。
- **密鑰已遮罩**：保留 25 個 HTML 的 40 處遮罩。未遮罩原檔位於 `/home/chenkuichen/app/.retired/20261008/self-media/stock-reports/2026-09-15-wave-candidates/` 的同名路徑（來自前置任務 APP-8；本案未接觸該目錄），恢復只用遮罩備份。
- 研究文件、ledger、程式、來源 manifest 與報告全部收錄；1,145 個原始資料與輸出保留於固定遮罩備份，開舊圖證或重算前先依收錄說明恢復到 `.tmp`。
- 本次收錄回條：[原案](pipeline/verify_report.json)、[證據閉環](evidence-closure/pipeline/verify_report.json)。當年的驗收原文分別保存在同目錄的 `historical-verify-report.json`，不代表本輪已重驗那些結果。

以下整段是原研究索引的歷史內容；其中「最新」「已發布」「原生讀回」均只指當時版本。舊 `lecture/` 與網站連結只供追溯，不是 P3／P4 現在的製作或驗收入口。

---

# 波段研究與三把尺｜研究索引

2026-09-17（星期四）更新。**要備課，直接開[完整備課成品](../../../lecture/新手投資講座/奎叔完整備課-2026-09-15.html)**；配時、投影與課後講義由[備課入口](../../../lecture/新手投資講座/9月20日-奎叔備課新版入口.md)統一導向。本檔只索引研究，唯一教學內容是[課堂主稿.json](../../../lecture/新手投資講座/課堂主稿.json)。

授課圖解版已於2026-09-17（星期四）完成本機、VM公網及Claude私人V21更新，並分別讀回核對；存取與驗收以[紀錄](../../../lecture/新手投資講座/完整備課原生網站-驗收紀錄.md)為準。課程整合[最新追加研究](market-wide/q4-selection-20260917/proof-extension/README.md)的9/16候選價格與10家模型；全市場初篩和PB教學例仍保留9/15快照。

## 本輪市場與選股範圍

全表1,975檔普通股，60個市場×官方產業組、34種官方名稱；細查20方向、57檔具名聯集。全市場原始掃描仍是9/15快照，本次只刷新13檔候選9/16價格，沒有把它說成全表行情更新。新增智邦、AES、中砂後，共10家營運模型；其中9家有數值估值，創意另列定價缺口。

目前優先比較緯創、智邦、奇鋐；華邦需納入新CB稀釋敏感度，AES列第二順位。完整選擇理由與反例以[最新研究](market-wide/q4-selection-20260917/proof-extension/README.md)為準。價格空間與兩三個月到價期限分開，不保證收益，也不要求未來全部發生才准提出預估。

## 本輪研究與模型

|目的|入口|
|---|---|
|最新決策與採納理由|[selection-decision.md](market-wide/q4-selection-20260917/selection-decision.md)|
|首輪七份模型、資料回條與重算腳本|[本輪研究包](market-wide/q4-selection-20260917/README.md)|
|追加三家模型與9/16重算|[追加研究包](market-wide/q4-selection-20260917/proof-extension/README.md)|
|緯創：交貨、利潤、歸母及稀釋|[正向模型](market-wide/q4-selection-20260917/wistron-forward-model.md)|
|華邦：產品量價與成本|[共同窗口模型](market-wide/q4-selection-20260917/winbond-common-window.md)|
|奇鋐：液冷交貨、成本與倍數|[共同窗口模型](market-wide/q4-selection-20260917/cooling-common-window.md)|
|聯茂與台燿：高階材料、成本及股數|[聯茂](market-wide/q4-selection-20260917/iteq-common-window.md)、[台燿](market-wide/q4-selection-20260917/tuc-forward-model.md)|
|光聖與ASIC：產品獲利與前瞻估值|[光聖](market-wide/q4-selection-20260917/optical-common-window.md)、[創意](market-wide/q4-selection-20260917/asic-common-window.md)|
|原A／B八檔重查|[原候選比較證據](market-wide/q4-selection-20260917/original-candidates-evidence.md)|
|新增四方向五檔|[額外挑戰者](market-wide/q4-selection-20260917/extra-challengers.md)|
|同窗籌碼與持股調整|[flow-comparison.md](market-wide/q4-selection-20260917/flow-comparison.md)|
|當輪互審與修正採納|[最終模型審查](market-wide/q4-selection-20260917/final-model-review.md)、[整合回應](market-wide/q4-selection-20260917/root-final-review-response.md)、[Claude最終採納](market-wide/q4-selection-20260917/claude-adoption-final.md)|
|全市場母體、口徑與缺口|[coverage.md](market-wide/coverage.md)、[methods.md](market-wide/methods.md)、[data-inventory.md](market-wide/data-inventory.md)、[derived](market-wide/derived/)|
|公司原件及其他方向|[產業挑戰者](market-wide/industry-challengers.md)、[金融與資訊服務](market-wide/new-sector-challengers.md)、[健康等獨立研究](market-wide/independent-challengers.md)|
|Podcast來源與消費契約|[同步驗收](market-wide/podcast-sync/README.md)，fixture與正式節目狀態分開|

估值先從交貨、售價、成本、歸母與股數正算每股獲利，再用有依據的倍數算價格；不從40%倒推參數。不同資料期間與公司行動分開核對。課堂操作從[三把尺試算器](../../../lecture/新手投資講座/奎叔完整備課-2026-09-15.html#valuation-tools)開始，細節留在課後。

## 歷史研究，保留追溯

以下保存當時假設與審查，不是本輪最新定案：

- [原候選研究](research.md)、[原估值教學稿](valuation-teaching.md)、[原Yahoo操作稿](public-site-guide.md)、[原互動練習](../exports/valuation-lab.html)：保留2026-09-15（星期二）研究與其原價格基準。
- [原十類產業證據](industry-evidence.md)、[30股背景與9股籌碼](evidence-closure/market-results.md)、[原估值核對](evidence-closure/valuation-audit.md)：原有界範圍不升格為全市場結論。
- [原緒論原件](sep-dec-outlook/intro-evidence.md)、[原催化表](sep-dec-outlook/catalyst-calendar.md)、[原行情刷新](sep-dec-outlook/market-refresh.md)：歷史市場切片，不覆蓋本輪選股。
- [舊互審](market-wide/review-dialogue.md)、[舊整合回應](market-wide/root-response.md)、[舊教學審查](market-wide/course-editorial-review.md)：其中三線配置已由最新Q4研究取代。
- [原資料鎖](pipeline/data-lock.json)、[原驗收](evidence-closure/pipeline/verify_report.json)、[歷史審查紀錄](reviews.md)：只證明各自列明版本。[course-narrative.md](market-wide/course-narrative.md)現為導向頁，不另存第二份教學稿。

活動2026-09-20（星期日）14:00–16:30，共150分鐘。奎叔40分鐘＋休息10分鐘＋35分鐘＋休息10分鐘，教學75、經過95分鐘；15:35交接理財好望角分桌實作55分鐘。
