# 第一輪審查與修正

受審 commit：3805a6bc96c4c0064d21cf12bb66eacd576adfa9。指定獨立 Codex reviewer，gpt-6.1-sol／max、read-only、互動 child；已完成8分8秒審查並結束；Herdr已記第1/2輪。

- **major：首次並行收件建 `.tmp` 競爭。** PR72 CI真失敗為FileExistsError；base PR71兩checks均綠。同一本機重現腳本修前一成功一失敗，修後兩者均取得鎖。修法只捕捉建立目錄時FileExistsError，後續symlink／目錄／owner／權限及檔案鎖檢查照留。回歸測試同步兩個真mkdir以固定觸發。
- **major：錯型別欄位讓收件漏收據。** evidence_refs=null、public_sources=[null]、correction.target_id=[]等輸入曾拋TypeError／AttributeError。現在非固定契約先退補／衝突，correction先驗ID型別再查字典；真重收均留下conflict或needs_supplement收據，原契約未變。
- 無blocker，無minor finding；兩項major均接受並修正。P4真F/G另列外部交件依賴，不當程式finding。

本輪reviewer實跑九項唯讀gates及diff檢查，核31事件、21份原件／收據、9來源、四負件、查詢、投影、日報；不能在read-only sandbox跑完整會寫暫存的測試，shared-context check也因lock檔需寫入而失敗。worker本機開工shared-context PASS，完整verify:research修後PASS（portable66 tests，含新14），與原CI失敗分開。

修後CI與最後一輪review尚待後續收據；不能把本檔當第2輪通過。
