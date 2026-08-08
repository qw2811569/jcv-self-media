# Research artifact reproducibility

ASE 3711 與群創 3481 的 canonical producer runtime 是 **CPython 3.9.6**。repo root 的 `.python-version` 釘住 interpreter；`requirements.in` 記 direct dependency 與最後已驗 transitive closure；`requirements.lock.txt` 另釘每個 distribution hash。

## 乾淨環境

先用 pyenv、asdf、uv 或系統套件取得 CPython 3.9.6，再從 repo root 執行：

```bash
python3 --version
python3 research/scripts/bootstrap_research_env.py .venv-research
.venv-research/bin/python research/scripts/rebuild_research_artifacts.py --topic all --check
npm run verify:research
```

第一行必須輸出 `Python 3.9.6`；bootstrap 版本不符會 `REFUSE`。第一次把舊產物轉成新 canonical format 時，拿掉 `--check` 重生並 review diff；提交後一律用 `--check` 驗證 byte-idempotence。

## 平台邊界

`numpy==2.0.2`、`scipy==1.13.1`、`regex==2026.1.15` 含 native code，所以「版本 pin」本身不等於任何平台都能建。lock 使用 `--only-binary :all:` 並列 distribution hashes：有相容 CPython 3.9 wheel 才安裝，沒有就 fail closed，不會臨時拿 compiler 重建出另一套 bytes。

本包驗收平台是 macOS arm64。要新增其他平台，應在該平台以同一 lock 跑完整 producer 與雙-root SHA 驗收；沒有相容 wheel 時，新增獨立 platform lock 或釘 digest 的 OCI image。不得移除 `--only-binary` 來把本機編譯當成相同環境。

## 決定性邊界

`openpyxl` 會把目前時間寫入 core properties 與每個 ZIP entry。兩支 workbook builder 儲存後都走 `deterministic_xlsx.py`：固定 created/modified、排序 entry、固定 ZIP metadata，並用 `ZIP_STORED` 排除 zlib 版本造成的壓縮 byte 差異。這不只固定 `docProps`；也明確固定寫入層。

兩個 topic 的 producer 原始輸入已縮成實際 consumer 讀取的 snapshot，放在各自 `pipeline/raw/`。`raw-inputs.lock.json` 記 SHA-256、byte length、consumer 與 FinMind dataset/query 口徑；tracked snapshot 是 byte-canonical 恢復來源，日後重新打 API 屬於資料刷新，不能假定 provider 修訂後仍 byte-identical。
