以下都是 preexisting（既有規則），不是本輪發現；來源 repo 為 `qw2811569/jcv-self-media`，基底完整 commit 為 `e972970bd6859c0caf38d7168270cf744f89cd28`。

| 來源 | 範圍與完整 SHA-256 |
| --- | --- |
| `research/docs/harness-evolution/final-design.md` §4／§7 | 固定題目、角色、判準與停損；`5d8558e3bb441bc390a94f2390ff20362823b69f268d45354557d38b287ec675` |
| `research/docs/harness-evolution/portable-design.md` §3 | 候選卡、必交欄位、相容與未驗邊界；`c4bf8d1b7f6547a942ef77b2c88005a42b94afcdba1d278627599f59cd55e4c9` |
| `research/PLAYBOOK.md` | 原件、口徑、來源准入、未知、審查等既有護欄；`2894f87b067ddc17cfbf15fcacd2adf4fe782a24f001bc18f80d002f93d54e6a` |
| `RESEARCH.md` | 既有研究與交付要求；`862025cbfce303a84600946c91e5f994028f9890d0379994bd9072ded706a5d1` |
| `.claude/skills/sector-deep-dive/SKILL.md` | 現行技能要求；`aef18db6db8f6d77402e4f9b178bb0f39a71a92aab3a597fff63b9c698b58c36` |

[追加裁定](rebuild-authorization.json) 明文允許重建遺失封存、改用持久保管與累計六百分鐘取代舊三百分鐘／八小時窗口；[連線裁定](service-recheck-authorization.json) 只允許最多兩次額外非內容控制。第一次原設定控制成功，沒有使用第二次；其他判準及研究規則不改。各角色實際模型沿 RS-12 裁定用 Claude Sonnet 5.5，語意評分角色仍是未寫變體的 Codex。

[最後續跑裁定](continuation-authorization.json) 允許再一次無計分、無 pages 驗收，並將計分作答重跑與 dry-run 分開；最後仍未讀完全文，所以停止，未加跑。第二輪複審共2輪、這是最後追加。
