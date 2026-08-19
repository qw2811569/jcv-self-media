import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const scratch = mkdtempSync(path.join(tmpdir(), 'card-source-alignment-'))
test.after(() => rmSync(scratch, { recursive: true, force: true }))

function write(file, content) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

function run(script, episode, ...args) {
  return execFileSync(process.execPath, [script, episode, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

test('新系列 renderer 只讓含該系列的 receipt 失效，不誤傷歷史集', () => {
  const podcast = path.join(scratch, 'podcast')
  const tools = path.join(podcast, 'tools')
  const script = path.join(tools, 'check-card-source-alignment.mjs')
  mkdirSync(tools, { recursive: true })
  copyFileSync(path.join(here, 'check-card-source-alignment.mjs'), script)

  const weeklyRenderer = path.join(tools, 'render-weekly-taiwan-watch.mjs')
  write(weeklyRenderer, 'export const version = 1\n')
  write(path.join(tools, 'lib', 'weekly-taiwan-watch.mjs'), 'export const version = 1\n')
  write(path.join(tools, 'lib', 'weekly-taiwan-watch-render.mjs'), 'export const version = 1\n')

  const sourcePng = path.resolve(here, '../ep42/財報開獎/thumb-EP42-財報開獎-01-封面.png')
  const legacy = path.join(podcast, 'ep41')
  write(path.join(legacy, 'market-pack.json'), '{}\n')
  copyFileSync(sourcePng, path.join(legacy, 'card.png'))
  run(script, 'ep41', '--record')
  const legacyReceipt = JSON.parse(readFileSync(path.join(legacy, 'card-render-receipt.json'), 'utf8'))
  assert.equal(legacyReceipt.render_fingerprint.shared.some((item) => item.includes('weekly-taiwan-watch')), false)

  write(weeklyRenderer, 'export const version = 2\n')
  assert.match(run(script, 'ep41'), /PASS: 卡圖綁定/)

  const weekly = path.join(podcast, 'ep46', '每週台股大小事')
  write(path.join(weekly, 'calendar-feed.json'), '{}\n')
  write(path.join(weekly, 'calendar.json'), '{}\n')
  write(path.join(weekly, 'editorial.json'), '{}\n')
  write(path.join(weekly, 'card-data.json'), '{}\n')
  write(path.join(weekly, 'card.html'), '<!doctype html>\n')
  write(path.join(weekly, 'shot.mjs'), 'export const version = 1\n')
  copyFileSync(sourcePng, path.join(weekly, 'card.png'))
  run(script, 'ep46', '--record')
  const weeklyReceipt = JSON.parse(readFileSync(path.join(podcast, 'ep46', 'card-render-receipt.json'), 'utf8'))
  assert.equal(weeklyReceipt.render_fingerprint.shared.some((item) => item.includes('weekly-taiwan-watch')), true)
  assert.equal(Object.hasOwn(weeklyReceipt.source_hashes, '每週台股大小事/calendar-feed.json'), true)

  write(weeklyRenderer, 'export const version = 3\n')
  assert.throws(
    () => run(script, 'ep46'),
    (error) => /renderer 指紋變了/.test(`${error.stderr}`),
  )
})

test('沒有 RGBA decoder 時 record 必須中止且不得留下 bytes fallback receipt', () => {
  const podcast = path.join(scratch, 'no-decoder', 'podcast')
  const tools = path.join(podcast, 'tools')
  const script = path.join(tools, 'check-card-source-alignment.mjs')
  mkdirSync(tools, { recursive: true })
  copyFileSync(path.join(here, 'check-card-source-alignment.mjs'), script)
  const episode = path.join(podcast, 'ep46')
  write(path.join(episode, 'market-pack.json'), '{}\n')
  copyFileSync(
    path.resolve(here, '../ep42/財報開獎/thumb-EP42-財報開獎-01-封面.png'),
    path.join(episode, 'card.png'),
  )
  assert.throws(
    () => execFileSync(process.execPath, [script, 'ep46', '--record'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: '/definitely-no-decoders' },
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
    (error) => /不能退化成檔案 bytes/.test(`${error.stderr}`),
  )
  assert.equal(existsSync(path.join(episode, 'card-render-receipt.json')), false)
})

test('舊 receipt 的 file_bytes_fallback 不能在 verify 階段冒充像素證明', () => {
  const podcast = path.join(scratch, 'bytes-fallback', 'podcast')
  const tools = path.join(podcast, 'tools')
  const script = path.join(tools, 'check-card-source-alignment.mjs')
  mkdirSync(tools, { recursive: true })
  copyFileSync(path.join(here, 'check-card-source-alignment.mjs'), script)
  const episode = path.join(podcast, 'ep46')
  write(path.join(episode, 'market-pack.json'), '{}\n')
  copyFileSync(
    path.resolve(here, '../ep42/財報開獎/thumb-EP42-財報開獎-01-封面.png'),
    path.join(episode, 'card.png'),
  )
  run(script, 'ep46', '--record')
  const receiptPath = path.join(episode, 'card-render-receipt.json')
  const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'))
  receipt.cards[0].method = 'file_bytes_fallback'
  delete receipt.cards[0].pixel_format
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  assert.throws(
    () => run(script, 'ep46'),
    (error) => /不能當作解碼後像素證明/.test(`${error.stderr}`),
  )
})
