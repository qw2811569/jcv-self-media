# Mac 磁碟水位追蹤（2026-09-24）

- 9/23 清理 Claude `bash-edit-diff` 後可用 9.6 GiB；9/24 04:40 CST 可用約 15.6 GiB。這兩點不支持「持續下降」，但無法解釋中間的波動。
- 9/23 曾有約 12 GiB 的 Claude diff 暫存暴增；9/24 04:40 僅約 2.6 MiB。Claude VM 的 `rootfs.img` 實佔約 9.03 GiB，正在使用；Codex rollout 約 12.57 GiB，保留對話回看。兩者都未刪。
- Claude 與 Codex 二輪覆核共識：現有資料不足以認定單一持續增長源。搬移舊對話要先有外部目的地、完整底稿關係檢查及 app 回看實測；不在這輪動。VM 更新可能同時存在新舊映像，不能把單一 rootfs 的 10 GiB 宣告上限當總峰值。
- 已安裝 `com.jiucai.mac-disk-watch` user LaunchAgent，每 900 秒執行 `scripts/mac-disk-watch.py`；只讀來源，僅寫 `.tmp/disk-samples/samples.jsonl` 與 `latest.json`。可用空間低於 20 GiB 每日發送一次 macOS 通知請求；兩次採樣減少至少 2 GiB 立即發送。通知是否顯示在遠端裝置尚未實測。
- 安裝驗證：`plutil -lint` OK；`launchctl print gui/501/com.jiucai.mac-disk-watch` 顯示 `runs = 1`、`last exit code = 0`、`run interval = 900 seconds`；首筆 sample 已落檔。監測測試 3/3 通過。
- 下次水位下降先比對相鄰 sample，配合 `df -k /System/Volumes/Data`；`du` 在 APFS clone 上不能當實際回收量。低於既有 Podcast 5 GiB gate 時仍由原流程 fail-fast，本監測不代替該 gate。
- 04:53 CST 加測：約 13 分鐘內 `free_bytes` 從 16,746,147,840 降至 16,729,837,568（減少 16,310,272 bytes）；Codex sessions、Claude VM、Claude diff、Podcast raw 的配置大小沒有變。這段小幅變化不能歸因於它們，也不是長期趨勢證據。
- 監測欄位已補 `workspace_tmp_bytes`、`huggingface_cache_bytes`、`codex_runtime_cache_bytes`、`notion_update_cache_bytes`，讓下一次波動能分辨工作區暫存與可重建快取。04:53 唯讀樣本分別為 2,898,993,152／5,322,178,560／1,677,373,440／554,283,008 bytes；這些是佔用量，不代表可安全刪除量。`python3 scripts/mac-disk-watch.test.py` 3/3 通過，`--check` 及 `--no-notify` 實跑正常。
- 08:24 與 Claude 再覆核：主要長期增長源是 `~/.codex/sessions`（約 13 GiB，9 月產生），不是目前約 9.3 GiB 的 Claude VM bundle。現有樣本從 07:40 的可用 15.6 GiB 到 08:12 的 16.76 GiB，**沒有證據顯示此短窗持續下降**；先前的約 0.6 GiB Chrome 快取清理造成一次明顯回升。`tmutil listlocalsnapshots /` 和 `diskutil apfs listSnapshots /System/Volumes/Data` 都沒有可清的快照。
- 08:24 清除兩個已確認未被程序開啟的舊版 VS Code agent SDK 快取：`codex/0.142.0` 與 `claude/0.3.187`。較新版 `codex/0.146.0`、`claude/0.3.220` 保留。`df -k /System/Volumes/Data` 可用空間由 17,567,848 KiB 升至 18,082,052 KiB，實增 514,204 KiB（約 502 MiB）；舊版需要時可由 extension 重新下載。
- 監測器新增 `codex_sessions_bytes` 近 24 小時增加至少 1 GiB 的每日一次觀察告警，保留既有低於 20 GiB 與瞬間減少 2 GiB 告警，**不自動刪檔**。`python3 scripts/mac-disk-watch.test.py` 10/10 通過，`--trend` 實測顯示 `vscode_agent_cache_bytes` 減少 511,913,984 bytes、可用空間增加 520,470,528 bytes；APFS 差額不強行歸因。
- `~/.codex/sessions`、`thread_history_1.sqlite`、Claude VM、Whisper 模型、Podcast raw/witness 都保留：直接清會傷害續聊、Cowork 或轉錄。這台 Mac 目前沒有外接磁碟（`/Volumes` 只有 Macintosh HD）；若要持久再騰出數 GiB，須先有可驗證的外部目的地，才可搬移已結束且可恢復的舊對話或冷資料。不把 repo `.tmp` 的 2.3 GiB 全部當垃圾，裡面仍有課程驗收與資料快取。
- 09:36 CST 與 Claude 第二輪交叉覆核：23 筆採樣（4.76 小時）可用空間淨增 1.63 GiB，主要是既有暫存清理；排除六次 ≥0.1 GiB 的跳動後，小步合計約減 0.079 GiB。這只能證明短窗仍有緩慢耗用，不能把 4.76 小時外推成已驗日速率。此窗 Codex sessions 配置量增約 79 MiB，Claude VM 配置量不變；先前以 `find -mtime` 整檔大小推論 VM 正在快速長大已撤回。
- 目前這條活躍 Codex rollout 約 1 GiB；按 JSONL `type` 統計，其中 `compacted` 105 筆約 695 MiB、`event_msg` 約 195 MiB、`response_item` 約 81 MiB。重複上下文壓縮是長對話佔用的重要來源；續聊若無必要的大工具輸出應設回傳上限，長期須以可驗證交接後的新對話降低繼續膨脹，而不是改動仍在使用的 session 檔。
- Claude 第二輪沒有找到可在不影響對話、VM、Podcast/課程原料與轉錄能力下立即安全釋放 ≥1 GiB 的單一目標。本輪沒有再刪檔。既有 15 分鐘監測器只補 `private_tmp_bytes`，防止未來整個 `/private/tmp` 暴增卻只看到 Claude diff 子目錄；`python3 scripts/mac-disk-watch.test.py` 10/10、`--check`、`--no-notify` 均通過，首次新欄實測 7,315,456 bytes，當時可用 17.23 GiB。沒有新增第二支監測器或排程。
