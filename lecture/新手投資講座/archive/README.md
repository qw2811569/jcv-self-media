# 歷史檔案區

這個資料夾只保存舊提案、舊教案與發布前互審收據，不能當作 2026-09-20 的現行講義、時間或價格資料。

現行唯一入口是上一層的 [9月20日-奎叔備課新版入口.md](../9月20日-奎叔備課新版入口.md)。現行內容版本、公開網址、Claude Artifact、配時與仍開放的外部驗證，一律以入口與 [`current-materials-manifest.json`](../current-materials-manifest.json) 的 `local_content_release`／`published_content_release`／`private_artifact.version` 為準。

**這一段刻意不寫版本號。** R46 查到這裡原本寫著「目前公開包是 R20 release、內容 R18；Artifact 是 Version 39」——寫的當下是對的，之後線上走到 R35／Version 54，這行卻沒人改，而 `check-current-course-sync.mjs` 的過期標籤掃描不含本檔（它的檔案清單把 `archive/` 整個排除）。一份用現在式宣稱「目前版本是 X」的導覽檔，本質上就是第二份會漂的 manifest；所以改成只指向唯一權威，不再抄一份數字。本資料夾內的 R17／R18 等字樣都只是歷史收據的輪次，不是目前發布狀態。

若歷史檔案與現行入口衝突，保留歷史檔案的原文作為追溯證據，但不得複製到現行教材；要修改內容時只改 `課堂主稿.json`，再執行 `run-all-checks.mjs` 重建。
