# EP50 下週族群風向｜Codex × Claude R14 最終互審

VERDICT: APPROVE

日期：2026-08-31（Asia/Taipei）

## 核准範圍

- EP50 下週族群風向四張公開卡與公開投影。
- hybrid Q1–Q4 契約、freeze、font integrity、source／renderer／pixel binding。
- R9–R13 找出的 renderer、FontFace、audit、role mapping、path alias、provenance 與 legacy compatibility 防繞過。

## Final evidence

- 公開 HTML／PNG1–4／card-data／shot 七個 SHA-256 與核准基準 exact。
- source alignment hostile：59/59 PASS，fail／skipped／todo=0。
- freeze hostile：64/64 PASS。
- font integrity hostile：8/8 PASS。
- hybrid selection：9/9 PASS。
- 完整 card QA population：30/30 PASS，fail／skipped／todo=0。
- EP50 production card QA：3 scopes／13 cards PASS。
- EP50 source alignment：8 sources／3 HTML／renderer／13 PNG pixels exact PASS。
- forecast contracts：7/7；published snapshot：7 calls／7 review／4 PNG exact。
- EP49 legacy receipt readonly verify PASS；只對 gate-owned `deliverables.json` gap 顯示 informational，不放過其他 source drift。
- `git diff --check` PASS。

## R14 mutation witness

- 真 git fixture 證明 production 讀到 `HEAD=retrospective` 且 `working=retrospective`，不是 head-null 假綠。
- 故意刪除 working-mode 條件：58 PASS／1 FAIL，精準由新 regression test 攔下。
- 故意刪除整個 downgrade guard：58 PASS／1 FAIL，精準由既有 HEAD-retrospective→working-plain test 攔下。
- 移除 git commit oracle 或把 working 降級，測試都會紅；guard 本身有牙。
- 全部 probe 後 production `check-card-source-alignment.mjs` SHA-256 仍為 `046191f9a66af0780ebe10fdac3c1c917f952a3e60fae82af506714d5b86004a`。

## 公開成品 hashes

```text
HTML      b7f550735c2dec8c7b05d1085652762ebb3fe47dbbdeb0dbdf74368cbd34fa2b
PNG1      09ce0113f2e61d1a68ebdbab40d0710d8dee803e588bd7a9e84cb924a5fc9ab6
PNG2      31da39623d10b997a68058a9ccf2866b116b97a7e804867413bb4efd8ba53bf7
PNG3      2f134f89028801df8b6dcb3b475b8abfcc7dd70d19c7d6e0c5534d749898a999
PNG4      cb1b6cd5b5b05d322a1f5ad2408c81838f882ef0ae866c8d87c44a93b9011538
card-data 5079bb423ff054ebb1dca5474465c9bc92339b009b37a8c4d3bb90c4866b8ae5
shot      e9dfaf498609c615e1d3b67b6d8d77eaa4f354d1ecb45a92f26b4d8e47972785
```

## Scores

- 公開成品安全：10/10
- gate 架構完整性：10/10
- 回歸與可反證證據：10/10

註：R14 另指出 shorts 線的 `shorts-policy.json` 尚未納入版控；它不在本次 EP50 圖卡／gate 原子提交範圍，沒有被混入本次核准。
