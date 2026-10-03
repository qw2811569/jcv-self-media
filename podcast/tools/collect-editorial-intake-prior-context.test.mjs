// priorContextReceipts 的契約（R17 用 codebase-memory 呼叫圖盤點時找到的另一個前集查找）：
// 只挑已上架、集號早於本集的集數，依集號排序；同集型取最近一集。跟上一個週五 resolver 不同，所以釘住它自己的行為。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { priorContextReceipts } from './collect-editorial-intake.mjs'

const row = (episode, air_date, slot_type, status = 'published') => ({ episode, air_date, slot_type, status })
function fixture(t, episodes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prior-context-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'episode-registry.json'), JSON.stringify({ episodes }))
  for (const key of Object.keys(episodes)) {
    fs.mkdirSync(path.join(dir, key))
    fs.writeFileSync(path.join(dir, key, `${key}-逐字稿.md`), `# ${key}\n`)
  }
  const contract = { episode: 62, episodeArg: 'ep62', slotType: 'fri', sources: { episodeRegistry: { path: path.join(dir, 'episode-registry.json') } } }
  return () => priorContextReceipts({ podcastDir: dir, contract }).map(({ role, episode }) => `${role}:${episode}`)
}

test('上一個週五還沒上架：同集型參考往前取最近一集已上架的週五，並照實標 role', (t) => {
  const run = fixture(t, {
    ep58: row(58, '2026-09-25', 'fri'), ep59: row(59, '2026-09-30', 'wed'),
    ep60: row(60, '2026-10-02', 'fri', 'in_production'), ep61: row(61, '2026-10-07', 'wed'), ep62: row(62, '2026-10-09', 'fri', 'in_production'),
  })
  assert.deepEqual(run(), ['previous_episode:EP61', 'previous_episode:EP59', 'previous_same_format:EP58'])
})

test('同一天兩集已上架的週五：依集號取，registry 列順序反過來結果相同', (t) => {
  const base = { ep58: row(58, '2026-10-02', 'fri'), ep60: row(60, '2026-10-02', 'fri'), ep61: row(61, '2026-10-07', 'wed'), ep62: row(62, '2026-10-09', 'fri', 'in_production') }
  const forward = fixture(t, base)()
  const reversed = fixture(t, Object.fromEntries(Object.entries(base).reverse()))()
  assert.deepEqual(forward, reversed)
  // 同集型選到集號較大的 EP60；它的逐字稿已列在 previous_episode，同一檔不重複列。EP58 不會出現。
  assert.deepEqual(forward, ['previous_episode:EP61', 'previous_episode:EP60'])
})
