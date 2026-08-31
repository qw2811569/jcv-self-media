import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  deriveQ4Disclosure,
  q4DisclosureCoverageError,
} from './biaotai-disclosure.mjs'

const toolsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const podcastDir = path.resolve(toolsDir, '..')
const policyPath = path.join(podcastDir, 'data', 'biaotai-policy-q34-r6-2026-08-09.json')

const writeJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')

test('global frozen policy 用 prior published scope 與 baseline verdict 驗證，且不改寫 policy', () => {
  const policyBefore = sha256(policyPath)
  const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8'))
  const publishedCallScope = policy.q4_disclosure_payload.record_source.published_calls

  const effective = deriveQ4Disclosure(podcastDir, { publishedCallScope })
  assert.equal(effective.historical_record.tie_count, 1)
  assert.equal(effective.historical_record.miss_count, 3)

  const frozen = deriveQ4Disclosure(podcastDir, {
    publishedCallScope,
    verdictBasis: 'baseline',
  })
  assert.deepEqual(frozen, policy.q4_disclosure_payload)
  assert.throws(
    () => deriveQ4Disclosure(podcastDir, {
      publishedCallScope: publishedCallScope.filter((_, index) => index !== 1),
      verdictBasis: 'baseline',
    }),
    /完整前綴/,
  )

  const output = execFileSync(process.execPath, [
    path.join(toolsDir, 'check-biaotai-disclosure.mjs'),
    '--podcast-dir', podcastDir,
    '--policy', policyPath,
  ], { encoding: 'utf8' })
  assert.match(output, /PASS: ④ 發布 12｜已開獎 12｜未開獎 0｜中 8｜平手 0｜失準 4/)
  assert.equal(sha256(policyPath), policyBefore)
})

test('frozen scope 遇到事後裁定卻缺 baseline_verdict 時 fail closed', () => {
  const tempPodcast = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-missing-baseline-'))
  const ep48Dir = path.join(tempPodcast, 'ep48')
  const ep50Dir = path.join(tempPodcast, 'ep50')
  fs.mkdirSync(ep48Dir)
  fs.mkdirSync(ep50Dir)
  writeJson(path.join(ep48Dir, 'published-calls.json'), {
    episode: 'EP48', issued_at: '2026-08-21',
    window: { start: '2026-08-24', end: '2026-08-28' },
    calls: [{ call_id: 'EP48-2428', code: '2428', name: '興勤', quadrant: 4, scored: true }],
  })
  writeJson(path.join(ep50Dir, 'published-calls.json'), {
    episode: 'EP50', issued_at: '2026-08-28',
    window: { start: '2026-08-31', end: '2026-09-04' },
    calls: [{ call_id: 'EP50-6515', code: '6515', name: '穎崴', quadrant: 4, scored: true }],
  })
  writeJson(path.join(ep50Dir, 'verdicts.computed.json'), {
    episode: 'EP50',
    results: [{
      call_id: 'EP48-2428', code: '2428', name: '興勤', quadrant: 4,
      verdict: '平手', post_result_ruling: 'OWNER-RULING-01', excess_pp: 3.2052,
    }],
  })

  try {
    const priorScope = path.relative(
      path.dirname(tempPodcast),
      path.join(ep48Dir, 'published-calls.json'),
    ).split(path.sep).join('/')
    assert.throws(
      () => deriveQ4Disclosure(tempPodcast, {
        publishedCallScope: [priorScope],
        verdictBasis: 'baseline',
      }),
      /post_result_ruling 但缺合法 baseline_verdict/,
    )
  } finally {
    fs.rmSync(tempPodcast, { recursive: true, force: true })
  }
})

test('第一手發布帳推導出 ④ 的 10 發布／8 開獎／2 pending 與四集 opened pairs', () => {
  const payload = deriveQ4Disclosure(podcastDir, { asOf: '2026-08-14' })
  assert.deepEqual(payload.historical_record, {
    published_count: 10,
    opened_count: 8,
    pending_count: 2,
    tie_count: 0,
    effective_denominator: 8,
    hit_count: 5,
    miss_count: 3,
  })
  assert.deepEqual(payload.opened_pairs, [
    {
      episode: 'EP38',
      calls: [
        { call_id: 'EP38-1303', stock_id: '1303', name: '南亞', excess_pp: -13.1921, verdict: '大中' },
        { call_id: 'EP38-2618', stock_id: '2618', name: '長榮航', excess_pp: -3.6017, verdict: '中' },
      ],
    },
    {
      episode: 'EP40',
      calls: [
        { call_id: 'EP40-2880', stock_id: '2880', name: '華南金', excess_pp: 8.5332, verdict: '失準' },
        { call_id: 'EP40-2892', stock_id: '2892', name: '第一金', excess_pp: 8.3051, verdict: '失準' },
      ],
    },
    {
      episode: 'EP42',
      calls: [
        { call_id: 'EP42-1303', stock_id: '1303', name: '南亞', excess_pp: 15.2689, verdict: '失準' },
        { call_id: 'EP42-2330', stock_id: '2330', name: '台積電', excess_pp: -4.8675, verdict: '中' },
      ],
    },
    {
      episode: 'EP44',
      calls: [
        { call_id: 'EP44-4551', stock_id: '4551', name: '智伸科', excess_pp: -6.9343, verdict: '中' },
        { call_id: 'EP44-5434', stock_id: '5434', name: '崇越', excess_pp: 0.7581, verdict: '中' },
      ],
    },
  ])
  assert.equal(Object.hasOwn(payload, 'selection_limit_evidence'), false)
  assert.match(payload.card_copy, /發布 10 筆，其中 2 筆尚未開獎；已開獎 8 筆/)
})

test('舊 4/1/3/1/2 + 致茂／健策 payload 會被 CLI gate 擋下', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-disclosure-'))
  const mutatedPolicy = path.join(tempDir, 'policy.json')
  const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8'))
  policy.q4_disclosure_payload = {
    requirement: 'required',
    historical_record: {
      published_count: 4,
      tie_count: 1,
      effective_denominator: 3,
      hit_count: 1,
      miss_count: 2,
    },
    selection_limit_evidence: {
      contrasting_outcomes: [
        { stock_id: '2360', name: '致茂', verdict: '中' },
        { stock_id: '3653', name: '健策', verdict: '失準' },
      ],
    },
  }
  fs.writeFileSync(mutatedPolicy, `${JSON.stringify(policy, null, 2)}\n`)
  try {
    assert.throws(
      () => execFileSync(process.execPath, [
        path.join(toolsDir, 'check-biaotai-disclosure.mjs'),
        '--podcast-dir', podcastDir,
        '--policy', mutatedPolicy,
        '--as-of', '2026-08-10',
      ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
      (error) => {
        assert.equal(error.status, 1)
        assert.match(`${error.stdout ?? ''}${error.stderr ?? ''}`, /第一手發布帳不一致/)
        return true
      },
    )
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
})

test('卡面即使與 stale scan 一致，consumer gate 仍須對第一手發布帳 fail closed', () => {
  const tempPodcast = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-card-authority-'))
  const ep48Dir = path.join(tempPodcast, 'ep48')
  const ep50Dir = path.join(tempPodcast, 'ep50')
  const cardsDir = path.join(ep50Dir, 'cards')
  fs.mkdirSync(ep48Dir, { recursive: true })
  fs.mkdirSync(cardsDir, { recursive: true })
  writeJson(path.join(ep48Dir, 'published-calls.json'), {
    episode: 'EP48',
    issued_at: '2026-08-21',
    window: { start: '2026-08-24', end: '2026-08-28' },
    calls: [{ call_id: 'EP48-1234', code: '1234', name: '權威測試', quadrant: 4, scored: true }],
  })
  writeJson(path.join(ep50Dir, 'verdicts.computed.json'), {
    results: [{
      call_id: 'EP48-1234', code: '1234', name: '權威測試', quadrant: 4,
      verdict: '中', excess_pp: -1.5,
    }],
  })

  const stale = deriveQ4Disclosure(tempPodcast, { asOf: '2026-08-21', beforeEpisode: 'EP50' })
  const current = deriveQ4Disclosure(tempPodcast, { asOf: '2026-08-28', beforeEpisode: 'EP50' })
  const scanPath = path.join(ep50Dir, 'biaotai-scan.json')
  const htmlPath = path.join(cardsDir, 'card.html')
  writeJson(scanPath, {
    metadata: { selection_week_end: '2026-08-28' },
    divergence_ranking: [{ stock_id: '1234' }],
    q4_disclosure: stale,
  })
  fs.writeFileSync(htmlPath, `<main>${stale.card_copy}</main>\n`)

  const command = [
    path.join(toolsDir, 'check-biaotai-card-disclosure.mjs'),
    'ep50', '--podcast-dir', tempPodcast,
  ]
  try {
    assert.throws(
      () => execFileSync(process.execPath, command, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
      (error) => {
        assert.equal(error.status, 1)
        assert.match(`${error.stdout ?? ''}${error.stderr ?? ''}`, /snapshot 已過期/)
        return true
      },
    )

    writeJson(scanPath, {
      metadata: { selection_week_end: '2026-08-28' },
      divergence_ranking: [{ stock_id: '1234' }],
      q4_disclosure: current,
    })
    fs.writeFileSync(htmlPath, `<main>${current.card_copy}</main>\n`)
    const output = execFileSync(process.execPath, command, { encoding: 'utf8' })
    assert.match(output, /PASS: ④ 有入席/)
  } finally {
    fs.rmSync(tempPodcast, { recursive: true, force: true })
  }
})

test('觀察窗已過但 published call 無 verdict 會明確 ABORT 並印完整日期', () => {
  const tempPodcast = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-overdue-verdict-'))
  const epDir = path.join(tempPodcast, 'ep50')
  fs.mkdirSync(epDir)
  writeJson(path.join(epDir, 'published-calls.json'), {
    episode: 'EP50',
    issued_at: '2026-08-02',
    window: { start: '2026-08-03', end: '2026-08-07' },
    calls: [{ call_id: 'EP50-1234', code: '1234', name: '逾期測試', quadrant: 1, scored: true }],
  })
  try {
    assert.throws(
      () => deriveQ4Disclosure(tempPodcast, { asOf: '2026-08-10' }),
      (error) => {
        assert.match(error.message, /OVERDUE_VERDICT_GAP: 1 筆/)
        assert.match(error.message, /EP50-1234 1234 逾期測試/)
        assert.match(error.message, /window_end=2026-08-07\(Fri\)/)
        assert.match(error.message, /as_of=2026-08-10\(Mon\)/)
        return true
      },
    )
  } finally {
    fs.rmSync(tempPodcast, { recursive: true, force: true })
  }
})

test('尚未到期可維持 pending；有明確 matrix exclusion 的 legacy 行不算缺獎', () => {
  const tempPodcast = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-verdict-coverage-'))
  const futureDir = path.join(tempPodcast, 'ep50')
  const legacyDir = path.join(tempPodcast, 'ep48')
  fs.mkdirSync(futureDir)
  fs.mkdirSync(legacyDir)
  writeJson(path.join(futureDir, 'published-calls.json'), {
    episode: 'EP50',
    issued_at: '2026-08-10',
    window: { start: '2026-08-10', end: '2026-08-14' },
    calls: [{ call_id: 'EP50-5678', code: '5678', name: '未到期測試', quadrant: 4, scored: true }],
  })
  writeJson(path.join(legacyDir, 'published-calls.json'), {
    episode: 'EP48',
    issued_at: '2026-07-31',
    window: { start: '2026-07-27', end: '2026-07-31' },
    calls: [{
      call_id: 'EP48-9012', code: '9012', name: '矩陣測試', quadrant: null,
      card_role: 'matrix', scored: true,
    }],
  })
  writeJson(path.join(legacyDir, 'verdicts.computed.json'), {
    results: [],
    excluded_records: [{
      call_id: 'EP48-9012', code: '9012', name: '矩陣測試', quadrant: null,
      card_role: 'matrix', reason: 'legacy matrix 不進象限帳',
    }],
  })
  try {
    const payload = deriveQ4Disclosure(tempPodcast, { asOf: '2026-08-10' })
    assert.deepEqual(payload.historical_record, {
      published_count: 1,
      opened_count: 0,
      pending_count: 1,
      tie_count: 0,
      effective_denominator: 0,
      hit_count: 0,
      miss_count: 0,
    })
  } finally {
    fs.rmSync(tempPodcast, { recursive: true, force: true })
  }
})

test('asOf 納入 cutoff 當日 ledger，排除 cutoff 後 ledger 與尚不可見 verdict provenance', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-asof-cutoff-'))
  const tempPodcast = path.join(root, 'podcast')
  const ep44Dir = path.join(tempPodcast, 'ep44')
  const ep46Dir = path.join(tempPodcast, 'ep46')
  const ep48Dir = path.join(tempPodcast, 'ep48')
  fs.mkdirSync(ep44Dir, { recursive: true })
  fs.mkdirSync(ep46Dir)
  fs.mkdirSync(ep48Dir)

  writeJson(path.join(ep44Dir, 'published-calls.json'), {
    episode: 'EP44',
    issued_at: '2026-08-08',
    window: { start: '2026-08-10', end: '2026-08-14' },
    calls: [{ call_id: 'EP44-1111', code: '1111', name: '已開獎', quadrant: 4, scored: true }],
  })
  writeJson(path.join(ep46Dir, 'published-calls.json'), {
    episode: 'EP46',
    issued_at: '2026-08-14',
    window: { start: '2026-08-17', end: '2026-08-21' },
    calls: [{ call_id: 'EP46-2222', code: '2222', name: 'cutoff 當日', quadrant: 4, scored: true }],
  })
  writeJson(path.join(ep46Dir, 'verdicts.computed.json'), {
    results: [{
      call_id: 'EP44-1111', code: '1111', name: '已開獎', quadrant: 4,
      verdict: '中', excess_pp: -1.25,
    }],
  })
  writeJson(path.join(ep48Dir, 'published-calls.json'), {
    episode: 'EP48',
    issued_at: '2026-08-21',
    window: { start: '2026-08-24', end: '2026-08-28' },
    calls: [{ call_id: 'EP48-3333', code: '3333', name: 'cutoff 之後', quadrant: 4, scored: true }],
  })
  writeJson(path.join(ep48Dir, 'verdicts.computed.json'), {
    results: [{
      call_id: 'EP46-2222', code: '2222', name: 'cutoff 當日', quadrant: 4,
      verdict: '失準', excess_pp: 2.5,
    }],
  })

  try {
    const payload = deriveQ4Disclosure(tempPodcast, { asOf: '2026-08-14' })
    assert.deepEqual(payload.historical_record, {
      published_count: 2,
      opened_count: 1,
      pending_count: 1,
      tie_count: 0,
      effective_denominator: 1,
      hit_count: 1,
      miss_count: 0,
    })
    assert.deepEqual(payload.record_source, {
      quadrant: 4,
      join_key: 'call_id',
      published_calls: [
        'podcast/ep44/published-calls.json',
        'podcast/ep46/published-calls.json',
      ],
      verdicts: ['podcast/ep46/verdicts.computed.json'],
    })
    assert.deepEqual(payload.opened_pairs, [{
      episode: 'EP44',
      calls: [{
        call_id: 'EP44-1111', stock_id: '1111', name: '已開獎', excess_pp: -1.25, verdict: '中',
      }],
    }])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('beforeEpisode 排除本集與未來 issuance，但保留本集替前集開出的 verdict', () => {
  const tempPodcast = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-before-episode-'))
  const ep48Dir = path.join(tempPodcast, 'ep48')
  const ep50Dir = path.join(tempPodcast, 'ep50')
  const ep52Dir = path.join(tempPodcast, 'ep52')
  fs.mkdirSync(ep48Dir)
  fs.mkdirSync(ep50Dir)
  fs.mkdirSync(ep52Dir)
  writeJson(path.join(ep48Dir, 'published-calls.json'), {
    episode: 'EP48', issued_at: '2026-08-21',
    window: { start: '2026-08-24', end: '2026-08-28' },
    calls: [{ call_id: 'EP48-2428', code: '2428', name: '興勤', quadrant: 4, scored: true }],
  })
  writeJson(path.join(ep50Dir, 'published-calls.json'), {
    episode: 'EP50', issued_at: '2026-08-28',
    window: { start: '2026-08-31', end: '2026-09-04' },
    calls: [{ call_id: 'EP50-6515', code: '6515', name: '穎崴', quadrant: 4, scored: true }],
  })
  writeJson(path.join(ep50Dir, 'verdicts.computed.json'), {
    episode: 'ep50',
    results: [{
      call_id: 'EP48-2428', code: '2428', name: '興勤', quadrant: 4,
      verdict: '平手', excess_pp: 3.2052,
    }],
  })
  writeJson(path.join(ep52Dir, 'published-calls.json'), {
    episode: 'EP52', issued_at: '2026-09-04',
    window: { start: '2026-09-07', end: '2026-09-11' },
    calls: [{ call_id: 'EP52-5274', code: '5274', name: '信驊', quadrant: 4, scored: true }],
  })
  // 未來 episode 即使誤帶同一 call_id，也不得污染 EP50 的 current reveal。
  writeJson(path.join(ep52Dir, 'verdicts.computed.json'), {
    episode: 'ep52',
    results: [{
      call_id: 'EP48-2428', code: '2428', name: '興勤', quadrant: 4,
      verdict: '失準', excess_pp: 99,
    }],
  })

  try {
    const payload = deriveQ4Disclosure(tempPodcast, { asOf: '2026-08-28', beforeEpisode: 'EP50' })
    assert.deepEqual(payload.historical_record, {
      published_count: 1,
      opened_count: 1,
      pending_count: 0,
      tie_count: 1,
      effective_denominator: 0,
      hit_count: 0,
      miss_count: 0,
    })
    assert.equal(payload.record_source.quadrant, 4)
    assert.equal(payload.record_source.join_key, 'call_id')
    assert.equal(payload.record_source.as_of, '2026-08-28')
    assert.equal(payload.record_source.before_episode, 'EP50')
    assert.equal(payload.record_source.published_calls.length, 1)
    assert.match(payload.record_source.published_calls[0], /ep48\/published-calls\.json$/)
    assert.equal(payload.record_source.verdicts.length, 1)
    assert.match(payload.record_source.verdicts[0], /ep50\/verdicts\.computed\.json$/)
    assert.equal(payload.opened_pairs[0].calls[0].verdict, '平手')
    assert.throws(
      () => deriveQ4Disclosure(tempPodcast, { asOf: '2026-08-28', beforeEpisode: 'episode-50' }),
      /beforeEpisode 不是 EP<正整數>/,
    )

    const currentLedgerPath = path.join(ep50Dir, 'published-calls.json')
    const mislabeled = JSON.parse(fs.readFileSync(currentLedgerPath, 'utf8'))
    mislabeled.episode = 'EP48'
    writeJson(currentLedgerPath, mislabeled)
    assert.throws(
      () => deriveQ4Disclosure(tempPodcast, { asOf: '2026-08-28', beforeEpisode: 'EP50' }),
      /episode 與目錄不符/,
    )
  } finally {
    fs.rmSync(tempPodcast, { recursive: true, force: true })
  }
})

test('canonical card-data 可承接 current ruling，但必須唯一並 pin current scan', () => {
  const tempPodcast = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-current-carrier-'))
  const ep48Dir = path.join(tempPodcast, 'ep48')
  const ep50Dir = path.join(tempPodcast, 'ep50')
  const cardsDir = path.join(ep50Dir, 'cards')
  fs.mkdirSync(ep48Dir)
  fs.mkdirSync(cardsDir, { recursive: true })
  writeJson(path.join(ep48Dir, 'published-calls.json'), {
    episode: 'EP48', issued_at: '2026-08-21',
    window: { start: '2026-08-24', end: '2026-08-28' },
    calls: [{ call_id: 'EP48-2428', code: '2428', name: '興勤', quadrant: 4, scored: true }],
  })
  writeJson(path.join(ep50Dir, 'published-calls.json'), {
    episode: 'EP50', issued_at: '2026-08-28', published_at: null,
    card_source: 'ep50/cards/card.html',
    window: { start: '2026-08-31', end: '2026-09-04' },
    calls: [{ call_id: 'EP50-6515', code: '6515', name: '穎崴', quadrant: 4, scored: true }],
  })
  writeJson(path.join(ep50Dir, 'verdicts.computed.json'), {
    episode: 'ep50',
    results: [{
      call_id: 'EP48-2428', code: '2428', name: '興勤', quadrant: 4,
      verdict: '平手', excess_pp: 3.2052,
    }],
  })
  const stale = deriveQ4Disclosure(tempPodcast, { asOf: '2026-08-21', beforeEpisode: 'EP50' })
  const current = deriveQ4Disclosure(tempPodcast, { asOf: '2026-08-28', beforeEpisode: 'EP50' })
  const scanPath = path.join(ep50Dir, 'biaotai-scan.json')
  writeJson(scanPath, {
    metadata: { selection_week_end: '2026-08-28' },
    divergence_ranking: [{ stock_id: '6515' }],
    q4_disclosure: stale,
  })
  const cardDataPath = path.join(cardsDir, 'card-data.json')
  writeJson(cardDataPath, {
    episode: 'EP50',
    generated_from: { 'biaotai-scan.json': sha256(scanPath) },
    q4_disclosure: current,
  })
  fs.writeFileSync(path.join(cardsDir, 'card.html'), `<main>${current.card_copy}</main>\n`)
  const command = [
    path.join(toolsDir, 'check-biaotai-card-disclosure.mjs'),
    'ep50', '--podcast-dir', tempPodcast,
  ]

  try {
    const pass = execFileSync(process.execPath, command, { encoding: 'utf8' })
    assert.match(pass, /canonical HTML disclosure 都符合/)

    const concise = `④ 歷史 ${current.historical_record.opened_count} 筆：` +
      `${current.historical_record.hit_count} 中、${current.historical_record.tie_count} 平手、` +
      `${current.historical_record.miss_count} 失準。`
    const conciseCardData = JSON.parse(fs.readFileSync(cardDataPath, 'utf8'))
    conciseCardData.q4_disclosure.card_copy = concise
    writeJson(cardDataPath, conciseCardData)
    fs.writeFileSync(path.join(cardsDir, 'card.html'), `<main>${concise}</main>\n`)
    const concisePass = execFileSync(process.execPath, command, { encoding: 'utf8' })
    assert.match(concisePass, /canonical HTML disclosure 都符合/)

    const wrongHash = JSON.parse(fs.readFileSync(cardDataPath, 'utf8'))
    wrongHash.generated_from['biaotai-scan.json'] = '0'.repeat(64)
    writeJson(cardDataPath, wrongHash)
    assert.throws(
      () => execFileSync(process.execPath, command, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
      (error) => {
        assert.match(`${error.stdout ?? ''}${error.stderr ?? ''}`, /沒有 pin current biaotai-scan/)
        return true
      },
    )

    writeJson(cardDataPath, {
      episode: 'EP50',
      generated_from: { 'biaotai-scan.json': sha256(scanPath) },
      q4_disclosure: current,
    })
    fs.mkdirSync(path.join(ep50Dir, 'duplicate'))
    writeJson(path.join(ep50Dir, 'duplicate', 'card-data.json'), { episode: 'EP50', q4_disclosure: current })
    assert.throws(
      () => execFileSync(process.execPath, command, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
      (error) => {
        assert.match(`${error.stdout ?? ''}${error.stderr ?? ''}`, /carrier 必須唯一/)
        return true
      },
    )
  } finally {
    fs.rmSync(tempPodcast, { recursive: true, force: true })
  }
})

test('④ 有入席但卡面缺 disclosure 會紅，放入同一句才綠', () => {
  const payload = deriveQ4Disclosure(podcastDir, { asOf: '2026-08-10' })
  const scan = { divergence_ranking: [{ stock_id: '5434' }], q4_disclosure: payload }
  assert.match(q4DisclosureCoverageError(scan, ['只有排行，沒有揭露']), /④ 有入席.*缺 disclosure/)
  assert.equal(q4DisclosureCoverageError(scan, [`前文 ${payload.card_copy} 後文`]), null)
  assert.equal(q4DisclosureCoverageError({ divergence_ranking: [], q4_disclosure: payload }, []), null)
})

test('卡面 consumer CLI 對缺句 RED、補句 GREEN', () => {
  const tempPodcast = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-card-disclosure-'))
  const priorDir = path.join(tempPodcast, 'ep42')
  const epDir = path.join(tempPodcast, 'ep44')
  fs.mkdirSync(priorDir)
  fs.mkdirSync(epDir)
  writeJson(path.join(priorDir, 'published-calls.json'), {
    episode: 'EP42',
    issued_at: '2026-08-01',
    window: { start: '2026-08-10', end: '2026-08-10' },
    calls: [{ call_id: 'EP42-5434', code: '5434', name: '崇越', quadrant: 4, scored: true }],
  })
  writeJson(path.join(priorDir, 'verdicts.computed.json'), {
    results: [{
      call_id: 'EP42-5434', code: '5434', name: '崇越', quadrant: 4,
      verdict: '中', excess_pp: 0.75,
    }],
  })
  const payload = deriveQ4Disclosure(tempPodcast, { asOf: '2026-08-10', beforeEpisode: 'EP44' })
  fs.writeFileSync(path.join(epDir, 'biaotai-scan.json'), JSON.stringify({
    metadata: { selection_week_end: '2026-08-10' },
    divergence_ranking: [{ stock_id: '5434' }],
    q4_disclosure: payload,
  }))
  const htmlPath = path.join(epDir, 'card.html')
  fs.writeFileSync(htmlPath, '<div class="card">④ 看戲別當佈局</div>')
  const cli = path.join(toolsDir, 'check-biaotai-card-disclosure.mjs')
  try {
    assert.throws(
      () => execFileSync(process.execPath, [cli, 'ep44', '--podcast-dir', tempPodcast], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      }),
      (error) => {
        assert.equal(error.status, 1)
        assert.match(`${error.stdout ?? ''}${error.stderr ?? ''}`, /④ 有入席.*缺 disclosure/)
        return true
      },
    )
    fs.writeFileSync(htmlPath, `<div class="card"><p>${payload.card_copy}</p></div>`)
    const output = execFileSync(process.execPath, [cli, 'ep44', '--podcast-dir', tempPodcast], { encoding: 'utf8' })
    assert.match(output, /PASS: ④ 有入席/)
  } finally {
    fs.rmSync(tempPodcast, { recursive: true, force: true })
  }
})
