#!/usr/bin/env node
// ⚠ 2026-08-05：本檔從 portfolio-dashboard 搬過來。原本掃 `docs/research/<topic>/`，
// 那是產品 repo 的舊結構；corpus 已依 owner 裁定遷來本 repo 的
// `stock-reports/<report_id>/corpus/`，pathspec 一併改指新結構。
// 搬家沒改 pathspec 的話，下面那條「找不到就拒絕給綠燈」的防呆會擋住——實測擋到了。
// @ts-check
//
// Gate：bridge 產出物必須是從 tracked 的那一份 verify_report 產生的。
//
// **名字刻意不叫 freshness gate**（Codex review #937）：它守不住「report 對
// 它的輸入是新的」——B 形狀的 `artifact_hashes` 只有 key 沒有相對路徑，
// 六個 report input **一個都重算不了**。叫它 freshness 而印「全部一致」
// 是 overclaim；D1 說證據型態要匹配 claim 型態，名字也是 claim 的一部分。
//
// ## 為什麼需要（2026-07-31 實證三次）
//
// 這些 JSON 是 `verify_models*.py` / `build_premium_bridge*.py` 的產出物，
// 而那兩支需要 `openpyxl` + `formulas`，**CI 裝不起**（也不該為了 lint 裝）。
// 所以「跑 generator 再 `git diff --exit-code`」這個標準做法在這裡用不了。
//
// 那天發生的：
//   1. tracked `verify_report.json` 是舊產物（dates 6 vs current 7），
//      而 bridge 照樣 exit 0 收下它
//   2. restack 之後同一 class 復發第二次
//   3. artifact 裡存了本機絕對路徑，換一個 worktree 重生就是 diff
//
// 前兩件的共同形狀是：**bridge 宣告它從某份 report 產生，而那份 report
// 已經不是 tracked 的那一份了**。這個不需要 `formulas` 也驗得出來——
// 只要 sha256。
//
// ## 這支驗什麼
//
// 1. **bridge ↔ report 交叉引用**：bridge 的 `input_manifest.verify_report_sha256`
//    必須等於 tracked `verify_report.json` 的 sha256。
//    重生了 report 卻沒重生 bridge（或反過來）就會紅。
// 2. **self-describing manifest**：report 的 `provenance.validator_inputs`
//    是 `相對路徑 -> sha256`，逐份重算比對。
//
// ## 這支**不**驗什麼（明講，不要假裝）
//
// - 數值正確性。那要真的跑 generator，CI 做不到。
// - `artifact_hashes` 只有 key 沒有路徑的那一種（B 的形狀）——
//   JS 側無從得知 `workbook_sha256` 指哪個檔。這類會被**列出來**
//   而不是靜默通過；要真正驗它得先讓 producer 改存 relpath→hash
//   （C 的 `validator_inputs` 就是那個形狀）。

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export const REPORT_PATHSPEC = Object.freeze([
  'stock-reports/*/corpus/pipeline/verify_report.json',
  'stock-reports/**/corpus/pipeline/verify_report.json',
])

/** @param {string} file */
function sha256Of(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

/**
 * 一份 report 的檢查結果。
 * @typedef {{ file: string, checked: number, problems: string[], unverifiable: string[] }} ReportAudit
 */

/**
 * 驗一份 report 與它旁邊的 bridge。
 * @param {string} reportFile repo 相對路徑
 * @param {string[]} siblingFiles 同一個 pipeline 目錄下的其他 tracked JSON
 * @param {string} [repoRelative] 查 legacy 名單時用的 repo 相對路徑。
 *   測試的 fixture 住在 tmpdir，`reportFile` 是絕對路徑，對不上名單裡的 key；
 *   production 兩者相同，所以預設就是 `reportFile`。
 * @returns {ReportAudit}
 */
export function auditReport(reportFile, siblingFiles, repoRelative = reportFile) {
  /** @type {string[]} */
  const problems = []
  /** @type {string[]} */
  const unverifiable = []
  let checked = 0

  /** @type {any} */
  let report
  try {
    report = JSON.parse(readFileSync(reportFile, 'utf8'))
  } catch (error) {
    return {
      file: reportFile,
      checked: 0,
      problems: [`讀不到／不是合法 JSON：${error}`],
      unverifiable: [],
    }
  }

  // --- 1. self-describing manifest（相對路徑 -> sha256）---------------------
  const manifest = report?.provenance?.validator_inputs
  if (manifest && typeof manifest === 'object') {
    const entries = Object.entries(manifest)
    if (entries.length === 0) {
      // `validator_inputs: {}` 會 zero-iteration 通過——那是 vacuous pass
      // （Codex review #937）。宣告了 manifest 就不能是空的。
      problems.push('provenance.validator_inputs 是空的 —— 宣告了卻沒有任何輸入')
    }
    for (const [relPath, declared] of entries) {
      checked += 1
      // manifest 的路徑是**產出物裡的資料**，不是可信輸入。直接拿去讀等於
      // 讓被檢查的一方指定要讀哪個檔——絕對路徑、`..`、symlink 都要擋，
      // 這也是本 PR 自己的 D5（產出物不得依賴 ambient environment）。
      if (path.isAbsolute(relPath) || relPath.split('/').includes('..')) {
        problems.push(`宣告的輸入不是 repo 相對路徑：${relPath}`)
        continue
      }
      let actual
      try {
        const resolved = path.resolve(relPath)
        if (!resolved.startsWith(path.resolve('.') + path.sep)) {
          problems.push(`宣告的輸入指到 repo 外：${relPath}`)
          continue
        }
        if (realpathSync(resolved) !== resolved) {
          problems.push(`宣告的輸入是 symlink：${relPath}`)
          continue
        }
        actual = sha256Of(relPath)
      } catch {
        problems.push(`宣告的輸入不存在：${relPath}`)
        continue
      }
      if (actual !== declared) {
        problems.push(`${relPath} 的 sha256 與 report 宣告的不符 —— report 是舊產物`)
      }
    }
  } else if (report?.input_freshness?.artifact_hashes) {
    // key 有、路徑沒有 → 這一份的 manifest 驗不了。列出來，不要假裝驗過。
    unverifiable.push(
      `${reportFile}: artifact_hashes 只有 key 沒有相對路徑，JS 側無從重算` +
        `（producer 要改存 relpath→hash，如 provenance.validator_inputs）`
    )
  } else if (LEGACY_REPORTS_WITHOUT_MANIFEST.has(repoRelative)) {
    // 這道 contract 上線**之前**就存在的產出物。它們的 verifier 當年沒有寫
    // manifest，而它們是歸檔的凍結歷史——重跑會覆寫被歸檔的東西
    // （見 `stock-reports/2026-07-19-wafer-silicon-sector/corpus/pipeline/_archived.py`）。
    // 對它們判紅等於要求「修改凍結的歷史」，所以列為 unverifiable。
    unverifiable.push(`${reportFile}: 這道 contract 上線前的產出物，沒有 manifest 可比`)
  } else {
    // 不在名單上又沒有 manifest = 新產出物繞過了契約。這條要紅。
    problems.push(
      `${reportFile}: 既沒有 provenance.validator_inputs 也沒有 artifact_hashes。` +
        '新的 verifier 一定要寫 manifest；若這是契約上線前的歷史產物，' +
        '把它加進 LEGACY_REPORTS_WITHOUT_MANIFEST 並在 PR 裡說明為什麼不能重生。'
    )
  }

  // --- 2. bridge ↔ report 交叉引用 -----------------------------------------
  const reportHash = sha256Of(reportFile)
  let sawBridge = false
  for (const sibling of siblingFiles) {
    /** @type {any} */
    let doc
    try {
      doc = JSON.parse(readFileSync(sibling, 'utf8'))
    } catch {
      continue
    }
    const nested = doc?.input_manifest?.verify_report_sha256
    const topLevel = doc?.verify_report_sha256
    if (typeof nested === 'string' && typeof topLevel === 'string' && nested !== topLevel) {
      sawBridge = true
      checked += 1
      problems.push(`${sibling} 的 top-level 與 input_manifest.verify_report_sha256 互相衝突`)
      continue
    }
    const declared = typeof nested === 'string' ? nested : topLevel
    if (typeof declared !== 'string') continue
    sawBridge = true
    checked += 1
    if (declared !== reportHash) {
      problems.push(
        `${sibling} 宣告的 verify_report_sha256 不等於 tracked ${reportFile} 的 sha256` +
          ` —— 兩者其中一份沒有跟著重生`
      )
    }
  }
  if (!sawBridge) {
    unverifiable.push(`${reportFile}: 同目錄找不到宣告 verify_report_sha256 的 bridge 產出物`)
  }

  return { file: reportFile, checked, problems, unverifiable }
}

/**
 * 這道 contract 上線前就存在、且**不該被重生**的 verify_report。
 *
 * 為什麼需要這份名單而不是「沒有 manifest 就當驗不了」：後者會讓任何新的
 * verifier 只要不寫 manifest 就靜默豁免，gate 等於不存在。
 *
 * 目前只有一筆：矽晶圓那批（2026-Q3 歸檔）。它的 pipeline 現在預設拒絕執行
 * （`pipeline/_archived.py`，exit 2），因為跑起來會覆寫已進版控的凍結產物。
 * 也就是說「重跑它產生 manifest」這件事本身就違反歸檔的定位。
 *
 * 新增一筆之前先問：這份真的不能重生嗎？能重生就去重生，別放進來。
 * @type {ReadonlySet<string>}
 */
const LEGACY_REPORTS_WITHOUT_MANIFEST = new Set([
  'stock-reports/2026-07-19-wafer-silicon-sector/corpus/pipeline/verify_report.json',
])

/** @param {readonly string[]} pathspec */
async function gitLsFiles(pathspec) {
  const { stdout } = await execFileAsync('git', ['ls-files', '-z', ...pathspec])
  return [...new Set(stdout.split('\0').filter(Boolean))].sort()
}

export async function trackedReports() {
  return gitLsFiles(REPORT_PATHSPEC)
}

async function main() {
  // research 目錄本身不在 = 不是這個 repo，或 pathspec 打錯。
  // 那種時候給綠燈跟「掃過而且乾淨」無法區分。
  const anyResearch = await gitLsFiles(['stock-reports/'])
  if (anyResearch.length === 0) {
    console.error('check-research-artifact-consistency: git 找不到 stock-reports/ —— 拒絕給綠燈')
    process.exitCode = 1
    return
  }

  const reports = await trackedReports()
  if (reports.length === 0) {
    // 合法狀態（還沒有任何 pipeline 產出物），但要講出來——
    // 不能跟「驗了 N 份都乾淨」印一樣的東西。
    console.log('check-research-artifact-consistency: 版控中尚無 verify_report.json（0 份受檢）')
    return
  }

  let bad = 0
  let totalChecked = 0
  /** @type {string[]} */
  const allUnverifiable = []

  for (const report of reports) {
    const dir = path.posix.dirname(report)
    const siblings = (await gitLsFiles([`${dir}/*.json`])).filter((f) => f !== report)
    const audit = auditReport(report, siblings)
    totalChecked += audit.checked
    allUnverifiable.push(...audit.unverifiable)
    if (audit.problems.length === 0) continue
    bad += 1
    console.error(`check-research-artifact-consistency: ${report}`)
    for (const problem of audit.problems) console.error(`  ✗ ${problem}`)
    console.error('')
  }

  for (const note of allUnverifiable) {
    console.log(`[check-research-artifact-consistency] KNOWN GAP: ${note}`)
  }

  if (bad > 0) {
    console.error(
      `${bad}/${reports.length} 份 verify_report 與它宣告的輸入對不上。` +
        '請用當前的 verifier 重跑，再跑一次 bridge，然後 commit 兩份的 diff。'
    )
    process.exitCode = 1
    return
  }

  if (totalChecked === 0) {
    // 一項都沒比對卻印「通過」，跟 gate 不存在沒有差別。
    // 真實會走到這裡的形狀：所有 bridge 都不再宣告 `verify_report_sha256`
    // ——那時每一份 report 都變成 unverifiable，而 `bad` 仍是 0。
    console.error(
      'check-research-artifact-consistency: 掃到 ' +
        `${reports.length} 份 report，卻一項都沒有實際比對到。` +
        '這不是「乾淨」，是這道 gate 對現況完全沒有效力——先確認 bridge 還有沒有在宣告 verify_report_sha256。'
    )
    process.exitCode = 1
    return
  }

  console.log(
    `check-research-artifact-consistency: ${reports.length} 份 report、` +
      `${totalChecked} 項比對通過（bridge↔report 交叉引用 + report 宣告的輸入逐檔 sha256）` +
      (allUnverifiable.length > 0
        ? `（另有 ${allUnverifiable.length} 項無法驗證，見上方 KNOWN GAP）`
        : '')
  )
}

/**
 * 直接執行還是被 import？realpath 比對，理由同 `check-research-reviews.mjs`
 * （percent-encoding + symlink 兩層陷阱，比錯會讓 main() 不跑而 exit 0）。
 * @returns {boolean}
 */
function isDirectRun() {
  if (!process.argv[1]) return false
  const self = fileURLToPath(import.meta.url)
  try {
    return realpathSync(self) === realpathSync(process.argv[1])
  } catch {
    try {
      return path.resolve(self) === path.resolve(process.argv[1])
    } catch {
      return true
    }
  }
}

if (isDirectRun()) {
  await main()
}
