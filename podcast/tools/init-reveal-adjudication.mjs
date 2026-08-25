#!/usr/bin/env node
// EP49+ 錄音開獎線骨架 producer。
//
// 只從 definition-lock 與 source issuance snapshot 複製已鎖定的路徑、指紋與
// evaluation_order；不讀、不複製本集新 call contracts，也不代替 owner 創造事後裁定。
//
// 用法：node tools/init-reveal-adjudication.mjs ep49

import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { evaluationOrderProblems } from './lib/evaluation-plan.mjs'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ep = process.argv.slice(2).find((arg) => /^ep\d+$/.test(arg))

if (!ep) {
  console.error('用法：node tools/init-reveal-adjudication.mjs ep49')
  process.exit(2)
}
if (Number(ep.slice(2)) < 49) {
  console.error(`❌ ${ep.toUpperCase()} 是 legacy 集；分檔強制線從 EP49 起。`)
  process.exit(1)
}

const episodeDir = path.join(podcastDir, ep)
const outputPath = path.join(episodeDir, 'reveal-adjudication.json')
if (fs.existsSync(outputPath)) {
  console.error(`❌ REFUSE_OVERWRITE: ${ep}/reveal-adjudication.json 已存在`)
  process.exit(1)
}

const readJson = (rel) => {
  const absolute = path.join(podcastDir, rel)
  if (!fs.existsSync(absolute)) {
    console.error(`❌ 缺 ${rel}`)
    process.exit(1)
  }
  return JSON.parse(fs.readFileSync(absolute, 'utf8'))
}
const sha256File = (rel) => createHash('sha256')
  .update(fs.readFileSync(path.join(podcastDir, rel)))
  .digest('hex')
const assertPinned = (ref, expectedPath, label) => {
  if (!ref || ref.path !== expectedPath || !/^[0-9a-f]{64}$/.test(String(ref.sha256 ?? ''))) {
    console.error(`❌ definition-lock.scoring_population.${label} 必須鎖 ${expectedPath} 的 sha256`)
    process.exit(1)
  }
  const actual = sha256File(expectedPath)
  if (actual !== ref.sha256) {
    console.error(`❌ ${expectedPath} SHA 漂移：lock=${ref.sha256}，actual=${actual}`)
    process.exit(1)
  }
}

const lockRel = `${ep}/definition-lock.json`
const lock = readJson(lockRel)
if (String(lock.episode).toUpperCase() !== ep.toUpperCase()) {
  console.error(`❌ ${lockRel} episode=${lock.episode}，與 ${ep.toUpperCase()} 不符`)
  process.exit(1)
}
const sourceEpisode = String(lock.scoring_population?.source_episode ?? '').toUpperCase()
if (!/^EP\d+$/.test(sourceEpisode)) {
  console.error(`❌ ${lockRel} 缺合法 scoring_population.source_episode`)
  process.exit(1)
}

const sourceContractRel = `${sourceEpisode.toLowerCase()}/forecast-contracts.json`
assertPinned(
  lock.scoring_population.source_contract_snapshot,
  sourceContractRel,
  'source_contract_snapshot',
)
const sourceContracts = readJson(sourceContractRel)
const sourcePopulationRel = `${sourceEpisode.toLowerCase()}/${sourceContracts.parent_population || 'published-calls.json'}`
assertPinned(
  lock.scoring_population.source_published_snapshot,
  sourcePopulationRel,
  'source_published_snapshot',
)

const orderProblems = evaluationOrderProblems(sourceContracts.evaluation_order)
if (orderProblems.length) {
  console.error(`❌ ${sourceContractRel}: evaluation_order 不合格`)
  for (const problem of orderProblems) console.error(`   ${problem}`)
  process.exit(1)
}

const skeleton = {
  _note: '錄音開獎線專用。本檔不得放本集新 call contracts；post_result_adjudication 只能在 owner 真有事後裁定時手動填入。',
  schema_version: 'reveal-adjudication-v1',
  target_episode: ep.toUpperCase(),
  source_episode: sourceEpisode,
  evaluation_order: sourceContracts.evaluation_order,
  reveal_profile_source: lock.scoring_population.source_contract_snapshot,
  reveal_population_source: lock.scoring_population.source_published_snapshot,
  profile_snapshots: {},
  post_result_adjudication: null,
}

try {
  fs.writeFileSync(outputPath, `${JSON.stringify(skeleton, null, 2)}\n`, { flag: 'wx' })
} catch (error) {
  if (error?.code === 'EEXIST') {
    console.error(`❌ REFUSE_OVERWRITE: ${ep}/reveal-adjudication.json 已存在`)
    process.exit(1)
  }
  throw error
}

console.log(`PASS 建立 ${ep}/reveal-adjudication.json`)
console.log(`  source=${sourceEpisode} · adjudication=null（未假造 owner 裁定）`)
