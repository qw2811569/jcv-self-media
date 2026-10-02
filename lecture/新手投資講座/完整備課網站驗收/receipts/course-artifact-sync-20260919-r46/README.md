> **SUPERSEDED 2026-09-19（同日稍後）**：本檔記錄的是**先前那一輪** session 裡 Artifact 原生工具不存在、因而 BLOCKED 的狀態。
> 之後的 session 裡原生工具可用，**同步已實際完成**：Version 54 → **Version 55**，四路 readback 去 wrapper 後逐 byte 等於本機來源。
> 現行結果看 `06-sync-receipt.md`（人讀）與 `05-sync-receipt.json`（機器讀）。下面保留當時的原始紀錄，不刪改。

# course-artifact-sync-20260919-r46 — BLOCKED

**Outcome: not synced.** The native Artifact tool does not exist in this session, so no read,
no publish, and no four-way readback were performed. Nothing was published through any
substitute channel, and the local source was not modified.

## Target
- long URL: https://claude.ai/code/artifact/145917dc-6c65-412d-a76b-b6b77d9a988a
- short URL: https://claude.ai/artifact/3WjbBEXSTA64UWSrJWL1Qm

## Local source (unchanged)
- path: `/Users/chenkuichen/app/test/docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html`
- bytes: **2212478**
- sha256: `3a234320e928cab2c74daee3f6b1af7b8ea0d520b4ab50cc6c9bb8630f000340`
- mtime: 2026-09-19T13:21:10+0800

## Evidence of tool absence
`00-toolsearch-probe.txt` — four ToolSearch probes. Exact-name selection
(`select:Artifact,ArtifactCheck,ArtifactData,ArtifactComments`) returned
`No matching deferred tools found`; three keyword sweeps returned only Claude Docs /
Notion / Google Drive / harness tools. The names `Artifact`, `ArtifactComments`,
`ArtifactData`, `ArtifactCheck` appear in this session only inside Agent-type
tool-exclusion lists ("All tools except Agent, Artifact, …") — a mention in prose,
not a callable tool.

## What was NOT used as evidence
`01-docs-read-attempt-raw.json` records one `mcp__claude_ai_Claude_Docs__read` call
against the artifact id, which returned `{"verdict":"deny","reason":"access"}`.
Per `feedback_artifact_tool_may_be_absent_and_docs_deny_is_not_evidence`, a Claude Docs
deny on an artifact id is a **type mismatch** — Docs and Artifacts are different object
spaces. It says nothing about whether the artifact exists, what version it is on, or
what it contains. It is filed for completeness with evidentiary weight **none**.

## Unreported by design
- current version (expected 54): **not observed**
- new version / version id: **none created**
- four-way readback bytes/SHA: **not collected**
- byte-equality: **not determined**

## To unblock
Re-run in a session that exposes the native Artifact tool. Local source is ready and
unmodified at the path and hash above.
