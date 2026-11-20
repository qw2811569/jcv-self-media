# RS-54 代表公司輪替補件

最新資料見 [第二版](v2/README.md)。以下保留中途版取證和原收件紀錄。

研究端補了 9 個非金融明細，RS-53 的 535 個明細缺件剩 526 個。南亞的美國軟質膠布投產計畫可以送 JC-98 核一組催化證據。40 股目前都還不能輪替。

| 對帳層 | RS-53 | 本版 |
| --- | ---: | ---: |
| 研究證據與缺件明細合計 | 962 | 962 |
| 研究明細已取證 | 427 | 436 |
| 研究明細仍缺 | 535 | 526 |
| JC-98 待補證據組 | 160 | 159 |
| JC-98 待補證據組中的金融 | 8 | 8 |
| 可輪替候選 | 0／40 | 0／40 |

研究明細和收件證據組是兩套計數。JC-98 每股有四組，含四因子、估值、催化和標題模板。剩餘 151 組非金融缺件中，113 組仍需因子、估值或催化原件與效期，38 組標題模板等研究結論。2882、2883 的 Q3 淨收益、淨利、EPS 和 BVPS 共八個研究明細，安排 11 月 30 日後重查。兩家在 JC-98 各四組也仍待補。

## 已取證與下一次重驗

| 代號 | 補入研究證據表 | 原件與限制 |
| --- | --- | --- |
| 1303 南亞 | 轉 1、催化 | 11 月版法說的電子材料占比和營業利益同時增加。電子材料占比單列，塑化方向仍以各公司在塑料與化工的業務範圍比較。美國軟質膠布原有年產能 4.8 萬噸，新增 1.4 萬噸，原件列預計 2027 年 1 月投產。只有月份，日與獲利旗標皆不加分。從投產計畫月開始重驗，本次證據在 2026-12-31（星期四）截止，跨年時須再取現況。 [南亞公司法說](https://www.npc.com.tw/npcfile/public/report/premat/20261118164058210.pdf) |
| 2344 華邦電 | 轉、缺、漲各 0.5 | CUBE 是公司具名量產方向，缺單獨獲利。高容量 NOR Flash 的供給及價格按公司展望提級，缺實際未交量與同規格成交價。另核 16 Gb DDR4 及 LPDDR4 新品量產計畫在 Q2，兩項新品和 CUBE 分開。 [華邦電 Q3 簡報](https://www.winbond.com.tw/export/sites/winbond/about-winbond/investor/investor-conference/3Q26-investor-conference_CH_Final.pdf) |
| 3711 日月光投控 | 轉 0.5 | 新能力是 310 mm 自動化面板級封裝線。五月稿寫上半年投產，八月技術文章寫預計第一季前後開始生產，產品頁列 2027 年。催化待同線最新生產與量產計畫，整段未給單線獲利。 [日月光技術文章](https://ase.aseglobal.com/blog/technology/panel-level-packaging-and-the-next-phase-of-scaling/) |
| 6472 保瑞 | 轉、缺各 0.5 | Rockville 串聯竹北和聖地牙哥可承接早期開發到商業生產。公司指出符合商業規範的小量生物藥 CDMO 產能偏少，同時說其聖地牙哥廠新產能利用速度偏慢。保留市場供需展望與自家產能利用狀況。 [保瑞 Q3 新聞稿](https://bora-corp.com/wp-content/uploads/2026/11/20261113_Bora-3Q26-financial-results_EN_final.pdf) |
| 6446 藥華藥 | 轉 0.5 | BESREMi 在加拿大和巴西申請新增 ET 適應症，提出範圍以不同患者用途為限，兩案仍待核准及商轉資料。巴西公告列審查方式及條件，第一季核准日留空。 [加拿大申請](https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month=11&seq_no=1&spoke_time=144037&spoke_date=20261111&co_id=6446&TYPEK=sii)、[巴西申請](https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month=11&seq_no=1&spoke_time=224153&spoke_date=20261118&co_id=6446&TYPEK=sii) |

每筆新證據附發行者 URL、文件定位、資料期、原件及存檔 SHA256、實際取得時間。MOPS 有明確發言時間的公告按發言時刻記可用時間。其他資料以實際取得原件時間記錄，季末和預計投產月份都留在各自的資料欄。八個因子明細的效期終日仍未知，留 `null`。候選整體可用時間還須取來源、製作及獨立覆核的最晚時間，再核本人採用與生效。

台光電七月簡報的昆山和中山 Q1 規劃，在十月新版改列年度、並把 2027 年總產能從每月 930 萬張更新為 900 萬張。十一月設備公告只確認採購，第一季投產仍留缺。聯茂的更正公告把權益項下預收股款的約當發行股數由 35,000 修為 20,000，估值補件須另查 EPS 加權股數。兩者的後續原件與估值限制見逐欄缺件表。 [台光電簡報索引](https://www.emctw.com/zh-TW/presentation_materials/index)

## 對帳與交接

- [研究切片](research-slices.json)、[證據](field-evidence.json) 及 [缺件](missing-evidence.json) 沿用 RS-53 的方向、代碼與欄位鍵。每個明細恰在一張表中。候選的 `missingFields` 列出還不能用於輪替的原因。
- [蒐集紀錄](collection.json) 保留 Moli 網路與抓取結果，[來源索引](sources.json) 保留已封存原件。首次沙箱內 DNS 無法查詢，曾用網頁搜尋及 Firecrawl 確定來源，之後沙箱外用 Moli 1.1.19 重新取得交件原件。38 股十一月 MOPS 公告列表均讀到同股公告。MOPS 第一季法說查詢出現首頁轉址或連線失敗，日曆仍待補。公告索引和查詢結果只用於定位。
- [獨立覆核清單](independent-review.json) 逐欄列待覆核的主張、URL 和定位。Assistant 另排未參與取證的人員，依 [RS-40](../../../../improvement/portable/VERIFICATION.md) 自行重抓發行者原件。來源黏合、frames 及 Herdr 差異審查各只驗自己的範圍。
- [JC-98 新版固定目錄](intake/) 沿用 RS-53 政策、名單、種子與基準。新組別加一個待覆核欄位，綁新 manifest 和研究切片固定提交。P4 收件的少一組缺證是補件進度，四十股仍待各自研究齊備、覆核與採用。

## 驗證

從 repo 根目錄重建研究表，再以固定研究 commit 重建收件目錄。

```sh
python3 -B research/docs/imap/rotation/rs54/build.py
python3 -B research/docs/imap/rotation/rs54/build.py --intake <研究提交>
python3 -B research/improvement/portable/frames.py --summary check --input research/docs/imap/rotation/rs54/frame-batch.json
npm run verify:research
```

本票工作樹與 canonical repo 根目錄均未找到 `CLAUDE.md` 或 `AGENTS.md`，依任務、`RESEARCH.md`、`research/PLAYBOOK.md` 和 RS-40。研究 Assistant 代跑 `shared-context.py check`，回報 exit 0、PASS、revision 139，state SHA256 `bf7e7fffc494317493b09fc732270e21fac74889465cb899cdafd282db0daaba`。

P4 Assistant 於 05:43 用 JC-98 執行兩次固定收件，皆 exit 1、RETURN。P4 工作樹為 `8f6584a89b19f87b578efb06838f9870f8cf3f25`，對定版 `eddf6663bc495fbdbc68a5c05781b74c4251816b` 只有規格頁差異。原收據逐位元組相同，SHA256 為 `1a43b729d0e247264aa028abc035d363cd1df8c67d58dea30deaaa9646adf857`。缺證 159，漏列 0，已申報待補 264。這是中途版，下一版另存。 [P4 原收據](receipts/p4-v1.json)
