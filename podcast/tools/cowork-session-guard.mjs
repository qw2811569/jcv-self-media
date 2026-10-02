#!/usr/bin/env node

// Cowork 整個 AI session 的 writer guard：擋同一集 ep<N>/cowork 內兩個 session 同時寫
// review/staged。跟 run-cowork-handoff.mjs 各步驟的 child-process 邊界無關——這支只管
// 「這一整段 session 期間有沒有人在寫」，不驗內容、不代表作者授權。
// 無自動過期、無強制搶奪：guard 一旦卡死（session crash 忘記 release）要人工刪
// ep<N>/cowork/.session-lock，這是刻意設計，不是漏洞。
// release 不刪任何東西：Cowork 那端的掛載層對 unlink 一律回 EPERM（連自己剛建的零位元檔
// 都刪不掉，但可以 rename），所以正常結束改成把整個 lock 目錄 rename 進
// ep<N>/cowork/.session-lock-released/<token>/，owner 原樣保留。這不是規避刪除權限，
// 是讓「正常結束」這條路徑完全不需要刪資料。

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { assertIsolatedReplayRoot } from './check-replay-isolation.mjs'
import { reportAutomaticReconcile } from './lib/cowork-handoff-receipt.mjs'
import { podcastAuthorRole } from './lib/podcast-author-policy.mjs'

const DEFAULT_PODCAST_DIR = path.resolve(import.meta.dirname, '..')
const EPISODE_RE = /^ep[1-9][0-9]*$/u
const ACTIVE_STATUSES = new Set(['planned', 'in_production'])
const RELEASED_DIRNAME = '.session-lock-released'
// owner token 一律是 acquire 產的 randomUUID；release 要拿它當封存目錄名，形狀不符就不落地。
const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u

export class SessionGuardError extends Error {
  constructor(message, exitCode = 1) {
    super(message)
    this.name = 'SessionGuardError'
    this.exitCode = exitCode
  }
}

function fail(message, exitCode = 1) {
  throw new SessionGuardError(message, exitCode)
}

// podcastDir 可能是 symlink（macOS os.tmpdir() 常見 /tmp -> /private/tmp）；先落地成真實路徑，
// 不然同一個目錄透過兩條 alias 路徑呼叫會被當成兩個不同的 root，guard 就形同虛設。
function resolveRoot(podcastDirArg) {
  let real
  try {
    real = fs.realpathSync(podcastDirArg)
  } catch (error) {
    fail(`podcast-dir 不存在：${error.message}`)
  }
  const stats = fs.lstatSync(real)
  if (!stats.isDirectory()) fail(`podcast-dir 必須是目錄：${real}`)
  return real
}

function statNoFollow(target) {
  try {
    return fs.lstatSync(target)
  } catch {
    return null
  }
}

// episode／cowork／lock／owner 都是既有結構內的固定名字，不接受任何一段是 symlink——
// 那等於允許外部指到 repo 外任意目錄去寫或去刪。
function requireRealDir(target, label, { mustExist }) {
  const stats = statNoFollow(target)
  if (!stats) {
    if (mustExist) fail(`${label} 目錄不存在（guard 不自動建立）：${target}`)
    return null
  }
  if (stats.isSymbolicLink()) fail(`${label} 不得為 symlink：${target}`)
  if (!stats.isDirectory()) fail(`${label} 必須是目錄：${target}`)
  return stats
}

// 唯一會被 guard 建立的目錄是 lock 本身；episode／cowork 一律要求已存在——
// episode 目錄照規格本來就不該由這支工具生出來，cowork 目錄則照 workflow 順序
// （build-cowork-brief 先落 cowork/brief.research.json）guard 執行時必然已存在，
// 缺了代表上游沒跑完，理應 fail closed 擋下，不是幫忙補洞。
function lockPathFor(root, episode) {
  const episodeDir = path.join(root, episode)
  requireRealDir(episodeDir, 'episode', { mustExist: true })
  const coworkDir = path.join(episodeDir, 'cowork')
  requireRealDir(coworkDir, 'cowork', { mustExist: true })
  return { coworkDir, lockDir: path.join(coworkDir, '.session-lock') }
}

function readRegistry(root) {
  const file = path.join(root, 'episode-registry.json')
  const stats = statNoFollow(file)
  if (!stats) fail(`episode-registry.json 缺檔：${file}`)
  if (stats.isSymbolicLink() || !stats.isFile()) {
    fail('episode-registry.json 必須是 regular file 且不得為 symlink')
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    fail(`episode-registry.json 解析失敗：${error.message}`)
  }
}

function resolveAcquireEpisode(registry, episodeArg, replay = false) {
  const episode = episodeArg === 'auto' ? registry?.active_episode : episodeArg
  if (!EPISODE_RE.test(String(episode ?? ''))) fail('episode 必須是 auto 或 ep<N>', 2)
  const entry = registry?.episodes?.[episode]
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    fail(`episode-registry 缺 entry=${episode}`)
  }
  if (!replay && !ACTIVE_STATUSES.has(entry.status)) {
    fail(`episode ${episode} status=${String(entry.status)}，guard 只接受 planned／in_production`)
  }
  return episode
}

function tokensMatch(stored, given) {
  const a = Buffer.from(String(stored))
  const b = Buffer.from(String(given))
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

export function acquireGuard({ podcastDirArg, episodeArg, replay = false, actor = 'code' }) {
  const root = resolveRoot(podcastDirArg)
  if (replay) assertIsolatedReplayRoot({ podcastDir: root, episodeArg })
  const registry = readRegistry(root)
  const episode = resolveAcquireEpisode(registry, episodeArg, replay)
  if (!['code', 'claude-code', 'cowork'].includes(actor)) fail('未知 writer actor', 2)
  if (!replay && actor === 'cowork' && podcastAuthorRole(registry.episodes[episode]) === 'claude-code') {
    const slotLabel = { wed: '週三', fri: '週五' }[registry.episodes[episode].slot_type]
    if (!slotLabel) fail(`AUTHOR_ROLE_BLOCKED ${episode} 未知主筆 slot，停止取得寫入鎖`)
    fail(`AUTHOR_ROLE_BLOCKED ${episode} ${slotLabel}主筆是本機 Claude Code；Cowork 本輪只讀回報，不取得寫入鎖`)
  }
  const { lockDir } = lockPathFor(root, episode)
  try {
    fs.mkdirSync(lockDir)
  } catch (error) {
    if (error.code === 'EEXIST') fail(`BUSY：guard 已被持有，未寫入任何內容：${lockDir}`)
    fail(`無法建立 guard：${error.message}`)
  }
  const token = crypto.randomUUID()
  const ownerPath = path.join(lockDir, 'owner')
  try {
    fs.writeFileSync(ownerPath, token, { encoding: 'utf8', flag: 'wx' })
  } catch (error) {
    // 這個 lockDir 是本次呼叫剛建的，不是別人留下的東西，收爛尾是安全的；
    // 收不掉也不硬清，讓下一次呼叫用 BUSY 訊息暴露真實狀態。
    try { fs.rmdirSync(lockDir) } catch { /* best effort */ }
    fail(`guard owner 寫入失敗：${error.message}`)
  }
  return { episode, token, lockDir }
}

// 封存 root 是每集固定一個目錄，不是 registry、不是服務；guard 只會在這底下放 <token>/。
// 這裡只 mkdir 一層，不用 recursive——coworkDir 已經被 requireRealDir 驗過真實存在。
function ensureReleasedRoot(coworkDir) {
  const releasedRoot = path.join(coworkDir, RELEASED_DIRNAME)
  try {
    fs.mkdirSync(releasedRoot)
  } catch (error) {
    if (error.code !== 'EEXIST') fail(`無法建立 released 封存目錄：${error.message}`)
  }
  const stats = statNoFollow(releasedRoot)
  if (!stats || stats.isSymbolicLink() || !stats.isDirectory()) {
    fail(`released 封存路徑異常（symlink 或非目錄），拒絕動作：${releasedRoot}`)
  }
  return releasedRoot
}

// lock 已經不在時的兩種可能：本 token 先前已 rename 封存成功（release 重跑），或別人動過。
// 只有「封存目錄存在、裡面 owner 就是本 token」才敢說已完成；其餘沿用原本的 fail。
function reportAlreadyArchived({ coworkDir, lockDir, episodeArg, token }) {
  if (TOKEN_RE.test(String(token))) {
    const releasedRoot = path.join(coworkDir, RELEASED_DIRNAME)
    const archiveDir = path.join(releasedRoot, token)
    for (const target of [releasedRoot, archiveDir]) {
      const stats = statNoFollow(target)
      if (stats && (stats.isSymbolicLink() || !stats.isDirectory())) {
        fail(`released 封存路徑異常，拒絕認定已完成：${target}`)
      }
    }
    const archived = readOwnerToken(archiveDir)
    if (archived !== null && tokensMatch(archived, token)) {
      return { episode: episodeArg, lockDir, archiveDir, alreadyArchived: true }
    }
  }
  fail(`guard 不存在，無需釋放：${lockDir}`)
}

// 只認 regular file 的 owner；缺檔、symlink、目錄都回 null，交給呼叫端 fail closed。
function readOwnerToken(dir) {
  const ownerPath = path.join(dir, 'owner')
  const stats = statNoFollow(ownerPath)
  if (!stats || stats.isSymbolicLink() || !stats.isFile()) return null
  try {
    return fs.readFileSync(ownerPath, 'utf8')
  } catch {
    return null
  }
}

export function releaseGuard({ podcastDirArg, episodeArg, token }) {
  if (episodeArg === 'auto') {
    fail('--release 必須指定明確 --episode ep<N>，不可用 auto（rollover 後 auto 會指到別集）', 2)
  }
  if (!EPISODE_RE.test(String(episodeArg ?? ''))) fail('episode 必須是 ep<N>', 2)
  if (!token) fail('--release 必須帶 --token', 2)
  const root = resolveRoot(podcastDirArg)
  const { coworkDir, lockDir } = lockPathFor(root, episodeArg)
  const lockStats = statNoFollow(lockDir)
  if (!lockStats) return reportAlreadyArchived({ coworkDir, lockDir, episodeArg, token })
  if (lockStats.isSymbolicLink() || !lockStats.isDirectory()) fail(`guard 路徑異常，拒絕動作：${lockDir}`)
  const ownerPath = path.join(lockDir, 'owner')
  const ownerStats = statNoFollow(ownerPath)
  if (!ownerStats) fail(`guard 內無 owner token，可能是損毀狀態，需操作者處理：${lockDir}`)
  if (ownerStats.isSymbolicLink() || !ownerStats.isFile()) fail(`guard owner 異常，拒絕動作：${ownerPath}`)
  const stored = fs.readFileSync(ownerPath, 'utf8')
  if (!tokensMatch(stored, token)) fail(`token 不符，拒絕釋放（非本次持有者）：${lockDir}`)
  const contents = fs.readdirSync(lockDir)
  if (contents.length !== 1 || contents[0] !== 'owner') {
    fail(`guard 含非預期內容，保留 owner 與全部原件：${lockDir}`)
  }
  // token 比對過關才檢查形狀：錯 token 仍舊只會看到「token 不符」。
  if (!TOKEN_RE.test(String(token))) fail(`owner token 不是 guard 產生的 UUID 形狀，拒絕封存：${lockDir}`)

  const releasedRoot = ensureReleasedRoot(coworkDir)
  const archiveDir = path.join(releasedRoot, token)
  // 封存目錄只要存在就一定非空（裡面永遠有 owner），POSIX rename 對非空目的目錄必失敗——
  // 這個失敗就是 per-token 的排他性：兩個拿同一個舊 token 的 release 併發時，只有一個能
  // rename 成功，另一個即使遇到新 writer 已經重新 acquire 的 lock 也搬不走它。
  // 先 stat 只是為了給人看得懂的訊息，真正的排他靠 rename 本身。
  if (statNoFollow(archiveDir)) {
    fail(`此 token 的封存已存在，拒絕再次 rename（保留現場，未刪除任何東西）：${archiveDir}`)
  }
  try {
    fs.renameSync(lockDir, archiveDir)
  } catch (error) {
    fail(`guard 封存 rename 失敗，lock 未被搬動也未刪除任何東西：${lockDir} -> ${archiveDir}（${error.message}）`)
  }
  // rename 之後才知道搬走的是不是自己那把。上面的 stat 與這次 rename 之間，若有人先人工刪掉
  // lock、新 session 又 acquire 了一把，被搬走的就是別人的。這裡把它原樣搬回去，並照實失敗。
  const archivedToken = readOwnerToken(archiveDir)
  if (archivedToken === null || !tokensMatch(archivedToken, token)) {
    let restored = false
    try {
      fs.renameSync(archiveDir, lockDir)
      restored = true
    } catch { /* 搬不回去就照實報，不吞 */ }
    fail(restored
      ? `release 期間 guard owner 被換掉，封存已原樣搬回，未釋放也未刪除：${lockDir}`
      : `release 期間 guard owner 被換掉且無法搬回，需人工處置：把 ${archiveDir} 改回 ${lockDir}`)
  }
  return { episode: episodeArg, lockDir, archiveDir, alreadyArchived: false }
}

function parseCli(argv) {
  const options = {
    podcastDir: DEFAULT_PODCAST_DIR,
    episodeArg: null,
    acquire: false,
    release: false,
    token: null,
    replay: false,
  }
  const seen = new Set()
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (seen.has(flag)) fail(`${flag} 重複`, 2)
    seen.add(flag)
    if (flag === '--acquire') { options.acquire = true; continue }
    if (flag === '--release') { options.release = true; continue }
    if (flag === '--replay') { options.replay = true; continue }
    if (!['--episode', '--token', '--podcast-dir', '--actor'].includes(flag)) fail(`未知參數：${flag}`, 2)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) fail(`${flag} 缺值`, 2)
    index += 1
    if (flag === '--episode') options.episodeArg = value
    if (flag === '--token') options.token = value
    if (flag === '--podcast-dir') options.podcastDir = path.resolve(value)
    if (flag === '--actor') options.actor = value
  }
  if (!options.episodeArg) fail('--episode 必填', 2)
  if (options.acquire === options.release) fail('必須且只能指定 --acquire 或 --release 其中一個', 2)
  if (options.acquire && options.token !== null) fail('--acquire 不接受 --token', 2)
  if (options.release && !options.token) fail('--release 必須帶 --token', 2)
  if (options.release && options.replay) fail('--replay 只用於 --acquire；release 一律由 owner token 驗證', 2)
  return options
}

function main() {
  try {
    const options = parseCli(process.argv.slice(2))
    if (options.acquire) {
      const result = acquireGuard({ podcastDirArg: options.podcastDir, episodeArg: options.episodeArg, replay: options.replay, actor: options.actor ?? 'cowork' })
      console.log(`COWORK_SESSION_GUARD_ACQUIRED ${result.episode} token=${result.token} lock=${result.lockDir}`)
    } else {
      const result = releaseGuard({
        podcastDirArg: options.podcastDir, episodeArg: options.episodeArg, token: options.token,
      })
      const already = result.alreadyArchived ? ' already-archived' : ''
      console.log(`COWORK_SESSION_GUARD_RELEASED ${result.episode} lock=${result.lockDir} archive=${result.archiveDir}${already}`)
      // release 已經完成、lock 已經封存、成功訊息已經印出去了，這之後才輪到對帳。
      // 對帳的結果永遠不影響這一輪的 exit code，也不會讓 lock 被留住——順序本身就是保證。
      reportAutomaticReconcile({
        podcastDir: options.podcastDir, episode: result.episode, trigger: 'guard-release',
      })
    }
  } catch (error) {
    console.error(`COWORK_SESSION_GUARD_BLOCKED ${error.message}`)
    process.exit(error instanceof SessionGuardError ? error.exitCode : 2)
  }
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
if (isMain) main()
