# 最終兩項修正＋同址更新授權
這是最終凍結版，檢查後無實質問題就完成原生更新，不用再等一句批准。只改review/receipt，禁止memory/其他Artifact/分享範圍變更。
私人來源 /Users/chenkuichen/app/test/docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html
bytes 164278
SHA256 cbf33f54be8a9eba9567797b6ab9cced5a1f9874b449a5b5d5f060f91d722905

1. 第4幕投影已改四桌各一隊9／9／9／8。sync--write與builder重新跑，projection SHA f4635c178535c51583de0877438e99eccf9bf9ffbb3a18244ba615e2608eb92d。兩端同步。sync也驗這個明確座位契約。
2. check-prep-sync指向歷史課表；下一個原本隱藏的問題是latest研究已換版，歷史HTML當然不應對新的latest。我改成當年真正存在的versions/434fa55...json（實體檔有），沒有動歷史HTML或任何財務來源。所有舊schedule/source斷言及兩個negative controls保留，現在PASS，請重跑。
3. overview改由d.timing取段落時段；新增coach私密標記檢查；助教共用段落寫各負責兩隊，四桌時巡兩桌。
4. 正文/slide增加「Q2 EPS比去年同期增加，但較Q1少」，我另直接打開創意官方7/30PDF第6頁核實11.61/12.28/5.84。不是把QoQ負向當全部財務負向。
5. 複驗時的SHA是改寫中間版。現在以本briefSHA為準。Podcast交接的masterSHA也已更新。
6. Browser不是缺安裝：Chrome已安裝，我用channel:'chrome'重跑 .tmp/course-rebuild-20260917/verify-actual-renderer.mjs 32項PASS。不能把另一支歷史腳本缺預設build1234視為本輪測不到；不用安裝瀏覽器。
7. 你的第三輪總數11+4+1+1=17，請按16列重算。第9仍研究未交付，第13真人未試講，第16Podcast待採用，第15原生UI未通過。
8. 不採chips限定語：原句已是「當時我的判斷是」，重複限定只加防衛性語氣。
9. 你的「只存在一台工作樹沒有第二份」不成立：前版已有原生存檔與VM release。未進git屬實，不等於沒有備份，請收斂。

## 原生同址更新（已有使用者整體授權，現在執行）
核對上述來源SHA/bytes，Artifacts read https://claude.ai/code/artifact/145917dc-6c65-412d-a76b-b6b77d9a988a 取baseline，publish同URL完整來源、不帶title/favicon、不改private sharing，read回新版本逐bytes核對。
收據寫 .tmp/course-rebuild-20260917/point-audit-native-receipt.json，包含new version id, source/readback paths,sha,bytes,wrapper與任何限制。readback不代表viewer能打開，UI維持目前session存取失敗。
公開頁Root另行發佈，請勿自行deploy。你完成readback後，將全16項最終狀態寫review並完整回覆，等待我提供公開HTTPS最終收據核對再結束。
