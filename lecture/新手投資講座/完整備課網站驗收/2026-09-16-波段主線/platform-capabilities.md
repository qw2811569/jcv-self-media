# Artifact 工具說明原文摘錄：sandbox／script／下載相關

2026-09-16(Wed)。逐字摘自我（Claude）操作的Artifact工具的系統說明，只摘與sandbox、外部script、下載相關的段落，不改寫、不概括。段落標題與原文順序照原樣，我自己的補充另外標「〔補充〕」。

## 原文：「External resources」整段（逐字）

> the viewer's CSP loads external scripts only from https://cdnjs.cloudflare.com (preferred), https://cdn.jsdelivr.net/npm/, https://cdn.tailwindcss.com (Tailwind's play-CDN script) and https://code.jquery.com, and external stylesheets only from https://fonts.googleapis.com with their font files from https://fonts.gstatic.com (every face gets a real fallback stack). Everything else is blocked with no visible error: every other host (unpkg and esm.sh included), anything but scripts from those four script hosts (their stylesheets, images and media too), and every fetch/XHR/WebSocket to an outside host, a library's own runtime fetches included; so Claude inlines all other CSS and JS and embeds assets as data: URIs. A library loads through a `<script>` tag whose `src` is `https://cdnjs.cloudflare.com/ajax/libs/<lib>/<exact version>/<file>`, the UMD build that defines a global (react/18.3.1/umd/react.production.min.js, then react-dom, say), pinned to an exact version and placed before any inline `<script>` that uses it. **The sandbox also blocks downloads the page starts itself (`<a download>`, data: and blob: links, script-driven saves), so Claude never offers a file through a plain link.** Mermaid diagrams render natively from ```mermaid fences or `<pre class="mermaid">` blocks, with no library.

粗體是我自己加的強調，原文沒有粗體。這段話明講三件事會被擋：
1. `<a download>`
2. `data:` 連結與 `blob:` 連結
3. script-driven saves（程式碼自己觸發的存檔動作）

原文把這三項並列在同一句「downloads the page starts itself」底下，沒有再細分「blob:連結是導覽用途還是下載用途」——我在claude-final-content-review.md第1點把它概括成「blob連結＝window.open一定封鎖」，這個概括超過了原文本身講的範圍：原文講的是「blob:連結」整體被列在downloads清單裡，並沒有另外區分「blob:連結拿去`window.open`開新視窗」跟「blob:連結拿去觸發下載」是不是適用不同規則。**我不知道`window.open(blobURL)`在這個sandbox裡是不是100%必然失敗——原文只講`blob:` links在「downloads清單」裡會被擋，沒有給出window.open與a.click()兩種觸發方式的分別待遇。這是我上一版審查用詞過頭的地方，先在這裡更正。**

## 我在原文裡找不到的部分（不假裝有）

使用者要我摘「sandbox、script、iframe、下載相關」的原文。我完整重讀了自己拿到的Artifact工具說明全文（Format／Skeleton／Title／Supporting files／Calls／To update／Watching／Files Claude did not write／External resources／Browser storage／Size／Responsive／Theme-aware／Favicon／Claude never publishes／Artifact database／Artifact assets／Artifact files／Comments，共十八個段落），**沒有找到任何明講「iframe」這個字的句子**，也沒有找到針對一般inline `<script>`（不呼叫外部資源、不做下載）本身會不會被限制的句子——說明文字只針對「外部資源載入」跟「頁面自己觸發下載」這兩類行為畫線，對「頁面內部純JS互動（換頁、計時、開關內容顯示）」沒有額外限制的字句。

其他跟本案相關、我有找到的原文（供root設計替代方案參考，一樣逐字）：

> Browser storage: `localStorage`, `sessionStorage` and IndexedDB work, but per artifact origin and only in that viewer's browser: the data survives republishes to the same URL and never reaches other viewers, other devices or Claude.

> a rendered page must be 16MB or smaller, embedded data: URIs included.

這兩段跟本案（遊戲投影／秘密卡是否外洩、頁面大小含28,927 bytes投影HTML後有沒有超限）有關，但都不是「script／iframe／下載」本身的限制，附上僅供對照。

## 對root新方案（同頁Shadow DOM投影，不eval、不popup、不download）的初步判斷

Shadow DOM＋同頁inline切換（不開新視窗、不觸發下載、只用DOM顯示/隱藏）沒有踩到上面摘錄的任一條禁令——它不下載、不用`blob:`／`data:`連結、不呼叫外部資源，是頁面內部的DOM操作，跟已經在用的checklist／筆記／估值試算lab用的是同一類機制。**這是我讀完原文後的判斷，不是我測試過的結果**——我沒有辦法在這個對話裡實際發布Artifact來驗證Shadow DOM方案真的可以用；root改完後一樣需要在真正的私人Artifact裡實點，不能只憑我這份文件判斷可以直接算通過。
