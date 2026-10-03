// 每週對帳單的兩個「前一集」查找各有自己的規則，不走上一個週五 resolver（Codex R18 盤點）：
// 掃集目錄、依集號由近到遠，挑第一個「有對帳卡」或「有 scorecard JSON」的較早集，不讀 registry。
// 腳本沒有可匯出的函式，所以在複製出來的真實檔案樹裡整支跑；假 token、在查找那一步就停，不連網。
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const TOOLS = import.meta.dirname
const LIBS = ['episode-artifacts.mjs', 'disclosure-ledger.mjs', 'scorecard-sources.mjs', 'weekly-scorecard-dividend.mjs', 'official-capital-events.mjs']

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'weekly-scorecard-prior-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const podcast = path.join(base, 'repo/docs/self-media/podcast')
  // 被執行的腳本要是真實檔案：symlink 會讓 import.meta.url 走回正式樹，讀到正式資料。
  fs.mkdirSync(path.join(podcast, 'tools/lib'), { recursive: true })
  fs.copyFileSync(path.join(TOOLS, 'collect-weekly-scorecard.mjs'), path.join(podcast, 'tools/collect-weekly-scorecard.mjs'))
  for (const name of LIBS) fs.copyFileSync(path.join(TOOLS, 'lib', name), path.join(podcast, 'tools/lib', name))
  fs.mkdirSync(path.join(base, 'repo/docs/podcast'), { recursive: true })
  // 正式追蹤池在主 repo，self-media 的 CI 拿不到；寫一份最小合法表（10 欄、一檔）。
  fs.writeFileSync(path.join(base, 'repo/docs/podcast/tracking-universe.md'), [
    'universe_version: fixture-1', '',
    '| # | 代碼 | 名稱 | 來源 | 標籤 | 估值 | 狀態 | 事件 | 警訊 | 加入日 |',
    '|---|---|---|---|---|---|---|---|---|---|',
    '| 1 | 2330 | 台積電 | fixture | AI | PE | 主攻 | 法說 | 無 | 2026-01-05 |', '',
  ].join('\n'))
  fs.writeFileSync(path.join(base, 'repo/.env.local'), 'FINMIND_TOKEN=fixture-never-sent\n')
  fs.writeFileSync(path.join(podcast, 'holdings-disclosure-ledger.json'), JSON.stringify({
    states: ['持有'], events: [{ code: '2330', state: '持有', effective_date: '2026-01-05', episode: 'EP40', source: 'fixture' }],
  }))
  for (const episode of ['ep58', 'ep59', 'ep60', 'ep61']) fs.mkdirSync(path.join(podcast, episode))
  const write = (relative, text) => fs.writeFileSync(path.join(podcast, relative), text)
  const data = (episode, weekStart, end) => write(`${episode}/weekly-scorecard-${end}-data.json`, JSON.stringify({
    episode: episode.toUpperCase(), window: { week_start: weekStart, end }, generated_at_asia_taipei: `${end}T19:00:00+08:00`,
  }))
  const run = () => spawnSync(process.execPath, [path.join(podcast, 'tools/collect-weekly-scorecard.mjs'), '--episode', 'ep61'],
    { encoding: 'utf8', timeout: 20_000 })
  return { podcast, write, data, run, remove: relative => fs.rmSync(path.join(podcast, relative)) }
}

test('週報前卡查找：挑集號最近、有對帳卡的較早集（不讀 registry）；那一集沒卡就往前一集', (t) => {
  const f = fixture(t)
  assert.equal(fs.existsSync(path.join(f.podcast, 'episode-registry.json')), false, '前提：沒有 registry 也照樣查得到')
  f.write('ep58/EP58-每週對帳單-2026-09-22.html', '<html></html>')
  f.write('ep60/EP60-每週對帳單-2026-09-29.html', '<html></html>')
  let result = f.run()
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /EP60-每週對帳單-2026-09-29\.html 缺同日 scorecard data JSON/u)
  // 對照組：EP60 沒有卡，EP59 也沒有，查找要跳到 EP58，不是停在集號 −1。
  f.remove('ep60/EP60-每週對帳單-2026-09-29.html')
  result = f.run()
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /EP58-每週對帳單-2026-09-22\.html 缺同日 scorecard data JSON/u)
})

test('週報前一份對帳窗：挑集號最近、有 scorecard JSON 的較早集；partial 直接擋，不往更早的完整窗退', (t) => {
  const f = fixture(t)
  f.data('ep58', '2026-09-15', '2026-09-22')
  f.data('ep60', '2026-09-22', '2026-09-25')
  let result = f.run()
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /EP60 前一份 scorecard 不是完整 7 日窗：2026-09-22 → 2026-09-25/u)
  // 對照組：EP60 沒有 JSON，查找跳過沒資料的 EP59、落到 EP58（也做成 partial，讓它停在查找這一步）。
  f.remove('ep60/weekly-scorecard-2026-09-25-data.json')
  f.remove('ep58/weekly-scorecard-2026-09-22-data.json')
  f.data('ep58', '2026-09-16', '2026-09-22')
  result = f.run()
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /EP58 前一份 scorecard 不是完整 7 日窗：2026-09-16 → 2026-09-22/u)
})
