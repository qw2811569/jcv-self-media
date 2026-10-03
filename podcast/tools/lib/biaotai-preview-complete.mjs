// 週五錄前「誰先表態」早版的產出交易。scan_biaotai 先 atomic 寫 JSON、再 atomic 寫 markdown，兩檔不是同一交易。
//
// v1 讓子程序直接寫共用的 biaotai-preview/，成功後對「當下」兩檔計 SHA 寫標記：兩個程序交錯時，
// 標記會替 B 的 JSON＋A 的 markdown 背書；失敗輪一開始就撤標記，上一份完整版也跟著不能用（Codex R11 H2）。
// v2：每次嘗試寫進自己私有的 generations/<id>/，子程序成功、兩檔齊全才用一次 rename 換上完成標記
// （記 generation 與兩檔 SHA／bytes）。讀取端只照標記指的那一組讀，所以任何時刻看到的兩檔都出自同一次成功；
// 失敗只丟掉自己的 generation，不碰標記，上一份完整版照舊可讀。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const PREVIEW_COMPLETE_SCHEMA = 'biaotai-preview-complete/v2'
export const PREVIEW_COMPLETE_FILE = 'preview-complete.json'
const NAMES = { json: 'biaotai-scan.json', md: 'biaotai-scan.md' }
const GENERATION_ID = /^g\d{13}-(\d+)-[0-9a-f]{8}$/u
// 回收條件之一：沒被標記指到、而且超過這麼久。只靠年齡不夠——寫入程序可能在兩檔備妥後被暫停（主機睡眠、
// SIGSTOP）再醒來發布（Codex R13 H2），所以另一個條件是寫入程序已經不在（見 writerGone）。
const STALE_GENERATION_MS = 2 * 60 * 60_000

// generation id 帶寫入程序的 pid。程序結束不會逆轉，所以「確認它不在、再刪」之間沒有它回來發布的空隙；
// pid 被別的程序重用時只會被當成還在、不刪，錯也是往安全的方向。EPERM＝程序存在但不是我們的。
function writerGone(id) {
  const pid = Number(GENERATION_ID.exec(id)?.[1])
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return false } catch (error) { return error.code === 'ESRCH' }
}

const rootOf = (podcastDir, episodeArg) => path.join(podcastDir, episodeArg, 'biaotai-preview')
const generationRel = (episodeArg, id) => `${episodeArg}/biaotai-preview/generations/${id}`

function fileId(file) {
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.isSymbolicLink()) throw Error(`PREVIEW_NOT_REGULAR_FILE ${file}`)
  const bytes = fs.readFileSync(file)
  return { sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }
}

// 開一個只屬於這次嘗試的空目錄（mkdir 不覆蓋既有）。
export function newPreviewGeneration(podcastDir, episodeArg) {
  const id = `g${Date.now()}-${process.pid}-${crypto.randomBytes(4).toString('hex')}`
  const dir = path.join(rootOf(podcastDir, episodeArg), 'generations', id)
  fs.mkdirSync(path.dirname(dir), { recursive: true })
  fs.mkdirSync(dir)
  return { id, dir }
}

// 標記正指著的 generation 一律不刪：就算呼叫端以為自己沒發布成功（例如發布後的清理丟錯），
// 已提交的那一組也不能被當成半套丟掉（Codex R12 H2）。回傳是否真的刪了。
export function discardPreviewGeneration(podcastDir, episodeArg, id) {
  if (!GENERATION_ID.test(id)) throw Error(`PREVIEW_GENERATION_ID_INVALID ${id}`)
  if (markerGeneration(podcastDir, episodeArg) === id) return false
  fs.rmSync(path.join(rootOf(podcastDir, episodeArg), 'generations', id), { recursive: true, force: true })
  return true
}

function markerGeneration(podcastDir, episodeArg) {
  try { return JSON.parse(fs.readFileSync(path.join(rootOf(podcastDir, episodeArg), PREVIEW_COMPLETE_FILE), 'utf8'))?.generation ?? null } catch { return null }
}

// 只在子程序成功後呼叫。兩檔缺一或空檔就不發布、回 false；發布＝一次 rename 換上新標記。
// rename 之後就是已提交：之後的回收失敗只是沒清到舊目錄，不能讓呼叫端以為沒發布（Codex R12 H2）。
export function publishPreviewGeneration(podcastDir, episodeArg, id) {
  if (!GENERATION_ID.test(id)) throw Error(`PREVIEW_GENERATION_ID_INVALID ${id}`)
  const root = rootOf(podcastDir, episodeArg)
  const dir = path.join(root, 'generations', id)
  const ids = {}
  for (const [key, name] of Object.entries(NAMES)) {
    if (!fs.existsSync(path.join(dir, name))) return false
    ids[key] = { path: `${generationRel(episodeArg, id)}/${name}`, ...fileId(path.join(dir, name)) }
    if (!ids[key].bytes) return false
  }
  const marker = { schema: PREVIEW_COMPLETE_SCHEMA, episode: episodeArg, generation: id, ...ids }
  const temporary = path.join(root, `.${PREVIEW_COMPLETE_FILE}.${id}.tmp`)
  fs.writeFileSync(temporary, `${JSON.stringify(marker, null, 2)}\n`)
  fs.renameSync(temporary, path.join(root, PREVIEW_COMPLETE_FILE))
  try { collectStaleGenerations(podcastDir, episodeArg) } catch (error) {
    console.error(`PREVIEW_GC_SKIPPED ${episodeArg}: ${error.message}`)
  }
  return true
}

// 兩個程序可能同時回收同一個舊目錄：別人先刪掉了（ENOENT）就跳過，不當成錯誤。
function collectStaleGenerations(podcastDir, episodeArg) {
  const current = markerGeneration(podcastDir, episodeArg)
  const dir = path.join(rootOf(podcastDir, episodeArg), 'generations')
  for (const name of fs.readdirSync(dir)) {
    if (name === current || !GENERATION_ID.test(name)) continue
    let stat
    try { stat = fs.lstatSync(path.join(dir, name)) } catch (error) {
      if (error.code === 'ENOENT') continue
      throw error
    }
    if (stat.isDirectory() && Date.now() - stat.mtimeMs > STALE_GENERATION_MS && writerGone(name)
      && markerGeneration(podcastDir, episodeArg) !== name) {
      fs.rmSync(path.join(dir, name), { recursive: true, force: true })
    }
  }
}

// 完整的早版才回傳 { scan, marker, jsonRel, mdRel }；標記缺、壞、舊版（v1）、路徑不是由 generation 推出來的，
// 或兩檔任一與標記 SHA 不符，都回 null（當作沒有早版）。路徑由 generation id 推，不信標記裡寫的 path。
export function readCompletePreview(podcastDir, episodeArg) {
  const root = rootOf(podcastDir, episodeArg)
  let marker
  try { marker = JSON.parse(fs.readFileSync(path.join(root, PREVIEW_COMPLETE_FILE), 'utf8')) } catch { return null }
  if (marker?.schema !== PREVIEW_COMPLETE_SCHEMA || marker.episode !== episodeArg
    || typeof marker.generation !== 'string' || !GENERATION_ID.test(marker.generation)) return null
  const rels = {}
  try {
    for (const [key, name] of Object.entries(NAMES)) {
      rels[key] = `${generationRel(episodeArg, marker.generation)}/${name}`
      if (marker[key]?.path !== rels[key]) return null
      const now = fileId(path.join(podcastDir, rels[key]))
      if (now.sha256 !== marker[key].sha256 || now.bytes !== marker[key].bytes) return null
    }
    return { scan: JSON.parse(fs.readFileSync(path.join(podcastDir, rels.json), 'utf8')), marker, jsonRel: rels.json, mdRel: rels.md }
  } catch {
    return null
  }
}
