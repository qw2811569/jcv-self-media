REVIEWER: Codex
MODEL: gpt-5.6-sol
REVIEW_SUBJECT_SHA256: bd6ea9b7ba793431697d32a8381a7ee87b1228b66b8efca13485df8381258065
PEER_INITIAL_SHA256: ffd61a4c25ce7a6609c40b327ccb5770b68d8f08c2581e9a562b971607baf3dc

# EP50 Audience / Tone Cross Review

## Concede

- 我採納 Claude 對 VOICE-02 的擴大 finding。除了我初審抓到的資產配置指令，正式逐字稿還有多處「大家可以關注／留意」具名個股的說法；現行 VOICE-05 candidate scanner 沒有涵蓋這種句型。這是 EP51 前要補的 scanner 與錄音停止點，不應因三筆 contrast candidate 全 retain 就略過。
- 我採納 Claude 對兩條「下週」產品線的判讀。`recording-binding.json` 明列 `下週族群風向` 是錄後追加，節目主線則是 ABF；兩者都用 2026-09-04(Fri) 驗收，卻只有內部 brief 說明彼此無關。卡面沒有直接寫錯，但公開讀者很容易自行把兩者接在一起，應在公開 caption／描述用一句話拆開。
- 我採納 `下週族群風向` footer 已落後新策略的 finding。「看籌碼方向，不是買進排序」會讓讀者反問：既然籌碼不是提名來源，旺矽投信賣超 1,649 張為何仍在埋伏格。公開面不應洩漏內部規則，但 footer 必須改成描述四象限用途，而不是教讀者把籌碼當提名排序。
- 我採納 `上週大小事開獎` 把尚待公布的 Jackson Hole 主席演說放進「消息之後」的分類問題。卡片本身有誠實寫「待公布」，不是捏造結果；但它不屬於已開獎回顧，應改成待驗收標籤或移回前瞻線。
- 我採納 card-process receipt 的三組 `brief_sha256` 已過期。canonical 內容與 audience 欄位沒有語意漂移，只能依 current brief 重簽，不能拿舊 receipt 當完成。
- 我收緊初審的 VAL-01。南電／欣興／景碩有品質排序與撤回條件，但沒有回答 ABF 已漲約 12% 後的價格位置與進場風險；「公司比較做得好」不等於「估值與價格位置已交代」。

## Refute

- 我不同意「直接重跑 binding 指向 current 稿」就是正確修法。原 binding 是錄音時點的不可變證據；覆寫它會抹掉錄音當時確實念了四檔失準。應保留原 binding，再新增具名、可驗 hash 的 post-record text-correction receipt，讓 current `title-and-description.md`／`rundown.md`／`research.md` 形成第二條版本鏈。
- 我不同意 current 公開面完全沒有改尺橋樑。`title-and-description.md` 已逐字明示 42.9%→50.0%、興勤改判平手，而且承認這是對主持人有利的事後改判；Notion current page 也已 readback 驗證同一句。真正未閉合的是 provenance receipt，不是公開描述缺席。短影音 #1 刻意只說「七檔只中三檔」，避免在 62 秒內假裝完整解釋新舊尺；若要加興勤字卡，必須確認不讓剪後內容與完整成績再次互相拆台。
- 我重看 `下週族群風向` 240px 實圖後，不同意把卡 03 判成不可讀：主標、七檔名稱、四象限位置與主要數字仍可辨識，且沒有裁切／重疊；下方留白也約一成多，不是足以退件的三成五。這組卡要修的是語意 footer 與兩條線的公開分界，不必為填滿版面把內部規則或更多文字塞回去。
- 我不同意「只有兩支短影音」仍是 blocker。current `tools/shorts-policy.json` 明定 2–4 支，EP50 兩支皆為 62 秒且正式音檔 keep-map gate 通過；舊文件的 3–4 支下限已被 current typed policy 取代。品質不足才該補片，不能為湊數補第三支。
- 六個 `〔聽不清〕` 是人工仍無法確認後保留的誠實標記，不等於把錯字當正確字交付。它會阻止「零缺字」宣稱，但不應誘使我們猜字或竄改音檔。

## Final position

EP50 仍是 BLOCK，不回頭修改已錄音內容。能在錄後安全修的範圍是：current card receipt、footer／事件分類、兩條下週線的公開一句分界，以及正式 post-record correction provenance。錄音中的暖場、受眾假設、具名操作指令、零 disclaimer 與 ABF 價格位置，全部轉為 EP51 的錄音停止點與前置 gate。

SIGN-OFF: Codex | BLOCK | unresolved=post-record correction receipt、card semantic fixes、audio-only debt carried to EP51
