// `check-research-artifact-consistency` 的測試。
//
// 這支 gate 守的是 2026-07-31 咬了我兩次的形狀：**tracked 的 verify_report
// 已經重生，而 bridge 還指著舊的那一份**（或反過來）。第一次手修，restack
// 之後同一 class 又復發——手修不算關閉一個 class（鐵律 16 · D6）。
//
// fixture 在 tmpdir 生成，不進版控：壞 fixture 進版控會被 gate 自己掃到而恆紅，
// 於是得開排除清單，而排除清單就是繞過 gate 的現成後門。

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path, { join } from 'node:path'
import { after as afterAll, before as beforeAll, describe, it } from 'node:test'

import { expect } from '../expect.mjs'

import {
  REPORT_PATHSPEC,
  auditReport,
  trackedReports,
} from '../../scripts/check-research-artifact-consistency.mjs'

const REPO = process.cwd()

/** @type {string} */
let dir

const sha = (text) => createHash('sha256').update(text).digest('hex')

function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(value, null, 1))
  return file
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'artifact-consistency-'))
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('check-research-artifact-consistency', () => {
  it('bridge 指向的 report sha 對不上時要紅（2026-07-31 的真實形狀）', () => {
    const report = writeJson(join(dir, 'a/pipeline/verify_report.json'), {
      input_freshness: { artifact_hashes: {} },
    })
    const bridge = writeJson(join(dir, 'a/pipeline/premium_bridge.json'), {
      input_manifest: { verify_report_sha256: '0'.repeat(64) },
    })

    const audit = auditReport(report, [bridge])

    expect(audit.problems.join(' '), '沒抓到 bridge 指著舊 report').toMatch(/verify_report_sha256/)
    expect(audit.problems).toHaveLength(1)
  })

  it('bridge 指向正確的 report sha 時不得誤報', () => {
    // 少了這條，上面那條可以靠「恆報錯」通過——那是另一種假綠。
    const reportBody = { input_freshness: { artifact_hashes: {} } }
    const report = writeJson(join(dir, 'b/pipeline/verify_report.json'), reportBody)
    const bridge = writeJson(join(dir, 'b/pipeline/premium_bridge.json'), {
      input_manifest: { verify_report_sha256: sha(JSON.stringify(reportBody, null, 1)) },
    })

    const audit = auditReport(report, [bridge])

    expect(audit.problems, `誤報：${audit.problems.join('; ')}`).toEqual([])
    expect(audit.checked).toBeGreaterThan(0)
  })

  it('ASE 的 top-level verify_report_sha256 也要被辨識', () => {
    const reportBody = { input_freshness: { artifact_hashes: {} } }
    const report = writeJson(join(dir, 'top-level/pipeline/verify_report.json'), reportBody)
    const bridge = writeJson(join(dir, 'top-level/pipeline/premium_bridge.json'), {
      verify_report_sha256: sha(JSON.stringify(reportBody, null, 1)),
    })

    const audit = auditReport(report, [bridge])

    expect(audit.problems, `誤報：${audit.problems.join('; ')}`).toEqual([])
    expect(audit.unverifiable.join(' ')).not.toMatch(/找不到.*bridge/)
  })

  it('top-level 與 input_manifest 的 report sha 衝突時要紅', () => {
    const report = writeJson(join(dir, 'conflict/pipeline/verify_report.json'), {})
    const bridge = writeJson(join(dir, 'conflict/pipeline/premium_bridge.json'), {
      verify_report_sha256: 'a'.repeat(64),
      input_manifest: { verify_report_sha256: 'b'.repeat(64) },
    })

    const audit = auditReport(report, [bridge])

    expect(audit.problems.join(' ')).toMatch(/互相衝突/)
  })

  it('provenance.validator_inputs 的每一份都逐一比對', () => {
    const inputRel = 'package.json' // 用 repo 內真實存在的檔當輸入
    const report = writeJson(join(dir, 'c/pipeline/verify_report.json'), {
      provenance: { validator_inputs: { [inputRel]: '0'.repeat(64) } },
    })

    const audit = auditReport(report, [])

    expect(audit.problems.join(' ')).toMatch(/package\.json.*不符/)
  })

  it('宣告的輸入檔不存在時要紅，不是靜默跳過', () => {
    // 靜默跳過＝驗 0 份也會綠＝vacuous pass。
    const report = writeJson(join(dir, 'd/pipeline/verify_report.json'), {
      provenance: { validator_inputs: { 'no/such/file.md': '0'.repeat(64) } },
    })

    const audit = auditReport(report, [])

    expect(audit.problems.join(' ')).toMatch(/宣告的輸入不存在/)
  })

  it('manifest 是空的要紅（zero-iteration 是 vacuous pass）', () => {
    // Codex review #937：`validator_inputs: {}` 會讓迴圈一圈都不跑而通過。
    const report = writeJson(join(dir, 'g/pipeline/verify_report.json'), {
      provenance: { validator_inputs: {} },
    })

    const audit = auditReport(report, [])

    expect(audit.problems.join(' ')).toMatch(/是空的/)
  })

  it('manifest 指到 repo 外或用絕對路徑要紅', () => {
    // manifest 的路徑是**產出物裡的資料**，不是可信輸入。直接拿去讀等於
    // 讓被檢查的一方指定要讀哪個檔——這也違反本 repo 自己的 D5。
    for (const [bad, label] of [
      ['/etc/passwd', '絕對路徑'],
      ['../../../etc/passwd', '目錄穿越'],
    ]) {
      const report = writeJson(join(dir, `h-${label}/pipeline/verify_report.json`), {
        provenance: { validator_inputs: { [bad]: '0'.repeat(64) } },
      })
      const audit = auditReport(report, [])
      expect(audit.problems.join(' '), `${label} 沒被擋下`).toMatch(
        /不是 repo 相對路徑|指到 repo 外/
      )
    }
  })

  it('沒有任何 manifest、又不在 legacy 名單上的 report 要紅', () => {
    const report = writeJson(join(dir, 'e/pipeline/verify_report.json'), { formula_parity: 'PASS' })

    const audit = auditReport(report, [])

    expect(audit.problems.join(' ')).toMatch(
      /既沒有 provenance\.validator_inputs 也沒有 artifact_hashes/
    )
  })

  it('驗不了的 manifest 要列進 unverifiable，不是靜默通過', () => {
    // B 的形狀：`artifact_hashes` 只有 key 沒有相對路徑。JS 側無從重算。
    // 誠實的做法是講出來——假裝驗過比沒驗更糟（鐵律 16 · D1）。
    const report = writeJson(join(dir, 'f/pipeline/verify_report.json'), {
      input_freshness: { artifact_hashes: { workbook_sha256: 'abc' } },
    })

    const audit = auditReport(report, [])

    expect(audit.problems, '不該當成錯誤').toEqual([])
    expect(audit.unverifiable.join(' ')).toMatch(/只有 key 沒有相對路徑/)
  })

  it('manifest 指到 symlink 要紅（整段 guard 拿掉時 9/9 全綠）', () => {
    // manifest 的路徑是**產出物裡的資料**，不是可信輸入。讓被檢查的一方指定
    // 要讀哪個檔，等於它可以把 sha256 指向一個內容受它控制的 symlink target。
    // 窮舉 sweep：把 symlink guard 整段刪掉，9/9 測試全綠——沒人守著。
    const dir = mkdtempSync(join(tmpdir(), 'artifact-consistency-symlink-'))
    try {
      const real = join(dir, 'real.md')
      writeFileSync(real, 'real\n')
      const link = join(dir, 'link.md')
      symlinkSync(real, link)

      const report = writeJson(join(dir, 'verify_report.json'), {
        provenance: { validator_inputs: { 'link.md': sha('real\n') } },
      })

      const previous = process.cwd()
      process.chdir(dir)
      try {
        const audit = auditReport('verify_report.json', [])
        expect(audit.problems.join(' '), 'symlink 被當成一般檔案接受了').toMatch(/symlink/)
      } finally {
        process.chdir(previous)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('legacy 名單上的 report 列為 unverifiable，不是紅', () => {
    // 窮舉 sweep 抓到的擋路 finding：#921 版控中的 wafer-silicon report 正是
    // 「沒有 manifest」這個形狀，而它的 pipeline 現在預設拒絕執行
    // （跑起來會覆寫被歸檔的凍結產物）。判它紅等於要求修改凍結的歷史，
    // 而且會讓 #937 一合、main 的 verify-local 就紅在一支跟改動無關的 gate 上。
    const legacy = 'stock-reports/2026-07-19-wafer-silicon-sector/corpus/pipeline/verify_report.json'
    const file = writeJson(join(dir, 'legacy/verify_report.json'), { 6488: { ok: true } })

    const audit = auditReport(file, [], legacy)

    expect(audit.problems, `legacy report 被判紅：${audit.problems.join(' / ')}`).toEqual([])
    expect(audit.unverifiable.join(' ')).toMatch(/contract 上線前的產出物/)
  })

  it('legacy 名單是白名單不是萬用豁免：名單外的同樣形狀仍然紅', () => {
    // 沒有這一條，「沒有 manifest 就當驗不了」會讓任何新 verifier 只要不寫
    // manifest 就靜默豁免——gate 等於不存在。
    const file = writeJson(join(dir, 'not-legacy/verify_report.json'), { 6488: { ok: true } })

    const audit = auditReport(file, [], 'stock-reports/brand-new/corpus/pipeline/verify_report.json')

    expect(audit.problems.join(' ')).toMatch(/既沒有 provenance.validator_inputs/)
    expect(audit.problems.join(' '), '訊息要教人怎麼辦').toMatch(/LEGACY_REPORTS_WITHOUT_MANIFEST/)
  })

  it('CLI：有問題時 exit code 必須非零，不能只印字', () => {
    // sweep 抓到：拿掉 `process.exitCode = 1` 之後它照樣印同一段錯誤卻回 rc=0，
    // 9/9 測試全綠——因為沒有任何一條測試看過 exit code。
    const repo = mkdtempSync(join(tmpdir(), 'artifact-consistency-cli-'))
    try {
      execFileSync('git', ['init', '-q'], { cwd: repo })
      mkdirSync(join(repo, 'scripts'), { recursive: true })
      writeFileSync(
        join(repo, 'scripts/check-research-artifact-consistency.mjs'),
        execFileSync('cat', [join(REPO, 'research/scripts/check-research-artifact-consistency.mjs')], {
          encoding: 'utf8',
        })
      )
      const reportDir = join(repo, 'stock-reports/topic/corpus/pipeline')
      mkdirSync(reportDir, { recursive: true })
      writeJson(join(reportDir, 'verify_report.json'), {
        provenance: { validator_inputs: { 'stock-reports/topic/corpus/pipeline/missing.md': sha('x') } },
      })
      execFileSync('git', ['add', '-A'], { cwd: repo })

      let status = 0
      let output = ''
      try {
        output = execFileSync(
          process.execPath,
          ['scripts/check-research-artifact-consistency.mjs'],
          { cwd: repo, encoding: 'utf8' }
        )
      } catch (error) {
        status = error.status
        output = `${String(error.stdout ?? '')}\n${String(error.stderr ?? '')}`
      }

      expect(status, `印了錯誤卻回 0：\n${output}`).not.toBe(0)
      expect(output).toMatch(/不存在/)
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
  })

  it('CLI：一項都沒比對到就不能說「通過」', () => {
    // sweep 抓到的 vacuous pass：所有 bridge 都不再宣告 verify_report_sha256 時，
    // 每份 report 都變 unverifiable、`bad` 仍是 0 → 印「通過」exit 0。
    // 那跟 gate 不存在沒有差別。
    const repo = mkdtempSync(join(tmpdir(), 'artifact-consistency-vacuous-'))
    try {
      execFileSync('git', ['init', '-q'], { cwd: repo })
      mkdirSync(join(repo, 'scripts'), { recursive: true })
      writeFileSync(
        join(repo, 'scripts/check-research-artifact-consistency.mjs'),
        execFileSync('cat', [join(REPO, 'research/scripts/check-research-artifact-consistency.mjs')], {
          encoding: 'utf8',
        })
      )
      // 唯一一份 report 是 legacy（沒 manifest，不紅）而且同目錄沒有 bridge
      // → `bad` 是 0、`totalChecked` 也是 0。舊版會印「通過」並 exit 0。
      const reportDir = join(repo, 'stock-reports/2026-07-19-wafer-silicon-sector/corpus/pipeline')
      mkdirSync(reportDir, { recursive: true })
      writeJson(join(reportDir, 'verify_report.json'), { 6488: { ok: true } })
      // report 本身已讓 `stock-reports/` 非空，不另造無關 seed。
      execFileSync('git', ['add', '-A'], { cwd: repo })

      let status = 0
      let output = ''
      try {
        output = execFileSync(
          process.execPath,
          ['scripts/check-research-artifact-consistency.mjs'],
          { cwd: repo, encoding: 'utf8' }
        )
      } catch (error) {
        status = error.status
        output = `${String(error.stdout ?? '')}\n${String(error.stderr ?? '')}`
      }

      expect(status, `一項都沒比對卻回 0：\n${output}`).not.toBe(0)
      expect(output).toMatch(/一項都沒有實際比對到/)
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
  })

  it('CLI：透過 symlink 呼叫時 main() 仍然要跑（run-guard 退化 = 靜默 rc=0）', () => {
    // 窮舉 sweep：把 `isDirectRun()` 退回 naive 字串比對之後，`main()` 完全不跑、
    // gate 靜默 rc=0，9/9 測試仍全綠——**這道 gate 可以被無聲關掉而沒有人知道**。
    //
    // symlink 是最現實的觸發：`node node_modules/.bin/foo` 之類的呼叫路徑就是這樣。
    // 這條測試造一個壞 fixture，然後**經由 symlink** 呼叫 gate：只要 main() 有跑，
    // 它就該非零退出。main() 沒跑的話會是安靜的 rc=0，測試紅。
    const repo = mkdtempSync(join(tmpdir(), 'artifact-consistency-symlinkrun-'))
    try {
      execFileSync('git', ['init', '-q'], { cwd: repo })
      mkdirSync(join(repo, 'scripts'), { recursive: true })
      const real = join(repo, 'scripts/check-research-artifact-consistency.mjs')
      writeFileSync(
        real,
        execFileSync('cat', [join(REPO, 'research/scripts/check-research-artifact-consistency.mjs')], {
          encoding: 'utf8',
        })
      )
      const via = join(repo, 'scripts/via-symlink.mjs')
      symlinkSync(real, via)

      const reportDir = join(repo, 'stock-reports/topic/corpus/pipeline')
      mkdirSync(reportDir, { recursive: true })
      writeJson(join(reportDir, 'verify_report.json'), {
        provenance: { validator_inputs: { 'stock-reports/topic/corpus/pipeline/missing.md': sha('x') } },
      })
      execFileSync('git', ['add', '-A'], { cwd: repo })

      let status = 0
      let output = ''
      try {
        output = execFileSync(process.execPath, ['scripts/via-symlink.mjs'], {
          cwd: repo,
          encoding: 'utf8',
        })
      } catch (error) {
        status = error.status
        output = `${String(error.stdout ?? '')}\n${String(error.stderr ?? '')}`
      }

      expect(status, `經由 symlink 呼叫時 main() 沒跑（安靜的 rc=0）：\n${output}`).not.toBe(0)
      expect(output).toMatch(/不存在/)
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
  })

  it('掛在 verify:research 上，且掃描範圍涵蓋 legacy corpus', async () => {
    const pkg = JSON.parse(execFileSync('cat', [join(REPO, 'package.json')], { encoding: 'utf8' }))
    expect(pkg.scripts['check:research-artifact-consistency']).toBe(
      'node research/scripts/check-research-artifact-consistency.mjs'
    )
    expect(
      pkg.scripts['verify:research'],
      'gate 存在但沒接上研究檢查鏈＝本機與 CI 都不會跑到'
    ).toContain('npm run check:research-artifact-consistency')

    // 歸檔不等於退出守備範圍；新家必須仍在 corpus pathspec 裡。
    expect(REPORT_PATHSPEC).toContain('stock-reports/*/corpus/pipeline/verify_report.json')

    // 驗**實際掃到什麼**，不只驗 pathspec 字串在不在——
    // 在 return 加個 filter 就能讓上面那條仍綠而實際掃不到。
    const found = await trackedReports()
    expect(found.length, '掃描集合是空的＝pathspec 壞了').toBeGreaterThan(0)
    expect(found).toContain(
      'stock-reports/2026-07-19-wafer-silicon-sector/corpus/pipeline/verify_report.json'
    )
  })
})
