#!/usr/bin/env node
// ④ disclosure semantic-class + 全 published call 開獎時效 gate。
// policy snapshot 必須等於 ep*/published-calls.json × ep*/verdicts.computed.json 的推導值；
// --write 是唯一更新入口，手填多一欄、少一筆未開獎、塞回測 pair 都會被 default check 擋下。
import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import { deriveQ4Disclosure } from './lib/biaotai-disclosure.mjs'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const defaultPodcastDir = path.resolve(toolsDir, '..')
const option = (name, fallback) => {
  const index = process.argv.indexOf(name)
  return index === -1 ? fallback : path.resolve(process.argv[index + 1])
}
const rawOption = (name, fallback) => {
  const index = process.argv.indexOf(name)
  return index === -1 ? fallback : process.argv[index + 1]
}
const podcastDir = option('--podcast-dir', defaultPodcastDir)
const policyPath = option(
  '--policy',
  path.join(podcastDir, 'data', 'biaotai-policy-q34-r6-2026-08-09.json'),
)
const write = process.argv.includes('--write')

try {
  const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8'))
  const pinnedScope = policy?.q4_disclosure_payload?.record_source ?? {}
  const asOf = rawOption('--as-of', pinnedScope.as_of)
  const beforeEpisode = rawOption('--before-episode', pinnedScope.before_episode)
  if (write && (!process.argv.includes('--as-of') || !process.argv.includes('--before-episode'))) {
    throw new Error('--write 必須顯式提供 --as-of YYYY-MM-DD 與 --before-episode EP<正整數>')
  }
  const publishedCallScope = write ? null : pinnedScope.published_calls
  const expected = deriveQ4Disclosure(podcastDir, {
    asOf,
    beforeEpisode,
    publishedCallScope,
    verdictBasis: 'baseline',
  })
  if (write) {
    policy.q4_disclosure_payload = expected
    fs.writeFileSync(policyPath, `${JSON.stringify(policy, null, 2)}\n`)
    console.log(`WRITE: ${policyPath}`)
  }

  const actual = write
    ? JSON.parse(fs.readFileSync(policyPath, 'utf8')).q4_disclosure_payload
    : policy.q4_disclosure_payload
  if (!isDeepStrictEqual(actual, expected)) {
    console.error('FAIL: q4_disclosure_payload 與第一手發布帳不一致')
    console.error(`actual=${JSON.stringify(actual, null, 2)}`)
    console.error(`expected=${JSON.stringify(expected, null, 2)}`)
    process.exit(1)
  }

  const record = expected.historical_record
  console.log(
    `PASS: ④ 發布 ${record.published_count}｜已開獎 ${record.opened_count}｜` +
    `未開獎 ${record.pending_count}｜中 ${record.hit_count}｜平手 ${record.tie_count}｜` +
    `失準 ${record.miss_count}`,
  )
  for (const pair of expected.opened_pairs) {
    console.log(`PAIR ${pair.episode}: ${pair.calls.map((call) => `${call.call_id} ${call.name} ${call.verdict}`).join('｜')}`)
  }
} catch (error) {
  console.error(`FAIL: ${error.message}`)
  process.exit(1)
}
