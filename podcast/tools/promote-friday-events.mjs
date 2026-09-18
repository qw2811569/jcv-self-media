#!/usr/bin/env node
// promote-friday-events.mjs — 主筆 staged 事件裁決 → canonical 事件檔（Friday writing prepare 專用）
//
// 為什麼要這一步：`build-cowork-brief.mjs` writing phase 綁 `ep<N>/event-review-verdicts.json`
// 與 `ep<N>/event-forward-register.json`，但 writing brief 是 staged-only、canonical 禁寫，
// 而 tools/ 裡只有驗收器沒有產生器——EP54（2026-09-11）就卡在「兩份 canonical 沒人產」。
// 這支是唯一的 producer：本機主筆只交 `ep<N>/cowork/staged/` 下同名兩檔，Code 用
// `check-friday-events.mjs` 同一套規則（draft=null，不驗口播 marker）驗 schema、
// 上一個 Friday register 的 path／SHA／roster、日期與雙證來源，通過才整對升格。
//
// 不做的事：不憑空生成缺件、不覆寫既有 canonical（現有合法 canonical 直接沿用）、
// 不碰已錄／已發布集、不跟 symlink、不改 staged。升格前後 bytes exact 相同，
// 所以最終 recording-ready 的 check-friday-events 仍讀同一份內容再加驗 draft.md 口播對齊。
//
// 用法：node tools/promote-friday-events.mjs --episode ep<N> [--write] [--podcast-dir path]
//   沒 --write 只驗不寫；run-cowork-handoff writing prepare 會帶 --write。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { inspectFridayEventDocuments } from './check-friday-events.mjs'
import { loadEpisodeContract } from './lib/episode-contract.mjs'

const DEFAULT_PODCAST_DIR = path.resolve(import.meta.dirname, '..')
export const FRIDAY_EVENT_FILES = Object.freeze(['event-review-verdicts.json', 'event-forward-register.json'])
const STAGED_DIR = 'cowork/staged'
const RECORDING_BINDING = 'recording-binding.json'
const WRITABLE_STATUSES = new Set(['planned', 'in_production'])

export class FridayEventPromotionError extends Error {
  constructor(message, exitCode = 1) {
    super(message)
    this.name = 'FridayEventPromotionError'
    this.exitCode = exitCode
  }
}

function fail(message, exitCode = 1) {
  throw new FridayEventPromotionError(message, exitCode)
}

function isWithin(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

// 回傳 absent / file / other。每一層都不准 symlink；other 一律當異常，不猜。
function pathState(root, rootReal, relative) {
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
  if (!stats.isFile()) return { state: 'other', reason: `必須是 regular file：${relative}` }
  const real = fs.realpathSync(lexical)
  if (!isWithin(rootReal, real)) return { state: 'other', reason: `realpath 越出 podcast root：${relative}` }
  return { state: 'file', lexical, real, bytes: fs.readFileSync(real) }
}

function parseObject(bytes, label) {
  let value
  try {
    value = JSON.parse(bytes.toString('utf8'))
  } catch (error) {
    fail(`${label} JSON 解析失敗：${error.message}`)
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(`${label} 根節點必須是 object`)
  return value
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function pairStates(root, rootReal, relativeDir, label) {
  const states = {}
  for (const name of FRIDAY_EVENT_FILES) {
    const relative = `${relativeDir}/${name}`
    const state = pathState(root, rootReal, relative)
    if (state.state === 'other') fail(`${label} ${state.reason}`)
    states[name] = { ...state, relative }
  }
  const present = FRIDAY_EVENT_FILES.filter((name) => states[name].state === 'file')
  return { states, present, all: present.length === FRIDAY_EVENT_FILES.length, none: present.length === 0 }
}

function validatePair(pair, label, contract, root) {
  const review = parseObject(pair.states[FRIDAY_EVENT_FILES[0]].bytes, `${label} ${FRIDAY_EVENT_FILES[0]}`)
  const forward = parseObject(pair.states[FRIDAY_EVENT_FILES[1]].bytes, `${label} ${FRIDAY_EVENT_FILES[1]}`)
  const issues = inspectFridayEventDocuments({ review, forward, contract, podcastDir: root, draft: null })
  if (issues.length) fail(`${label} 內容不過驗（與 check-friday-events 同一套規則，未驗口播 marker）：\n- ${issues.join('\n- ')}`)
}

// 兩檔要嘛一起出現、要嘛一起不在：link(2) 對既有檔會 EEXIST，所以永遠不會覆寫；
// 第二個 link 失敗就把第一個拆掉，不留半對 canonical 給 builder 誤綁。
function writePairAtomically(pair, staged, { link }) {
  const created = []
  const temps = []
  try {
    for (const name of FRIDAY_EVENT_FILES) {
      const target = pair.states[name].lexical
      const temp = path.join(path.dirname(target), `.${name}.promote-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`)
      const fd = fs.openSync(temp, 'wx', 0o644)
      temps.push(temp)
      try {
        fs.writeSync(fd, staged.states[name].bytes)
        fs.fsyncSync(fd)
      } finally {
        fs.closeSync(fd)
      }
    }
    for (const [index, name] of FRIDAY_EVENT_FILES.entries()) {
      const target = pair.states[name].lexical
      try {
        link(temps[index], target)
      } catch (error) {
        for (const done of created) fs.rmSync(done, { force: true })
        fail(`canonical 寫入失敗，已回滾 ${created.length} 個檔：${error.message}`)
      }
      created.push(target)
    }
  } finally {
    for (const temp of temps) fs.rmSync(temp, { force: true })
  }
  return created
}

export function promoteFridayEvents({
  podcastDir = DEFAULT_PODCAST_DIR, episodeArg, write = false, link = fs.linkSync,
}) {
  const root = path.resolve(podcastDir)
  let rootReal
  try {
    rootReal = fs.realpathSync(root)
  } catch (error) {
    fail(`podcast root 無法解析：${error.message}`)
  }
  let contract
  try {
    contract = loadEpisodeContract({ podcastDir: root, episodeArg })
  } catch (error) {
    fail(`episode contract：${error.message}`)
  }
  if (contract.slotType !== 'fri') fail(`${contract.episodeArg} 不是 Friday 集型，沒有事件檔可升格`)
  const episode = contract.episodeArg
  if (!WRITABLE_STATUSES.has(contract.registry.status)) {
    fail(`${episode} registry status=${String(contract.registry.status)}，已錄／已發布集不升格、不覆寫`)
  }
  const episodeDir = path.join(root, episode)
  let episodeDirStats
  try {
    episodeDirStats = fs.lstatSync(episodeDir)
  } catch (error) {
    fail(`${episode} 目錄無法讀取：${error.message}`)
  }
  if (episodeDirStats.isSymbolicLink() || !episodeDirStats.isDirectory()) fail(`${episode} 必須是 root 內的一般目錄，不接受 symlink`)
  const binding = pathState(root, rootReal, `${episode}/${RECORDING_BINDING}`)
  if (binding.state !== 'absent') {
    fail(`${episode} 已有 ${RECORDING_BINDING}（${binding.state === 'file' ? '已錄音綁定' : binding.reason}），保留已錄版本不升格`)
  }

  const canonical = pairStates(root, rootReal, episode, 'canonical')
  const staged = pairStates(root, rootReal, `${episode}/${STAGED_DIR}`, 'staged')
  const receipt = (state, extra = {}) => ({
    status: 'PASS', episode, state, files: FRIDAY_EVENT_FILES.map((name) => `${episode}/${name}`), ...extra,
  })

  if (canonical.all) {
    validatePair(canonical, 'canonical', contract, root)
    if (staged.none) return receipt('canonical_kept')
    if (!staged.all) {
      fail(`staged 只有一半（${staged.present.join('、')}），canonical 已存在且保留；補齊或移除 staged 再跑`)
    }
    const drift = FRIDAY_EVENT_FILES.filter(
      (name) => !canonical.states[name].bytes.equals(staged.states[name].bytes),
    )
    if (drift.length) {
      fail(
        `canonical 與 staged 內容不同（${drift.join('、')}），不覆寫既有 canonical；` +
        '要改事件裁決請先移除 canonical 再重跑，或以 canonical 為準修 staged',
      )
    }
    return receipt('idempotent')
  }
  if (!canonical.none) {
    fail(`canonical pair 不完整（只有 ${canonical.present.join('、')}），不補另一半也不覆寫；請人工核對後移除或補齊`)
  }
  if (staged.none) {
    fail(
      `缺 ${episode}/${STAGED_DIR}/${FRIDAY_EVENT_FILES.join('、')}：主筆研究階段尚未交事件裁決，` +
      'Code 不憑空生成 canonical 事件檔',
    )
  }
  if (!staged.all) fail(`staged 只有一半（${staged.present.join('、')}），兩檔必須一起交`)
  validatePair(staged, 'staged', contract, root)
  const digests = Object.fromEntries(FRIDAY_EVENT_FILES.map((name) => [name, sha256(staged.states[name].bytes)]))
  if (!write) return receipt('would_promote', { sha256: digests })
  const created = writePairAtomically(canonical, staged, { link })
  return receipt('promoted', { sha256: digests, written: created.map((file) => path.relative(root, file)) })
}

function parseCli(argv) {
  const options = { podcastDir: DEFAULT_PODCAST_DIR, episodeArg: null, write: false }
  const seen = new Set()
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (seen.has(token)) fail(`${token} 重複`, 2)
    seen.add(token)
    if (token === '--write') {
      options.write = true
      continue
    }
    if (!['--episode', '--podcast-dir'].includes(token)) fail(`未知參數：${token}`, 2)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) fail(`${token} 缺值`, 2)
    index += 1
    if (token === '--episode') options.episodeArg = value
    if (token === '--podcast-dir') options.podcastDir = path.resolve(value)
  }
  if (!/^ep[1-9][0-9]*$/u.test(String(options.episodeArg ?? ''))) fail('缺 --episode ep<N>', 2)
  return options
}

function main() {
  try {
    const options = parseCli(process.argv.slice(2))
    const result = promoteFridayEvents(options)
    console.log(`FRIDAY_EVENTS_PROMOTE_PASS ${result.episode} state=${result.state} files=${result.files.join(',')}`)
  } catch (error) {
    console.error(`FRIDAY_EVENTS_PROMOTE_BLOCKED ${error.message}`)
    process.exit(error instanceof FridayEventPromotionError ? error.exitCode : 2)
  }
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
if (isMain) main()
