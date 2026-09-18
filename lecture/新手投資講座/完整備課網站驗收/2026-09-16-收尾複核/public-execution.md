# 公開課程教材準備完成，尚未發布

九份公開HTML中僅 materials/after-class.html 修改；其餘八份與真VM baseline同bytes。private資料不在bundle。真VM原件15檔manifest逐bytes相符，六份assets不變。歷史收據未修改。

- Baseline：f7f3e4ad85a9306bf1f43869df8fda11057af54a91dfae4144a31526841a54fd
- Baseline tree：e8527d759c45d194340377c09568f96d11c74108d7bec5f88e11b0e407302f16
- Bundle SHA：2dc98ce2eb1c670e7fc4e099f206e97af4ff8d3ce911b2eed00530348b92760f
- VM /tmp replay 已PASS，12負例包含實際ERR rollback；current仍baseline。
- Bundle/validator/publisher/baseline manifest已放VM /tmp，具體路徑由publisher固定。不可修改bundle後沿用舊replay receipt。

## 正式發布，由主責決定執行

```bash
ssh -i /Users/chenkuichen/.ssh/google_compute_engine -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=10 chenkuichen@34.80.207.76 'sudo bash /tmp/publish-course-finish.sh publish 2dc98ce2eb1c670e7fc4e099f206e97af4ff8d3ce911b2eed00530348b92760f'
node .tmp/course-finish-20260916/public-release/verify-live.mjs
```

第二個命令預設正式HTTPS，九頁status/SHA+1440/375互動與手機overflow；新版增加selection-followup「尚無一檔充分證成」、創意同列8600/6700/11.02%的DOM斷言。輸出本新目錄，不覆寫上一輪證據。環境變數COURSE_VERIFY_BASE可指本機，但不可把本機收據當正式驗收。

publish依綁定receipt、舊baseline、stage整樹重新核對，原子切current；若切後驗證失敗會回滾到baseline。保留旧release；不改nginx、服務、網路或資料庫。

本子任務未執行publish。shared-research研究remote upload與本九頁教材是不同入口，本輪未再執行Podcast trigger。
