// 週五錄前「誰先表態」早版的完成標記。scan_biaotai 先 atomic 寫 JSON、再 atomic 寫 markdown，兩檔不是同一交易；
// 子程序在兩者之間失敗時，留下的 JSON 看起來完整卻不是一次成功的產出。所以「檔案存在」不等於「補產完成」：
// 只有包裝程式確認子程序成功、兩檔都在之後寫下的標記（綁兩檔 SHA／bytes）才算，消費端一律認標記（Codex R10 H2）。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const PREVIEW_COMPLETE_SCHEMA = 'biaotai-preview-complete/v1'
export const PREVIEW_COMPLETE_FILE = 'preview-complete.json'
const NAMES = { json: 'biaotai-scan.json', md: 'biaotai-scan.md' }

const dirOf = (podcastDir, episodeArg) => path.join(podcastDir, episodeArg, 'biaotai-preview')

function fileId(file) {
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.isSymbolicLink()) throw Error(`PREVIEW_NOT_REGULAR_FILE ${file}`)
  const bytes = fs.readFileSync(file)
  return { sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }
}

export function clearPreviewComplete(podcastDir, episodeArg) {
  fs.rmSync(path.join(dirOf(podcastDir, episodeArg), PREVIEW_COMPLETE_FILE), { force: true })
}

// 只在子程序成功後呼叫。兩檔缺一或空檔就不寫標記，回 false。
export function markPreviewComplete(podcastDir, episodeArg) {
  const dir = dirOf(podcastDir, episodeArg)
  const json = path.join(dir, NAMES.json)
  const md = path.join(dir, NAMES.md)
  if (!fs.existsSync(json) || !fs.existsSync(md)) return false
  const marker = { schema: PREVIEW_COMPLETE_SCHEMA, episode: episodeArg, json: fileId(json), md: fileId(md) }
  if (!marker.json.bytes || !marker.md.bytes) return false
  const temporary = path.join(dir, `.${PREVIEW_COMPLETE_FILE}.${process.pid}.tmp`)
  fs.writeFileSync(temporary, `${JSON.stringify(marker, null, 2)}\n`)
  fs.renameSync(temporary, path.join(dir, PREVIEW_COMPLETE_FILE))
  return true
}

// 完整的早版才回傳；標記缺、壞、或兩檔任一與標記 SHA 不符都回 null（當作沒有早版）。
export function readCompletePreview(podcastDir, episodeArg) {
  const dir = dirOf(podcastDir, episodeArg)
  let marker
  try { marker = JSON.parse(fs.readFileSync(path.join(dir, PREVIEW_COMPLETE_FILE), 'utf8')) } catch { return null }
  if (marker?.schema !== PREVIEW_COMPLETE_SCHEMA || marker.episode !== episodeArg) return null
  try {
    for (const [key, name] of Object.entries(NAMES)) {
      const now = fileId(path.join(dir, name))
      if (now.sha256 !== marker[key]?.sha256 || now.bytes !== marker[key]?.bytes) return null
    }
    return { scan: JSON.parse(fs.readFileSync(path.join(dir, NAMES.json), 'utf8')), marker }
  } catch {
    return null
  }
}
