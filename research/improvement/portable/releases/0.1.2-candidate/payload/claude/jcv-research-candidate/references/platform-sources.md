# 官方文件查核

查詢日：2026-11-13（星期五）。本輪使用 Moli v1.1.19，Brave／DuckDuckGo／Yahoo 搜尋及官方正文直讀；沒有登入、上傳或查帳單。頁面會變，以下是當日快照。抓取正文的 SHA-256 放在來源檔 official-sources.json；它只證本輪保管的頁面 bytes，不證本人帳號能力。

| 文件 | 本包採用的範圍 |
| --- | --- |
| [Claude 檔案上傳](https://support.claude.com/en/articles/8241126-upload-files-to-claude) | Project 每檔30MB、檔數受 context 約束；圖表可讀性另驗。 |
| [Claude 自訂 skill](https://support.claude.com/en/articles/12512198-how-to-create-custom-skills) | 一個根資料夾、skill.md 的 name／description；64／200字元上限。 |
| [Claude 使用 skill](https://support.claude.com/en/articles/12512180-use-skills-in-claude) | code execution、帳號／組織權限及上傳路線；只說 ZIP 過大可失敗，未給數值。兩輪跨引擎搜尋仍未取得 chat skill ZIP 的官方數值上限，維持 unknown。 |
| [Claude 記憶](https://support.claude.com/en/articles/11817273-use-claude-s-chat-search-and-memory-to-build-on-previous-context) | 帳號與對話記憶、Project 帳號記憶及搜尋舊聊天分開核。 |
| [Claude 資料使用](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training) | 個人方案資料使用依設定及例外，不等於不保存。 |
| [ChatGPT 檔案上傳](https://help.openai.com/en/articles/8555545-file-uploads-faq) | 文件512MB／200萬tokens、Project 方案檔數及速率；Project 內嵌圖不保證自動納入。 |
| [ChatGPT Projects](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) | 指示、附件、default／project-only memory，變更可需數小時；同 Project 仍可引用舊對話。 |
| [ChatGPT 資料控制](https://help.openai.com/en/articles/7730893-data-controls-faq) | 模型改進、保存、記憶分開；選擇提供回饋可能使用整段對話。 |

兩平台 Project 各一個文字檔的 bytes／檔數可離線比上限；官方 context／RAG 檢索行為不支持「全部必讀已完成」。日常試用不構成 portable-design §10.1 的比較實驗：後者仍須答案、歷史、工具與網路邊界的真實正負件，這次沒有執行。
