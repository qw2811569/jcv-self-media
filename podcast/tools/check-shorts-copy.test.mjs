import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const source = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-shorts-copy.mjs')
const disclaimer = '內容僅作觀念分享，非投資建議。'

function sha(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function makeCase({ mutateCopy = (value) => value, mutateManifest = (value) => value } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'check-shorts-copy-'))
  const toolsDir = path.join(root, 'tools')
  const episodeDir = path.join(root, 'ep99')
  mkdirSync(toolsDir)
  mkdirSync(path.join(episodeDir, 'shorts-assets'), { recursive: true })
  copyFileSync(source, path.join(toolsDir, 'check-shorts-copy.mjs'))

  const shorts = {
    episode: 'ep99',
    clips: [
      { n: 1, title: '財報只是收據', opening_card: '股價為什麼漲？｜漲、缺、轉、財' },
      { n: 2, title: '交貨差很大', opening_card: '三層交付｜Board、System、Rack' },
    ],
  }
  const shortsBytes = Buffer.from(`${JSON.stringify(shorts, null, 2)}\n`)
  writeFileSync(path.join(episodeDir, 'shorts.json'), shortsBytes)

  const manifest = mutateManifest({
    episode: 'ep99',
    inputs: { shorts: { sha256: sha(shortsBytes) } },
    clips: [
      {
        n: 1,
        title: '財報只是收據',
        formal_audio_window: { from_seconds: 911.07, to_seconds: 1000.07, final_seconds: 89 },
        expected_duration_seconds: 89,
      },
      {
        n: 2,
        title: '交貨差很大',
        formal_audio_window: { from_seconds: 1075.07, to_seconds: 1147.07, final_seconds: 72 },
        expected_duration_seconds: 72,
      },
    ],
  })
  writeFileSync(path.join(episodeDir, 'shorts-assets', 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)

  const copy = `# EP99 短影音段落標題與貼文

<!-- internal:start -->
> 來源：\`ep99.mp3\` 實錄。
<!-- internal:end -->

## 1｜財報只是收據

- 時間：\`15:11.070–16:40.070\`（89 秒）
- 開場字卡：「股價為什麼漲？｜漲、缺、轉、財」
- 封面標題：「財報只是收據」

### IG / Threads 貼文

財報負責驗證，價格位置負責進場。

## 2｜交貨差很大

- 時間：\`17:55.070–19:07.070\`（72 秒）
- 開場字卡：「三層交付｜Board、System、Rack」
- 封面標題：「交貨差很大」

### IG / Threads 貼文

同叫伺服器廠，交付內容可以不同。

---

${disclaimer}
`
  writeFileSync(path.join(episodeDir, 'shorts-copy.md'), mutateCopy(copy))
  return root
}

function runCase(options) {
  const root = makeCase(options)
  try {
    return spawnSync(process.execPath, [path.join(root, 'tools', 'check-shorts-copy.mjs'), 'ep99'], {
      encoding: 'utf8',
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('current shorts、manifest 與 public copy 完全一致時通過', () => {
  const result = runCase()
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stdout, /PASS: ep99/)
})

test('時間列秒數 typo 必須判紅', () => {
  const result = runCase({ mutateCopy: (copy) => copy.replace('（89 秒）', '（88 秒）') })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /89 秒/)
})

test('section 或封面 title 與 shorts.json 不一致必須判紅', () => {
  for (const mutateCopy of [
    (copy) => copy.replace('## 1｜財報只是收據', '## 1｜財報才是答案'),
    (copy) => copy.replace('- 封面標題：「財報只是收據」', '- 封面標題：「財報才是答案」'),
  ]) {
    const result = runCase({ mutateCopy })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /title|封面標題/u)
  }
})

test('manifest 綁定 stale shorts SHA 必須判紅', () => {
  const result = runCase({
    mutateManifest: (manifest) => ({ ...manifest, inputs: { shorts: { sha256: '0'.repeat(64) } } }),
  })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /sha256 與 current shorts\.json 不符/)
})

test('重複 clip section 必須判紅', () => {
  const result = runCase({
    mutateCopy: (copy) => copy.replace('## 2｜交貨差很大', '## 1｜財報只是收據\n\n重複段落\n\n## 2｜交貨差很大'),
  })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /#1 必須恰有一個 clip section（現在 2 個）/)
})

test('缺少 clip section 必須判紅', () => {
  const result = runCase({
    mutateCopy: (copy) => copy.replace(/\n## 2｜交貨差很大[\s\S]*?\n---\n/u, '\n---\n'),
  })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /#2 必須恰有一個 clip section（現在 0 個）/)
})

test('opening card 漂移或貼文為空必須判紅', () => {
  const opening = runCase({
    mutateCopy: (copy) => copy.replace('三層交付｜Board、System、Rack', '三層交付'),
  })
  assert.notEqual(opening.status, 0)
  assert.match(opening.stderr, /開場字卡/)

  const empty = runCase({
    mutateCopy: (copy) => copy.replace('財報負責驗證，價格位置負責進場。', ''),
  })
  assert.notEqual(empty.status, 0)
  assert.match(empty.stderr, /貼文不得為空/)
})

test('internal source metadata 必須 fenced，disclaimer 必須固定且唯一', () => {
  const unfenced = runCase({
    mutateCopy: (copy) => copy.replace('<!-- internal:start -->\n', '').replace('<!-- internal:end -->\n', ''),
  })
  assert.notEqual(unfenced.status, 0)
  assert.match(unfenced.stderr, /metadata 必須放在 internal fence/)

  const duplicateDisclaimer = runCase({ mutateCopy: (copy) => `${copy}\n${disclaimer}\n` })
  assert.notEqual(duplicateDisclaimer.status, 0)
  assert.match(duplicateDisclaimer.stderr, /只能有一次固定 disclaimer/)
})
