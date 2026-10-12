# VM 斷線時先讀這份（Mac 本機留存）

本人裁示（2026-10-12）：Podcast 已在 VM 作業；本機 Codex 對話只留本月，舊對話完整封存 VM＋GitHub 清單後移除。連線故障不能依賴 VM 才讀得到的文件。

## 平常重連

```sh
~/.local/bin/jcv-code-dev --check
~/.local/bin/jcv-code-dev
```

VS Code Remote SSH 選 `jcv-code-dev`，開 `/home/chenkuichen/app/test`。一般開發、依賴、build、test 用這台；`jcv-dev` 是正式主機。

- GCP project：`serious-courage-498515-g0`；zone：`asia-east1-b`；instance：`jcv-code-dev`。
- SSH alias／設定：`~/.ssh/config` 的 `Host jcv-code-dev`。
- 登入帳號 `chenkuichen`；私鑰 `~/.ssh/google_compute_engine`；known hosts `~/.ssh/known_hosts_jcv_code_dev`。這些保留在 Mac，不貼內容到對話或 GitHub。
- 程式碼主入口 `/home/chenkuichen/app/test`；Podcast repo `/home/chenkuichen/app/jcv-podcast`。工作位置與自然排程成功是兩個不同的驗證。

## timeout：先查機器及網路

```sh
gcloud compute instances describe jcv-code-dev --project serious-courage-498515-g0 --zone asia-east1-b --format='json(name,status,networkInterfaces[0].accessConfigs[0].natIP,tags.items)'
curl -4 -fsS https://api.ipify.org
gcloud compute firewall-rules describe jcv-code-ssh --project serious-courage-498515-g0 --format='json(allowed,sourceRanges,targetTags,disabled)'
ssh -o BatchMode=yes -o ConnectTimeout=15 -o ControlMaster=no -o ControlPath=none jcv-code-dev hostname
```

2026-10-13(Tue) 實查：instance RUNNING；外部 IP `34.81.197.227`；TCP/22 rule `jcv-code-ssh` enabled、target tag `jcv-code-ssh`，sourceRanges 當時是 `0.0.0.0/0`。這是當日快照，每次故障都重查，不能套用舊的 `/32` 失效診斷。當次從這台 Mac 以新 SSH 連線成功，hostname `jcv-code-dev.asia-east1-b.c.serious-courage-498515-g0.internal`。

- IP 與 SSH HostName 不同：先確認 instance identity／已知 host key，再只更新對應 HostName；不關 StrictHostKeyChecking、不刪 known-hosts 迴避身份檢查。
- VM 若非 RUNNING：先確認不是本人為節費刻意停機；需要恢復時 `gcloud compute instances start jcv-code-dev --project serious-courage-498515-g0 --zone asia-east1-b`，再讀 IP 與重測。
- SSH 在 key authentication **之前** timeout：查路由、TCP/22、current firewall。若 rule 未來改回 `/32` 且家中 IP 變了，只替換該控制端舊 entry、保留另一台電腦 entry；readback rule後實連。不能把更新rule當兩台都連成功。
- `Permission denied (publickey)`：查 SSH `User/IdentityFile`、key 檔存在與權限，再從既有 GCP 管理入口查 authorized_keys／OS Login；不印或複製私鑰。
- Mac mini 成功不等於 MacBook 成功；另一端也要新 IP、fresh SSH／VS Code 登入證據。不要因 timeout 重建 VM。

## 備份與舊對話

完整備份根目錄 `/mnt/data/mac-archives/repo-slim-20261012/`；Mac 清理及逐檔 receipt 在 `/Users/chenkuichen/app/test/.tmp/mac-vm-backed-cleanup-20261012/`。
GitHub 記錄：`qw2811569/jcv-self-media`（private）的 `archive/mac-repo-cleanup-20261012`，`docs/archives/mac-local/2026-10-12/README.md`。舊對話未存在 Mac 時，先重連 VM，再按 manifest 到新空目錄還原需要的檔案，不整批覆蓋現行 `.codex`。

還原前先在 VM 執行 `findmnt /mnt/data`，確認資料碟已掛載；不要將根碟上的空目錄當成備份遺失。GNU tar 解到新空目錄時可加 `--warning=no-unknown-keyword`；單一 tar.gz 取一檔仍需從頭串流，可能要數分鐘。先核對該檔 SHA，再用 `cp -n` 放回指定原路徑；不要覆蓋整棵 `.codex`。

更完整主機登入細節仍在本機 `~/.config/jcv-development/LOGIN.md`；本檔不放憑證，VM 斷線也可讀。
