# 完整備課原生網站驗收

2026-09-16（星期三），[同一份Claude私人備課](https://claude.ai/code/artifact/145917dc-6c65-412d-a76b-b6b77d9a988a)已更新 **Version 12**。Artifact read確認owned by you、private，未Share。Claude完成最後回覆後才以/exit正常退出，CLI exit 0。

## 本輪實際修正

回查另一對話原始紀錄後，確認15分鐘遊戲是既有要求，並非可以自行省掉的前稿。已將真正授課路徑改為遊戲15→AI需求緒論7→九月底至十二月觀察13→本人籌碼方法5，接休息10、估值35、休息交桌10。14:00開始、14:40休息、14:50續講、15:25講完、15:35交桌；授課75分鐘、含休息95分鐘。對外原150分鐘及上半場90分鐘公告未改，五分鐘差異已在入口寫清。尚未真人計時排練。

緒論用「人的工作需求→AI服務→實際運算設備→台灣供應鏈→量、規格、價格與成本」接回本人EP51的漲價、缺貨、轉機、財報。十張完整地圖移到備查，沒有拿幾檔股票替代全產業；主講明列五股觀察與後續營運檢查點。散熱及ODM通過固定30股樣本熱度，CCL分化、NOR/一般DRAM與光通訊條件觀察；不冒稱全市場排行或已證成40–50%空間。

遊戲原14幕與完整私人教案接回入口。Claude審查指出下載限制後，改成同頁Shadow DOM投影，不依賴彈窗或下載。完整稿、規則及秘密卡可備查，投影時主頁inert及畫面遮蔽；這是講課模式，非對取得整份HTML者的保密權限。

## 互審結果

真正Claude主筆後再做三輪內容／平台範圍覆核；Codex逐項反駁、裁定及整體走讀，研究代理交叉查證。修正健策認證層級、各公司收入認列、新品成長與獲利轉機區別、產業熱度與教學篇幅區別；Claude也撤回blob新視窗必然被封鎖的過度推論。四因素表現在就在主講卡中，來源完整內嵌，不依賴本機相對Markdown連結。

主稿在最後互動驗收前凍結，發布後沒有再改主HTML。原9月14日估值與新9月15日行情分開，原23項估值輸入、舊封存原稿保留，不用更新行情偽裝重做估值。

## 本輪驗證與證據範圍

- 本機及原生完整讀回HTML：UI15組、地圖配時7組、兩日期來源表7組，全部通過。包含PE/PB/PS、輸入錯誤、搜尋、問答、勾選筆記、storage拒絕、375px版面。
- 同頁投影：本機一般／封鎖popup、objectURL、download環境各8組；原生讀回限制環境8組通過。14幕文字與SVG逐幕對原件，計時不自動揭曉、退出恢復與重開重置，完整28條規則均驗。
- 真正iframe sandbox="allow-scripts"：本機及原生讀回各4組通過；storage與parent DOM實際SecurityError，仍能開啟／換幕／退出／重開，無未捕捉JS錯誤。Chrome有兩筆cross-origin autofocus封鎖訊息，實際點擊及退出焦點正常。這是本機sandbox，並非登入後Claude viewer。
- 課程契約正例通過；移除真正遊戲、緒論或波段卡但保留大綱／封存文字，均被拒絕；V11原版同樣被拒絕。不是只檢查關鍵字存在。
- 完整來源731,440 bytes；讀回731,810 bytes，平台外層多370 bytes，讀回包含完整來源恰一次。來源SHA-256：`510879463221213e4f65e8c14b11886261f90519c74b0948d667235b2d9ff62e`；讀回SHA-256：`6ef55d8a24729db900339d696cb084d16ce4c0dfa92b83151a939cb870f4a989`。

**未完成的是登入後原生viewer實點與講者現場排練。** Browser runtime實際回覆No browser is available、browsers.list為空，沒有改用繞過登入的方式冒充驗收。未把模型10/10自評、靜態檢查或本機sandbox當成這兩項已完成，也未宣稱未來股價、講者理解或現場節奏獲得保證。

[原生收據與Claude完整回覆](./完整備課網站驗收/2026-09-16-波段主線/native-tool-evidence.json)｜[讀回UI](./完整備課網站驗收/2026-09-16-波段主線/native-ui-verification.json)｜[讀回地圖](./完整備課網站驗收/2026-09-16-波段主線/native-map-verification.json)｜[讀回數字](./完整備課網站驗收/2026-09-16-波段主線/native-evidence-verification.json)｜[讀回投影](./完整備課網站驗收/2026-09-16-波段主線/native-inline-game/result.json)｜[真sandbox](./完整備課網站驗收/2026-09-16-波段主線/native-sandbox-game/result.json)

[原要求對帳](./完整備課網站驗收/2026-09-16-波段主線/owner-requirements-audit.md)｜[Claude最後覆核](./完整備課網站驗收/2026-09-16-波段主線/claude-final-content-review.md)｜[Codex整合裁定](./完整備課網站驗收/2026-09-16-波段主線/codex-integration-review.md)｜[本輪研究入口](../../stock-reports/2026-09-15-wave-candidates/corpus/sep-dec-outlook/README.md)

[Version11歷史驗收](./完整備課網站驗收/Version11-驗收紀錄.md)另存，其通過範圍不代替本輪新版本。


## 續辦：原生瀏覽器連線重查

2026-09-16T05:43:23.632135+08:00，使用既有Browser runtime重新查詢，browsers.list仍回空陣列。定稿SHA與Version12发布收據一致，未修改主稿、未重跑既已通過的本機測試。已向本人請求連接登入Claude的瀏覽器；原生viewer實點仍未完成，不能改標PASS。詳見[續辦紀錄](./完整備課網站驗收/2026-09-16-波段主線/native-browser-continuation.json)。
