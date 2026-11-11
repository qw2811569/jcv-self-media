# R98 華城：官方財報交叉核對

官網英文財報入口：https://www.fortune.com.tw/tw/Investor_financial_02.aspx
官網法說入口：https://www.fortune.com.tw/tw/Investor_area_03.aspx

透過 web 工具讀到公司 2026Q2 英文財報 13 頁版，PDF 第 4 頁（印刷頁 4）列：2026H1 歸母損益 2,059,763 千元、basic EPS 6.52、diluted EPS 6.51；2026Q2 歸母 1,021,252 千元，basic/diluted 都 3.23。核閱報告日期 2026-08-10(Mon)。這與既有 MOPS H1 數字一致，並再次證明不能把相同顯示精度的 EPS 視為無稀釋。

PDF 第 2 頁把 Share capital 3,158,808 千元與 Stock dividend to be distributed 315,881 千元分開列。兩者不能混成已流通普通股分母。外部全年 EPS 16.39/16.96 的股数口徑仍須原報告辨明。

直接下載回應只有 212 bytes HTML，已改存 direct-download-response.html 並在 source.json 標記非 PDF；未冒充完成 PDF 封存。web 的 PDF screenshot 請求失敗，尚無原頁視覺確認。本檔屬交叉線索，不能用來替換正式來源封存或修改評分。

官網法說頁這次可見最新列 2025-12-12(Fri)，這不證明 2026 年沒有其他法說，只說這個頁面未取得 2026 分季指引。

## Root 追加挑戰：TTM 本益比也需分母一致

R18 official_actuals 保留 TTM EPS 15.28 與 trailing_PE 46.2（706÷15.28）。此數字為歷史 EPS 加總，不等於 2026-09-16(Wed) 新股數口徑的 TTM。應先核對四季歸母損益及各季 EPS 是否已回溯調整；不能只更改未來分母，就認為所有歷史本益比也已對齊。這與未来四季 EPS 14.27 的算式是否正確是兩件事。尚未定位公開頁是否消費這兩欄，不直接改歷史封存。

IFRS 官方 IAS 33 第 64 段：股票股利／分割等增加股數，所呈列期間 EPS 應追溯調整；若事件在報導期後、財報核准發布前發生，也應用新股數。準則只界定計算原則，不能據此自行斷言這份券商預測已或未調整。來源：https://www.ifrs.org/content/dam/ifrs/publications/pdf-standards/english/2022/issued/part-a/ias-33-earnings-per-share.pdf?bypass=on

## 現行頁面消費範圍

Root 搜尋 market-wide 全部 .mjs：沒有 trailing_PE、TTM_EPS_to_2026Q2 的直接引用。現行 market-observer 華城估值驗算顯示同窗 EPS14.27×30倍=427.98元，對2026-09-18(Fri)721元=-40.64%。頁面出現46.2、15.28的其他數字命中是市場掃描原始資料，不足以證明華城歷史欄位顯示。這輪尚無證據要求改動該公開估值算式。
