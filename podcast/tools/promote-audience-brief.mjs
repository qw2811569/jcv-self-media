#!/usr/bin/env node
// promote-audience-brief.mjs — 主筆 staged 受眾 brief → canonical ep<N>/audience-brief.json（EP59 起）
//
// 為什麼要這一步：圖卡 gate（check-card-process CARD-AUD-01、gen-sector-card）要讀當集
// audience-brief.json，但 EP53 起沒有任何 producer 在出卡前寫它。EP55／EP57 卡片兩輪燒在缺 brief，
// EP56／EP58 的 brief 是錄完之後才補，跟錄前採用的版本對不上。這支讓既有 author research 那一次
// 模型呼叫順手交 staged 版，由 author job 在自己的 writer guard＋交易 marker 內原位元組升格。
//
// 不做的事：
// - 不開模型、不憑空生成缺件、不覆寫既有 canonical（link(2) 對既有檔 EEXIST）。
// - 不碰 editorial-thesis.md：它在 research brief 的禁寫基準裡，一出現 research check 就紅。
// - 不追溯 EP58 以前：那些集的 brief 已被錄前採用或卡片收據綁住，改哪邊都會讓另一邊紅。
// - 已錄、已發布、錄前互審（delivery）已開始的集一律不升格：delivery 的 proposal subject 含
//   audience-brief.json，互審途中 bytes 一變就會落到計入額度的重審。
// - 缺件或不過驗只回報，不擋研究、寫稿或錄音；只讓圖卡等待。
//
// CLI 只驗 staged 內容、不寫檔，給主筆交件前自查：
//   node tools/promote-audience-brief.mjs --episode ep<N> [--podcast-dir path]
// 寫入只由 run-podcast-author-job.mjs 以 in-process 呼叫 promoteAudienceBrief()，帶它持有的 guard token。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { checkCoworkBrief } from './check-cowork-brief.mjs'
import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { AUTHOR_TRANSACTION_RELATIVE } from './lib/podcast-author-policy.mjs'
import { cardDateLabel } from './lib/episode-artifacts.mjs'
import {
  currentCanonicalRefs,
  readCanonicalAudienceVersion,
  validateAudienceBrief,
} from './lib/audience-tone-contract.mjs'

const DEFAULT_PODCAST_DIR = path.resolve(import.meta.dirname, '..')
export const AUDIENCE_BRIEF_PROMOTION_FIRST_EPISODE = 59
export const AUDIENCE_BRIEF_PROMOTION_SCHEMA = 'audience-brief-promotion/v1'
export const STAGED_AUDIENCE_BRIEF = 'cowork/staged/audience-brief.json'
export const CANONICAL_AUDIENCE_BRIEF = 'audience-brief.json'
export const AUDIENCE_BRIEF_PROMOTION_RECEIPT = 'cowork/audience-brief-promotion.json'
const AUTHOR_SCHEMA_VERSION = 'podcast-author/v1'
const WRITABLE_STATUSES = new Set(['planned', 'in_production'])
const RECORDING_MARKERS = ['recording-binding.json', 'cowork/recording-completed.json']
const INBOX_TRANSACTION = 'cowork/inbox-transaction.json'
const GUARD_OWNER = 'cowork/.session-lock/owner'
// 與 gen-sector-card.mjs 的 FORBIDDEN_PUBLIC_SCOPE 同一條；那支 import 時會載 playwright，
// 不能直接 import。兩邊字面值由 promote-audience-brief.test.mjs 逐字比對，漂了會紅。
export const SECTOR_BOARD_FORBIDDEN_CHECKPOINT = /(?:Top|TOP)\s*(?:40|50)|前\s*(?:40|50)\s*名|只有/u
const SECTOR_BOARD_SCOPE = '本週族群榜'
// 週五兩個動態系列的目錄名，權威是 lib/weekly-taiwan-watch.mjs 的 SERIES_PROFILES.*.seriesDirName。
// 不直接 import：那支在 import 當下就讀 data/weekly-taiwan-watch-authorities.json，author job 一載入
// 本模組就多一個「資料檔壞了整支起不來」的依賴，會拖到研究與錄音。兩邊由測試逐字比對。
export const DYNAMIC_SERIES_DIRS = Object.freeze({
  weekly_taiwan_watch: '每週台股大小事',
  weekly_event_review: '上週大小事開獎',
})

export class AudienceBriefPromotionError extends Error {
  constructor(message, exitCode = 1) {
    super(message)
    this.name = 'AudienceBriefPromotionError'
    this.exitCode = exitCode
  }
}

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex')

function episodeNumber(episodeArg) {
  const match = /^ep([1-9][0-9]*)$/u.exec(String(episodeArg ?? ''))
  if (!match) throw new AudienceBriefPromotionError(`episode 必須是 ep<N>：${String(episodeArg)}`, 2)
  return Number(match[1])
}

function isWithin(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

// absent / file / other。每一層都不准 symlink；other 一律當異常，不猜。
function pathState(root, relative) {
  const lexical = path.resolve(root, relative)
  if (!isWithin(root, lexical)) return { state: 'other', reason: `越出 podcast root：${relative}` }
  let cursor = root
  for (const part of path.relative(root, lexical).split(path.sep)) {
    cursor = path.join(cursor, part)
    let stats
    try {
      stats = fs.lstatSync(cursor)
    } catch (error) {
      if (error.code === 'ENOENT') return { state: 'absent', lexical }
      return { state: 'other', reason: `無法讀取 ${relative}：${error.message}` }
    }
    if (stats.isSymbolicLink()) return { state: 'other', reason: `不接受 symlink：${relative}` }
    if (cursor !== lexical && !stats.isDirectory()) return { state: 'other', reason: `路徑中段不是目錄：${relative}` }
  }
  const stats = fs.lstatSync(lexical)
  if (stats.isDirectory()) return { state: 'directory', lexical }
  if (!stats.isFile()) return { state: 'other', reason: `必須是 regular file：${relative}` }
  const real = fs.realpathSync(lexical)
  if (!isWithin(fs.realpathSync(root), real)) return { state: 'other', reason: `realpath 越出 podcast root：${relative}` }
  const bytes = fs.readFileSync(real)
  return { state: 'file', lexical, bytes, sha256: sha256(bytes), nlink: stats.nlink }
}

// 系列目錄名只從既有權威推，不在這裡另列一份：週三兩組與週五「下週族群風向」取
// episode-types.json manifest 路徑的第一段，週五兩組動態系列取 DYNAMIC_SERIES_DIRS（與 weekly-taiwan-watch 同源）。
// check-card-process 會要求 carousel_scopes 與 ep<N>/ 直下實際系列目錄一一對上，而 EP59 起卡片模型
// 不能改 brief，所以名字必須在研究時就定對。
export function expectedCarouselScopes(podcastDir, slotType, episode) {
  const types = JSON.parse(fs.readFileSync(path.join(podcastDir, 'tools/episode-types.json'), 'utf8'))
  const type = types.types?.[slotType]
  if (!type) throw new AudienceBriefPromotionError(`episode-types 沒有 slot_type=${String(slotType)}`)
  const scopes = new Set()
  for (const value of Object.values(type.manifest_artifacts ?? {})) {
    for (const file of typeof value === 'string' ? [value] : Object.values(value ?? {})) {
      if (typeof file === 'string' && file.includes('/')) scopes.add(file.split('/')[0])
    }
  }
  for (const [role, rule] of Object.entries(type.dynamic_manifest_artifacts ?? {})) {
    if (Number(rule?.since_episode ?? Infinity) > episode) continue
    const dir = DYNAMIC_SERIES_DIRS[role]
    if (!dir) throw new AudienceBriefPromotionError(`動態系列 ${role} 沒有固定目錄名，無法預先宣告 carousel_scopes`)
    scopes.add(dir)
  }
  return [...scopes]
}

// canonical_refs 的 rel 是 root 方法檔名；EP58+ prompt 不得出現 root 方法檔名（模型可能改讀 root 新版），
// 所以 prompt 只給 role＋SHA，rel 由主筆照當集 method-snapshots manifest 同 role 的 source_path 填。
const CANONICAL_REF_ROLES = Object.freeze({
  'audience-and-tone.md': 'audience_and_tone',
  'voice-profile-奎叔.md': 'voice_profile',
  'card-format-system.md': 'card_format_system',
})

// 給主筆 prompt 的程式算值：這幾項抄錯只會讓 validator 紅，由程式給比讓模型自己算可靠。
export function audienceBriefAuthorGuide({ podcastDir = DEFAULT_PODCAST_DIR, episodeArg, slotType }) {
  const root = path.resolve(podcastDir)
  const episode = episodeNumber(episodeArg)
  const refs = currentCanonicalRefs(root, episode)
  return {
    episode_label: `EP${episode}`,
    audience_version: readCanonicalAudienceVersion(root, episode),
    canonical_refs: refs,
    canonical_ref_roles: refs.map(ref => {
      const role = CANONICAL_REF_ROLES[ref.rel]
      if (!role) throw new AudienceBriefPromotionError(`canonical_refs 出現未知 rel：${ref.rel}`)
      return { role, sha256: ref.sha256 }
    }),
    carousel_scopes: expectedCarouselScopes(root, slotType, episode),
    staged_path: `${episodeArg}/${STAGED_AUDIENCE_BRIEF}`,
    canonical_path: `${episodeArg}/${CANONICAL_AUDIENCE_BRIEF}`,
  }
}

function evidenceSourceErrors(brief, root, episodeArg) {
  const errors = []
  const episodeDir = path.join(root, episodeArg)
  const rootReal = fs.realpathSync(root)
  for (const [index, evidence] of (Array.isArray(brief.evidence) ? brief.evidence : []).entries()) {
    const source = typeof evidence?.source === 'string' ? evidence.source.trim() : ''
    if (!source || /^https:\/\//iu.test(source)) continue
    const rel = source.split('#')[0]
    const found = [path.resolve(episodeDir, rel), path.resolve(root, rel)].some(candidate => {
      if (!isWithin(root, candidate)) return false
      try {
        const real = fs.realpathSync(candidate)
        return isWithin(rootReal, real) && fs.statSync(real).isFile()
      } catch { return false }
    })
    // 錄後 handoff 的 validateEvidenceSources 用同一條解析；研究時就要找得到，不然交付時才紅。
    if (!found) errors.push(`evidence[${index}].source 找不到：${source}`)
  }
  return errors
}

function sectorBoardCheckpointErrors(brief) {
  const matches = (brief.carousel_scopes ?? []).filter(scope => scope?.scope === SECTOR_BOARD_SCOPE)
  if (matches.length !== 1) return [`${SECTOR_BOARD_SCOPE} scope 必須恰好一筆`]
  const [scope] = matches
  // gen-sector-card 只讀 scope 自己的 next_public_checkpoint；episode 綁定時那欄不存在，出圖會直接 throw。
  if (scope.audience_binding !== 'override') return [`${SECTOR_BOARD_SCOPE} 必須用 override，並在 next_public_checkpoint 寫卡面用的驗證點`]
  const checkpoint = String(scope.next_public_checkpoint ?? '').trim()
  const errors = []
  if (SECTOR_BOARD_FORBIDDEN_CHECKPOINT.test(checkpoint)) errors.push(`${SECTOR_BOARD_SCOPE} next_public_checkpoint 不得寫 Top40／Top50／只有`)
  const labels = [...checkpoint.matchAll(/(\d{4}-\d{2}-\d{2})\(([A-Za-z]{3})\)/gu)]
  if (!labels.length) errors.push(`${SECTOR_BOARD_SCOPE} next_public_checkpoint 至少要有一個 YYYY-MM-DD(Ddd) 完整日期`)
  for (const label of labels) {
    let expected
    try { expected = cardDateLabel(label[1]) } catch (error) { errors.push(`${SECTOR_BOARD_SCOPE} next_public_checkpoint 日期無效：${label[0]}`); continue }
    if (label[0] !== expected) errors.push(`${SECTOR_BOARD_SCOPE} next_public_checkpoint 日期星期不一致：${label[0]} 應為 ${expected}`)
  }
  return errors
}

// 內容驗證：canonical schema＋三個「出卡時才會紅、但研究時就能判」的條件。
export function inspectAudienceBriefBytes(bytes, { podcastDir, episodeArg, slotType }) {
  const root = path.resolve(podcastDir)
  const episode = episodeNumber(episodeArg)
  let brief
  try { brief = JSON.parse(bytes.toString('utf8')) } catch (error) { return [`JSON 解析失敗：${error.message}`] }
  const errors = [...validateAudienceBrief(brief, { expectedEpisode: episode, podcastDir: root }).errors]
  if (brief?.episode !== `EP${episode}`) errors.push(`episode 必須逐字是 EP${episode}（gen-sector-card 逐字比對）`)
  if (!Array.isArray(brief?.planned_outputs) || !brief.planned_outputs.includes('carousel')) {
    errors.push('planned_outputs 必須含 carousel：本集固定出卡，缺它 card-process 會拒絕已產出的卡面')
  }
  let expected = []
  try { expected = expectedCarouselScopes(root, slotType, episode) } catch (error) { errors.push(error.message) }
  const declared = Array.isArray(brief?.carousel_scopes) ? brief.carousel_scopes.map(scope => scope?.scope) : []
  const missing = expected.filter(scope => !declared.includes(scope))
  const extra = declared.filter(scope => !expected.includes(scope))
  if (missing.length || extra.length) {
    errors.push(`carousel_scopes 必須恰好是 ${expected.join('、')}${missing.length ? `；缺 ${missing.join('、')}` : ''}${extra.length ? `；多 ${extra.map(String).join('、')}` : ''}`)
  }
  if (slotType === 'wed' && expected.includes(SECTOR_BOARD_SCOPE)) errors.push(...sectorBoardCheckpointErrors(brief ?? {}))
  errors.push(...evidenceSourceErrors(brief ?? {}, root, episodeArg))
  return errors
}

export function inspectStagedAudienceBrief({ podcastDir = DEFAULT_PODCAST_DIR, episodeArg }) {
  const root = path.resolve(podcastDir)
  const contract = loadEpisodeContract({ podcastDir: root, episodeArg })
  const staged = pathState(root, `${episodeArg}/${STAGED_AUDIENCE_BRIEF}`)
  if (staged.state === 'absent') return { state: 'missing', errors: [`缺 ${episodeArg}/${STAGED_AUDIENCE_BRIEF}`] }
  if (staged.state !== 'file') return { state: 'invalid', errors: [staged.reason ?? `${episodeArg}/${STAGED_AUDIENCE_BRIEF} 不是一般檔`] }
  const errors = inspectAudienceBriefBytes(staged.bytes, { podcastDir: root, episodeArg, slotType: contract.slotType })
  return { state: errors.length ? 'invalid' : 'valid', errors, sha256: staged.sha256, bytes: staged.bytes.length }
}

function tokensMatch(stored, given) {
  const a = Buffer.from(String(stored))
  const b = Buffer.from(String(given))
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

// 寫檔不覆寫：temp 用 wx 開、link 到目標（既有檔 EEXIST），最後拆 temp 讓 nlink 回到 1；
// audience artifact discovery 拒收 hardlink，所以不能直接 link staged → canonical。
function createExclusive(target, bytes, link) {
  const temp = path.join(path.dirname(target), `.${path.basename(target)}.promote-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`)
  const fd = fs.openSync(temp, 'wx', 0o644)
  try {
    try { fs.writeSync(fd, bytes); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
    link(temp, target)
  } finally {
    fs.rmSync(temp, { force: true })
  }
}

// 升格。回傳結構化結果、不因「不能升格」丟例外：呼叫端是 author job，缺件或拒絕都只能讓卡片等，
// 不能讓研究或寫稿變紅。只有參數錯誤才丟。
export function promoteAudienceBrief({
  podcastDir = DEFAULT_PODCAST_DIR,
  episodeArg,
  guardToken,
  producers = [],
  trigger,
  caller = 'run-podcast-author-job',
  now = () => new Date(),
  link = fs.linkSync,
  briefChecker = checkCoworkBrief,
}) {
  const root = path.resolve(podcastDir)
  const episode = episodeNumber(episodeArg)
  if (typeof trigger !== 'string' || !trigger) throw new AudienceBriefPromotionError('trigger 必填', 2)
  const staged = `${episodeArg}/${STAGED_AUDIENCE_BRIEF}`
  const canonical = `${episodeArg}/${CANONICAL_AUDIENCE_BRIEF}`
  const receiptPath = `${episodeArg}/${AUDIENCE_BRIEF_PROMOTION_RECEIPT}`
  const result = (status, extra = {}) => ({ status, episode: episodeArg, trigger, staged_path: staged, canonical_path: canonical, receipt_path: receiptPath, ...extra })
  const refuse = (reason, extra = {}) => result('REFUSED', { reason, ...extra })

  if (episode < AUDIENCE_BRIEF_PROMOTION_FIRST_EPISODE) return result('NOT_APPLICABLE', { reason: `EP${AUDIENCE_BRIEF_PROMOTION_FIRST_EPISODE} 起才由主筆 staged 升格；已消費的舊集不追溯` })

  let contract
  try { contract = loadEpisodeContract({ podcastDir: root, episodeArg }) } catch (error) { return refuse(`episode contract：${error.message}`) }
  if (!WRITABLE_STATUSES.has(contract.registry.status)) return refuse(`registry status=${String(contract.registry.status)}：已錄／已發布集不升格`)
  if (!['wed', 'fri'].includes(contract.slotType)) return refuse(`slot_type=${String(contract.slotType)} 不在週三／週五主筆範圍`)

  for (const marker of RECORDING_MARKERS) {
    const observed = pathState(root, `${episodeArg}/${marker}`)
    if (observed.state !== 'absent') return refuse(`${episodeArg}/${marker} 已存在（${observed.state === 'file' ? '已錄' : observed.reason ?? observed.state}）：錄後不產生錄前 brief`)
  }
  const deliveryDir = pathState(root, `data/delivery-jobs/${episodeArg}`)
  if (deliveryDir.state !== 'absent') return refuse(`data/delivery-jobs/${episodeArg} 已存在：錄前互審已開始，brief 變動會讓互審對象改變而重算額度`)
  const inbox = pathState(root, `${episodeArg}/${INBOX_TRANSACTION}`)
  if (inbox.state !== 'absent') return refuse(`${episodeArg}/${INBOX_TRANSACTION} 存在：免 VM 採用未完成，停止寫入`)

  const transaction = pathState(root, `${episodeArg}/${AUTHOR_TRANSACTION_RELATIVE}`)
  if (transaction.state !== 'file') return refuse(`缺 author 交易 marker ${episodeArg}/${AUTHOR_TRANSACTION_RELATIVE}：升格只在主筆交易內做`)
  let marker
  try { marker = JSON.parse(transaction.bytes.toString('utf8')) } catch { marker = null }
  if (marker?.schema_version !== AUTHOR_SCHEMA_VERSION || marker?.episode !== episodeArg) return refuse('author 交易 marker 不是本集 author job 寫的')
  const owner = pathState(root, `${episodeArg}/${GUARD_OWNER}`)
  if (owner.state !== 'file' || typeof guardToken !== 'string' || !guardToken || !tokensMatch(owner.bytes.toString('utf8'), guardToken)) {
    return refuse('writer guard 不是由呼叫者持有：升格只在 author job 的 guard 內做')
  }

  const stagedState = pathState(root, staged)
  if (stagedState.state === 'absent') return result('MISSING', { reason: `缺 ${staged}：主筆本輪未交受眾 brief；只讓圖卡等待` })
  if (stagedState.state !== 'file') return refuse(stagedState.reason ?? `${staged} 不是一般檔`)
  const producer = [...(Array.isArray(producers) ? producers : [])].reverse().find(entry => entry?.sha256 === stagedState.sha256)
  if (!producer) return refuse(`${staged} 的 sha256=${stagedState.sha256} 不是任何一次 author 模型呼叫的產出：不升格來源不明的 brief`, { staged_sha256: stagedState.sha256 })
  const contentErrors = inspectAudienceBriefBytes(stagedState.bytes, { podcastDir: root, episodeArg, slotType: contract.slotType })
  if (contentErrors.length) return result('INVALID', { staged_sha256: stagedState.sha256, errors: contentErrors })

  const canonicalState = pathState(root, canonical)
  const receiptState = pathState(root, receiptPath)
  if (canonicalState.state === 'file') {
    if (!canonicalState.bytes.equals(stagedState.bytes)) {
      return result('CANONICAL_KEPT', { reason: `${canonical} 已存在且與 staged 不同：不覆寫`, staged_sha256: stagedState.sha256, canonical_sha256: canonicalState.sha256 })
    }
    if (receiptState.state !== 'file') return refuse(`${canonical} 已存在但缺升格收據：不補發收據，交 Code 核對來源`, { canonical_sha256: canonicalState.sha256 })
    let receipt
    try { receipt = JSON.parse(receiptState.bytes.toString('utf8')) } catch { receipt = null }
    if (receipt?.schema_version !== AUDIENCE_BRIEF_PROMOTION_SCHEMA || receipt.episode !== episodeArg || receipt.canonical?.sha256 !== canonicalState.sha256) {
      return refuse(`${receiptPath} 與 canonical 不符`, { canonical_sha256: canonicalState.sha256 })
    }
    return result('ALREADY_PROMOTED', { staged_sha256: stagedState.sha256, canonical_sha256: canonicalState.sha256 })
  }
  if (canonicalState.state !== 'absent') return refuse(canonicalState.reason ?? `${canonical} 不是一般檔`)
  if (receiptState.state !== 'absent') return refuse(`${receiptPath} 已存在但 canonical 不在：保留現場交 Code`)

  // 升格前後各跑一次真 research brief check：前紅就不碰，後紅就撤回自己剛建的 canonical。
  const researchCheck = () => {
    try { return briefChecker({ podcastDir: root, episodeArg, phase: 'research' }) } catch (error) { return { ok: false, errors: [error.message] } }
  }
  const before = researchCheck()
  if (!before.ok) return refuse('升格前 research brief check 已不過：不在壞掉的研究基準上加檔', { errors: before.errors })

  const promotedAt = now().toISOString()
  try {
    createExclusive(canonicalState.lexical, stagedState.bytes, link)
  } catch (error) {
    return refuse(`canonical 寫入失敗（不覆寫）：${error.message}`)
  }
  const written = pathState(root, canonical)
  const rollback = reason => {
    const current = pathState(root, canonical)
    if (current.state === 'file' && current.sha256 === stagedState.sha256) fs.rmSync(current.lexical)
    return refuse(reason)
  }
  if (written.state !== 'file' || !written.bytes.equals(stagedState.bytes) || written.nlink !== 1) return rollback('canonical 寫入後 bytes／nlink 與 staged 不符，已撤回')
  const after = researchCheck()
  if (!after.ok) return { ...rollback('升格後 research brief check 轉紅，已撤回 canonical'), errors: after.errors }

  const receipt = {
    schema_version: AUDIENCE_BRIEF_PROMOTION_SCHEMA,
    episode: episodeArg,
    air_date: contract.registry.air_date,
    slot_type: contract.slotType,
    promoted_at: promotedAt,
    trigger,
    staged: { path: staged, sha256: stagedState.sha256, bytes: stagedState.bytes.length },
    canonical: { path: canonical, sha256: written.sha256, bytes: written.bytes.length },
    producer: {
      lane: caller,
      phase: producer.phase ?? null,
      attempt: producer.attempt ?? null,
      window: producer.window ?? null,
      model_call: producer.model_call ?? null,
      log: producer.log ?? null,
      recorded_at: producer.recorded_at ?? null,
    },
    author_transaction: {
      path: `${episodeArg}/${AUTHOR_TRANSACTION_RELATIVE}`, sha256: transaction.sha256,
      attempt: marker.attempt ?? null, window: marker.window ?? null,
    },
    writer_guard: { owner_path: `${episodeArg}/${GUARD_OWNER}`, owner_token_sha256: sha256(Buffer.from(guardToken)) },
    gates: {
      registry_status: contract.registry.status,
      recording_markers: 'absent',
      delivery_job_dir: 'absent',
      audience_schema: 'PASS',
      carousel_scopes: expectedCarouselScopes(root, contract.slotType, episode),
      research_brief_check: { before: 'PASS', after: 'PASS' },
    },
    note: '主筆 staged 受眾 brief 由 author job 在 writer guard＋交易 marker 內原位元組升格；不含 editorial-thesis.md。',
  }
  try {
    createExclusive(path.join(root, receiptPath), Buffer.from(`${JSON.stringify(receipt, null, 2)}\n`), link)
  } catch (error) {
    return rollback(`升格收據寫入失敗，已撤回 canonical：${error.message}`)
  }
  return result('PROMOTED', { staged_sha256: stagedState.sha256, canonical_sha256: written.sha256, producer: receipt.producer })
}

function parseCli(argv) {
  const options = { podcastDir: DEFAULT_PODCAST_DIR, episodeArg: null }
  const seen = new Set()
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (seen.has(token)) throw new AudienceBriefPromotionError(`${token} 重複`, 2)
    seen.add(token)
    if (!['--episode', '--podcast-dir'].includes(token)) {
      throw new AudienceBriefPromotionError(`未知參數：${token}（這支 CLI 只驗 staged，不寫檔；升格只由 author job 做）`, 2)
    }
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) throw new AudienceBriefPromotionError(`${token} 缺值`, 2)
    index += 1
    if (token === '--episode') options.episodeArg = value
    if (token === '--podcast-dir') options.podcastDir = path.resolve(value)
  }
  episodeNumber(options.episodeArg)
  return options
}

function main() {
  try {
    const options = parseCli(process.argv.slice(2))
    const inspected = inspectStagedAudienceBrief(options)
    if (inspected.state !== 'valid') {
      console.error(`AUDIENCE_BRIEF_STAGED_BLOCKED ${options.episodeArg} state=${inspected.state}\n- ${inspected.errors.join('\n- ')}`)
      // 程式算值一併印出，讓主筆照抄修正，不必自己去算 SHA。
      try {
        const slotType = loadEpisodeContract({ podcastDir: options.podcastDir, episodeArg: options.episodeArg }).slotType
        console.error(`EXPECTED ${JSON.stringify(audienceBriefAuthorGuide({ ...options, slotType }))}`)
      } catch (error) { console.error(`EXPECTED_UNAVAILABLE ${error.message}`) }
      process.exit(1)
    }
    console.log(`AUDIENCE_BRIEF_STAGED_PASS ${options.episodeArg} sha256=${inspected.sha256} bytes=${inspected.bytes}`)
  } catch (error) {
    console.error(`AUDIENCE_BRIEF_STAGED_BLOCKED ${error.message}`)
    process.exit(error instanceof AudienceBriefPromotionError ? error.exitCode : 2)
  }
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
if (isMain) main()
