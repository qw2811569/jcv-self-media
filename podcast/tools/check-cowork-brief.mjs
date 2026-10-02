#!/usr/bin/env node

import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'

import validateSchema, { SCHEMA_SHA256 } from './vendor/cowork-brief-validator.mjs'

import {
  buildCoworkBrief,
  COWORK_PHASES,
  CoworkBriefError,
  resolveCoworkBriefPath,
  isCodeFirst,
  researchVoiceRoleLeaks,
} from './build-cowork-brief.mjs'
import { hasBoundSourceFreeze, readActiveBoundMethodSnapshots } from './lib/bound-method-snapshots.mjs'
import { compatibleFridayBriefRegistrySha } from './lib/card-registry-source.mjs'

const DEFAULT_PODCAST_DIR = path.resolve(import.meta.dirname, '..')
const SCHEMA_PATH = path.join(import.meta.dirname, 'cowork-brief.schema.json')

function isWithin(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function posixRelative(root, candidate) {
  return path.relative(root, candidate).split(path.sep).join('/')
}

function readActualBrief(podcastDir, episodeArg, phase) {
  const target = resolveCoworkBriefPath(podcastDir, episodeArg, phase)
  let stats
  try {
    stats = fs.lstatSync(target)
  } catch (error) {
    throw new CoworkBriefError(`brief 缺檔：${target}（${error.message}）`)
  }
  if (stats.isSymbolicLink() || !stats.isFile()) {
    throw new CoworkBriefError(`brief 必須是 regular file 且不得為 symlink：${target}`)
  }
  const rootReal = fs.realpathSync(path.resolve(podcastDir))
  const targetReal = fs.realpathSync(target)
  if (!isWithin(rootReal, targetReal)) throw new CoworkBriefError(`brief realpath 越出 podcast root：${target}`)

  let value
  try {
    value = JSON.parse(fs.readFileSync(targetReal, 'utf8'))
  } catch (error) {
    throw new CoworkBriefError(`brief JSON 解析失敗：${error.message}`)
  }
  return {
    value,
    target: targetReal,
    relativePath: posixRelative(rootReal, targetReal),
  }
}

function schemaValidator() {
  let bytes
  try {
    bytes = fs.readFileSync(SCHEMA_PATH)
  } catch (error) {
    throw new CoworkBriefError(`cowork brief schema 無法讀取：${error.message}`)
  }
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== SCHEMA_SHA256) {
    throw new CoworkBriefError('cowork brief schema 與 portable validator 不一致；請在維護端重新產製，Cowork 不安裝套件')
  }
  return validateSchema
}

function schemaErrors(brief) {
  const validate = schemaValidator()
  if (validate(brief)) return []
  return validate.errors.map((error) => (
    `schema ${error.instancePath || '/'} ${error.message}`
  ))
}

export function compareReceipts(actual, expected, { podcastDir, episodeArg }) {
  const errors = []
  const actualInputs = actual.required_inputs
  const expectedInputs = expected.required_inputs
  const actualRoles = actualInputs.map((receipt) => receipt.role)
  const expectedRoles = expectedInputs.map((receipt) => receipt.role)
  if (new Set(actualRoles).size !== actualRoles.length) errors.push('required_inputs role 重複')
  const actualPaths = actualInputs.map((receipt) => receipt.path)
  if (new Set(actualPaths).size !== actualPaths.length) errors.push('required_inputs path 重複')

  const actualByRole = new Map(actualInputs.map((receipt) => [receipt.role, receipt]))
  const expectedByRole = new Map(expectedInputs.map((receipt) => [receipt.role, receipt]))
  for (const role of expectedRoles) {
    const actualReceipt = actualByRole.get(role)
    const expectedReceipt = expectedByRole.get(role)
    if (!actualReceipt) {
      errors.push(`required input 缺 role=${role}`)
      continue
    }
    if (actualReceipt.path !== expectedReceipt.path) {
      errors.push(`path 漂移 role=${role} expected=${expectedReceipt.path} actual=${actualReceipt.path}`)
    }
    const priorWednesdayPublished = role === 'episode_registry'
      && actualReceipt.path === 'episode-registry.json'
      && expectedReceipt.path === 'episode-registry.json'
      && compatibleFridayBriefRegistrySha(path.join(podcastDir, actualReceipt.path),
        episodeArg, actualReceipt.sha256, actualReceipt.bytes)
    if (actualReceipt.bytes !== expectedReceipt.bytes && !priorWednesdayPublished) {
      errors.push(`bytes 漂移 role=${role} expected=${expectedReceipt.bytes} actual=${actualReceipt.bytes}`)
    }
    if (actualReceipt.sha256 !== expectedReceipt.sha256 && !priorWednesdayPublished) {
      errors.push(`SHA 漂移 role=${role} expected=${expectedReceipt.sha256} actual=${actualReceipt.sha256}`)
    }
    if (actualReceipt.producer_lane !== expectedReceipt.producer_lane) {
      errors.push(
        `producer_lane 漂移 role=${role} ` +
        `expected=${expectedReceipt.producer_lane} actual=${actualReceipt.producer_lane}`,
      )
    }
  }
  for (const role of actualRoles) {
    if (!expectedByRole.has(role)) errors.push(`required_inputs 有未授權 role=${role}`)
  }
  return errors
}

function comparePayload(actual, expected) {
  const errors = []
  const fields = [
    'schema_version',
    'episode',
    'episode_number',
    'phase',
    'slot_type',
    'air_date',
    'post_close_witness',
    'recording_resume',
    'replay',
    'input_dispositions',
    'canonical_contract',
    'task',
    'guardrails',
    'output_contract',
  ]
  for (const field of fields) {
    if (!isDeepStrictEqual(actual[field], expected[field])) {
      errors.push(`${field} 與 current registry／canonical brief contract 不一致`)
    }
  }
  return errors
}

function compareForbiddenBaseline(actual, current) {
  const errors = []
  const currentByPath = new Map(current.map((item) => [item.path, item]))
  for (const baseline of actual) {
    const now = currentByPath.get(baseline.path)
    if (!now) {
      errors.push(`forbidden path baseline current 缺 path=${baseline.path}`)
      continue
    }
    if (baseline.state !== now.state) {
      errors.push(
        `forbidden path baseline 漂移 path=${baseline.path} ` +
        `baseline=${baseline.state} current=${now.state}`,
      )
      continue
    }
    if (baseline.state === 'present' && baseline.bytes !== now.bytes) {
      errors.push(
        `forbidden path baseline bytes 漂移 path=${baseline.path} ` +
        `baseline=${baseline.bytes} current=${now.bytes}`,
      )
    }
    if (baseline.state === 'present' && baseline.sha256 !== now.sha256) {
      errors.push(`forbidden path baseline SHA 漂移 path=${baseline.path}`)
    }
  }
  const actualPaths = new Set(actual.map((item) => item.path))
  for (const now of current) {
    if (!actualPaths.has(now.path)) errors.push(`forbidden path baseline 缺 path=${now.path}`)
  }
  return errors
}

export function checkCoworkBrief({
  podcastDir = DEFAULT_PODCAST_DIR,
  episodeArg,
  phase,
  dailyAnalysis = null,
  // 重算 expected 時要走跟 builder 同一個 selection validation 驗證器；
  // 預設 null＝用 tools/selection-validation.mjs 的匯出。
  verifySelectionValidation = null,
}) {
  const errors = []
  let actualRecord
  try {
    actualRecord = readActualBrief(podcastDir, episodeArg, phase)
  } catch (error) {
    return {
      ok: false,
      errors: [error.message],
      inputCount: 0,
      relativePath: `${episodeArg}/cowork/brief.${phase}.json`,
    }
  }

  try {
    errors.push(...schemaErrors(actualRecord.value))
  } catch (error) {
    errors.push(error.message)
  }
  if (errors.length) {
    return {
      ok: false,
      errors,
      inputCount: Array.isArray(actualRecord.value?.required_inputs)
        ? actualRecord.value.required_inputs.length
        : 0,
      relativePath: actualRecord.relativePath,
    }
  }

  let expected
  try {
    const frozen = Number(episodeArg?.slice(2)) >= 58
      && hasBoundSourceFreeze({ podcastDir, episode: episodeArg })
      ? readActiveBoundMethodSnapshots({ podcastDir, episode: episodeArg }) : null
    expected = buildCoworkBrief({
      podcastDir, episodeArg, phase, dailyAnalysis, verifySelectionValidation,
      boundMethodSnapshots: frozen,
      resumeRecording: Object.hasOwn(actualRecord.value, 'recording_resume'),
      replay: Object.hasOwn(actualRecord.value, 'replay'),
      validatedAt: actualRecord.value.recording_resume?.validated_at,
      // checker 是 consumer：執行環境只掛 podcast 資料夾，重算 expected 只能驗 folder-local snapshot，
      // canonical 是否仍一致由 producer（research prepare）在綁定當下負責。
      trackingUniverseAuthority: 'bound',
    })
  } catch (error) {
    errors.push(error.message)
  }
  if (!expected) {
    return {
      ok: false,
      errors,
      inputCount: actualRecord.value.required_inputs.length,
      relativePath: actualRecord.relativePath,
    }
  }

  const codeFirst = isCodeFirst({ episode: expected.episode_number, coworkReplay: expected.replay })
  if (phase === 'research') {
    const eventOutputs = actualRecord.value.required_inputs.filter((receipt) => ['event_review_verdicts', 'event_forward_register'].includes(receipt.role))
    if (eventOutputs.length) errors.push('research phase 不得把本集事件裁決輸出當raw前置：event_review_verdicts／event_forward_register')
    // 允許清單只准有一份。原本這裡自己寫死 ['voice_profile', 'audience_and_tone']，
    // builder 那邊一綁 voice_lexicon 就會在這裡被判 leak，兩邊各寫一次＝下一次漂移的位置。
    const leaked = researchVoiceRoleLeaks(
      actualRecord.value.required_inputs.map((receipt) => receipt.role),
      { episode: expected.episode_number, coworkReplay: expected.replay },
    )
    if (leaked.length) errors.push(`research phase 禁止 audience／voice inputs：${leaked.join('、')}`)
  }
  if (phase === 'writing') {
    for (const role of ['staged_research_pack', 'audience_and_tone', 'voice_profile', ...(codeFirst ? [] : ['audience_brief'])]) {
      if (!actualRecord.value.required_inputs.some((receipt) => receipt.role === role)) {
        errors.push(`writing phase 缺必要 role=${role}`)
      }
    }
  }
  errors.push(...compareReceipts(actualRecord.value, expected, { podcastDir, episodeArg }))
  errors.push(...compareForbiddenBaseline(
    actualRecord.value.guardrails.forbidden_path_baseline,
    expected.guardrails.forbidden_path_baseline,
  ))
  errors.push(...comparePayload(actualRecord.value, expected))

  return {
    ok: errors.length === 0,
    errors,
    inputCount: actualRecord.value.required_inputs.length,
    relativePath: actualRecord.relativePath,
  }
}

function parseCli(argv) {
  const options = {
    podcastDir: DEFAULT_PODCAST_DIR,
    episodeArg: null,
    phase: null,
    dailyAnalysis: null,
    check: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--check') {
      if (options.check) throw new CoworkBriefError('--check 重複')
      options.check = true
      continue
    }
    if (['--episode', '--phase', '--daily-analysis', '--podcast-dir'].includes(token)) {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) throw new CoworkBriefError(`${token} 缺值`)
      index += 1
      if (token === '--episode') options.episodeArg = value
      if (token === '--phase') options.phase = value
      if (token === '--daily-analysis') options.dailyAnalysis = value
      if (token === '--podcast-dir') options.podcastDir = path.resolve(value)
      continue
    }
    throw new CoworkBriefError(`未知參數：${token}`)
  }
  if (!options.check) throw new CoworkBriefError('必須指定 --check')
  if (!/^ep\d+$/.test(String(options.episodeArg ?? ''))) {
    throw new CoworkBriefError('缺 --episode ep<N>')
  }
  if (!COWORK_PHASES.includes(options.phase)) {
    throw new CoworkBriefError('缺 --phase research|writing')
  }
  return options
}

function main() {
  let options
  try {
    options = parseCli(process.argv.slice(2))
  } catch (error) {
    console.error(`COWORK_BRIEF_BLOCKED ${error.message}`)
    process.exit(2)
  }
  const result = checkCoworkBrief(options)
  if (!result.ok) {
    for (const error of result.errors) console.error(`COWORK_BRIEF_BLOCKED ${error}`)
    process.exit(1)
  }
  console.log(
    `COWORK_BRIEF_PASS ${options.episodeArg} phase=${options.phase} inputs=${result.inputCount} path=${result.relativePath}`,
  )
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
if (isMain) main()
