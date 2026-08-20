import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')

// 凍結是不可逆的：published_at 一回填就啟動 append-only 鎖。
// 2026-08-21 之前來源是 `readdirSync(cardDir).find(f => f.endsWith('.html'))`，
// 也就是讓檔名排序決定要凍哪一張卡——目錄裡多一份舊版存檔就會凍到錯的來源，
// 連 card_html_sha256 一起錯，而且錯得不可逆。
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'freeze-calls-'))
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true })
  for (const f of ['freeze-published-calls.mjs']) {
    fs.copyFileSync(path.join(toolsDir, f), path.join(root, 'tools', f))
  }
  fs.cpSync(path.join(podcastDir, 'ep46'), path.join(root, 'ep46'), { recursive: true })
  return root
}

const run = (root, args = []) =>
  spawnSync(process.execPath, [path.join(root, 'tools/freeze-published-calls.mjs'), 'ep46', ...args], { encoding: 'utf8' })

test('卡目錄只有一份 html → 照常凍結', () => {
  const root = fixture()
  try {
    const result = run(root, ['--force'])
    assert.equal(result.status, 0, result.stderr || result.stdout)
    assert.match(result.stdout, /FROZEN/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('同一個卡目錄有兩份候選 → BLOCK，不得靠檔名排序決定凍誰', () => {
  const root = fixture()
  try {
    const cardDir = path.join(root, 'ep46/下週族群風向')
    const original = fs.readdirSync(cardDir).find((f) => f.endsWith('.html'))
    fs.copyFileSync(path.join(cardDir, original), path.join(cardDir, '000-archive-舊版-下週族群風向.html'))

    const result = run(root, ['--force'])
    assert.equal(result.status, 2, result.stdout)
    assert.match(result.stderr, /份族群風向卡，凍結來源不唯一/)
    assert.match(result.stderr, /000-archive-舊版-下週族群風向\.html/)

    // 明寫要凍哪一份就放行——擋的是「不知道凍到誰」，不是「目錄裡不准有第二份」
    const explicit = run(root, ['--force', '--card', `下週族群風向/${original}`])
    assert.equal(explicit.status, 0, explicit.stderr || explicit.stdout)
    assert.match(explicit.stdout, /FROZEN/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// Codex Round 2 打穿的是**跨目錄**版本：第一版先 `.find()` 挑一個目錄、再數該目錄內的 html，
// 所以兩個候選目錄各放一份有效卡時，檔案系統列舉順序就決定了凍哪一張，EXIT 0 FROZEN、零 ambiguity 訊號。
test('兩個候選目錄各一份卡 → 也要 BLOCK（唯一性必須是整集全域的）', () => {
  const root = fixture()
  try {
    const cardDir = path.join(root, 'ep46/下週族群風向')
    const original = fs.readdirSync(cardDir).find((f) => f.endsWith('.html'))
    const otherDir = path.join(root, 'ep46/表態備份')
    fs.mkdirSync(otherDir, { recursive: true })
    fs.copyFileSync(path.join(cardDir, original), path.join(otherDir, '舊版-下週族群風向.html'))

    const result = run(root, ['--force'])
    assert.equal(result.status, 2, result.stdout)
    assert.match(result.stderr, /份族群風向卡，凍結來源不唯一/)
    assert.match(result.stderr, /表態備份\/舊版-下週族群風向\.html/)

    // --card 吃 episode-relative path，跨目錄同名也分得開
    const explicit = run(root, ['--force', '--card', `下週族群風向/${original}`])
    assert.equal(explicit.status, 0, explicit.stderr || explicit.stdout)
    assert.match(explicit.stdout, /FROZEN/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
