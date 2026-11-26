# 兩輪複審與補正狀態

Claude Opus 5.5 唯讀複審 `5901b47925a09a36c757b2c06e3bca50d2774fa5`，報告1項 major、4項 minor、沒有 blocker；原文與原始軌跡私密位置見 proof。本輪已由 `herdr-task reviewed` 記錄，當時額度1/1用完；本輪 Assistant 已用 review-more 追加最後一輪，native 回讀為1 of 2 used。

| finding | 主責判斷與已做修正 | 複審狀態 |
| --- | --- | --- |
| M1 major：README 時序反寫 | 接受。H2 作者完成早於 H1 executor 啟動；H0 完成後就已有可查警訊，主責未檢查成功原件開啟次數。README 與 failure receipt 明列原始起訖、可避免的延遲及已入帳成本，不再歸因於來不及。 | 修正已套用，尚未重審 |
| m1：候選可能被重用 | 接受。README 與方法卡明列 H1／H2 源自失格 H0，不能直接作下一輪方法臂，需另案授權後以有效 H0 重新提案。 | 修正已套用，尚未重審 |
| m2：根因範圍不精確 | 接受。補完整相對路徑及 `originals/` 缺口；角色曾猜對部分 basename 但目錄錯。欄位只核指示文字，不冒稱全部圖面不露檔名。 | 修正已套用，尚未重審 |
| m3：宣告欄位非量測 | 接受。README 限定 `initial_entries` 與 `packet_unchanged` 的宣告性質及失敗路徑缺陷，沒有改寫歷史收據或假稱 runner 已修好。 | 說明已套用，尚未重審 |
| m4：source 與實際讀取媒介 | 接受。README 提醒兩份答案只讀截圖，source 列原 PDF 不等於直接回讀完成；只留失敗取證，不作研究答案或評分樣本。 | 說明已套用，尚未重審 |

沒有追加內容執行、開暗考題、評分或變更研究規則。修正版的只讀一致性檢查不代替 fresh-eyes 複審；Assistant 本輪已追加最後一輪，授權原文與四項收據要求見 final-review-authorization.json；補完收據後才提交最終版本受審。Herdr 審查結果以 metadata 附於受審 commit，完整報告與最後時計放 proof／後續收件資料，不修改已受審 Git 內容；沒有 major 才可 Ready。這份受審前文件不預填 major 已由 reviewer 簽結。

## 最後一輪（2/2）

Claude 對 `f9abb8c9b53cbd0110413637cdbd8679f7fe040f` 報1 major、2 minor、1 nit，沒有 blocker；第一輪修正已獨立核實，38個 SHA 及快照算術亦相符。本輪已記錄，額度2/2用完。

| finding | 主責處置 | 狀態 |
| --- | --- | --- |
| M1 major：餘額遞減／八小時到期未列清楚 | 接受。續跑收據與 timing-window-receipt 明列目前公式的逐分鐘遞減、280／300時刻估算、15:31 UTC八小時到期、STOP既已生效；結案等待計費、是否另設窗口及修改新runner時鐘須owner明文裁定。未修改runner或停損。 | 文件已補，未重審 |
| m1：最壞占用少算主責 | 接受。十次各滿15分鐘且串行時，子角色150＋主責同步至少150，合計至少300，其他角色尚未計入。 | 文件已補，未重審 |
| m2：延遲成本只列H1 | 接受。failure receipt加late_roles_total：兩作者加H1為313.78秒、API等值約US$1.037，另列同期主責396.28秒；均已入原總帳，不再加帳。 | 文件已補，未重審 |
| nit：commit紀錄用語 | 接受。改成Herdr metadata附於受審commit，完整原文和時計在proof；不是回改受審Git內容。 | 用語已補，未重審 |

本人指定這是最後一輪，所以未再開 reviewer，也未送 Ready。補正仍是文件與收據；原件、封存題、正式答案／軌跡及全部停損實作未改。這份文件不宣稱補正版已獲獨立簽結。
