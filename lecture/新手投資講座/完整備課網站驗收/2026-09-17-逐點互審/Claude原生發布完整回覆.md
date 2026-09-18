做完了。原生模式的 Artifact 工具確實在，發布、讀回、逐 bytes 核對全部通過；**root 瀏覽器的 404 仍沒解決**，而且這 session 查不出原因。

## 1. 發布：同一個 artifact，V19 → Version 20

- 呼叫 `Artifact(action=publish, url=原長網址, file_path=正式私人HTML)`，**沒帶 title／favicon／capabilities／contract**，所以那些都沿用舊的。
- 工具回執原文：`Published .../奎叔完整備課-2026-09-15.html at https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm (Version 20)`
- 讀回確認 artifact id 仍是 `145917dc-6c65-412d-a76b-b6b77d9a988a`，version id `1789610120-f63f`（前一版 `1789585773-d2b1`）。**沒另建、沒動分享範圍、沒改公開。**
- 上一輪 `--print` 模式判「沒有 Artifact 工具」是對的，但那只對那個 session 成立，不能推到整個 CLI——這輪工具直接在工具面上，不用 ToolSearch。

## 2. 核對：wrapper 是量出來的，不是沿用 355／15

母稿 181,373 bytes／SHA-256 `1818f89a…c068a1b92e83e10b54c8c2ccf9`，本輪零改動。

拿 raw bytes 在讀回裡搜母稿：

| 量測項 | 值 |
|---|---|
| 命中次數 | 1（不是多處巧合） |
| 起始 index／前綴 | 355 bytes |
| 後綴 | 15 bytes |
| 加總 | 355 + 181,373 + 15 = **181,743** = 讀回位元組數 |
| 中段切片 SHA-256 | `1818f89a…` 與母稿**完全相同** |

前綴原文是 Claude 那層 `<!doctype html>…<body>\n`，後綴是 `\n</body></html>`。

兩條獨立讀回路徑同值：`read(path=index.html)` 存到 scratchpad、不帶 path 的完整 `read` 存到 tool-results，都是 181,743 bytes／`852ff3a3…ebf287fb`。發布前也先量了 V19 當對照：164,648 − 164,278 = 370 = 355 + 15，前後一致。

上一輪那個 181,743 的預測恰好猜中，但收據裡的數字全部來自這輪的量測。

## 3. viewer：仍未通過，本輪零進展

- **`ArtifactCheck` 不存在**：`ToolSearch("select:ArtifactCheck,ArtifactComments,ArtifactData")` 只回得到後兩個。
- 讀得到的 metadata 只有：`owned by you, private`、favicon 📈、`177.5KB total`、version id、以及「single page with no separately published files」。
- **查不到的**：owner 帳號 id、organization／workspace、網頁端現行正式 viewer route。本 session 沒有任何工具能列舉這些。
- 新觀察（**是觀察不是診斷**）：publish 回執與 gallery 清單**都只吐短網址** `https://claude.ai/artifact/<短碼>`，長的 `/code/artifact/<uuid>` 只被當輸入接受。但驗收紀錄已寫著你稍早長短兩種在 Chrome 都 404，所以「route 形狀改了」這個解釋撐不住現有測試。
- 沒改登入、沒改分享範圍。**工具端保存成功與你瀏覽器 404 是兩件事，分開記錄。**

值得你再測一次：這次是全新寫入的版本，重開 <https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm> 和 `claude.ai/code/artifacts` 清單，看結果有沒有變。

## 4. 順帶要講的一件事：標題變了

Gallery 標題從「從人的需求，找到台股的生意與價格｜私人備課」變成「九月底到十二月：從產業變化，找到值得追的股價空間｜私人備課」。

**這是母稿自己變的，不是我改名。** 本輪沒傳任何 title，gallery 標題跟著頁面自己的 `<title>` 走，母稿和讀回兩邊 grep 出來的 `<title>` 一模一樣。

## 檔案

- `.tmp/course-finalize-q4-20260917/claude-native-receipt.json` — 本輪收據，10,027 bytes，含所有工具回執原文。
- `.tmp/course-finalize-q4-20260917/claude-native-receipt-print-mode-blocked.json` — 上一輪 NOT_ATTEMPTED_BLOCKED 收據原封保存，8,110 bytes／SHA-256 `2ebf9490…b4d8e6f9`，內容一個字沒動。
- `docs/self-media/lecture/新手投資講座/完整備課原生網站-驗收紀錄.md` — 開頭改成 V20，新增「10:15 最新狀態」節，舊的 09:52 節**原文保留**只改標題標成歷史，Podcast 交接段與 V17 歷史指標都在。

⚠️ 一個你可能會踩到的點：`docs/self-media/` 被 `.gitignore:81` 整個排除，所以這份驗收紀錄和正式 HTML **只活在本機工作樹**，`git status` 看不到、任何讀 repo 狀態的 gate 也看不到。不是這輪造成的，但你要知道它沒有版控保護。

## 你的第 5 點

純代數分解保留、不再開一輪；`p/E_own` 不得說成市場已認列的前瞻倍數——已寫進收據。順手 grep 過正式 HTML，裡面根本沒出現 `E_own` 這個記法，所以講義這邊沒有違規要修。仍無保證 40% 名單，沒有用文字補造。

沒做的：沒改正式教材（母稿 SHA 收工時重驗，仍是 `1818f89a…`）、沒 commit、沒 push、沒碰 Notion、沒公開部署、真人彩排仍未跑。