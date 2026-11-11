# R93 六檔外部目標價補查

[六檔比較表](comparison.md)由 `python3 build-comparison.py` 重建；[核對資料](comparison.json)保留來源 SHA、同日官方收盤、券商報告與新聞日期。涵蓋欣興、南電、景碩、華城、昇達科、視陽，共八筆具名券商觀點。

截至2026-09-18(Fri)，南電及昇達科有外部目標價差超過40%的資料；昇達科已補得另一篇報導的2027年約61倍本益比與12個月期限；南電另有2027年獲利、38倍本益比及12個月目標的新聞，已完成新聞正文複核。六檔外部比較已發布至R93-map的candidate-comparison區；正式評分未改。講稿與簡報維持R88凍結。

已修正：華城8月10、11日是券商報告日，新聞刊登日為8月20日。景碩已補存實際Yahoo HTML並修正玉山來源連結。

資料入口：

- 欣興、華城、昇達科：各股票代碼目錄的 `research.json` 與 `raw/`。
- 南電、景碩、視陽：[研究資料](8046-3189-6782.json)。
- 深入核對：[Claude研究](valuation-followup/review.md)，root已核對完整修正，見[審查收據](research-review-receipt.json)。新聞比較已上線；尚未完成同窗盈利模型與正式排名採用。
- `3189-yahoo-20260914-web-capture.txt` 是最初摘要收據，已由實際HTML取代為比較表來源，不能當原始新聞全文。

發布驗證：12路HTTP僅地圖改變；桌機1280／手機390無溢出及JS錯誤；課程同步47項通過。研究檔的NOT_YET_PUBLISHED是發布前輸入快照，現行發布以publication-receipt.json為準。
