#!/usr/bin/env node
// 建立開獎輸入，不計算績效、不補公開證明、不改上集事前契約。
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { evaluationOrderProblems } from './lib/evaluation-plan.mjs'
import { confirmedDualMarketClosure } from './lib/market-closure.mjs'

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const fail = (message) => { throw new Error(message) }
function date(value, label) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''))) fail(`${label} 必須是 YYYY-MM-DD`)
  const d = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(d.valueOf()) || d.toISOString().slice(0, 10) !== value) fail(`${label} 日期無效`)
  return value
}
function episode(value) {
  if (!/^ep\d+$/.test(String(value ?? ''))) fail('episode/source 必須是 ep<N>')
  return value
}
function read(root, rel) {
  const target = path.join(root, rel)
  const relative = path.relative(fs.realpathSync(root), fs.realpathSync(target))
  if (relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) fail(`${rel} 跳出 podcast root`)
  const bytes = fs.readFileSync(target)
  return { value: JSON.parse(bytes), sha256: hash(bytes), path: rel }
}
function same(a, b, label) {
  if (!isDeepStrictEqual(a, b)) fail(`${label} 不一致`)
}
export function prepareRevealInputs({ podcastDir = defaultRoot, episodeArg, sourceArg, priceStart, write = false, check = false, now = new Date() }) {
  episode(episodeArg); date(priceStart, 'price-start')
  const current = loadEpisodeContract({ podcastDir, episodeArg })
  const expectedWindowEnd = confirmedDualMarketClosure(current.registry.air_date)?.last_complete_session
    ?? current.registry.air_date
  if (sourceArg === 'previous-window') {
    const registry = read(podcastDir, 'episode-registry.json').value
    const matches = []
    for (const [key, entry] of Object.entries(registry.episodes)) {
      if (entry.slot_type !== 'fri' || entry.episode >= current.episode) continue
      if (!fs.existsSync(path.join(podcastDir, key, 'published-calls.json'))) continue
      const candidate = read(podcastDir, `${key}/published-calls.json`).value
      if (candidate.window?.end === expectedWindowEnd) matches.push(key)
    }
    if (matches.length !== 1) fail(`previous-window 必須exact一集，找到 ${matches.length}：${matches.join(',')}`)
    sourceArg = matches[0]
  }
  episode(sourceArg)
  if (Number(sourceArg.slice(2)) >= Number(episodeArg.slice(2))) fail('source 必須早於本集')
  const prior = loadEpisodeContract({ podcastDir, episodeArg: sourceArg })
  if (current.slotType !== 'fri' || prior.slotType !== 'fri') fail('本集與source均須為 Friday slot')
  if (current.registry.status === 'published') fail('已發布本集禁止初始化')
  const snapshot = read(podcastDir, `${sourceArg}/published-calls.json`)
  const contracts = read(podcastDir, `${sourceArg}/forecast-contracts.json`)
  const parent = snapshot.value
  const issuance = contracts.value
  same(parent.episode, sourceArg.toUpperCase(), 'published-calls episode')
  same(issuance.episode, sourceArg.toUpperCase(), 'forecast-contracts episode')
  if (issuance.parent_population !== 'published-calls.json') fail('source parent_population 必須是 published-calls.json')
  if (parent.forecast_role_policy !== 'quadrants-v2') fail('只支援現行 quadrants-v2 policy')
  const window = { start: date(parent.window?.start, 'window.start'), end: date(parent.window?.end, 'window.end') }
  same(window, { start: issuance.window?.start, end: issuance.window?.end }, 'source window')
  if (window.start >= window.end || priceStart >= window.start) fail('觀察窗／計價窗順序不合法')
  if (window.end !== expectedWindowEnd) {
    fail(`source window.end 必須等於本集最後完整交易日 ${expectedWindowEnd}`)
  }
  if (evaluationOrderProblems(issuance.evaluation_order).length) fail('source evaluation_order 不合格')
  if (typeof issuance.benchmark !== 'string' || !issuance.benchmark.trim()) fail('source benchmark 缺')
  if (!Array.isArray(parent.calls) || !Array.isArray(issuance.contracts)) fail('source calls/contracts 缺')
  if (parent.calls.some((call) => typeof call.scored !== 'boolean')) fail('每筆source call需明確 scored boolean')
  const calls = parent.calls.filter((call) => call.scored === true)
  if (!calls.length || calls.some((call) => !/^[1-9]\d{3}$/.test(call.code))) fail('scored calls 必須為非空普通股四碼母體')
  if (new Set(calls.map((c) => c.code)).size !== calls.length || new Set(calls.map((c) => c.call_id)).size !== calls.length) fail('scored calls 重複')
  if (calls.some((call) => call.call_id !== `${sourceArg.toUpperCase()}-${call.code}`)) fail('source call_id 與code不符')
  same(issuance.contracts.map((c) => c.call_id).sort(), calls.map((c) => c.call_id).sort(), 'source contract scored母體')
  for (const contract of issuance.contracts) {
    if (!issuance.profile_snapshots?.[contract.contract_profile]) fail(`${contract.call_id} 缺 frozen profile_snapshot`)
  }
  if (typeof parent.card_source !== 'string' || !parent.card_source.startsWith(`${sourceArg}/`)) fail('source card_source 必須指回source集')
  const card = path.join(podcastDir, parent.card_source)
  const cardRelative = path.relative(fs.realpathSync(podcastDir), fs.realpathSync(card))
  if (cardRelative.startsWith(`..${path.sep}`) || path.isAbsolute(cardRelative)) fail('card_source 跳出 podcast root')
  if (hash(fs.readFileSync(card)) !== parent.card_html_sha256) fail('source card HTML SHA 漂移')
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  const ref = (source) => ({ path: source.path, sha256: source.sha256 })
  const lock = {
    _note: '機械建立開獎輸入；建立日是真實作業日，不冒充事前鎖定。source只有本地封存不代表已公開；公開狀態由既有publication gate判斷。本檔不填績效。',
    episode: episodeArg.toUpperCase(),
    scoring_population: {
      source_episode: sourceArg.toUpperCase(), source_role: 'quadrants（卡④四象限）', codes: calls.map((c) => c.code),
      source_contract_snapshot: ref(contracts), source_published_snapshot: ref(snapshot),
      note: 'scored=true母體與source issuance contracts逐筆相等；不從口播或本週選股補入名單。',
    },
    broadcast_addition_policy: '揭露不計分（口播加點放 broadcast_disclosure[]，結果照報）',
    card03_is_forecast_role: false,
    carryover_policy: '續用案必須同時在當集預測卡④佔一席，否則當集收案（不得只在開獎卡掛續用）',
    evaluation_window: { ...window, source: `${sourceArg.toUpperCase()} published-calls.json window（卡④觀察週）` },
    price_window: {
      _why: '觀察窗與計價窗不同；計價基準日由後續collector的雙市場官方交易日曆獨立驗證。',
      start_rule: 'previous_trading_session(evaluation_window.start)', start_expected: priceStart, end: window.end,
      binding: 'producer 必須從 pinned 官方交易日曆獨立導出 start，再與 start_expected 比對；不一致即 BLOCK。',
    },
    benchmark: issuance.benchmark,
    locked_by: ['tools/prepare-reveal-inputs.mjs（來源機械核對，不代替人工裁決）'], locked_at: today,
  }
  const target = path.join(podcastDir, episodeArg, 'definition-lock.json')
  if (fs.existsSync(target)) {
    if (!check) fail('REFUSE_OVERWRITE: definition-lock.json 已存在；使用 --check 核對')
    const existing = read(podcastDir, `${episodeArg}/definition-lock.json`).value
    for (const key of ['episode', 'broadcast_addition_policy', 'card03_is_forecast_role', 'carryover_policy', 'benchmark']) same(existing[key], lock[key], key)
    for (const key of ['source_episode', 'source_role', 'source_contract_snapshot', 'source_published_snapshot']) same(existing.scoring_population?.[key], lock.scoring_population[key], `scoring_population.${key}`)
    same([...(existing.scoring_population?.codes ?? [])].sort(), [...lock.scoring_population.codes].sort(), 'scoring_population.codes')
    for (const key of ['start', 'end']) same(existing.evaluation_window?.[key], lock.evaluation_window[key], `evaluation_window.${key}`)
    for (const key of ['start_rule', 'start_expected', 'end']) same(existing.price_window?.[key], lock.price_window[key], `price_window.${key}`)
    return { status: 'CHECK_PASS', lock: existing }
  }
  if (check) fail('CHECK_MISSING: definition-lock.json 不存在')
  if (!write) return { status: 'PREVIEW', lock }
  // Re-read source pins immediately before publishing; no silent overwrite on concurrent init.
  for (const source of [snapshot, contracts]) same(read(podcastDir, source.path).sha256, source.sha256, `${source.path} write前SHA`)
  const temp = `${target}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`
  try {
    fs.writeFileSync(temp, `${JSON.stringify(lock, null, 2)}\n`, { flag: 'wx' })
    fs.linkSync(temp, target)
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp)
  }
  return { status: 'CREATED', lock }
}

export function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]
    if (key === '--write' || key === '--check') { args[key.slice(2)] = true; continue }
    const mapping = { '--episode': 'episodeArg', '--source': 'sourceArg', '--price-start': 'priceStart' }
    if (!mapping[key] || !argv[i + 1] || argv[i + 1].startsWith('--')) fail(`無效參數 ${key}`)
    args[mapping[key]] = argv[++i]
  }
  if (args.write && args.check) fail('--write 與 --check 不可同時使用')
  return args
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = prepareRevealInputs(parseArgs(process.argv.slice(2)))
    console.log(`${result.status} ${result.lock.episode} source=${result.lock.scoring_population.source_episode} codes=${result.lock.scoring_population.codes.join(',')} locked_at=${result.lock.locked_at}`)
    console.log('下一步：check-definition-lock.mjs → init-reveal-adjudication.mjs → recording runner；尚未計算績效或驗證公開狀態。')
  } catch (error) { console.error(`BLOCK: ${error.message}`); process.exitCode = 1 }
}
