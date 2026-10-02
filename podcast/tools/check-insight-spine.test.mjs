import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const cliPath = path.join(toolsDir, 'check-insight-spine.mjs')

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}

function writeJson(file, value) {
  write(file, `${JSON.stringify(value, null, 2)}\n`)
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function validArtifact() {
  return {
    schema_version: 'insight-spine/v2',
    episode: 'EP49',
    author: 'Codex',
    authored_at: '2026-08-25T15:30:00+08:00',
    authored_from: [],
    review: {
      reviewer: 'Claude',
      strongest_objection: '分歧也可能只來自個股前期漲幅與技術位置，不代表訂單品質已分化。',
      decision: 'PASS',
    },
    featured_insights: [
      {
        id: 'INSIGHT-01',
        brief_refs: {
          conflict: '#/current_conflict',
          thesis: '#/one_sentence_answer',
          payoff: '#/stock_or_financial_payoff',
          checkpoint: '#/next_public_checkpoint',
        },
        causal_chain: [
          {
            type: 'OBSERVED',
            claim: '奇鋐週線收紅與週後段外資轉賣同時存在。',
            anchors: [{ path: 'ep49/research.md', quote: '奇鋐單週上漲 3%，週後段外資轉賣。' }],
          },
          {
            type: 'INFERRED',
            claim: '資金正在區分訂單兌現度，而非無差別買進散熱股。',
            anchors: [{ path: 'ep49/research.md', quote: '價格、法人方向開始分歧，可能是資金區分兌現度。' }],
          },
        ],
        market_expression: {
          claim: '族群沒有一起轉強，價格先反映個別兌現能力。',
          anchors: [{ path: 'ep49/research.md', quote: '雙鴻同期跌破短線支撐。' }],
        },
        best_alternative: {
          claim: '分歧也可能只是前期漲幅與技術位置差異。',
          anchors: [{ path: 'ep49/research.md', quote: '另一個解釋是前期漲幅與技術位置差異。' }],
        },
        falsifier: {
          checkpoint_ref: '#/next_public_checkpoint',
          condition: '奇鋐外資停止翻賣，且雙鴻重新站回短線支撐。',
          threshold: '兩個交易日都成立才維持原判。',
          direction: 'maintain',
        },
        must_say: [
          '散熱需求沒有消失，市場只是不再替每一家公司付一樣的價格。',
          '奇鋐收紅不等於整個散熱族群都轉強。',
        ],
        context_only: ['大盤單週漲跌只作背景，不拿來代替個股因果。'],
      },
    ],
  }
}

function fixture(t) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'insight-spine-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const episodeDir = path.join(podcastDir, 'ep49')
  fs.mkdirSync(path.join(podcastDir, 'tools'), { recursive: true })
  fs.copyFileSync(
    path.join(toolsDir, 'insight-spine.template.json'),
    path.join(podcastDir, 'tools', 'insight-spine.template.json'),
  )
  const brief = {
    current_conflict: '奇鋐收紅，但散熱族群沒有一起轉強。',
    one_sentence_answer: '散熱需求仍在，市場先區分誰能兌現。',
    stock_or_financial_payoff: '奇鋐與雙鴻不能只用同一個族群標籤判讀。',
    next_public_checkpoint: '2026-08-28（星期五）收盤與法人資料。',
    carousel_scopes: [
      {
        scope: '下週族群風向',
        current_conflict: '族群強弱分歧。',
        one_sentence_answer: '先看價格與籌碼能否重新擴散。',
        stock_or_financial_payoff: '奇鋐與雙鴻分開判讀。',
        next_public_checkpoint: '2026-08-28（星期五）收盤。',
      },
    ],
  }
  writeJson(path.join(episodeDir, 'audience-brief.json'), brief)
  write(path.join(episodeDir, 'research.md'), [
    '# Research',
    '奇鋐單週上漲 3%，週後段外資轉賣。',
    '雙鴻同期跌破短線支撐。',
    '價格、法人方向開始分歧，可能是資金區分兌現度。',
    '另一個解釋是前期漲幅與技術位置差異。',
    '',
  ].join('\n'))
  write(path.join(episodeDir, 'draft.md'), [
    '散熱需求沒有消失，市場只是不再替每一家公司付一樣的價格。',
    '',
  ].join('\n'))
  write(path.join(episodeDir, 'rundown.md'), [
    '奇鋐收紅不等於整個散熱族群都轉強。',
    '',
  ].join('\n'))

  const artifact = validArtifact()
  const refreshReceipts = () => {
    artifact.authored_from = [
      {
        path: 'ep49/audience-brief.json',
        sha256: sha256File(path.join(episodeDir, 'audience-brief.json')),
      },
      {
        path: 'ep49/research.md',
        sha256: sha256File(path.join(episodeDir, 'research.md')),
      },
    ]
  }
  return {
    podcastDir,
    episodeDir,
    brief,
    artifact,
    save({ scriptsAfter = true } = {}) {
      refreshReceipts()
      const artifactPath = path.join(episodeDir, 'insight-spine.json')
      writeJson(artifactPath, artifact)
      const now = Date.now()
      if (scriptsAfter) {
        const later = new Date(now + 2_000)
        fs.utimesSync(path.join(episodeDir, 'draft.md'), later, later)
        fs.utimesSync(path.join(episodeDir, 'rundown.md'), later, later)
      } else {
        const later = new Date(now + 2_000)
        fs.utimesSync(artifactPath, later, later)
      }
    },
    run(options) {
      this.save(options)
      return spawnSync(process.execPath, [cliPath, 'ep49', '--podcast-dir', podcastDir], {
        encoding: 'utf8',
      })
    },
  }
}

function output(result) {
  return `${result.stdout}\n${result.stderr}`
}

test('positive：重要內容完整即通過，正文不需要 MUST-SAY 標籤', (t) => {
  const f = fixture(t)
  const result = f.run()
  assert.doesNotMatch(fs.readFileSync(path.join(f.episodeDir, 'draft.md'), 'utf8'), /MUST-SAY/iu)
  assert.equal(result.status, 0, output(result))
  assert.match(result.stdout, /^PASS: EP49 insight spine 通過/mu)
  assert.match(result.stdout, /brief pointers 無雙 truth/u)
})

test('positive：--init 只建立 pointer template 並綁 current brief/research hash', (t) => {
  const f = fixture(t)
  const result = spawnSync(process.execPath, [
    cliPath,
    'ep49',
    '--init',
    '--podcast-dir',
    f.podcastDir,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, output(result))
  assert.match(result.stdout, /pointer-only/u)
  const created = JSON.parse(fs.readFileSync(path.join(f.episodeDir, 'insight-spine.json'), 'utf8'))
  assert.equal(created.schema_version, 'insight-spine/v2')
  assert.deepEqual(created.authored_from, [
    {
      path: 'ep49/audience-brief.json',
      sha256: sha256File(path.join(f.episodeDir, 'audience-brief.json')),
    },
    {
      path: 'ep49/research.md',
      sha256: sha256File(path.join(f.episodeDir, 'research.md')),
    },
  ])
  assert.equal(Object.hasOwn(created.featured_insights[0], 'thesis'), false)
})

test('positive：reviewer=REVISE 時結構通過但 exit 3', (t) => {
  const f = fixture(t)
  f.artifact.review.decision = 'REVISE'
  const result = f.run()
  assert.equal(result.status, 3, output(result))
  assert.match(result.stdout, /^REVISE: EP49 insight spine/mu)
})

test('negative：沒有 best alternative 會 BLOCK', (t) => {
  const f = fixture(t)
  f.artifact.featured_insights[0].best_alternative.claim = ''
  const result = f.run()
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /best_alternative\.claim 必須是非空字串/u)
})

test('negative：anchor path 不存在會 BLOCK', (t) => {
  const f = fixture(t)
  f.artifact.featured_insights[0].causal_chain[0].anchors[0].path = 'ep49/not-found.md'
  const result = f.run()
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /不存在或跳出 podcast repo/u)
})

test('negative：anchor quote 未命中會 BLOCK', (t) => {
  const f = fixture(t)
  f.artifact.featured_insights[0].market_expression.anchors[0].quote = '來源裡沒有這句話'
  const result = f.run()
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /quote 未命中 ep49\/research\.md/u)
})

test('negative：author 與 reviewer 相同會 BLOCK', (t) => {
  const f = fixture(t)
  f.artifact.review.reviewer = 'Ｃｏｄｅｘ'
  const result = f.run()
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /author 與 review\.reviewer 不得相同/u)
})

test('negative：falsifier 只寫空泛持續觀察會 BLOCK', (t) => {
  const f = fixture(t)
  f.artifact.featured_insights[0].falsifier.condition = '持續觀察'
  const result = f.run()
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /不得只寫空泛/u)
})

test('negative：must-say 沒落進 draft/rundown 會 BLOCK', (t) => {
  const f = fixture(t)
  f.artifact.featured_insights[0].must_say[1] = '這句關鍵判斷沒有寫進錄音稿。'
  const result = f.run()
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /must_say\[1\] 未出現在 ep49\/draft\.md 或 ep49\/rundown\.md/u)
})

test('negative：brief pointer 指錯欄位會 BLOCK，不能複製自由文字補洞', (t) => {
  const f = fixture(t)
  f.artifact.featured_insights[0].brief_refs.thesis = '#/stock_or_financial_payoff'
  const result = f.run()
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /thesis 必須指向 audience-brief\.json 的 one_sentence_answer/u)
})

test('negative：falsifier checkpoint 與 brief pointer 不同會 BLOCK', (t) => {
  const f = fixture(t)
  f.artifact.featured_insights[0].brief_refs.checkpoint =
    '#/carousel_scopes/0/next_public_checkpoint'
  const result = f.run()
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /checkpoint_ref 必須 exact 等於 brief_refs\.checkpoint/u)
})

test('negative：authored_from 引用本集逐字稿會 BLOCK', (t) => {
  const f = fixture(t)
  const transcript = path.join(f.episodeDir, 'ep49-逐字稿.md')
  write(transcript, '錄後逐字稿\n')
  f.save()
  f.artifact.authored_from.push({
    path: 'ep49/ep49-逐字稿.md',
    sha256: sha256File(transcript),
  })
  writeJson(path.join(f.episodeDir, 'insight-spine.json'), f.artifact)
  const later = new Date(Date.now() + 2_000)
  fs.utimesSync(path.join(f.episodeDir, 'draft.md'), later, later)
  fs.utimesSync(path.join(f.episodeDir, 'rundown.md'), later, later)
  const result = spawnSync(process.execPath, [
    cliPath,
    'ep49',
    '--podcast-dir',
    f.podcastDir,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /本集錄後產物，不得倒推觀點/u)
})

test('negative：evidence anchor 引用本集逐字稿也會 BLOCK', (t) => {
  const f = fixture(t)
  const transcript = path.join(f.episodeDir, 'ep49-逐字稿.md')
  write(transcript, '奇鋐單週上漲 3%，週後段外資轉賣。\n')
  f.artifact.featured_insights[0].causal_chain[0].anchors[0].path = 'ep49/ep49-逐字稿.md'
  const result = f.run()
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /本集錄後產物，不得倒推觀點/u)
})

test('positive：must-say 忽略標點與空白後活進逐字稿', (t) => {
  const f = fixture(t)
  f.save()
  write(path.join(f.episodeDir, 'ep49-逐字稿-標註版.md'), [
    '散熱需求沒有消失；市場只是不再替每一家公司付一樣的價格！',
    '奇鋐收紅，不等於整個散熱族群都轉強。',
    '',
  ].join('\n'))
  const result = spawnSync(process.execPath, [
    cliPath,
    'ep49',
    '--podcast-dir',
    f.podcastDir,
    '--transcript',
    'ep49/ep49-逐字稿-標註版.md',
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, output(result))
  assert.match(result.stdout, /transcript survival PASS/u)
})

test('negative：必講句只在稿裡、沒有活進逐字稿會 BLOCK', (t) => {
  const f = fixture(t)
  f.save()
  write(path.join(f.episodeDir, 'ep49.txt'), '散熱需求沒有消失，市場只是不再替每一家公司付一樣的價格。\n')
  const result = spawnSync(process.execPath, [
    cliPath,
    'ep49',
    '--podcast-dir',
    f.podcastDir,
    '--transcript',
    'ep49/ep49.txt',
  ], { encoding: 'utf8' })
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /must_say\[1\] 未活進 ep49\/ep49\.txt/u)
})

test('negative：insight spine 晚於 rundown/draft 會 BLOCK', (t) => {
  const f = fixture(t)
  const result = f.run({ scriptsAfter: false })
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /觀點必須先鎖，再寫 rundown\/draft/u)
})

test('negative：audience brief 漂移後 source hash 失效會 BLOCK', (t) => {
  const f = fixture(t)
  f.save()
  f.brief.one_sentence_answer = '有人在 spine 完成後改了答案。'
  writeJson(path.join(f.episodeDir, 'audience-brief.json'), f.brief)
  const result = spawnSync(process.execPath, [
    cliPath,
    'ep49',
    '--podcast-dir',
    f.podcastDir,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /sha256 與 current ep49\/audience-brief\.json 不一致/u)
})
