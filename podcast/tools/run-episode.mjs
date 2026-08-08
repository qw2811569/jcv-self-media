#!/usr/bin/env node
// 單集製作的**唯一入口**。
//
// 為什麼有這支：EP42 跑得很順，EP44 又從頭摸索一次——因為流程只活在
// PLAYBOOK 散文、checklist 的 11 步表、以及「上一集的稿長什麼樣」裡面。
// 每開一集就要有人重新翻、重新試參數（--episode 要 44 還是 ep44、
// collect-market-pack 要 --week、check-scoring-population 傳路徑不是集號），
// 這些全是「輸出由輸入完全決定、而且一定會再跑」的東西。
// CLAUDE.md 鐵律 15：那種東西要做成一支可重跑指令並接上入口，不是每次派人照散文操作。
//
// 用法：
//   node tools/run-episode.mjs ep44 --slot fri            # 跑到底，遇到要判斷的停下來
//   node tools/run-episode.mjs ep44 --slot fri --status   # 只印進度，不動任何東西
//
// 這支**不寫稿、不做卡、不決定內容**——那些需要判斷，機器不該假裝會。
// 它做的是：把機械步驟按正確順序跑完、把每一步的 gate 結果印出來、
// 在需要人的地方明確停住並說出「現在該做什麼」。

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const ep = argv.find((a) => /^ep\d+$/.test(a))
const slotArg = argv.indexOf('--slot')
const slot = slotArg >= 0 ? argv[slotArg + 1] : null
const statusOnly = argv.includes('--status')

if (!ep || !['wed', 'fri'].includes(slot)) {
  console.error('用法：node tools/run-episode.mjs ep<N> --slot wed|fri [--status]')
  process.exit(2)
}
const epNum = Number(ep.slice(2))
const epDir = path.join(podcastDir, ep)

const run = (script, args, { optional = false } = {}) => {
  try {
    const out = execFileSync('node', [path.join(podcastDir, 'tools', script), ...args], {
      cwd: podcastDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PATH: `/opt/homebrew/bin:${process.env.PATH}` }, // ffmpeg 不在 sandbox PATH
    })
    return { ok: true, out: out.trim() }
  } catch (e) {
    return { ok: false, out: `${e.stdout ?? ''}${e.stderr ?? ''}`.trim(), optional }
  }
}

const exists = (rel) => fs.existsSync(path.join(epDir, rel))
const line = (icon, label, detail) => console.log(`${icon} ${label}${detail ? `\n     ${detail.split('\n').slice(0, 3).join('\n     ')}` : ''}`)

// ── 步驟表：機械的自己跑，要判斷的標 human ────────────────────
// 每一步的 `need` 是它的前置產物；`human` 說明為什麼機器不能代勞。
const STEPS = [
  {
    id: 'manifest',
    label: '交付 manifest（含段落契約）',
    check: () => exists('deliverables.json'),
    make: () => {
      const tpl = JSON.parse(fs.readFileSync(path.join(podcastDir, `tools/ep-deliverables.${slot}.template.json`), 'utf8'))
      tpl.episode = epNum
      tpl.slot = slot
      fs.mkdirSync(epDir, { recursive: true })
      fs.writeFileSync(path.join(epDir, 'deliverables.json'), `${JSON.stringify(tpl, null, 2)}\n`)
      return '已從 template 建立（記得填 exception 五欄與圖卡實檔名）'
    },
  },
  {
    id: 'definition-lock',
    label: '定義鎖定（SOP 步驟 1 · BLOCK 級）',
    check: () => exists('definition-lock.json'),
    human: '母體、評分窗、尺要三方對齊後才鎖。範本欄位見 tools/definition-lock.template.json，母體 codes 一律從 ep<N-2>/published-calls.json 機械讀出，不要人工重打。',
    gate: () => run('check-definition-lock.mjs', [ep]),
  },
  {
    id: 'market-pack',
    label: '大盤 pack（兩型第一段都要用）',
    check: () => exists('market-pack.json'),
    cmd: ['collect-market-pack.mjs', ['--episode', ep, '--week', '<該週任一日 YYYY-MM-DD>']],
    human: '需要 --week 指定該週任一日；產出 draft 後跑 check-market-pack.mjs 通過才 rename 成 market-pack.json。',
  },
  {
    id: 'reveal',
    label: '開獎資料（fri）',
    only: 'fri',
    check: () => exists('reveal-scan-contract.json') && exists('reveal-daily.json'),
    human: 'reveal-scan-contract.json 要逐檔抓官方收盤與除權息（TWSE STOCK_DAY／TPEx tradingStock／MI_INDEX 報酬指數），沒有 collector，是 research 階段的活。有了它再跑 collect-reveal-daily.mjs。',
    gate: () => run('check-ep-return-basis.mjs', ['--scan', `${ep}/reveal-scan-contract.json`, '--footer', 'TWSE STOCK_DAY,TWSE TWT49U,TWSE MI_INDEX']),
  },
  {
    id: 'verdicts',
    label: '開獎判定（fri）',
    only: 'fri',
    check: () => exists('verdicts.computed.json') && exists('scoring-population.json'),
    cmd: ['compute-verdicts.mjs', [ep, '--write']],
    human: 'compute-verdicts 需要本集目錄先放「要開獎的那批契約」（＝上上集發的）當 forecast-contracts.json；算完 verdicts 後步驟 6 才換成本集新發的契約。同一個檔名在一集裡先後裝兩批東西，這是既有設計。',
    gate: () => run('check-scoring-population.mjs', [`${ep}/scoring-population.json`]),
  },
  {
    id: 'scan',
    label: '下週榜掃描（fri）',
    only: 'fri',
    check: () => exists('biaotai-scan.json'),
    cmd: ['../tools/scan_biaotai.py', []],
    note: `python3 tools/scan_biaotai.py --episode ${epNum} --week-start <一> --week-end <五> --price-start <前一個五>  ⚠ --episode 吃純數字 ${epNum}，不是 ${ep}`,
  },
  {
    id: 'cards',
    label: '四卡（HTML＋PNG）',
    check: () => fs.existsSync(path.join(epDir, slot === 'fri' ? '下週族群風向' : '')),
    human: '版型走系列 LOCK，不得 solo 拆版。卡面數字一律從 JSON 讀不得手打；③④ 沒訊號就留空，不准為版面湊檔。',
    gate: () => run('check-card-qa.mjs', [ep]),
  },
  {
    id: 'freeze',
    label: '凍結 issuance snapshot（SOP 5）',
    check: () => exists('published-calls.json'),
    cmd: ['freeze-published-calls.mjs', [ep]],
    note: '⚠ 順序是 出卡 → freeze → check-card-source-alignment --record。反過來做的話 published-calls 會變成「新出現、沒被 receipt 涵蓋的資料源」。',
    gate: () => run('verify-published-calls.mjs', [ep]),
  },
  {
    id: 'contracts',
    label: '契約補齊（SOP 6）',
    check: () => exists('forecast-contracts.json') && exists('frozen-calls.json'),
    human: '本集新發的每一檔都要事前判定尺。② 格突破型 invalidation 一律 sustained_n_of_window（不是 any_window），門檻用發卡週高 +2% 緩衝。',
    gate: () => run('check-forecast-contracts.mjs', [ep]),
  },
  {
    id: 'scripts',
    label: '四件稿',
    check: () => exists('draft.md') && exists('research.md') && exists('rundown.md') && exists('title-and-description.md'),
    human: `段落主題有契約（manifest.segment_contract）：${slot === 'fri' ? '①大盤週報＋行事曆 ②開獎＋下週趨勢 ③持倉' : '①大盤週報 ②追蹤名單＋專題 ③持倉概況'}。寫完跑 lint-deliverable。`,
  },
  {
    id: 'receipts',
    label: '三份 receipt（視覺／製程／備份）',
    check: () => exists('visual-signoff.json') && exists('card-process-receipt.json'),
    human: 'visual-signoff 要真的逐張開圖看過才簽，簽名寫實際看圖的人。奎叔沒看過就不准出現他的名字。',
  },
]

console.log(`=== ${ep.toUpperCase()} · slot=${slot} ===\n`)
let blocked = null
for (const step of STEPS) {
  if (step.only && step.only !== slot) continue
  const done = step.check()
  if (done) {
    let detail = ''
    if (step.gate) {
      const g = step.gate()
      detail = g.out.split('\n').slice(-2).join('\n')
      line(g.ok ? '✅' : '❌', step.label, detail)
      if (!g.ok && !blocked) blocked = step
      continue
    }
    line('✅', step.label)
    continue
  }
  if (statusOnly) { line('⬜', step.label); continue }
  if (step.make) { line('🔧', step.label, step.make()); continue }
  line('⬜', step.label, [step.note, step.human && `需要判斷：${step.human}`, step.cmd && `指令：node tools/${step.cmd[0]} ${step.cmd[1].join(' ')}`].filter(Boolean).join('\n'))
  if (!blocked) blocked = step
}

console.log('')
const total = run('ep-deliverables.check-all.mjs', [ep, '--slot', slot])
console.log(total.out.split('\n').filter((l) => /^(FAIL|PASS|📌)/.test(l)).join('\n'))
if (blocked) {
  console.log(`\n👉 下一步卡在：${blocked.label}`)
  if (blocked.human) console.log(`   ${blocked.human}`)
}
