#!/usr/bin/env node
// check-holdings-signoff.test.mjs — witness 先行（R34 · Codex §C 指定的第一步）
//
// Calibrate 實測：持倉**零結構化 artifact**，只存在於 draft.md／research.md／rundown.md 的散文裡。
// 這解釋了 Codex R25 說的「研究候選、現股、權證、已賣／剩餘部位混在一起」——
// 它們本來就沒有分開的地方可以混。
//
// Qwen R26 判「傷害是 P0 但可控性極低，唯一 control 是人工 sign-off，不能機械化」。
// 但**「不能機械化」不等於「不留紀錄」**——視覺簽核就是把「必須人眼看」變成
// 「綁 PNG 指紋的 receipt，重 render 自動失效」。持倉用同一招：
// 簽核綁**持倉段的內容指紋**，段內任何字改了簽核就失效。
//
// Codex 指定的雙向 witness：
//   段內 mutation → BLOCK（簽核失效，因為講的持倉變了）
//   段外 mutation → PASS（改別段不該讓持倉簽核失效，否則每次修稿都要重簽 = 誤擋）
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const GATE = path.join(podcastDir, 'tools/check-holdings-signoff.mjs')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hold-test-'))

const run = (dir, extra = []) => {
  try {
    return { code: 0, out: execFileSync('node', [GATE, '--dir', dir, ...extra], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }
  } catch (e) { return { code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` } }
}

const DRAFT = (holdings) => `# EP99 稿

## §1 大盤週報

加權收 43,654.84，跌 1,195.97 點。

<!-- holdings:start -->
## §3 持倉
${holdings}
<!-- holdings:end -->

## §4 收尾

下週見。
`

const mkEp = (name, { holdings, signoff }) => {
  const d = path.join(tmp, name)
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, 'draft.md'), DRAFT(holdings))
  if (signoff) fs.writeFileSync(path.join(d, 'holdings-signoff.json'), `${JSON.stringify(signoff, null, 2)}\n`)
  return d
}

// 先建一個基準集，取得它的 section hash 當作合法簽核
const BASE_HOLDINGS = `- 緯創 3231：現股 2 張，成本 118.5，**未出場**
- 中美晶 5483：權證，已於 7/22 全數出場
- 環球晶 6488：**研究候選，未持有**`

const baseDir = mkEp('base', { holdings: BASE_HOLDINGS })
const probe = run(baseDir, ['--print-hash'])
const baseHash = (probe.out.match(/section_sha256=([0-9a-f]{64})/) ?? [])[1]

const signoff = (hash, by = '奎叔') => ({
  reviewed_at: '2026-07-26 22:00:00', reviewed_by: by,
  section_sha256: hash,
  positions: [
    { code: '3231', name: '緯創', kind: 'equity', state: 'holding' },
    { code: '5483', name: '中美晶', kind: 'warrant', state: 'exited' },
    { code: '6488', name: '環球晶', kind: 'research_candidate', state: 'not_held' },
  ],
})

const cases = [
  {
    name: '沒有簽核檔（持倉段存在但沒人確認）',
    dir: mkEp('nosign', { holdings: BASE_HOLDINGS }),
    expect: 1, match: /沒有.*簽核|holdings-signoff/,
  },
  {
    name: '合法：簽核綁對當前持倉段',
    dir: mkEp('ok', { holdings: BASE_HOLDINGS, signoff: signoff(baseHash) }),
    expect: 0, match: /PASS/,
  },
  {
    name: '段內 mutation：成本從 118.5 改成 128.5（簽核必失效）',
    dir: mkEp('inside', { holdings: BASE_HOLDINGS.replace('118.5', '128.5'), signoff: signoff(baseHash) }),
    expect: 1, match: /持倉段.*改過|section.*不符/,
  },
  {
    name: '段內 mutation：把「未持有」改成「已買進」（最危險的一種）',
    dir: mkEp('inside2', { holdings: BASE_HOLDINGS.replace('研究候選，未持有', '已買進'), signoff: signoff(baseHash) }),
    expect: 1, match: /持倉段.*改過|section.*不符/,
  },
  {
    name: '段外 mutation：改大盤段（不得讓持倉簽核失效）',
    dir: (() => {
      const d = mkEp('outside', { holdings: BASE_HOLDINGS, signoff: signoff(baseHash) })
      const f = path.join(d, 'draft.md')
      fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('下週見。', '下週見，記得看盤。'))
      return d
    })(),
    expect: 0, match: /PASS/,
  },
  {
    name: '簽核沒具名（沒人負責就不是簽核）',
    dir: mkEp('noby', { holdings: BASE_HOLDINGS, signoff: { ...signoff(baseHash), reviewed_by: '' } }),
    expect: 1, match: /具名|reviewed_by/,
  },
  {
    name: '持倉段提到的代號沒進 positions（漏列＝混在一起的入口）',
    dir: mkEp('missing', {
      holdings: `${BASE_HOLDINGS}\n- 鴻海 2317：現股 1 張`,
      signoff: signoff(baseHash),
    }),
    expect: 1, match: /2317|沒列進|未登記/,
  },
  {
    name: '沒有持倉段（該集不談持倉）→ 不適用不是失敗',
    dir: (() => {
      const d = path.join(tmp, 'nosection'); fs.mkdirSync(d, { recursive: true })
      fs.writeFileSync(path.join(d, 'draft.md'), '# EP98\n\n## §1 大盤\n\n只講大盤。\n')
      return d
    })(),
    expect: 0, match: /不適用|沒有持倉段/,
  },
]

console.log('=== 持倉簽核 gate · witness 測試 ===\n')
if (!baseHash) console.log('⚠ 取不到基準 section hash（gate 還不支援 --print-hash）\n')
let fail = 0
for (const c of cases) {
  const r = run(c.dir)
  const ok = r.code === c.expect && c.match.test(r.out)
  console.log(`${ok ? '✅' : '❌'} ${c.name}`)
  if (!ok) {
    console.log(`   期望 exit ${c.expect} 得 ${r.code}｜訊息符合：${c.match.test(r.out)}`)
    console.log(`   輸出：${r.out.trim().split('\n').slice(0, 2).join(' / ')}`)
    fail += 1
  }
}
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${cases.length - fail}/${cases.length} 通過`)
if (fail) { console.error('FAIL'); process.exit(1) }
console.log('PASS')
