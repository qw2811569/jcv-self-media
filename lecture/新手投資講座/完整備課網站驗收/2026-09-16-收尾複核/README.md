# Version17 收尾證據

2026-09-16（星期三）。目前入口為[備課新版入口](../../9月20日-奎叔備課新版入口.md)，本目錄只保存驗收，不另建教案。

- 私人：Version17／1789550682-6c28，來源759,542 bytes完整包含於759,912 bytes平台讀回；21靜態與16組互動通過。
- 公開：九頁正式HTTPS、完整SHA、Chrome 1440／375互動通過；只有after-class改動。正式release為2dc98ce2eb1c670e7fc4e099f206e97af4ff8d3ce911b2eed00530348b92760f。
- 互審：claude-review記第一輪問題，claude-closure記修法、Codex反駁、Claude撤回及發布；只讀舊批評會漏掉後續結案。
- Podcast：正式研究來源114項PASS，consumer RESEARCH_REQUIRED；詳[正式恢復收據](../../../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/podcast-sync/production-recovery.json)。本輪未製作新集逐字稿。

## 範圍處置

Claude O1／O4／O6已同步入口與驗收措辭；O3保留舊讀回為歷史證據，本目錄存V17；O5公開新版已發布讀回。O8補browser-environment.json，明標已安裝瀏覽器版本及explicit executable；不宣稱預設Playwright browser存在或真機通過。

O2為已綁入EP55 brief的凍結roadmap，原句「不是達標名單」沒有肯定任何一檔達標，保留原bytes而不在消費後偷換。O7是標明historical的舊90分鐘教練同步腳本，因封存教案不追shared-research latest而失敗；不改歷史教案來追最新，也不把它算入本次PASS。O9本次為可重現命令的實際驗收，未宣稱已接CI或排程，無需為一次教材更動新設timer。上述界線不能包裝成所有工具皆綠。

工具腳本原始路徑保存在檔內；重跑前在repo根使用目前的工作目錄與明示瀏覽器，不能假設將單檔搬出即可運行。發布腳本只適用當時baseline，不得拿舊receipt發布新bytes。
