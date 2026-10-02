#!/usr/bin/env node

import fs from 'node:fs'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'

import {
  captureForbiddenPathBaseline,
  COWORK_PHASES,
  CoworkBriefError,
  resolveCoworkBriefPath,
} from './build-cowork-brief.mjs'
import { checkCoworkBrief } from './check-cowork-brief.mjs'
import { inspectFridayOutlookBlock } from './check-friday-events.mjs'
import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { inspectWednesdayFixedUnits } from './lib/wednesday-sector-board.mjs'
import { inspectFridayFixedUnits } from './lib/friday-fixed-units.mjs'
import { COWORK_SELF_REVIEW_FIRST_EPISODE, validateCoworkSelfReview } from './lib/cowork-editorial-review.mjs'
import { checkWritingStyle } from './lib/cowork-style.mjs'

const DEFAULT_PODCAST_DIR = path.resolve(import.meta.dirname, '..')
const OBSOLETE_TEMPLATE_TERMS = Object.freeze([
  '拔韭甚歡',
  '凡夫視角',
  '狀態回報',
  '下飯結尾',
])
const SEGMENT_MARKERS = Object.freeze([
  /第\s*(?:一|1)\s*段/u,
  /第\s*(?:二|2)\s*段/u,
  /第\s*(?:三|3)\s*段/u,
])

// 免 VM 收件線（run-podcast-inbox-job.mjs）採用 staged 期間留下的 durable marker。
// 只要 lexists 就代表「staged 可能只寫了一半」，所有 consumer／checker 一律 BLOCK，
// 不讀內容判斷放行；唯一例外是 adapter 自己在 writer guard 下、拿它剛寫進 marker 的
// request_id＋guard_token 呼叫 postcheck（inboxTransactionBypass 兩欄都要 exact 相等）。
export const INBOX_TRANSACTION_MARKER = 'inbox-transaction.json'

export function inboxTransactionMarkerPath(podcastDir, episode) {
  return path.join(path.resolve(podcastDir), episode, 'cowork', INBOX_TRANSACTION_MARKER)
}

// lstat 版：symlink、目錄、讀不到權限都算「存在」——fail closed，只有 ENOENT 才是不存在。
export function inboxTransactionExists(podcastDir, episode) {
  try {
    fs.lstatSync(inboxTransactionMarkerPath(podcastDir, episode))
    return true
  } catch (error) {
    return error.code !== 'ENOENT'
  }
}

// 只給人看與給 adapter 比對 bypass；不是 regular file 或 JSON 壞掉回 null（呼叫端仍視為 BLOCK）。
export function readInboxTransactionMarker(podcastDir, episode) {
  const file = inboxTransactionMarkerPath(podcastDir, episode)
  try {
    const stats = fs.lstatSync(file)
    if (stats.isSymbolicLink() || !stats.isFile()) return null
    const value = JSON.parse(fs.readFileSync(file, 'utf8'))
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

function inboxTransactionBlockError(root, episode, bypass) {
  if (!inboxTransactionExists(root, episode)) return null
  const file = inboxTransactionMarkerPath(root, episode)
  const marker = readInboxTransactionMarker(root, episode)
  if (!bypass || typeof bypass !== 'object') {
    return `inbox transaction marker 存在（免 VM 採用未完成，staged 可能只寫一半），停止消費：${file}`
  }
  if (!marker || typeof bypass.request_id !== 'string' || typeof bypass.guard_token !== 'string' ||
      bypass.request_id !== marker.request_id || bypass.guard_token !== marker.guard_token) {
    return `inbox transaction bypass 與 marker 不符，拒絕放行：${file}`
  }
  return null
}

function isWithin(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function readJsonRegular(file, root, label) {
  let stats
  try {
    stats = fs.lstatSync(file)
  } catch (error) {
    throw new CoworkBriefError(`${label} 缺檔：${file}（${error.message}）`)
  }
  if (stats.isSymbolicLink() || !stats.isFile()) {
    throw new CoworkBriefError(`${label} 必須是 regular file 且不得為 symlink：${file}`)
  }
  const rootReal = fs.realpathSync(root)
  const fileReal = fs.realpathSync(file)
  if (!isWithin(rootReal, fileReal)) throw new CoworkBriefError(`${label} realpath 越出 podcast root：${file}`)
  try {
    return JSON.parse(fs.readFileSync(fileReal, 'utf8'))
  } catch (error) {
    throw new CoworkBriefError(`${label} JSON 解析失敗：${error.message}`)
  }
}

export function readStagedOutput(podcastDir, stagedPath) {
  const root = path.resolve(podcastDir)
  const lexical = path.resolve(root, stagedPath)
  if (!isWithin(root, lexical)) throw new CoworkBriefError(`staged output 越出 podcast root：${stagedPath}`)
  let stats
  try {
    stats = fs.lstatSync(lexical)
  } catch (error) {
    throw new CoworkBriefError(`staged output 缺檔：${stagedPath}（${error.message}）`)
  }
  if (stats.isSymbolicLink() || !stats.isFile()) {
    throw new CoworkBriefError(`staged output 必須是 regular file 且不得為 symlink：${stagedPath}`)
  }
  const rootReal = fs.realpathSync(root)
  const real = fs.realpathSync(lexical)
  if (!isWithin(rootReal, real)) throw new CoworkBriefError(`staged output realpath 越出 podcast root：${stagedPath}`)
  const source = fs.readFileSync(real, 'utf8')
  if (!source.trim()) throw new CoworkBriefError(`staged output 不得為空：${stagedPath}`)
  return source
}

function markdownHeadings(source) {
  return source
    .split(/\r?\n/u)
    .map((line) => line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/u)?.[1]?.trim())
    .filter(Boolean)
}

function checkResearchOutput(brief, source) {
  const errors = []
  const headings = new Set(markdownHeadings(source))
  for (const section of brief.output_contract.required_sections) {
    if (!headings.has(section)) errors.push(`research required section 缺 heading=${section}`)
  }
  return errors
}

export function checkWritingOutput(podcastDir, brief, source) {
  const errors = []
  for (const term of OBSOLETE_TEMPLATE_TERMS) {
    if (source.includes(term)) errors.push(`obsolete template 字串仍存在：${term}`)
  }

  const contract = loadEpisodeContract({
    podcastDir: path.resolve(podcastDir),
    episodeArg: brief.episode,
  })
  if (contract.type.segment_roles.length !== 3) {
    errors.push(`current canonical segment count 不是 3：${contract.type.segment_roles.length}`)
    return errors
  }
  const headings = markdownHeadings(source)
  const selectedIndexes = []
  for (let index = 0; index < contract.type.segment_roles.length; index += 1) {
    const segment = contract.type.segment_roles[index]
    const matches = headings
      .map((heading, headingIndex) => ({ heading, headingIndex }))
      .filter(({ heading }) => (
        SEGMENT_MARKERS[index].test(heading) &&
        segment.heading_lint_any_of.some((term) => heading.includes(term))
      ))
    if (matches.length !== 1) {
      errors.push(
        `writing 第 ${segment.n} 段缺 current heading：` +
        `需同時含「第${['一', '二', '三'][index]}段」與 ${segment.heading_lint_any_of.join('|')}`,
      )
      continue
    }
    selectedIndexes.push(matches[0].headingIndex)
  }
  if (selectedIndexes.length === 3 && !(
    selectedIndexes[0] < selectedIndexes[1] && selectedIndexes[1] < selectedIndexes[2]
  )) {
    errors.push('writing current 三段 heading 順序錯誤')
  }
  const explicitSegmentHeadings = headings.filter((heading) => /第\s*(?:一|二|三|四|五|1|2|3|4|5)\s*段/u.test(heading))
  if (explicitSegmentHeadings.length !== 3) {
    errors.push(`writing 必須恰有 3 個段落 heading，實際 ${explicitSegmentHeadings.length}`)
  }
  errors.push(...inspectFridayOutlookBlock(source, contract))
  // EP60+ 週三：寫稿當下就驗族群榜／對帳單在正文裡，錄前 gate 用同一支檢查。
  errors.push(...inspectWednesdayFixedUnits({ script: source, contract, podcastDir: path.resolve(podcastDir) })
    .issues.map((issue) => `writing ${issue}`))
  // EP61+ 週五：誰先表態、逐條開獎、上週預告與大小事 marker、下週行事曆、第一段不逐日——寫稿當下就驗。
  errors.push(...inspectFridayFixedUnits({ script: source, contract, podcastDir: path.resolve(podcastDir) })
    .issues.map((issue) => `writing ${issue}`))
  return errors
}

export function checkTitleAndDescriptionOutput(brief, source) {
  const errors = []
  const sections = source.split(/^#{1,6}\s+/mu).slice(1)
  for (const heading of ['推薦標題', '節目描述']) {
    const matching = sections.filter((section) => section.split(/\r?\n/u)[0].trim() === heading)
    if (matching.length !== 1 || !matching[0].split(/\r?\n/u).slice(1).join('\n').trim()) {
      errors.push(`title-and-description 需唯一非空「${heading}」段落`)
    }
    if (heading === '推薦標題' && matching.length === 1) {
      const title = matching[0].split(/\r?\n/u).slice(1).join('\n').trim()
      if (!title.startsWith(`EP.${brief.episode_number}｜`) || title === `EP.${brief.episode_number}｜`) {
        errors.push(`推薦標題需 EP.${brief.episode_number}｜ 前綴與實際標題`)
      }
    }
  }
  return errors
}

// EP54 起才驗；EP53 及以前是舊集，走 legacy 路徑不強制自審。這裡是 checkCoworkStaged
// 實際呼叫的 self-review gate：讀真檔案（research pack、review.md），交給純函式
// validateCoworkSelfReview 驗 SHA／anchor／時間／schema。machine 只驗結構與當版證據，
// 不判斷四問答得好不好——語意判斷留給 Cowork／Codex。
export function checkSelfReviewOutput(root, brief, scriptSource, titleSource) {
  const sourceErrors = {}
  let researchSource = null
  try {
    researchSource = readStagedOutput(root, `${brief.episode}/cowork/staged/research-pack.md`)
  } catch (error) {
    sourceErrors.research = error.message
  }

  let reviewText = null
  try {
    reviewText = readStagedOutput(root, `${brief.episode}/cowork/review.md`)
  } catch (error) {
    sourceErrors.reviewText = error.message
  }
  return checkSelfReviewContent({
    root, brief, script: scriptSource, title: titleSource, research: researchSource, reviewText, sourceErrors,
  })
}

// 字串版 self-review gate：三份 source 與 review.md 全文都由呼叫端提供（磁碟或收件 envelope），
// 判斷邏輯與 checkSelfReviewOutput 完全同一段，差別只在誰負責讀檔。
export function checkSelfReviewContent({
  root, brief, script, title, research, reviewText, sourceErrors = {}, now = new Date(),
  voiceRunner = spawnSync, currentScriptRelative = null,
}) {
  const errors = []
  if (title === null) {
    errors.push('cowork-self-review 缺 title-and-description staged 內容，無法驗 sources.title')
  }
  if (research === null) {
    errors.push(`cowork-self-review 讀不到同集研究包：${sourceErrors.research ?? '未提供 research-pack 內容'}`)
  }
  if (reviewText === null) {
    errors.push(`cowork-self-review 讀不到 review.md：${sourceErrors.reviewText ?? '未提供 review.md 內容'}`)
  }
  if (research === null || reviewText === null || title === null) return errors

  const { ok, errors: reviewErrors, review } = validateCoworkSelfReview({
    reviewText,
    episode: brief.episode,
    sources: { research, script, title },
    now,
  })
  if (!ok) errors.push(...reviewErrors.map((message) => `cowork-self-review ${message}`))
  if (ok) errors.push(...checkVoiceRevision(root, brief, review, script, voiceRunner, { currentRelative: currentScriptRelative }))
  return errors
}

// 只在自審明示「只改口吻」時觸發，沿用唯一自審，不另建表單或追改舊集。
// currentRelative：收件線 preflight 用——候選稿還沒落到 staged，先落到同集 cowork/ 內的
// 收據目錄再拿同一支 voice-edit-verify.py 驗；postcheck 仍用真 staged 路徑再驗一次。
// 不論 current 指到哪，baseline 都不得是 staged 稿本身，preflight 與 postcheck 才會同判。
export function checkVoiceRevision(root, brief, review, scriptSource, runner = spawnSync, { currentRelative = null } = {}) {
  if (Number(String(brief.episode).replace(/^ep/u, '')) < 55 || !Object.hasOwn(review, 'voice_revision')) return []
  const fail = message => [`voice-only revision ${message}`]
  const baseline = review.voice_revision
  if (!baseline || typeof baseline !== 'object' || Array.isArray(baseline) ||
      typeof baseline.baseline_path !== 'string' || !/^[a-f0-9]{64}$/u.test(baseline.baseline_sha256 ?? '')) {
    return fail('需 baseline_path 與 baseline_sha256，不能用 PASS 文字代替來源。')
  }
  const relative = baseline.baseline_path
  const expectedPrefix = `${brief.episode}/cowork/`
  if (!relative.startsWith(expectedPrefix) || relative.includes('\\') || relative.split('/').includes('..') || path.isAbsolute(relative)) {
    return fail('原稿須在同集 cowork/ 內，不得越界。')
  }
  const canonicalCurrent = `${brief.episode}/cowork/staged/broadcast-script.md`
  const current = currentRelative ?? canonicalCurrent
  if (typeof current !== 'string' || !current.startsWith(expectedPrefix) || current.includes('\\') || current.split('/').includes('..') || path.isAbsolute(current)) {
    return fail('修訂稿路徑須在同集 cowork/ 內，不得越界。')
  }
  if (path.resolve(root, relative) === path.resolve(root, current) || path.resolve(root, relative) === path.resolve(root, canonicalCurrent)) {
    return fail('原稿不能指向修訂稿本身。')
  }
  try {
    const rootReal = fs.realpathSync(root)
    const coworkRoot = path.join(rootReal, brief.episode, 'cowork')
    const baselineReal = fs.realpathSync(path.resolve(root, relative))
    const currentReal = fs.realpathSync(path.resolve(root, current))
    if (!isWithin(coworkRoot, baselineReal) || !isWithin(coworkRoot, currentReal)) return fail('原稿與修訂稿 realpath 須在同集 cowork/ 內。')
    const baselineStat = fs.statSync(baselineReal)
    const currentStat = fs.statSync(currentReal)
    if (baselineReal === currentReal || (baselineStat.dev === currentStat.dev && baselineStat.ino === currentStat.ino)) return fail('原稿不能透過路徑別名或 hardlink 指向修訂稿本身。')
    const original = readStagedOutput(root, relative)
    const originalBytes = fs.readFileSync(baselineReal)
    const actualSha = crypto.createHash('sha256').update(originalBytes).digest('hex')
    if (actualSha !== baseline.baseline_sha256) return fail('原稿 SHA 不符，停止交付。')
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    if (decoder.decode(originalBytes) !== original) return fail('原稿在讀取期間變動，須重驗。')
    decoder.decode(fs.readFileSync(currentReal))
    if (readStagedOutput(root, current) !== scriptSource) return fail('修訂稿在自審後變動，須重驗。')
    const result = runner('python3', [path.join(import.meta.dirname, 'voice-edit-verify.py'), path.resolve(root, relative), path.resolve(root, current)], {
      encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    })
    if (result.error || result.status !== 0) return fail(`四項檢查未通過（exit=${result.status ?? 'error'}）：${result.error?.message ?? ''}\n${String(result.stdout ?? '').trim()}\n${String(result.stderr ?? '').trim()}`)
    if (!fs.readFileSync(baselineReal).equals(originalBytes) || readStagedOutput(root, relative) !== original || readStagedOutput(root, current) !== scriptSource) return fail('比對期間原稿或修訂稿變動，須重驗。')
    return []
  } catch (error) {
    return fail(error.message)
  }
}

// 「判斷」層：吃字串，不讀 staged。checkCoworkStaged（磁碟）與收件線 preflight（envelope）
// 都呼叫這一支，所以兩邊是同一段程式而不是像的 mock。research／script／title／reviewText
// 傳「採用後磁碟會是什麼」；title 為 null 代表讀不到（磁碟版把讀檔錯誤放 sourceErrors.title）。
export function checkStagedContent({
  root, brief, phase, research = null, script = null, title = null, reviewText = null,
  sourceErrors = {}, now = new Date(), voiceRunner = spawnSync, currentScriptRelative = null,
}) {
  const errors = []
  let styleAudit = []
  let checkScope = phase === 'research' ? 'research-legacy-structure' : 'writing-legacy-structure'
  if (phase === 'research') {
    if (typeof research !== 'string' || !research.trim()) errors.push(`staged output 不得為空：${brief.output_contract.staged_path}`)
    else errors.push(...checkResearchOutput(brief, research))
    return { errors, checkScope, styleAudit }
  }
  if (typeof script !== 'string' || !script.trim()) {
    errors.push(`staged output 不得為空：${brief.output_contract.staged_path}`)
    return { errors, checkScope, styleAudit }
  }
  errors.push(...checkWritingOutput(root, brief, script))
  if (brief.output_contract.title_and_description_path) {
    if (title === null) errors.push(sourceErrors.title ?? `staged output 缺檔：${brief.output_contract.title_and_description_path}`)
    else errors.push(...checkTitleAndDescriptionOutput(brief, title))
  }
  if (Number(brief.episode_number) >= COWORK_SELF_REVIEW_FIRST_EPISODE) {
    checkScope = 'writing-self-review-evidence'
    errors.push(...checkSelfReviewContent({
      root, brief, script, title, research, reviewText, sourceErrors, now, voiceRunner, currentScriptRelative,
    }))
  }
  const style = checkWritingStyle({
    episodeNumber: brief.episode_number, script, title,
    scriptPath: brief.output_contract.staged_path,
    titlePath: brief.output_contract.title_and_description_path,
  })
  styleAudit = style.audits
  errors.push(...style.errors)
  return { errors, checkScope, styleAudit }
}

export function checkCoworkStaged({
  podcastDir = DEFAULT_PODCAST_DIR,
  episodeArg,
  phase,
  briefChecker = checkCoworkBrief,
  inboxTransactionBypass = null,
  now = new Date(),
}) {
  const root = path.resolve(podcastDir)
  // 半採用 marker 排在所有讀取之前：這時 staged 不是任何一版，連 brief 都不該拿來當 authority。
  if (/^ep\d+$/u.test(String(episodeArg ?? ''))) {
    const blocked = inboxTransactionBlockError(root, episodeArg, inboxTransactionBypass)
    if (blocked) return { ok: false, errors: [blocked], stagedPath: null, check_scope: 'inbox-transaction-blocked', style_audit: [] }
  }
  // 先證明 brief 仍與 current registry、inputs、canonical baseline 一致；
  // 這一關沒過就不讀 staged，避免用被竄改的 output_contract 當路徑 authority。
  const briefResult = briefChecker({ podcastDir, episodeArg, phase })
  if (!briefResult.ok) return { ok: false, errors: briefResult.errors, stagedPath: null }

  let brief
  try {
    brief = readJsonRegular(resolveCoworkBriefPath(root, episodeArg, phase), root, 'cowork brief')
  } catch (error) {
    return { ok: false, errors: [error.message], stagedPath: null }
  }

  const errors = []
  try {
    const currentBaseline = captureForbiddenPathBaseline(root, brief.guardrails.forbidden_paths)
    if (!isDeepStrictEqual(brief.guardrails.forbidden_path_baseline, currentBaseline)) {
      errors.push('forbidden path baseline 與 current filesystem 不一致')
    }
  } catch (error) {
    errors.push(error.message)
  }
  if (errors.length) return { ok: false, errors, stagedPath: brief.output_contract.staged_path }

  let source
  try {
    source = readStagedOutput(root, brief.output_contract.staged_path)
  } catch (error) {
    return {
      ok: false,
      errors: [error.message],
      stagedPath: brief.output_contract.staged_path,
    }
  }

  // 「讀」層：只負責把磁碟上的 staged 讀成字串，判斷全交給 checkStagedContent。
  const sources = { research: null, script: null, title: null, reviewText: null }
  const sourceErrors = {}
  if (phase === 'research') sources.research = source
  else {
    sources.script = source
    if (brief.output_contract.title_and_description_path) {
      try {
        sources.title = readStagedOutput(root, brief.output_contract.title_and_description_path)
      } catch (error) { sourceErrors.title = error.message }
    }
    if (Number(brief.episode_number) >= COWORK_SELF_REVIEW_FIRST_EPISODE) {
      try {
        sources.research = readStagedOutput(root, `${brief.episode}/cowork/staged/research-pack.md`)
      } catch (error) { sourceErrors.research = error.message }
      try {
        sources.reviewText = readStagedOutput(root, `${brief.episode}/cowork/review.md`)
      } catch (error) { sourceErrors.reviewText = error.message }
    }
  }
  const content = checkStagedContent({ root, brief, phase, ...sources, sourceErrors, now })
  errors.push(...content.errors)
  return {
    ok: errors.length === 0,
    errors,
    stagedPath: brief.output_contract.staged_path,
    // 只證明「這版有留下自審證據、SHA 與 anchor 對得上」，不等於 recording-ready——
    // 可不可以錄仍要人／Codex 看過整稿判斷，這裡不冒充那個判斷。
    check_scope: content.checkScope,
    style_audit: content.styleAudit,
  }
}

function parseCli(argv) {
  const options = {
    podcastDir: DEFAULT_PODCAST_DIR,
    episodeArg: null,
    phase: null,
    check: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--check') {
      if (options.check) throw new CoworkBriefError('--check 重複')
      options.check = true
      continue
    }
    if (['--episode', '--phase', '--podcast-dir'].includes(token)) {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) throw new CoworkBriefError(`${token} 缺值`)
      index += 1
      if (token === '--episode') options.episodeArg = value
      if (token === '--phase') options.phase = value
      if (token === '--podcast-dir') options.podcastDir = path.resolve(value)
      continue
    }
    throw new CoworkBriefError(`未知參數：${token}`)
  }
  if (!options.check) throw new CoworkBriefError('必須指定 --check')
  if (!/^ep\d+$/.test(String(options.episodeArg ?? ''))) throw new CoworkBriefError('缺 --episode ep<N>')
  if (!COWORK_PHASES.includes(options.phase)) throw new CoworkBriefError('缺 --phase research|writing')
  return options
}

function main() {
  let options
  try {
    options = parseCli(process.argv.slice(2))
  } catch (error) {
    console.error(`COWORK_STAGED_BLOCKED ${error.message}`)
    process.exit(2)
  }
  const result = checkCoworkStaged(options)
  for (const audit of result.style_audit ?? []) console.log(`COWORK_STYLE_AUDIT ${JSON.stringify(audit)}`)
  if (!result.ok) {
    for (const error of result.errors) console.error(`COWORK_STAGED_BLOCKED ${error}`)
    process.exit(1)
  }
  console.log(
    `COWORK_STAGED_PASS ${options.episodeArg} phase=${options.phase} path=${result.stagedPath}`,
  )
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
if (isMain) main()
