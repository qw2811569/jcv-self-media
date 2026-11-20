# 官方揭露的欄位上限

這張表供 P4 決定 rubric 的取證口徑。計數只涵蓋本輪判到文件粒度或來源角色有界線的股票。影響一欄時，最多影響該股一個 JC-98 證據組。同一股同一組可能在表內出現多次。

| Rubric 欄位 | 已查官方原件 | 哪些資訊超出查到的揭露範圍 | 影響範圍 |
| --- | --- | --- | --- |
| `factors.漲` 具名產品同規格成交價、生效期 | 華邦電 Q3 法說 p.21、p.24；中砂 Q3 法說的事業部表及市場展望；金管會《證券發行人財務報告編製準則》第 7、11 條及營業收入明細表格式 | 華邦電提供高容量 NOR Flash 價格方向，中砂提供部分產品的平均售價或調價幅度。發行人報表以營業收入及合約收入認列為主，營收明細或產品類別平均售價無法指定某客戶、某規格的實際成交價。個別公司若另行公布合約、明訂生效日期與品項，可改用該件。 [華邦電法說](https://www.winbond.com.tw/export/sites/winbond/about-winbond/investor/investor-conference/3Q26-investor-conference_CH_Final.pdf)、[中砂法說索引](https://www.kinik.com.tw/zh-tw/Investor/Conference.html)、[財報編製準則](https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=G0400050) | 已核 2344、1560，共 2 股、2 個因子組。 |
| `factors.缺` 未交量、同規格短缺和交期 | 華邦電 Q3 法說 p.21、p.24；中砂 Q3 法說的 SBU（半導體事業部）產能與出貨；IFRS 8 營運部門揭露 | 載荷及部門規模可由產能表和部門營收觀察，未交量需要訂單與實際供應的同口徑對照。滿載揭露只給分母，不能倒推公司未交量及缺口；部門揭露也只按經營管理資訊與適用規則彙總。 [華邦電法說](https://www.winbond.com.tw/export/sites/winbond/about-winbond/investor/investor-conference/3Q26-investor-conference_CH_Final.pdf)、[中砂法說索引](https://www.kinik.com.tw/zh-tw/Investor/Conference.html)、[IFRS 8](https://www.ifrs.org/issued-standards/list-of-standards/ifrs-8-operating-segments/) | 已核 2344、1560，共 2 股、2 個因子組，與上一列是同一批證據組。 |
| `valuation.multiple` 同窗可比定價倍數 | 38 家的官方 Q3 EPS；證交所及櫃買同日個股本益比；華邦電 11 月澄清公告與帆宣財測入口 | 發行人財報提供公司的盈餘，交易所按交易價與盈餘列的是本股已成交估值。兩種來源的欄位定義都不提供本次模型要對比的外部同窗定價。若走研究倍數，須另列可比同業或有效模型的選取依據與折扣。 [證交所個股日本益比](https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date=20261120&selectType=ALL&response=html)、[櫃買個股日本益比](https://www.tpex.org.tw/www/zh-tw/afterTrading/peQryDate?date=2026/11/20&response=html)、[帆宣財務預測入口](https://www.micb2b.com/investors/finance/prediction/) | 現有 38 股非金融的 38 個估值組都需單獨選同窗基準。這個限制適用已讀的固定財報／交易表，並未推定各公司對未來的揭露政策。 |
| `catalyst.profitLink` 實際出貨、獲利認列時點 | 南亞擴建表 p.14；台光電 Q3 法說 p.13；IFRS 15 客戶合約收入 | 擴建表只有計畫與產能，產能加多少無法換算成出貨或獲利認列時計。依 IFRS 15，收入須看有關履約義務何時完成；若文件沒有訂單量價、驗收或交付條件，投產月份本身無法回答獲利連結。後續取證要看該專案的合約、交付及公司認列說明。 [南亞擴建表](https://www.npc.com.tw/npcfile/public/report/premat/20261118164058210.pdf)、[台光電簡報索引](https://www.emctw.com/zh-TW/presentation_materials/index)、[IFRS 15](https://www.ifrs.org/issued-standards/list-of-standards/ifrs-15-revenue-from-contracts-with-customers/) | 已核 1303、2383，共 2 股、2 個催化組。南亞的事件候選已交，獲利旗標本版仍不加分。 |

第一季場次、公司何時上傳下一份法說，以及現有網頁轉址或下載錯誤仍屬逐股待件。這張表保留已讀官方文件能確認的欄位粒度。若有具名產品或合約的新公告，沿同一 rubric 另開版本納入。
