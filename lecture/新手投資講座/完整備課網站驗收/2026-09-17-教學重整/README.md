# 2026-09-17（四）教學重整

本輪從閱讀體驗重寫，使用者退回的V17另存archive/舊教案/2026-09-16-V17。現行母稿是課堂主稿.json，build-course-materials.mjs產生私人備課、投影、課後講義；build-share-materials.mjs沿用同一生成入口。

改動：人的需求→AI運算→台灣分工→產業生意與漲缺轉財→籌碼→股價；保留市場遊戲。三主線講明優先研究對象、理由與年底事件。PE補單季實績持平32.08到明年72.27預估的成長橋接；PB淨值資料列可點查；PS練習價格完整。14課後卡補視陽、零壹的交接。

Claude Opus5 high實際參與，第一輪提出獨立方案；Codex駁回RPO當AI收入、毛利轉正、月報查毛利、虛構持股等。Claude反駁新稿EPS推導跳躍、分桌案例斷點、投影未同步；修後由同一Claude再次核對。原文見claude-final-review.md，無自評滿分。

私人原網址V18，原件161160bytes，平台readback內文逐bytes一致。主責另核原件與平台檔相同。Claude完整回覆end_turn後結束CLI。授課75分鐘，含兩休95分鐘，14:00–15:35；理財好望角55分鐘核心實作至16:30。對外文字、海報、PDF已同步。

Chrome真實主稿29項互動通過：遊戲、三式估值、原筆記、兩次休息、18張投影片、375/1440版面、14延伸卡。錨點/相對檔與重複ID檢查通過。Yahoo實際點單季/近四季/年度/年營收，年度季別與數字見source-period-excerpts.json；證交所歷史PB表真實選9/15後核2882/2883。

公開9檔新release經真VM隔離replay與12個負例（含失敗後回滾）後發布；遠端HTTPS九檔SHA與新版bundle一致，22項遠端互動檢查通過。market-observer沿用9/15快照，其本機與正式SHA相同。網路服務與nginx未改。

驗證邊界：原生頁以Artifact存檔readback驗內容，本次未開登入後的native viewer點擊。Chrome互動不冒稱native viewer或手機硬體測試。實際真人試講尚未進行；字數與互動配時是排練安排。Podcast與Notion未動，不把課程發布說成節目稿已更新。

本輪外部CLI曾額外更新自己的memory一段，主責已按tool-call中明確old/new文字只撤回該段；本次沒有留下使用者未要求的記憶更新。
