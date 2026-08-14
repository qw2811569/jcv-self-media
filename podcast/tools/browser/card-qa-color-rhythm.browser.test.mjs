import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const toolsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cli = path.join(toolsDir, 'check-card-qa.mjs')

function cardHtml(background, overlay = null) {
  const pseudo = overlay === 'pseudo'
    ? '.card::before{content:"";position:absolute;inset:0;background:#fff}'
    : ''
  const child = overlay && !['pseudo', 'image'].includes(overlay)
    ? '<div class="overlay"></div>'
    : ''
  const image = overlay === 'image'
    ? '<img class="cover" alt="" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2210%22 height=%2210%22%3E%3Crect width=%2210%22 height=%2210%22 fill=%22white%22/%3E%3C/svg%3E">'
    : ''
  return `<!doctype html><html><head><style>
    html,body{margin:0}.card{position:relative;width:1080px;height:1080px;background:${background}}
    .overlay{position:absolute;inset:0;background:${child ? overlay : 'transparent'}}
    .cover{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}${pseudo}
  </style></head><body><section class="card">${child}${image}</section></body></html>`
}

function run(podcastDir, extraArgs = []) {
  return spawnSync(process.execPath, [cli, 'ep46', '--podcast-dir', podcastDir, ...extraArgs], {
    encoding: 'utf8',
    timeout: 30_000,
  })
}

test('四個分散單卡只依 explicit group 聚合；底色、pseudo 與 img 覆蓋都會實際驗', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-rhythm-browser-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep46')
  const rels = []
  for (let index = 1; index <= 4; index += 1) {
    const rel = `series/page-${index}/card.html`
    rels.push(rel)
    fs.mkdirSync(path.dirname(path.join(epDir, rel)), { recursive: true })
    fs.writeFileSync(path.join(epDir, rel), cardHtml('#F4EEE1'))
  }
  const cfgPath = path.join(epDir, 'card-qa.config.json')
  fs.writeFileSync(cfgPath, `${JSON.stringify({ rhythm_groups: [{ id: 'series', htmls: rels }] }, null, 2)}\n`)

  const bad = run(podcastDir)
  assert.equal(bad.status, 1, `${bad.stdout}${bad.stderr}`)
  assert.match(`${bad.stdout}${bad.stderr}`, /跨 HTML 色彩節奏 · series/)
  assert.match(`${bad.stdout}${bad.stderr}`, /最後一張必須是 dark/)

  fs.writeFileSync(path.join(epDir, rels[3]), cardHtml('#23201B'))
  const good = run(podcastDir)
  assert.equal(good.status, 0, `${good.stdout}${good.stderr}`)
  assert.match(good.stdout, /跨 HTML 色彩節奏 · series · 4 張 ✅/)

  for (const overlay of ['#F4EEE1', 'pseudo', 'image']) {
    fs.writeFileSync(path.join(epDir, rels[3]), cardHtml('#23201B', overlay))
    const covered = run(podcastDir)
    assert.equal(covered.status, 1, `${overlay}\n${covered.stdout}${covered.stderr}`)
    assert.match(`${covered.stdout}${covered.stderr}`, /可視角落只有 0\/4.*不透明覆蓋層改色/)
  }

  fs.writeFileSync(path.join(epDir, rels[3]), cardHtml('#23201B'))
  const partial = run(podcastDir, ['--html', path.join(epDir, rels[0])])
  assert.equal(partial.status, 1, `${partial.stdout}${partial.stderr}`)
  assert.match(`${partial.stdout}${partial.stderr}`, /必須整組執行/)

  fs.rmSync(cfgPath)
  const undeclared = run(podcastDir)
  assert.equal(undeclared.status, 1, `${undeclared.stdout}${undeclared.stderr}`)
  assert.match(`${undeclared.stdout}${undeclared.stderr}`, /必須列入 rhythm_groups 或 standalone_html/)
})

test('--html 與 ep symlink 都不得逃出 podcast/episode 範圍', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-path-guard-'))
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-path-outside-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  t.after(() => fs.rmSync(outsideDir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(podcastDir, 'ep46'), { recursive: true })
  const outsideHtml = path.join(outsideDir, 'outside.html')
  fs.writeFileSync(outsideHtml, cardHtml('#F4EEE1'))

  const escapedHtml = run(podcastDir, ['--html', outsideHtml])
  assert.equal(escapedHtml.status, 2, `${escapedHtml.stdout}${escapedHtml.stderr}`)
  assert.match(`${escapedHtml.stdout}${escapedHtml.stderr}`, /HTML 不在 ep46\/ 內/)

  fs.rmSync(path.join(podcastDir, 'ep46'), { recursive: true, force: true })
  fs.symlinkSync(outsideDir, path.join(podcastDir, 'ep46'), 'dir')
  const escapedEpisode = run(podcastDir)
  assert.equal(escapedEpisode.status, 2, `${escapedEpisode.stdout}${escapedEpisode.stderr}`)
  assert.match(`${escapedEpisode.stdout}${escapedEpisode.stderr}`, /經 symlink 解析到 podcast\/ 外/)
})
