import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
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
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))

const fixtureSrt = `1
00:00:00,000 --> 00:00:10,000
問題是這段內容為什麼值得停下來看

2
00:00:10,000 --> 00:00:20,000
營收成長 10% 不是結論

3
00:00:20,000 --> 00:00:30,000
第二層證據是金額來到 20 億元

4
00:00:30,000 --> 00:00:40,000
先把兩個數字放在一起看

5
00:00:40,000 --> 00:00:50,000
中間不能跳過推理的橋樑

6
00:00:50,000 --> 00:01:00,000
這才是觀眾真正能帶走的判斷

7
00:01:00,000 --> 00:01:10,000
最後把結論收敘成一句話
`

function makeCase() {
  const root = mkdtempSync(path.join(tmpdir(), 'build-transcript-'))
  const tools = path.join(root, 'tools')
  const lib = path.join(tools, 'lib')
  const ep = path.join(root, 'ep99')
  mkdirSync(lib, { recursive: true })
  mkdirSync(ep)
  for (const name of ['build-transcript.mjs', 'suggest-shorts.mjs']) {
    copyFileSync(path.join(toolsDir, name), path.join(tools, name))
  }
  copyFileSync(path.join(toolsDir, 'lib', 'shorts-candidates.mjs'), path.join(lib, 'shorts-candidates.mjs'))
  writeFileSync(path.join(tools, 'asr-fixes.json'), JSON.stringify({ global: [], ep99: [] }))
  writeFileSync(path.join(ep, 'fixture.srt'), fixtureSrt)
  return { root, tools, ep }
}

function runBuild(tools, extraArgs = []) {
  return spawnSync(
    process.execPath,
    [path.join(tools, 'build-transcript.mjs'), 'ep99', '--srt', 'ep99/fixture.srt', ...extraArgs],
    { encoding: 'utf8' },
  )
}

test('逐字稿寫出後自動產生候選，且候選綁 current transcript-timing sha', () => {
  const { root, tools, ep } = makeCase()
  try {
    const result = runBuild(tools)
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)

    const timingPath = path.join(ep, 'transcript-timing.json')
    const candidatesPath = path.join(ep, 'shorts-candidates.json')
    assert.ok(existsSync(timingPath), '沒產生 transcript-timing.json')
    assert.ok(existsSync(candidatesPath), '逐字稿建好後沒有自動產生 shorts-candidates.json')

    const candidates = JSON.parse(readFileSync(candidatesPath, 'utf8'))
    const timingSha = createHash('sha256').update(readFileSync(timingPath)).digest('hex')
    assert.equal(candidates.transcript_timing_sha256, timingSha)
    assert.ok(candidates.candidates.length >= 1, JSON.stringify(candidates))
    assert.match(result.stdout, /已自動產生短影音候選/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('--check 維持只驗不寫，不偷生候選檔', () => {
  const { root, tools, ep } = makeCase()
  try {
    const result = runBuild(tools, ['--check'])
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
    for (const name of ['ep99-逐字稿.md', 'transcript-timing.json', 'collapsed-cues.json', 'shorts-candidates.json']) {
      assert.equal(existsSync(path.join(ep, name)), false, `--check 不得寫 ${name}`)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
