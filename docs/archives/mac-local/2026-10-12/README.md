# 2026-10-12 Mac repo 副本封存

本人授權：VM 完整備份＋GitHub 清單即可刪本機副本；Podcast 作業端以 VM 為準。
本 branch 只記錄備份 metadata、hash 和還原方式，未合併 main，未部署。完整內容留在私人 VM。

## 第一批歷史測試／暫存

- Mac root：`/Users/chenkuichen/app/test`。
- VM：`/mnt/data/mac-archives/repo-slim-20261012/batch1/mac-artifacts.tar.gz`。
- tar.gz：1727672320 bytes；SHA256 `37a259c5992449402bc132beeaf46977c361b638161e395d3e0a04348a0012be`。
- 原逐檔 manifest：VM 同目錄 `mac-before.json`；SHA256 `7b86b17ed78ce8b10561eaebf95b13744888647278cc1ae2643ebc8ace3d0dc2`。
- GitHub `batch1-file-manifest.json.gz`：相同 manifest 壓縮副本；SHA256 `c1b5783345c4bd27e263ef5239489333a9c5111eab6792c114e23bb144cb3635`。
- 55503 files/symlinks 全部逐項核對類型、一般檔案大小與 SHA256、symlink target；missing=0、mismatch=0。symlink 只封存連結本身，外部 target 不在本批備份保證內。
- 七個根目錄：`.tmp/podcast-5h-rootcause`, `.tmp/ep60-late`, `.tmp/rule-compliance-optimization`, `.tmp/1103-weekly-export-asof`, `.tmp/disk-20261003`, `.tmp/biaotai-cache`, `.tmp/conversation-bloat`。

## Mac Podcast 排程 rollback 設定

- VM `/mnt/data/mac-archives/repo-slim-20261012/launchd/podcast-launchd-backup.tar`。
- 71680 bytes；SHA256 `722ba252f1de3eabdcbaf0c9a1dcf1c041b7601b2a52177caf1a9ae0a870cf3c`。
- 設定完整內容不進 GitHub。逐 label / plist SHA metadata 在 `launchd-file-manifest.json`；停用及後續清理另附執行 receipt。

## 刪除條件

清單不是已刪除宣告。只刪逐 entry 核對通過、Mac 新鮮 inode/mtime/size/hash 未變、未被開啟的副本；跨模型 Claude disposition 必須對應這份 manifest。第一批保留所有 `.git` metadata、各根目錄頂層 `.md` 討論檔、open files 與父目錄。Mac Podcast 檔案另行完整封存後才納入。

## 還原

在 VM 核對 tar.gz 的 SHA256，先列出 `tar -tzf mac-artifacts.tar.gz`，再解壓到**新建的空目錄**。不要覆蓋現行 VM 工作樹或其他人的 Mac 修改。還原後依 manifest 核對每個檔案；tar 保留 modes 與 link metadata，manifest 記錄原 Mac inode/mtime 供清理 guard，還原後 inode 會改變。歷史 worktree 的 `.git` 指標可能含 Mac 絕對路徑，還原到不同位置時須修復指標，不能把 sandbox 當正式 checkout。

排程需回復時：從 launchd archive 取回原 plist 並核對 SHA；逐 label 執行 `launchctl enable gui/<uid>/<label>` 與 `launchctl bootstrap gui/<uid> <plist>`。這會重新開啟 Mac 作業，僅在本人變更 VM-only 決策後執行。

## mac-supporting-assets 完整備份（清理前紀錄）

- Mac root `/Users/chenkuichen/app/test`；scope：`node_modules`, `tests/e2e`, `docs/portfolio-spec-report/assets`, `dist`。
- VM archive `/mnt/data/mac-archives/repo-slim-20261012/mac-supporting-assets/archive.tar.gz`：806075125 bytes；SHA256 `10f958b0fb0ad3ab8776f672c5097f438a6d8beb8190250481c46a95810185ae`。
- 原逐 entry manifest 在 VM 同目錄 `file-manifest.json`：SHA256 `349369ed9b9ba67507313d459b54f790ee3e364da8beae924573286f3963dd7d`；GitHub 壓縮 metadata `mac-supporting-assets-file-manifest.json.gz`，SHA256 `9135b2dcaf5c891f539f6241274773fa2723fc4ae86e759164b1be959c706ffb`。
- 27744 entries 全項核對大小、SHA、symlink target/hardlink關聯，missing=0、mismatch=0。解壓及原 mode/link metadata 保留於 tar；還原先到新空目錄逐檔SHA核對，不覆蓋活動checkout或現行Codex設定。

Mac root仍有4個active npm/node consumers，因此node_modules與dist保留；tracked files、PNG baselines、reportPNG、code、fonts、Gitindex也全部保留。最終候選只含closed且fresh samehash的untracked e2e artifacts，不做skip-worktree、不移除tracked files、不改Gitindex。

## mac-self-media 完整備份（清理前紀錄）

- Mac root `/Users/chenkuichen/app/test`；scope：`docs/self-media`, `docs/self-media.worktrees`。
- VM archive `/mnt/data/mac-archives/repo-slim-20261012/mac-self-media/archive.tar.gz`：2985962299 bytes；SHA256 `61ba72deaa3e62727c1159c77c73e9ce6862d62c0bb427f72ef4b315f5402628`。
- 原逐 entry manifest 在 VM 同目錄 `file-manifest.json`：SHA256 `f0ec47b9546c63bfbb44324e81049fec897d67c5c08b6dd155a6bb02ed381745`；GitHub 壓縮 metadata `mac-self-media-file-manifest.json.gz`，SHA256 `44585f488a0c5e5d7bfeb821c6fe63b42040513ccb1e84562c9c198a40653cb6`。
- 20343 entries 全項核對大小、SHA、symlink target/hardlink關聯，missing=0、mismatch=0。解壓及原 mode/link metadata 保留於 tar；還原先到新空目錄逐檔SHA核對，不覆蓋活動checkout或現行Codex設定。

Mac舊10個Podcastjobs已retired；dirty tracked files、Gitmetadata和source保留。完整dirty工作樹先冷封存，候選只有closed、samehash的untracked/ignored bulk，不把ignored當可重建。Gitindex/HEAD不改。不要把這份舊Macworkingtree覆蓋VM現行P3。

## conversations 完整備份（清理前紀錄）

- Mac root `/Users/chenkuichen`；scope：`.codex/sessions/2026/09`, `.codex/archived_sessions/rollout-2026-05-06T14-51-08-019dfc0d-fbb5-7363-91fe-8dd49cfe33bb.jsonl`, `.codex/archived_sessions/rollout-2026-08-28T10-37-06-01a0463a-630c-7453-9498-ae6eb5260e99.jsonl`, `.codex/archived_sessions/rollout-2026-08-28T10-45-13-01a04641-d105-76c1-8316-6d436ffc0c0c.jsonl`, `.codex/archived_sessions/rollout-2026-08-28T10-45-25-01a04641-fe05-7351-857c-1ad0abf43c7e.jsonl`, `.codex/archived_sessions/rollout-2026-08-28T10-45-49-01a04642-5d91-7730-958b-63ae0e239bd8.jsonl`。
- VM archive `/mnt/data/mac-archives/repo-slim-20261012/conversations/archive.tar.gz`：9819104103 bytes；SHA256 `d4c3ea5038dd0e8afa83fbcea6d0f6ef0bf612b375544185ecae0fc509829d0f`。
- 原逐 entry manifest 在 VM 同目錄 `file-manifest.json`：SHA256 `fb2dd49bbb0508d2a54d1056b72260a99b2045628379df9daf7877ece2b354fc`；GitHub 壓縮 metadata `conversations-file-manifest.json.gz`，SHA256 `b238adbc60acc69bc913c50e2b4fe12ec474af283305c37d55143f94452d75c9`。
- 430 entries 全項核對大小、SHA、symlink target/hardlink關聯，missing=0、mismatch=0。解壓及原 mode/link metadata 保留於 tar；還原先到新空目錄逐檔SHA核對，不覆蓋活動checkout或現行Codex設定。

本批只含 2026 年 9 月以前的 430 個 rollout files。整棵 `sessions/2026/10` 留在 Mac；`.codex` 的 auth/config、SQLite runtime索引、AGENTS 和 memory不在刪除範圍。清理只unlink closed且freshsamehash的原檔；GitHub metadata不含對話內容。舊檔若需要回看，先依清單從VM archive還原指定檔到新目錄，勿把archive整棵覆蓋現在`.codex`。本機 RECONNECT.md及autoloadAGENTS pointer保留。

## 完成本機清理

- 狀態：Mac exact-file cleanup 完成；不變更產品 main、不部署、不改正式 VM。
- 實際刪除 55596 entries；邏輯 bytes 17849253820。各批次同檔案系統 statvfs available 前後差合計 16727556096 bytes；背景寫入及 APFS clones 使此值不等於檔案邏輯大小。
- 所有 archived entries 已由主責與 Claude Code 逐檔驗證；另有小範圍還原 witness，未做整批還原演練。VM 保存完整私有內容，GitHub 只保存 metadata／hash／審核及刪除收據。
- 10 月對話目錄與 3 個本月寫入的 9 月對話保留；已封存但仍保留的檔案不算回收量。Mac 的 SSH credentials、Codex auth/config/memory/SQLite、原始 Git metadata、tracked/dirty source、root dependencies/build、本機 course-preview 的 lecture 消費路徑保留。
- 原 Mac 10 個 Podcast launchd jobs 已 unloaded／disabled；原 plist 留 Mac 並完整封存 VM。開發與 Podcast 使用 VM，本機離線重連從 `~/.config/jcv-development/RECONNECT.md` 讀起；autoload AGENTS 已指向它。
- 備份位於 VM 已掛載的 `/mnt/data`；還原前 `findmnt /mnt/data`。GNU tar 可加 `--warning=no-unknown-keyword`，先還原到新空目錄並逐檔核 SHA；指定 rollout 放回原 path 時用 `cp -n`，不整批覆蓋 `.codex` 或現行 VM checkout。
- 本 archive 與 metadata 必須保持 private。舊 portfolio-dashboard archive 分支引用已移除；這不清除遠端 Git objects 或既有 clones。未来公開 repo 必須使用乾淨的受審來源，排除 `docs/archives/mac-local/` 與 archive 歷史，不能把刪分支當清除私人內容的證明。
