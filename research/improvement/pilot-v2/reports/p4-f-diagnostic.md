# P4 真歷史 F 離線核對

一組真 full、已核准的歷史 F 輸入已由 RS 獨立重算通過；不是今日正式結果，也不是 forecast。本人不用動手；完整 G 缺件及 JC-44 原生流程留待 P4。

- 交接權威：JC-46，P4 merge 1b0845e，inventory md/json 的完整SHA均與Assistant交接相符；本票另驗19個來源／批准／祖先參照檔案hash，核對前後均相同。原件未複製到RS。
- 固定releaseId：20261008-0000-989c3048；資料日2026-10-08、run日2026-10-09、directionId=1。舊schema沒有scope，真full身分沿JC-46驗證收據：非preview／fixture、LOCAL_PUBLISHED、cacheComplete、1982檔完整母體及發布payload綁定。本票重驗來源配對與hash，不重跑取數／發布／完整approval gate。
- 指令：`python3 research/improvement/portable/pilot.py p4-f`，本次exit 0。使用Python Fraction有理數，未執行P4 producer、未取行情、未連FinMind或呼叫模型。
- 24項符合：PE fairValue與空間的精確值及顯示；四級 F/(1+t) 精確／顯示門檻及等號分數；估值分數、選中分級、選中列總分加總、對frozen同群分數的排名及單一變動rankingSensitivity。其餘19方向分數是固定比較輸入，未聲稱全部重算；trigger文字不在本次比較內。只保存檢查布林與值的hash，不抄價格、估值與名單。
- 批准使用已採用b及`2026-10-09-b-dates-v2`（supersedes原b）、v1 rubric與a／legacy祖先定位；僅重驗bytes／引用／adopted記錄。producer commit仍unknown，三支compatible code與bcdb3de相符是JC-46提供的證據，不冒稱本次run的HEAD。
- mutable `runs/latest.json` 使用固定f333bad9…完整hash；核對前後重驗，漂移就拒用，不更新pin。

## 已獨立核實的缺口

RS直接遍歷同一份真judgment：353件來源物件的`sources[].validUntil`為0欄，符合JC-46結論。因此完整G為缺件，不能拿120個父層日期代替逐來源有效期，也不把父層／季報旗標診斷稱完整G通過。缺口ID：`B-P4-G-SOURCE-EXPIRY`。原B-P4-FG以`CORR-B-P4-FG-C6`追加更正，原事件不改。

## 尚未證明

今日正式F/G、完整逐來源G、JC-44原生核對、producer精確commit、重新執行完整批准gate、其餘19方向完整重算、研究排序效用及任何預測結果。原件與內部定位不進平台投影；本票沒有把歷史回填為正式樣本。
