import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { fridayTarget, runBiaotaiPreview } from './podcast-biaotai-preview.mjs'
import { readCompletePreview } from './lib/biaotai-preview-complete.mjs'

// 假 scanner：成功時照真 scan_biaotai 的順序先寫 JSON 再寫 markdown；name 讓兩次產出可分辨。
const writeOutputs = (args, { md = true, name = '瑞昱' } = {}) => {
  const out = args[args.indexOf('--output-dir') + 1]
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(path.join(out, 'biaotai-scan.json'), `{"main_ranking":[{"name":"${name}"}]}\n`)
  if (md) fs.writeFileSync(path.join(out, 'biaotai-scan.md'), `| ${name} |\n`)
}
const generations = (root, ep) => {
  const dir = path.join(root, ep, 'biaotai-preview', 'generations')
  return fs.existsSync(dir) ? fs.readdirSync(dir) : []
}
const readPair = (root, ep) => {
  const preview = readCompletePreview(root, ep)
  return preview && [preview.scan.main_ranking[0].name, fs.readFileSync(path.join(root, preview.mdRel), 'utf8')]
}
const tempRoot = (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-preview-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

test('上週五休市就往前一天找基期；成功即停，成功後才標完成', (t) => {
  const root = tempRoot(t)
  const calls = []
  const spawn = (_cmd, args) => {
    const start = args[args.indexOf('--price-start') + 1]
    calls.push(start)
    if (start === '2026-09-24') writeOutputs(args)
    return { status: start === '2026-09-24' ? 0 : 2, stdout: '', stderr: 'ABORT: 價格窗缺目標交易日' }
  }
  const result = runBiaotaiPreview(root, { episodeArg: 'ep60', slotType: 'fri', airDate: '2026-10-02' }, { spawn })
  assert.equal(result.status, 'PREVIEW_WRITTEN')
  assert.ok(readCompletePreview(root, 'ep60'), '成功要留完成標記')
  assert.deepEqual(calls, ['2026-09-25', '2026-09-24'])
  assert.equal(result.price_start, '2026-09-24')
})

test('資料還沒齊：三個基期都失敗回 PREVIEW_NOT_READY，帶最後一行原因；失敗的 generation 都清掉', (t) => {
  const root = tempRoot(t)
  const spawn = () => ({ status: 2, stdout: '', stderr: 'ABORT: 2026-10-02(Fri) 法人資料未完整涵蓋上市與上櫃' })
  const result = runBiaotaiPreview(root, { episodeArg: 'ep60', slotType: 'fri', airDate: '2026-10-02' }, { spawn })
  assert.equal(result.status, 'PREVIEW_NOT_READY')
  assert.match(result.reason, /法人資料未完整/u)
  assert.deepEqual(generations(root, 'ep60'), [])
})

test('不寫正式歷史：一定帶 --no-history-write 與 --no-policy-ledger-write，每次嘗試輸出到自己的 generation', (t) => {
  const root = tempRoot(t)
  const seen = []
  const spawn = (_cmd, args) => { seen.push(args); return { status: 2 } }
  runBiaotaiPreview(root, { episodeArg: 'ep61', slotType: 'fri', airDate: '2026-10-09' }, { spawn })
  assert.equal(seen.length, 3)
  for (const args of seen) {
    assert.ok(args.includes('--no-history-write'))
    assert.ok(args.includes('--no-policy-ledger-write'))
    assert.match(args[args.indexOf('--output-dir') + 1], new RegExp(`^${root}/ep61/biaotai-preview/generations/g\\d{13}-\\d+-[0-9a-f]{8}$`, 'u'))
    assert.equal(args[args.indexOf('--week-start') + 1], '2026-10-05')
  }
  assert.equal(new Set(seen.map((args) => args[args.indexOf('--output-dir') + 1])).size, 3, '三次嘗試三個不同目錄')
  assert.equal(runBiaotaiPreview(root, { episodeArg: 'ep61', slotType: 'wed', airDate: '2026-10-07' }, { spawn }).status, 'NOT_FRIDAY')
})

test('只有今天是週五集才跑', () => {
  assert.equal(fridayTarget('/nonexistent', new Date('2026-10-02T09:00:00Z')), null)
})

// Codex R10 H2＋R11 last-good：scanner 寫完 JSON、寫 markdown 前失敗，三次都失敗。半套不能變成完成，
// 但上一份完整版也不能因此作廢（R10 版先撤標記，失敗後連舊的完整版都讀不到）。
test('scanner 寫出 JSON 後失敗：回 PREVIEW_NOT_READY；上一份完整版原樣可讀，半套的 generation 清掉', (t) => {
  const root = tempRoot(t)
  const target = { episodeArg: 'ep62', slotType: 'fri', airDate: '2026-10-09' }
  const ok = (_cmd, args) => { writeOutputs(args, { name: '瑞昱' }); return { status: 0 } }
  assert.equal(runBiaotaiPreview(root, target, { spawn: ok }).status, 'PREVIEW_WRITTEN')
  const before = readCompletePreview(root, 'ep62')
  const spawn = (_cmd, args) => { writeOutputs(args, { md: false, name: '聯發科' }); return { status: 1, stdout: '', stderr: 'EIO markdown' } }
  assert.equal(runBiaotaiPreview(root, target, { spawn }).status, 'PREVIEW_NOT_READY')
  assert.deepEqual(readPair(root, 'ep62'), ['瑞昱', '| 瑞昱 |\n'])
  assert.equal(readCompletePreview(root, 'ep62').marker.generation, before.marker.generation)
  assert.deepEqual(generations(root, 'ep62'), [before.marker.generation])
})

// Codex R11 H2：A 的子程序寫好兩檔、還沒退出時，B 整輪跑完。舊版兩者共用目錄，B 的 JSON 蓋掉 A 的，
// A 成功後對「當下」兩檔標完成＝替 JSON B＋markdown A 背書。現在各寫各的 generation，誰發布都是成對的。
for (const [label, bStatus, expected] of [
  ['B 失敗', 1, '瑞昱'],
  ['B 成功（A 較晚發布，A 勝）', 0, '瑞昱'],
]) {
  test(`R11 H2 交錯：A 寫完未退出時 ${label}，讀到的兩檔永遠出自同一次成功`, (t) => {
    const root = tempRoot(t)
    const target = { episodeArg: 'ep62', slotType: 'fri', airDate: '2026-10-09' }
    let bResult = null
    const a = (_cmd, args) => {
      writeOutputs(args, { name: '瑞昱' })
      bResult = runBiaotaiPreview(root, target, { spawn: (_c, bArgs) => {
        writeOutputs(bArgs, { name: '聯發科', md: bStatus === 0 })
        return { status: bStatus, stdout: '', stderr: 'EIO markdown' }
      } })
      return { status: 0 }
    }
    assert.equal(runBiaotaiPreview(root, target, { spawn: a }).status, 'PREVIEW_WRITTEN')
    assert.equal(bResult.status, bStatus === 0 ? 'PREVIEW_WRITTEN' : 'PREVIEW_NOT_READY')
    assert.deepEqual(readPair(root, 'ep62'), [expected, `| ${expected} |\n`])
  })
}

test('scanner 回成功但 markdown 沒寫出：不標完成', (t) => {
  const root = tempRoot(t)
  const spawn = (_cmd, args) => { writeOutputs(args, { md: false }); return { status: 0 } }
  const result = runBiaotaiPreview(root, { episodeArg: 'ep62', slotType: 'fri', airDate: '2026-10-09' }, { spawn })
  assert.equal(result.status, 'PREVIEW_NOT_READY')
  assert.equal(readCompletePreview(root, 'ep62'), null)
})
