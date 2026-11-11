# 本輪互審紀錄

日期：2026-09-15（星期二）。主責整合：Codex。外部模型以`CLAUDE_MODEL=sonnet`呼叫專案`launch-claude.sh --local`，不是將原生Codex子代理稱為Claude；模型版本不採信回覆中的自稱。

審核證明的是來源使用、算式、表述與實際操作的已驗範圍，不證明未來股價或使用者已學會。

## 第一輪：獨立Codex交叉審查研究稿

[完整原回覆](pipeline/review-evidence/independent-review.md)。研究者在新呼叫中檢查未由自己撰寫的CCL、立隆与整體結論，重讀官方價格、立隆原始PDF並渲染產能表。主要價格與百分比通過。

| 發現 | 主責處理 |
|---|---|
| R1 三個本機證據連結不存在 | 補齊資料鎖與研究筆記，後輪確認存在且非空 |
| R2 2027獲利不得「提前算」語意過強 | 改成不能當本窗口已實現營收；前瞻估值另須近期反映依據 |
| R3 聯茂晨訊其他欄位錯置 | 保留目標價線索，降格年度／25倍說法為原稿待驗 |
| R4 立隆產能表Snap-in/Screw | 改為牛角／螺栓合併欄，不只牛角型 |

## 第二輪：Claude完整研究審查

[完整原回覆](pipeline/review-evidence/claude-research-review.md)。程序session26197正常exit0，主責讀完完整檔案後才處理；未在無輸出時宣稱審核通過。Claude重算價格/比例、讀本機原件及公開來源，未發現會推翻候選分類的財務錯誤。

| 發現 | 主責處理與反駁 |
|---|---|
| N1 台燿需同樣區分2027EPS與2–3月到價 | 研究及教學都補「符合成長軌道仍不代表近期給足倍數」；未採其「通常時間更長」建議，因原期限未知，不能猜 |
| N2 立隆集團非控制權益 | 補自行估EPS須採普通股歸屬淨利；沒有證據表示康和漏扣，不將可能性寫成已知模型錯誤，也不重複扣除標準EPS |
| N3 PB缺明確時點 | 補最近已公布期末與預估未來期末的區分 |
| NOR摘要把GigaDevice／MXIC中英文對調 | 另一次獨立瀏覽器呼叫直接讀原文DOM及截圖，確認兆易創新第二、旺宏新增產能優先NAND/eMMC；不採錯誤AI摘要 |
| verify_report入口製作中 | 最終組裝驗收後產出，未以空檔宣稱完成 |

Claude原回覆自稱24項重算，但表格列數及文字並不完全一致；本交付不拿模型自報計數或分數作通過標準。原文亦誤稱台燿為四檔最大空間（立隆更大），未採用該排序。來源讀取失敗不能據此判PDF一定是圖片型；主責與獨立研究者已實際取得立隆文字與圖表。

NOR原件裁決：[直接讀圖與DOM的紀錄](pipeline/review-evidence/trendforce-resolution.md)，[原文截圖](pipeline/ui-evidence/trendforce-en.png)。高容量是2026H2預測90–110%，低中容量是2026Q4預測10–20%，主稿維持不同期間，不把兩個漲幅混為同一期間或全公司ASP。

## 第三輪：獨立Codex抽查教學、模板及資料鎖

完整結果追加在第一輪原回覆。R1–R4確認關閉；新發現V1–V3均修正：公式輸入保留精度並用約等號、可修改比較價的來源標示改稱原預設、聯茂756歸因改成該來源確實支持的券商彙整。

主責執行本機Playwright：PE/PB/PS、實際網站數字換算、修改基準、空白/負EPS/零股數、重設、問答展開、五卡與敏感度表、手機無整頁橫向溢出、嵌入資料與data-lock一致皆通過。[操作證據](pipeline/ui-evidence/lab-verification.json)。這不是持倉看板的測試；看板本輪未登入或驗證。

## 最終修正版複審

第二次Claude程序session27252正常exit0；主責讀完[完整最終回覆](pipeline/review-evidence/claude-final-review.md)。Claude確認N1/N2/N3及NOR名稱分歧關閉，接受主責對目標期限、少數股權與候選排序的反駁；最終判定私人研究與教學成品可交付。它另重算Yahoo實際PB/PS教學例，以及七檔門檻。它只讀模板與主責UI報告，沒有自行操作瀏覽器，不計成第二份UI實測。

末輪仍指出INDEX指向不存在的verify_report。這是它查讀組裝中版本的結果；主責在最後收件後直接確認[verify_report.json](pipeline/verify_report.json)已存在、非空並可解析，重新檢查所有正式入口連結。**未採「沒人走這條入口所以不阻擋」的理由；可交付檔案的連結本來就要能打開。** 最終以實檔與逐一解析的驗收結果關閉這項。

至此，本輪審查找出的內容與工具問題均已修正並有對應證據。原始券商模型、目前合理倍數與兩三個月到價證據缺口，仍按研究正文保留；不靠互審把未知改成已知。


## 產業與市場研究閉環：2026-09-15（星期二）

本段追加前次交付之後的研究，不回改歷史審查原文。這次覆蓋十類分工、30股同窗行情與9股法人／集保，原7張估值比較延伸雙鴻與健策。

- 真正Claude方法審查兩輪均完整返回、程序exit0：[首輪原文](evidence-closure/reviews/claude-method-review.md)、[Codex裁決](evidence-closure/reviews/codex-method-response.md)、[第二輪原文](evidence-closure/reviews/claude-method-final.md)。混合功能層不算產業排名、不同面額與股票股利改用還原價、成交額只解釋活躍程度等方法限制已落地。
- 真正Claude研究審查完整返回、程序exit0：[原文及自己追加更正](evidence-closure/reviews/claude-research-review.md)、[Codex逐项回覆](evidence-closure/reviews/codex-research-response.md)。Claude把緯穎19.827946元股票股利誤讀為19.83%一項已撤回；實際價格管線始終使用還原價，未受誤讀污染。審稿文字的撤回與原數據正確分開驗。
- [獨立原始數據重算](evidence-closure/reviews/market-independent-review.md)：30×3官方價量端點、交易所報酬指數、9股×3法人窗及18集保端點均核對；同源傳輸不稱獨立研究證據，法人流量與持股存量不當成同一量。
- [券商／財報原稿審查](evidence-closure/valuation-audit.md)補上華邦、台燿來源的內部矛盾，保留其實際影響；[七分鐘工作表](evidence-closure/multiple-teaching-check.md)已實看元大第10頁圖，25倍不稱同業平均／歷史中位數。

以上是來源與方法互審；原生網站最终互動、內容整合與發布收據另追加，不能拿本段當網站已發布。


### 完整網站整合與實測結案（Version 11）

[Claude完整主筆回覆](evidence-closure/reviews/claude-author-review.md)、[獨立產業反駁](evidence-closure/reviews/final-industry-review.md)、[Codex最終整合](evidence-closure/reviews/codex-final-review.md)。真正Claude核對最後窄修後更新同一私人Artifact，完整回覆並正常exit0，未Share。其主筆回覆「圖證待更新」舊描述已由Codex原件核對糾正，原報PDF/圖像與工作表都已驗；互審原文保留，不把旧判断回改掉。

本輪舊占位、不同日期窗、元大目標值及倍數比喻、ABF買方、卡片role/gap已收斂修正。瀏覽器實際通過15組UI、7組地圖配時、6項舊稿保留及5組新證據表驗收；30×7行情數值與9×8籌碼／分母欄位逐格一致。23項原估值數字與全部原target值保留；原封存三個script逐位元組不變。原生真實讀回後再驗UI／地圖／新證據表通過。

[最終原生收據與範圍](../../../lecture/新手投資講座/完整備課原生網站-驗收紀錄.md)。這是本機與原生工具讀回驗收，不冒稱登入viewer逐項點擊；不是保證現股未來40–50%、現場時間或使用者已學會。


## 2026-09-16：依原需求修復遊戲、緒論與年底主線（整合中）

[原始需求對帳](sep-dec-outlook/owner-requirements-audit.md)確認完整備課、遊戲與投影是既有要求；前版12分地圖為實作安排，不是本人逐項批准。回復15分鐘遊戲，新增人類需求→AI產品→台灣供應鏈→價格/利潤機制緒論，接九月底至十二月底催化，再用本人漲缺轉財与籌碼判斷。

[研究交叉審查](sep-dec-outlook/cross-review.md)抓到健策CPU認證、全鏈收入等待機房、新品成長等於獲利轉機三處概括，[原作者逐條回應](sep-dec-outlook/author-response.md)已核實改正。真正Claude重寫主HTML，Codex[第一輪整稿退修](sep-dec-outlook/front40-review.md)另指出熱門判準混四因子、NOR過度肯定、滾動法人窗誤推加速、光通訊角色混用與原生遊戲入口缺漏。此處記錄的是已發生的審稿，最終互動與原生更新收據須完成後另記。


## 2026-09-16（星期三）主線補漏完成與Version12交付

回查原始另一對話，恢復既有15分鐘遊戲，補人類需求→AI產品／設備→台灣供應鏈→量價規格成本緒論；前40為15/7/13/5，後35估值不加時。四因素以EP51本人漲缺轉財為準，不代換、不強迫四項齊全或固定次序。新9月15日市場与原9月14日估值獨立標示。

Claude主筆後三輪覆核、研究代理交叉查證與Codex整合。發現並修正認證階段、收入認列前提、新品成長不等於獲利轉機、熱度與授課篇幅混淆、投影下載限制。最終同頁投影保留原14幕與完整教案，沒有拿缺規則的摘要充數。

同一私人Artifact Version12 publish及完整read確認private，完整來源731440 bytes原樣存在讀回731810 bytes內。讀回UI15／地圖7／證據表7／投影8／真正iframe sandbox4組均PASS；課程契約與缺段反例通過。Claude完整回覆後正常exit0。來源、反駁及收據見[驗收紀錄](../../../lecture/新手投資講座/完整備課原生網站-驗收紀錄.md)；本機/工具讀回不冒充登入原生viewer，後者因browser unavailable仍未實點。未真人排練，不核發滿分或未來報酬保證。
