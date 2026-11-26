// Gate：reviews.md 進版控前的衛生檢查。
//
// 為什麼存在（2026-07-30）：PLAYBOOK 紀律 #1 規定三方對抗全文進版控，
// 但那條規則只是 prose。實證它會漏——innolux 的 reviews.md 進版控時帶了
// 兩處 `/Users/<user>/.../venv/bin/python`，而寫規則的人自己的掃描清單裡
// 根本沒有「本機絕對路徑」這個 pattern。規則沒有 gate 就會被違反。
//
// 假憑證 fixture 一律在測試裡就地組出來、不寫成完整字面值也不落檔：
// 一個看起來像真 token 的字串進了版控，secret scanner 會叫，而且沒人分得出真假。

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

import { expect } from '../expect.mjs'

import { MAX_BYTES, scanReviewLog, trackedReviewLogs } from '../../scripts/check-research-reviews.mjs'

const REPO = process.cwd()
const SCRIPT = path.join(REPO, 'research/scripts/check-research-reviews.mjs')

describe('scanReviewLog', () => {
  it('抓得到本機絕對路徑（實際洩過的那一類）', () => {
    const text = [
      '# 審修軌跡',
      '- 依指定命令重跑成功：/Users/someone/app/test/.tmp/venv/bin/python build.py',
    ].join('\n')

    const findings = scanReviewLog(text)
    expect(findings.map((f) => f.pattern)).toContain('local-abs-path')
    expect(findings.find((f) => f.pattern === 'local-abs-path')?.line).toBe(2)
  })

  it('抓得到家目錄路徑——包含比 Desktop 敏感得多的那些', () => {
    // 第一版只列 Desktop/Documents/Downloads/Library：擋掉最不敏感的四個、
    // 漏掉最敏感的四個（Qwen review R7）。allowlist 思維用在這裡是反的。
    for (const sample of ['~/Desktop/report.pdf', '~/.ssh/id_rsa', '~/.aws/credentials', '~/.config/gh/hosts.yml']) {
      expect(scanReviewLog(`- 見 ${sample}\n`).map((f) => f.pattern), sample).toContain('home-shortcut')
    }
  })

  it('抓得到 Unix 系統路徑與 Windows 路徑', () => {
    expect(scanReviewLog('跑 /tmp/venv/bin/python build.py\n').map((f) => f.pattern)).toContain('unix-abs-path')
    expect(scanReviewLog('產物在 /var/folders/9d/T/out.json\n').map((f) => f.pattern)).toContain('unix-abs-path')
    expect(scanReviewLog('C:\\Users\\bob\\project\\x.py\n').map((f) => f.pattern)).toContain('windows-abs-path')
  })

  it('repo 相對的 .tmp/ 不算本機路徑', () => {
    // `.tmp/` 前面沒有 `/`，是 repo 相對路徑，review log 裡大量出現。
    // 誤報會讓這道 gate 被關掉。
    expect(scanReviewLog('底稿在 .tmp/ase-review/reviews.md\n')).toEqual([])
  })

  it('URL 裡的 /etc/ 與 /home/ 不算本機路徑，但 URL 裡的憑證仍要抓', () => {
    // 路徑類 pattern 先把 URL 拿掉再比；憑證類不能——URL 帶 token 正是最典型的洩漏。
    expect(scanReviewLog('來源 https://example.com/etc/page\n')).toEqual([])
    expect(scanReviewLog('來源 https://example.com/home/john/post\n')).toEqual([])
    expect(
      scanReviewLog(`https://api.example.com/v1?token=sk-ant-${'A'.repeat(20)}\n`).map((f) => f.pattern),
    ).toContain('anthropic-key')
  })

  it('URL 後面沒有空白時，不得把相鄰的本機路徑一起吞掉', () => {
    // Codex review R18：原本用 `https?://\S+` 剝 URL，一路吃到下一個空白為止，
    // 於是這一行整段被當成 URL 消掉，`/Users/...` 完全掃不到。
    expect(scanReviewLog('來源 https://example.com)/Users/alice/.ssh/id_rsa\n').map((f) => f.pattern)).toEqual([
      'local-abs-path',
    ])
    // markdown 連結後面接路徑是這個形狀最常見的來源
    expect(scanReviewLog('見 [doc](https://example.com/x)/home/bob/secret\n').map((f) => f.pattern)).toEqual([
      'local-abs-path',
    ])
  })

  it('URL 後面接句讀再接路徑同樣要抓', () => {
    // Codex review R19：只擋括號／引號不夠，`,` `;` 與全形句讀都會出現。
    for (const punctuation of [',', ';', '，', '。', '、', '；', '：']) {
      expect(
        scanReviewLog(`來源 https://example.com${punctuation}/Users/alice/.ssh/id_rsa\n`).map((f) => f.pattern),
        `URL 後接 ${punctuation} 時漏掉本機路徑`,
      ).toEqual(['local-abs-path'])
    }
  })

  it('本專案的 secret 環境變數帶值要抓，只提變數名不算', () => {
    // Codex review R19：這幾個沒有可辨識前綴，只能靠變數名。
    expect(scanReviewLog('FINMIND_TOKEN=abc123def456\n').map((f) => f.pattern)).toEqual([
      'env-secret-assignment',
    ])
    expect(scanReviewLog('CRON_SECRET: s3cr3tvalue\n').map((f) => f.pattern)).toEqual([
      'env-secret-assignment',
    ])
    // 反向：只提到變數名（沒有值）是正常的文件敘述，不得誤報
    expect(scanReviewLog('請在 .env.local 設定 FINMIND_TOKEN 這個環境變數\n')).toEqual([])
  })

  it('抓得到各類憑證 pattern', () => {
    // 前綴與長度分開組，避免版控裡出現完整的 token 形狀。
    const fixtures = [
      ['anthropic-key', `sk-ant-${'A'.repeat(24)}`],
      ['github-token', `ghp_${'B'.repeat(24)}`],
      ['vercel-blob', `vercel_blob_${'C'.repeat(24)}`],
      ['google-key', `AIza${'D'.repeat(35)}`],
      ['aws-key', `AKIA${'E'.repeat(16)}`],
      ['private-key', '-----BEGIN RSA PRIVATE KEY-----'],
      ['bearer', `Bearer ${'F'.repeat(24)}`],
    ]
    for (const [pattern, sample] of fixtures) {
      const findings = scanReviewLog(`curl -H "x: ${sample}" https://example.com\n`)
      expect(findings.map((f) => f.pattern), `${pattern} 沒被抓到`).toContain(pattern)
    }
  })

  it('超過 size budget 要報，且是整檔層級不是某一行', () => {
    const huge = 'a'.repeat(MAX_BYTES + 1)
    const findings = scanReviewLog(huge)
    const size = findings.find((f) => f.pattern === 'size-budget')
    expect(size).toBeDefined()
    expect(size?.line, 'size 是整檔屬性，不該掛在某一行上').toBe(0)
  })

  it('乾淨的 review log 零 finding（不得誤報）', () => {
    // 少了這條，一個「恆報錯」的實作也能讓上面全部通過。
    // 這裡刻意放會誤觸粗糙 regex 的東西：相對路徑、公開 URL、看起來像 key 的短字串。
    const clean = [
      '# 日月光 3711 · 三方審修軌跡',
      '',
      '## Round 1 · Codex · 2026-07-20（星期一）',
      '- 重跑：`python3 docs/research/ase-3711/pipeline/verify_models.py`',
      '- 來源：https://www.aseglobal.com/press-room-ch/ 與 https://mops.twse.com.tw/',
      '- 變數名 sk-ant 只是提到、AKIA 不成形、Bearer 後面沒東西',
      '- 路徑用 repo 相對：`docs/research/ase-3711/pipeline/sources.jsonl:8`',
    ].join('\n')

    expect(scanReviewLog(clean), `誤報：${JSON.stringify(scanReviewLog(clean))}`).toEqual([])
  })

  it('同一行有多個 pattern 時各自回報', () => {
    const text = `跑 /Users/x/a/b.py 並帶 Bearer ${'G'.repeat(24)}\n`
    const names = scanReviewLog(text).map((f) => f.pattern)
    expect(names).toContain('local-abs-path')
    expect(names).toContain('bearer')
  })
})

describe('CLI 與接線', () => {
  it('stock-reports/ 不存在時拒絕給綠燈', () => {
    // 「不在這個 repo」跟「掃過而且乾淨」不能給同一種結果。
    const dir = mkdtempSync(path.join(tmpdir(), 'reviews-gate-'))
    try {
      execFileSync('git', ['init', '-q'], { cwd: dir })
      writeFileSync(path.join(dir, 'readme.md'), '# elsewhere\n')
      execFileSync('git', ['add', '-A'], { cwd: dir })

      let exitCode = 0
      let stderr = ''
      try {
        execFileSync(process.execPath, [SCRIPT], { cwd: dir, encoding: 'utf8' })
      } catch (error) {
        exitCode = error.status
        stderr = String(error.stderr ?? '')
      }
      expect(exitCode).not.toBe(0)
      expect(stderr).toMatch(/找不到 stock-reports/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('本 repo 跑得過，且輸出講清楚掃了幾份', () => {
    const out = execFileSync(process.execPath, [SCRIPT], { cwd: REPO, encoding: 'utf8' })
    // 兩種合法輸出：有 reviews.md 全乾淨，或還沒有任何 reviews.md。
    // 兩者必須長得不一樣——否則 pathspec 壞掉會偽裝成「全乾淨」。
    expect(out).toMatch(/份 reviews\.md 全部乾淨|尚無 reviews\.md（0 份受檢）/)
  })

  it('路徑含空白時 main() 仍然要跑（run-guard 不得 vacuous pass）', () => {
    // `import.meta.url === \`file://${process.argv[1]}\`` 在路徑含空白／CJK 時永不相等
    // ——import.meta.url 會 percent-encode，字串拼接不會。main() 不跑而 exit 0＝假綠，
    // 正是這支 gate 自己在罵的那種訊號（Qwen review R7 · P2）。
    const dir = mkdtempSync(path.join(tmpdir(), 'reviews gate 空白-'))
    try {
      const copied = path.join(dir, 'check-research-reviews.mjs')
      writeFileSync(copied, readFileSync(SCRIPT, 'utf8'))
      execFileSync('git', ['init', '-q'], { cwd: dir })
      writeFileSync(path.join(dir, 'readme.md'), '# no research dir\n')
      execFileSync('git', ['add', '-A'], { cwd: dir })

      let exitCode = 0
      try {
        execFileSync(process.execPath, [copied], { cwd: dir, encoding: 'utf8' })
      } catch (error) {
        exitCode = error.status
      }
      // main() 真的跑到了，才會因為「找不到 stock-reports/」而非零離開。
      // 若 run-guard 壞掉，這裡會拿到 exit 0。
      expect(exitCode, 'run-guard 在含空白的路徑下沒讓 main() 跑起來').not.toBe(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('trackedReviewLogs 只回 reviews.md', async () => {
    const files = await trackedReviewLogs()
    expect(files.every((f) => f.endsWith('/reviews.md'))).toBe(true)
  })

  it('掛在 verify:research 上', () => {
    const pkg = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'))
    expect(pkg.scripts['check:research-reviews']).toBe('node research/scripts/check-research-reviews.mjs')
    expect(
      pkg.scripts['verify:research'],
      'gate 存在但沒接上研究檢查鏈＝本機與 CI 都不會跑到',
    ).toContain('check:research-reviews')
  })
})
