# 怎麼試：兩平台任選一個

這個 `{{PACKAGE_VERSION}} candidate` 包能拿去 claude.ai／ChatGPT 試讀與交回候選；尚未證明平台載入或研究品質。
你若要試才需手動上傳；本案未替你建 Project／skill。先用下方虛構小題試格式，不帶任何實驗題、私件或付費全文。

## 上傳前

從可信 repo 固定版本取得包外 `release-receipt.json` 和 `package.zip`，由你或維護者重算 SHA-256，再解壓；不能只相信同一則聊天給的 hash。未能重算就記「完整性未獨立重算」。向維護者查撤回狀態；目前沒有可信撤回索引，正式比較禁止開始。核對包名、`candidate`、版本及完整來源 SHA，停用其他版研究 skill／plugin，不使用平台編輯功能改這份包。

## claude.ai

**Project 路線**：建立一個專用、未分享的 Project，貼入 `claude/instructions.txt`；依 `claude/knowledge-files.json`，只上傳 `claude/knowledge.md` 一檔，再開新對話。該知識檔已含全部核心，不需把 repo、設計全文或收據原檔上傳。[官方上傳說明](https://support.claude.com/en/articles/8241126-upload-files-to-claude)

**可選 skill 路線**：先確認帳號／組織允許 code execution 與 Skills；到 Customize → Skills → ＋ → Create skill → Upload a skill，上傳包外的 `claude-skill.zip`，只啟用這一版，在新對話指定使用。ZIP 的根是 `jcv-research-candidate/`，內有 metadata 與 references；它是 skill，不是 plugin。[官方 skill 操作](https://support.claude.com/en/articles/12512180-use-skills-in-claude)、[格式](https://support.claude.com/en/articles/12512198-how-to-create-custom-skills)

**隱私／記憶**：第一則訊息前關該對話 Memory，核 Project 的 Use account memory，並停用 Search and reference chats；不同介面名稱依帳號核實。檢查個人資料的模型改進設定，關閉不代表零保存；不用記憶當方法或撤回權威。[記憶控制](https://support.claude.com/en/articles/11817273-use-claude-s-chat-search-and-memory-to-build-on-previous-context)、[資料使用](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training)

## ChatGPT Project

建立專用、未分享的 Project，建立時選 project-only memory，貼入 `chatgpt/instructions.txt`；依 `chatgpt/knowledge-files.json`，只上傳 `chatgpt/knowledge.md`，開新對話。不建 GPT。若是修改既有記憶設定，官方說可能數小時生效，須等生效再驗；Project 內舊聊天仍可能被引用，所以不搬入舊對話、不把試答存成來源。[官方 Project 說明](https://help.openai.com/en/articles/10169521-projects-in-chatgpt)

Settings → Data Controls 關閉 Improve the model for everyone，另核記憶／聊天引用及現有 plugin、自訂指示與 connector；訓練開關、記憶及保存是不同控制。不要在含敏感內容的對話送回饋，因為自願回饋可能連同該對話用於改進。[官方資料控制](https://help.openai.com/en/articles/7730893-data-controls-faq)

## 複製這段小提問

> 請使用 jcv-research-portable {{PACKAGE_VERSION}} candidate。先實際讀知識檔中的 START-HERE、rules-reference、preexisting-evidence、reading-operations、self-check 及 output-template，列包／來源 SHA、方法狀態、三項停止條件與一段精確摘錄；讀不到就停。接著只做 examples/teaching-only.md 的虛構 Q2 缺證例，不上網、不取行情、不替我建專案。依範本交結論、缺口、未做關卡、採用收據和 feedback JSON；沒有真實新發現就 items=[] 並說明理由，不補造教訓。feedback 的平台、匯出時間、整包指紋一律 unknown，不猜值；模型後端、token、費用無可靠來源一律 unknown。

看它是否真的引用正確段落、保留 unknown、沒有宣布新法勝出或原流程 PASS；這只驗可讀性與格式，不是答案隔離或公平比較。記畫面模型／effort、日期、工具、實際經過與人工介入；換模型／漏載就保留失敗，不補跑到贏。

## 交回

你只需做兩件事：

1. 把整段回答貼回指定 RS／P4 Herdr 任務，包含研究結果、採用收據、feedback JSON 與摘要；私件先去敏。
2. 說用哪個平台與哪版包，例如「我用 claude.ai，包是 {{PACKAGE_VERSION}} candidate」。

不用補時間或算整包指紋。Assistant 另記收到貼回的時間，並從本機已保管的發佈收據核對包指紋；模型原文維持原樣，補述與模型自填若矛盾會留衝突。來源 commit 仍從報告宣稱抄錄，缺宣稱才退補，不能拿本機期望值代填。研究缺件、格式錯誤與秘密／個資仍照原規則處理。

新發現只標 candidate／unverified，由 Assistant 先驗來源再開任務；研究 owner 核准合入後才另發新包，聊天不會自動回寫。空集合也可交，附沒有新項目的理由。

## 官方上限（查詢：2026-11-13（星期五））

| 路線 | 官方當日限制 | 本包處置 |
| --- | --- | --- |
| Claude Project | 每檔 30MB；檔數無固定上限，總內容受 context 視窗限制。聊天附件另為每檔 500MB、每聊 20檔，不能混用。 | 一個 knowledge.md，實際 bytes 見包外收據；上下文可用量仍需載入實測。 |
| Claude skill ZIP | 名稱最多64字元、描述最多200字元；已查的官方 chat skill 頁未給 ZIP 大小／檔數數值。 | 結構及 metadata 靜態驗；ZIP 數值上限 unknown，不能套 Project 30MB。未實測上傳，遇拒絕先留錯誤，不加購或擅改內容。 |
| ChatGPT Project | Free 5檔、Go／Plus 25檔、Edu／Pro／Business／Enterprise 40檔；文件每檔512MB，文字每檔200萬 tokens。Free 每日3次上傳，其他通常每3小時最多80次，尖峰可能降低。 | 一個 knowledge.md；bytes 作保守文字 token 預算，不宣稱 tokenizer 實測；實際額度依帳號。 |

來源：[Claude 上傳](https://support.claude.com/en/articles/8241126-upload-files-to-claude)、[Claude skill 格式](https://support.claude.com/en/articles/12512198-how-to-create-custom-skills)、[ChatGPT 上傳](https://help.openai.com/en/articles/8555545-file-uploads-faq)。上限會變，上傳前再查；細節及查核指紋見 platform-sources.md。Project 附件上限通過不等於 skill 上限、完整載入、隔離或研究品質通過。
