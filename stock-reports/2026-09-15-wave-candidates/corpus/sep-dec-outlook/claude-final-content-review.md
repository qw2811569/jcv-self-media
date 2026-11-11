# 最後整稿內容審查：讀真正最新HTML後的具體問題（第三輪，含Shadow DOM改版與措辭修正）

2026-09-16(Wed)。讀對象：docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html（現731,440 bytes）。這是靜態讀檔＋python/node結構核對，**不是瀏覽器互動測試**——目前原生Browser runtime `browsers.list=[]`，我沒有可登入的viewer，沒辦法在真正的私人Artifact頁面實點；下面把這個邊界保留清楚，不假裝已經測過。

## Attribution更正（我上一版寫錯的地方）

上一版claude-final-content-review.md把「散熱＝主線、ODM＝背景」的措辭修正寫成「使用者已明確指正我」，這是錯的歸屬——那其實是**Codex／root的整合裁定**，不是課程owner（奎叔本人）的授權或確認。這裡更正：以下第2點的措辭調整，是root在整合階段做的編輯判斷，我審查的是root改完之後的文字本身站不站得住，不代表owner已經看過、同意這個框架。

## 第1點：Shadow DOM投影已換掉window.open／blob／下載，結構核對過，但無法實點驗證

重讀現行檔案（`pen-projection-btn`的click handler，522–623行）：

- 沒有`window.open`、沒有`URL.createObjectURL`／`Blob`、沒有`a.download`／`.click()`——這三個我上一輪指名在Artifact平台說明「downloads清單」裡明列的手法，現在**都不在程式碼裡了**（`grep`確認全篇搜不到這三個字串，排除兩個內嵌JSON blob後同樣搜不到）。
- 改用`stage.attachShadow({mode:'open'})`＋`DOMParser().parseFromString`把投影HTML解析成DOM、塞進Shadow root；原投影頁自己的`<script>`先被`parsed.querySelectorAll('script').forEach(s=>s.remove())`拿掉，換成一個`mount(facade, setIntervalScoped)`函式重新掛上原本的換頁／計時／全螢幕邏輯，`facade`把`document`／`setInterval`轉接到shadow root跟計時器清單上；關閉時把計時器清掉、事件監聽器移除、`stage.remove()`、把原本被`inert`的主備課內容還原。
- 我用`node --check`驗證這段JS語法過（見附註），也用python確認：JSON裡的投影HTML解析回來字數、開頭結尾都跟一支筆市場遊戲-投影版.html原檔一致（這部分是上一輪就驗過的，這次只重驗程式碼呼叫它的方式）。
- 這是**平台文字說明依據下的合理判斷**（我讀過的Artifact說明裡，被明講會擋的是`<a download>`／`data:`與`blob:`連結／script-driven saves這三類；Shadow DOM＋innerHTML注入＋純內部DOM操作不在這三類裡），不是我測試過的結果。**現在`browsers.list=[]`，我沒有可登入的原生viewer，沒辦法點開真正的私人Artifact頁面確認這版真的能開投影、能關閉、能全螢幕。**這個驗證邊界必須留到root或使用者手上有可登入的瀏覽器環境時才能補——我不會用「程式碼看起來對」代替「在Artifact裡點過一次」。

## 第2點：「市場熱度事實」與「教學深講選擇」已經分開講清楚，這項可以算修好

`seg-wave`的goal blk（656行）現在寫：「……熱門（當期相對表現）、四因素（機制是什麼）、未來空間（估不估得出40–50%）是三件分開的事，**本課先深講散熱，用CCL看分化、用ODM比較交付與毛利；這是教學安排，不是市場排名**。」——這句話把「散熱跟ODM同樣熱度通過」（市場事實，前半句已經講）跟「這門課選擇深講誰」（教學安排，後半句「不是市場排名」明講出來）分成兩件事講，不再讓讀者自己猜測兩者地位關係。`ODM背景：緯穎`也改成`ODM對照：緯穎`（669、679行），用詞跟著調整，不再用「背景」這個容易讀成「地位較低」的字。

「（1分鐘・定調）」口條（666行）還是簡短寫「現在相對強的是散熱跟ODM，CCL是分化，記憶體跟光通訊列候補」，沒有複述goal blk的完整區分句——但這是口語稿本來就會比goal blk精簡的正常現象，goal blk是「我要講清楚什麼」的權威版本，已經講清楚了，我不會再要求口語稿逐字重複一次免責句。**這項算修好，不再列進待處理清單。**

## 已確認沒有問題的查核項（延續前兩輪，避免下一輪重查）

- 全篇「YYYY-MM-DD(週幾)」日期標記與真實星期比對全部正確（前兩輪已驗，本輪重讀沒有新增日期字串需要重查）。
- ep51的47.4%統計數字，排除兩個內嵌JSON blob後全文搜尋不到。
- id唯一性、內部錨點完整性、section/article/details/div/table標籤開合數量：python結構檢查全部通過。
- 相對`.md`連結：排除兩個內嵌blob後全文搜不到`href="*.md*"`。
- Shadow DOM那段JS：`node --check`語法過；facade轉接document/setInterval的寫法會正確作用到原本`mount`裡的程式碼（已讀過整段確認變數作用域），不是只有語法過但邏輯漏接。
- 光聖／上詮／聯亞、聯茂／台光電／台燿、奇鋐／雙鴻／健策三組具名個股的財務狀態、認證進度、籌碼數字仍然各自獨立標註，這次改動沒有重新引入互相借用的問題。

**以上全部都只是靜態讀檔／python／node層級的結構檢查，不是瀏覽器互動測試，也不能取代root或使用者在真正私人Artifact頁面的實點結果。**

## 目前唯一還沒解決、且我自己驗證不了的事

私人Artifact的Shadow DOM投影（開啟／換頁／計時／關閉／inert主頁）有沒有真的能用，需要有可登入的原生viewer才能驗——這個環境目前不存在（`browsers.list=[]`）。這不是「還有問題」，是「還沒有人能驗」，兩者要分清楚：我讀完程式碼跟平台說明文字，判斷這個方向合理，但合理判斷不等於已驗證，這條邊界要留到root或使用者拿到可登入的瀏覽器環境時再補上，我不會提前把它算成PASS。
