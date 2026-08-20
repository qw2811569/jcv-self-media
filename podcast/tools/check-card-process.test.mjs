import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test, { after } from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const scratch = mkdtempSync(path.join(tmpdir(), 'card-process-weekly-watch-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

test('每週台股大小事必須具名回答逐格判讀是否只是語意改寫', () => {
  const podcastDir = path.join(scratch, 'podcast')
  const copiedTools = path.join(podcastDir, 'tools')
  const seriesDir = path.join(podcastDir, 'ep46', '每週台股大小事')
  mkdirSync(copiedTools, { recursive: true })
  mkdirSync(seriesDir, { recursive: true })
  const script = path.join(copiedTools, 'check-card-process.mjs')
  copyFileSync(path.join(toolsDir, 'check-card-process.mjs'), script)
  const html = path.join(seriesDir, 'cards.html')
  writeFileSync(html, `<!doctype html><title>fixture</title>
    <section data-event-id="event-a"></section>
    <section data-event-id="event-b"></section>
    <section data-event-id="event-c"></section>
    <section data-event-id="event-d"></section>\n`)

  const init = spawnSync(process.execPath, [script, 'ep46', '--scope', '每週台股大小事', '--init'], { encoding: 'utf8' })
  assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)
  const receiptPath = path.join(podcastDir, 'ep46', 'card-process-receipt.json')
  const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'))
  const review = receipt.reviews[0]
  assert.ok(Object.hasOwn(review.items, 'CARD-COPY-06'))

  review.reviewers = ['Reviewer A', 'Reviewer B']
  review.audited = [html]
  for (const key of Object.keys(review.items)) {
    if (key !== 'CARD-COPY-06') review.items[key] = 'none'
  }
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const missing = spawnSync(process.execPath, [script, 'ep46'], { encoding: 'utf8' })
  assert.equal(missing.status, 1)
  assert.match(`${missing.stdout}${missing.stderr}`, /CARD-COPY-06/)

  review.items['CARD-COPY-06'] = '四張逐格核對完成，每一格都新增獨立判讀。'
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const generic = spawnSync(process.execPath, [script, 'ep46'], { encoding: 'utf8' })
  assert.equal(generic.status, 1)
  assert.match(`${generic.stdout}${generic.stderr}`, /結構化 object/)

  review.items['CARD-COPY-06'] = Object.fromEntries(['event-a', 'event-b', 'event-c', 'event-d'].map((id) => [
    id,
    { verdict: 'adds-judgment', finding: `${id} 的 watch 與三格 detail 各自新增具體判讀。` },
  ]))
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const complete = spawnSync(process.execPath, [script, 'ep46'], { encoding: 'utf8' })
  assert.equal(complete.status, 0, `${complete.stdout}${complete.stderr}`)

  delete review.items['CARD-COPY-06']['event-d']
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const missingEvent = spawnSync(process.execPath, [script, 'ep46'], { encoding: 'utf8' })
  assert.equal(missingEvent.status, 1)
  assert.match(`${missingEvent.stdout}${missingEvent.stderr}`, /event_id 必須 exact equality/)
})
