# 首輪複審與補正處置

首輪 Claude Opus 5.5（TUI 顯示 xhigh）唯讀複審了 `34b9154d79106395b90cb7de47839ab89b8a5240`；結果為 **1 blocker、1 major、3 minor**。全部接受並補正，沒有把修正後的提交冒稱已複審。

本票原設定最多一輪，該輪已由 `herdr-task reviewed` 記在原受審 commit。後續修正仍須 Assistant 追加輪次、由新眼睛覆核才能 Ready。沒有再次啟動模型、dry-run 或正式作答。

| finding | 原問題與本次處置 | 驗證與限制 |
| --- | --- | --- |
| B1 | 主責漏看 `pages: "1-20"`，誤述未指定 pages 並推論原生 PDF 能力失效。更正為執行 prompt 漏帶 RS-11 的無 pages 指引；既有 pages 渲染分支缺 pdftoppm，無 pages 入口未驗。 | 不改原始 trace、prompt、packet 或其 SHA；`dry-run-correction.json` 與新 `readbacks/dry-run-corrected.json` 記完整呼叫形狀。collector 現在記每次 attempts 的 pages、offset、limit、is_error；future prompt 補回既有無 pages 指引，但未重跑。 |
| M1 | 成功服務控制直接用 RS-11 函式，但主責手抄 dry-run env 漏四個變數，錯稱環境相同。 | 原 invocation 未記 env snapshot，依 SHA 相符的受審執行碼重建，並以原生 `analytics_disabled:false` 旁證；不把 env 差異當 PDF 或 403 的已證原因。修正版直接執行 RS-11 `prepare.env`，未來 started／invocation 留實際 env 與來源 SHA；新增同成功控制環境完全比對的 regression check。 |
| m1 | CSV 使用 CRLF，完整 branch diff 的 whitespace check exit 2；先前工作樹 diff 沒涵蓋新檔。 | 改為 LF，保留十個 NOT_RUN／NOT_GRADED 位置。重新檢查對 base 的完整變更，不能只查未提交差異。 |
| m2 | 早先兩份 control invocation 頂層沒有 403/error 欄位。 | 從不變的私密 trace 補上 api_error_status、terminal_reason、error，附 metadata_enriched_after_review；原始 trace／elapsed／usage 不改。future runner 也保留安全錯誤 metadata。 |
| m3 | 舊 verifier 只驗狀態與指紋，PASS 名稱卻像在核實 PDF 失敗原因。 | 新增對真實 PDF 呼叫參數、執行碼 SHA、四個 env 遺漏與 403 原生結果的核對；PASS 明說無 pages 入口 NOT_TESTED，不證不存在。 |

首輪 reviewer 自行跑了唯讀 verifier、完整 diff check、AST／JSON、10 件私密封存 SHA、權限與原生事件機械抽取；專案全套、producer regression 與秘密掃描只核主責 log／SHA，沒有冒充重跑。沒有解析暗題／覆蓋表／seed／mapping，沒有修改檔案或開其他 agent。

原複審完整報告及 trace 已另外保存於持久私密目錄；public `review-round-1.json` 只列身分、指紋與結果。這次沒有反駁 finding，也沒有新增研究教訓；恢復 RS-11 既有指示不算新方法效果。
