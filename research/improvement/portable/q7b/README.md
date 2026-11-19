# Q7-B 三檔年度財報工作包

P4 已審過產業地圖候選卡。第一份工作處理緯創、奇鋐、欣興的 115 年度財報。依 P4 欄位契約，期末資本額和當期官方申報條件未齊時，例外與確定期限留空，另列兩支試算。

## 附件與指令

- [共同工作樹候選包](common-pack/package.zip) 和[包外收據](common-pack/release-receipt.json)。來源 commit `0d175ffc2a14ccd99818346cbfc681fde70f4c79`，`package.zip` SHA-256 `244e1ccffbaf4efb1d6ed24910755a256ada98066bc36b7fa5218e924fbce3da`。
- [工作附件](attachment.md) 固定期別、股票與可填欄位。[Prompt](prompt.md) 規定取證、缺口和收件格式。兩端使用相同內容。

從 repo 根目錄離線做兩次，輸出目錄須各自未存在。來源 commit 須在本機，當前 builder 內容須與來源一致。

```bash
python3 research/improvement/portable/build.py --source-commit 0d175ffc2a14ccd99818346cbfc681fde70f4c79 --worktree-candidate --output .tmp/q7b-build-a
TZ=Pacific/Honolulu python3 research/improvement/portable/build.py --source-commit 0d175ffc2a14ccd99818346cbfc681fde70f4c79 --worktree-candidate --output .tmp/q7b-build-b
diff -rq .tmp/q7b-build-a .tmp/q7b-build-b
python3 research/improvement/portable/build.py --worktree-candidate --verify --output .tmp/q7b-build-a
```

如果新 checkout 已找不到原任務 commit，先核此目錄 `common-pack/source.pack` 的 SHA-256 為 `d011b068fbc29bdf248e64f00b458268926cedcc7ed420b0e46f940d9befb02f`。這是相對基底 `7a3242adef80011fb1e931a3b5ab6920a21789af` 的 Git 物件包，包含固定來源 commit。把檔案複製到含該基底的暫存 clone，在暫存 clone 跑 `git index-pack --stdin --keep=rs51-q7b-source < source.pack`，再 `git checkout --detach 0d175ffc2a14ccd99818346cbfc681fde70f4c79`。之後用同一條 `--worktree-candidate` 指令重建。這條路不需要 tag，也不會改共用 repo 的 refs。正式來源 tag 和主線發布依 [共同包發佈流程](../README.md) 另辦。

官方 CLI 自動重跑以 `q7b_autorun.py --source-commit <上方固定來源> --side claude|openai --tag <新代號>` 逐端執行。CLI 各自在暫存目錄收同版文字與附件，以官方網頁搜尋和讀取能力查證。原回答直接送 intake 再跑 frame，收據保留在 `.tmp/q7b-runs/<代號>/<side>/`。兩端均標 `cli-proxy-run`，也就是以命令列代跑。模型的使用費用若無原生資料即記 `unknown`。交回的官方資料還要經 RS-40 獨立重查，再由 RS-42 驗 `imap.proposal/v1` 和草稿欄位。

## 首次工作結果

[候選填值表](legal-window-candidate.json) 逐股對準 P4 草稿。[提案](proposal.json) 有 6 筆 `open`，一筆一欄，通過固定 P4 `968123e648c455639fadaecc30a411d4dbf00726` 的 `imap.proposal/v1` 和 Q7-B 範圍檢查。三股的 `companyCategory`、`officialRuleRef` 共 6 欄有官方資料。`exception` 和 `statutoryDeadlineDate` 共 6 欄保留 `null`。另依 P4 欄位契約，維運和工程共 21 欄也保留 `null`，不計入本次 12 欄。

本案工作契約拒收任何填了確定例外或期限的回件，P4 前置檢查也拒把這兩欄送進提案。年底證據取得後，按方法卡用新工作單重查適用規則。

| 代號 | 官方類別 | 實收資本額，證交所 2026-11-18（星期三）出表 | 與門檻的差異 |
| --- | --- | ---: | --- |
| 3231 緯創 | 本國一般上市 | 新臺幣 34,298,422,500 元 | 高於 100 億 |
| 3017 奇鋐 | 本國一般上市 | 新臺幣 3,926,701,070 元 | 低於 100 億 |
| 3037 欣興 | 本國一般上市 | 新臺幣 16,412,915,960 元 | 高於 100 億 |

逐股可依兩支算式重查。若 2026-12-31（星期四）實收資本額達 100 億元且無其他適用例外，期末日不計，1 月 31 日、2 月 28 日和 3 月 16 日合計 75 曆日，試算到 2027-03-16（星期二）。若期末低於門檻且無其他適用例外，從年度終了起算 3 個曆月，試算到 2027-03-31（星期三）。兩天都沒有列在證交所 116 年休市表，仍要核對申報公告、個別展延與臨時措施。公司類別與金額回查 [證交所上市公司基本資料](https://openapi.twse.com.tw/v1/opendata/t187ap03_L)，日期規則回查 [證券交易法第 36 條](https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=G0400001&flno=36)、[特殊適用範圍辦法](https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=G0400152)、[行政程序法第 48 條](https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=A0030055&flno=48) 與 [116 年市場開休市日期](https://www.twse.com.tw/holidaySchedule/holidaySchedule?queryYear=116&response=html)。

以 Moli 獨立擷取官方原件，股本資料的出表日與取得時間各自記錄。SHA-256 對應表內明列的 PDF、JSON 或擷取版 Markdown，原 bytes 保留在任務私有證據目錄。MOPS 動態頁返回空內容，兩種等待都未取得逐股展延及期末資料，改用證交所官方 OpenAPI 查當時公司資料。另透過官方 PDF 的讀取結果核對問答集與 114 年度申報說明。查到的年度財報專用原件支持 75 日門檻，未另查到明載本案基準日的直接原件。年底後需重查各股期末股本、逐股展延、115 年度申報公告和假日適用後再交 P4 工程重算。

| 一次真跑／一份來件 | 收件 | Frame 與工作單 |
| --- | --- | --- |
| Claude Code `opus` | `r-9d42715a26614321a5e497cdaf737573`，12 筆 | 來源框架與 F5 缺件通過。 |
| Codex `gpt-6.2-sol` | `r-d48318cf05914b77b2e014c9468dd403`，12 筆 | 來源框架與 F5 缺件通過。 |

Claude Code 在唯一 JSON 前印了一行進度。原件收據 `r-114d616f29aa46c4b2f33c4b8db40e7a` 留存 `invalid_json_or_structure`，後由修好的重跑程式從原件第 128 個 byte 之後的 JSON 開頭抽取原 bytes 再收，沒有改模型內容。兩端初次寫完 intake 後因 runner 錯把回傳字典當兩值而退出，原件與收據均在。修正後用原收據重放 frame，沒有再叫模型。本輪沒有保留直接的 CLI elapsed／usage 收據。

RS-40 由本 RS-51 Codex 工作階段獨立核 Claude Code 來件。在同日證交所取件重算 SHA-256，三筆公司類別與股本相符。三筆規則引用的 URL 和條款可定位，Claude Code 用錯特殊辦法全名，RS-40 各留一筆同期 `contradicted`，提案採官方條文頁的正名與原件指紋。其餘 19 筆逐來源紀錄保留 `unverified`，包括缺年底證據或無法按宣告在同一來源核對的情況。兩 CLI 結果一致保留直接期限及例外為空。兩份回件都未成為正式批准。

P4 Assistant `P4-Assistant-t64` 同意三股原候選表與提案，各股類別與規則有據，兩支試算可留給年底後重算。其獨立下載的公司 API 與本次保存的完整 JSON 指紋相同，法規 Markdown 的擷取表示與本次保存檔不同，兩次取得時間與指紋各自為證。另有 Claude Code 查核工作階段重新讀取同一 API 和法規。RS-40 已給 Codex 來件追加三股公司類別與股本、三筆特殊辦法名稱的 `verified` 紀錄。舊同平台對照和其餘缺證紀錄照樣保存。追加紀錄 ID 與擷取資料見候選表的 `verification`。

公司 API 本身只證本國上市、資料日期、行業與股本。一般板身分另依同日的證交所成交表。三股證券簡稱為「緯創」「奇鋐」「欣興」，同表創新板股票「華德動能-創」有交易所規定的 `-創` 註記。六筆提案值照 P4 原審的版本，修訂候選表補上市板別的證據和 RS-40 紀錄。 [證交所每日收盤行情](https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20261118&type=ALLBUT0999&response=html) · [各類證券簡稱命名原則第 1 頁](https://twse-regulation.twse.com.tw/TW/GetFile.ashx?FILEID=0000381858)

## P4 方法卡審查

P4 原件固定在 `qw2811569/jcv-courses` commit `968123e648c455639fadaecc30a411d4dbf00726`，依 rotation 工程計畫、Q7-B／R9 簽核草稿、JC-60 沿用政策、2027 採用鏈、JC-86 與 JC-88。P4 Assistant 透過 RS-51 的 Assistant 回覆。

| P4 意見 | 修訂 |
| --- | --- |
| 附 100 億門檻原文與資本額基準日，期末數字尚無則只交兩支試算 | 新增特殊適用範圍辦法第 3 條第 4 款與證交所問答的最近會計年度終了日，明定期末未確認時兩欄留空。 |
| JC-60 舊算法誤用說法要有紀錄 | 改寫為 JC-86 第 198 行、簽核草稿第 27 行的現行內容。年報反例用 JC-88 真正跑出的 `quarter unsupported`。 |
| 沒用到的公司類別寫清楚審查範圍，第一上市 Q2 重核 | 規則表標本國一般上市以外各列使用前另核，第一上市（櫃）Q2 重新讀特殊適用範圍辦法第 3 條第 3 款。 |

P4 回覆同意 `743418fe4742ab20a9540a519bd7a0daeb96c9215df4468b6dfc2be37f9c9a31` 作為共同包候選卡。P4 另提醒，證交所問答以年度自結為題，雖有明文提及年度財報門檻，仍要找以經查核年度財報為主題、明列資本額基準日的直接原件。查不到就保留兩支試算，年底後由 P4 核股本重算。

外層 Assistant 於 2026-11-20（星期五）03:29（Asia/Taipei）代跑 `python3 /home/chenkuichen/.config/jcv-development/shared-context.py check`，回報 PASS，revision 139，state SHA-256 `bf7e7fffc494317493b09fc732270e21fac74889465cb899cdafd282db0daaba`。

## 日後在網頁版試跑

本人現在不用重貼。日後要自行試跑，從 `common-pack/package.zip` 解出 `claude/knowledge.md` 或 `chatgpt/knowledge.md`。兩份指紋相同，只附一份，再附 `attachment.md`。開新對話，開啟網頁搜尋，貼 `prompt.md` 全文，最後加一句「本次識別碼 `Q7B-自選英數識別碼`，請帶入 `run_id`、`export_id`」。先看回答是否逐欄給可直接開的官方來源和缺證。把原回答與包版號、實際網頁平台交給 RS Assistant 收件，無需自行計算指紋。

Assistant 將原回答下載到受控檔案，先在一個新的 `.tmp/q7b-web-intake` 以固定來源重建包，再從 repo 根目錄收件。`Web 回件檔案.json` 與平台依實際檔案和操作者回報代換。

```bash
python3 research/improvement/portable/build.py --source-commit 0d175ffc2a14ccd99818346cbfc681fde70f4c79 --worktree-candidate --output .tmp/q7b-web-intake/research/improvement/portable/releases/0.2.1-candidate
python3 research/improvement/portable/build.py --worktree-candidate --verify --output .tmp/q7b-web-intake/research/improvement/portable/releases/0.2.1-candidate
PYTHONPATH=research/improvement/portable python3 - 'Web 回件檔案.json' 'claude.ai' <<'PY'
from pathlib import Path
import sys
import intake

with Path(sys.argv[1]).open('rb') as answer:
    receipt = intake.receive(answer, 'web forwarder', repo=Path('.tmp/q7b-web-intake'),
                            platform=sys.argv[2], package_version='0.2.1')
print(receipt['receipt_id'], receipt['disposition'], receipt['errors'])
PY
python3 research/improvement/portable/frames.py --summary intake --intake-root .tmp/q7b-web-intake --receipt-id <收據ID>
```

保留收件原件，依 [RS-40](../VERIFICATION.md) 回官方原件核實，再用同案工作契約核對十二欄。每輪用新私有目錄保存各自收據。工作樹候選只在這個私有收件目錄使用。
