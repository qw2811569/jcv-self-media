import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { PREVIEW_COMPLETE_FILE, readCompletePreview } from './biaotai-preview-complete.mjs'
import { resolvePriorFriday } from './previous-friday.mjs'
import { episodeFileNames, PARENT_FRIDAY_TRANSCRIPT_FIRST_EPISODE, transcriptCandidateTiers } from './transcript-tiers.mjs'

const hash = value => crypto.createHash('sha256').update(value).digest('hex')

// Only deterministic prepare inputs belong here. Logs, review appendices,
// author state, transaction markers and generated writing briefs are not a
// repair. Missing declared inputs have a null hash, so adding them is a change.
export function authorPrepareDigest({ podcastDir, episode }) {
  const root = path.resolve(podcastDir)
  const files = new Map()
  const regular = relative => {
    if (!relative || path.isAbsolute(relative) || relative.split(/[\\/]/u).some(p => !p || p === '..' || p === '.')) {
      throw Error(`AUTHOR_PREPARE_UNSAFE_PATH ${relative}`)
    }
    let file = root
    for (const part of relative.split('/')) {
      file = path.join(file, part)
      let stat
      try { stat = fs.lstatSync(file) } catch (error) { if (error.code === 'ENOENT') return null; throw error }
      if (stat.isSymbolicLink()) throw Error(`AUTHOR_PREPARE_SYMLINK ${relative}`)
    }
    if (!fs.statSync(file).isFile()) throw Error(`AUTHOR_PREPARE_NOT_FILE ${relative}`)
    return fs.readFileSync(file)
  }
  const add = relative => {
    if (!files.has(relative)) {
      const bytes = regular(relative)
      files.set(relative, bytes === null ? null : hash(bytes))
      return bytes
    }
    return null
  }
  const refs = value => {
    if (!value || typeof value !== 'object') return
    if (Array.isArray(value)) { value.forEach(refs); return }
    for (const [key, entry] of Object.entries(value)) {
      if (['path', 'snapshot_path'].includes(key) && typeof entry === 'string') add(entry)
      else if (typeof entry === 'object') refs(entry)
    }
  }
  const json = relative => {
    const bytes = add(relative)
    if (bytes === null) return null
    try { return JSON.parse(bytes) } catch { return null }
  }
  const registry = json('episode-registry.json')
  add('episode-types.json')
  const brief = json(`${episode}/cowork/brief.research.json`)
  const sourceFreeze = add(`${episode}/cowork/source-freeze.json`)
  // required_inputs includes the raw receipts and missing upstream sources.
  // A bound method uses its immutable snapshot instead of live root bytes.
  const methods = json(`${episode}/cowork/method-snapshots/manifest.json`)
  const bound = new Map((methods?.inputs ?? []).map(input => [input.role, input]))
  for (const input of brief?.required_inputs ?? []) refs(bound.get(input.role) ?? input)
  for (const input of Object.values(brief?.input_dispositions ?? {})) {
    if (input?.consumable === true) refs(input)
  }
  for (const input of brief?.guardrails?.forbidden_path_baseline ?? []) add(input.path)
  refs(methods)
  for (const name of ['research-pack.md', 'event-review-verdicts.json', 'event-forward-register.json']) {
    const relative = `${episode}/cowork/staged/${name}`
    if (name.endsWith('.json')) refs(json(relative))
    else add(relative)
  }
  // These are also builder inputs; promotion can leave a partial pair. Capture
  // the post-failure digest too, so the child's own partial writes cannot retry.
  for (const name of ['event-review-verdicts.json', 'event-forward-register.json', 'holdings-source.md']) add(`${episode}/${name}`)
  // 週五錄前誰先表態早版：寫稿會消費它。完成標記綁 generation 與兩檔 SHA，出現、換一組、被補上都會改它的 bytes；
  // 再加上它指的那一組，標記與內容任一變動都算輸入改變（缺檔是 null hash）。只讀兩個固定檔名的舊寫法看不到
  // 「檔案沒變、只補了完成標記」的修復，重試會被當成輸入沒變而擋下（Codex R11 第六讀取點）。
  add(`${episode}/biaotai-preview/${PREVIEW_COMPLETE_FILE}`)
  const preview = readCompletePreview(root, episode)
  if (preview) for (const relative of [preview.jsonRel, preview.mdRel]) add(relative)
  // 與 checker 同一個 resolver；同一天兩集沒有勝出者，就不把任一集的事件檔算進輸入（checker 會擋）。
  const current = registry?.episodes?.[episode]
  const priorFriday = current && registry?.episodes
    ? resolvePriorFriday(registry.episodes, { airDate: current.air_date, episode: current.episode }).prior?.episodeArg
    : undefined
  if (priorFriday) refs(json(`${priorFriday}/event-forward-register.json`))
  // 週五 brief 的 parent_friday_transcript 從上一個週五資料夾挑實錄：候選檔出現、消失、被改都會改變 prepare 結果
  // （多一份同層候選會判紅，刪掉就修好）。只收 builder 同一份規則圈出的候選，製作備註等其他檔不收——
  // 每集續接額度有限，無關檔的改動被當成修復，會把額度耗在沒修好的重試上，真正的修復反而被擋（Codex R19）。
  // builder 只在 EP61 起的週五綁這一項；週三與更早的週五不收，理由同上。
  // 研究 brief 已凍結時，寫稿沿用研究記下的那一筆，資料夾再怎麼變都不改 prepare 結果；那一筆有件時它的 path
  // 已經從 input_dispositions 收進來（bytes 被改會擋，改回來才修好）。沒凍結才看資料夾：候選檔之外，明文選定的
  // 指標與它指向的選擇收據也會改變結果（例如「尚未明文選定」被擋後補上選定），一起收；收據裡記的逐字稿收據、
  // 審閱證據路徑順著 refs 進來。不另掃 transcript-selection.g*.json，也不單獨收 transcript-receipt.json：
  // 只有收據沒有指標的半完成狀態前後都是擋下；沒選定時逐字稿收據只改錯誤訊息裡的 review_status，都不是修復。
  if (priorFriday && sourceFreeze === null && current.slot_type === 'fri'
    && current.episode >= PARENT_FRIDAY_TRANSCRIPT_FIRST_EPISODE) {
    const names = episodeFileNames(root, priorFriday)
    for (const name of transcriptCandidateTiers(names, priorFriday).flat().sort()) add(`${priorFriday}/${name}`)
    const pointer = json(`${priorFriday}/transcript-authority.json`)
    const selectionPath = pointer?.selection?.path
    if (typeof selectionPath === 'string' && selectionPath.startsWith(`${priorFriday}/transcript-selection.g`)) {
      refs(json(selectionPath))
    }
  }
  const inputs = Object.fromEntries([...files].sort(([a], [b]) => a.localeCompare(b)))
  const toolFiles = {}
  const walkTools = (relative = 'tools') => {
    const dir = path.join(root, relative)
    if (!fs.existsSync(dir)) return
    if (fs.lstatSync(dir).isSymbolicLink()) throw Error(`AUTHOR_PREPARE_SYMLINK ${relative}`)
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (/test|__pycache__|node_modules/u.test(entry.name)) continue
      const file = `${relative}/${entry.name}`
      if (entry.isDirectory()) walkTools(file)
      else if (/\.(?:mjs|js|cjs|py|sh|json)$/u.test(entry.name)) toolFiles[file] = hash(regular(file))
    }
  }
  walkTools()
  const tools_sha256 = hash(JSON.stringify(toolFiles))
  const input_sha256 = hash(JSON.stringify(inputs))
  return { schema_version: 'author-prepare-digest/v1', tools_sha256, input_sha256,
    sha256: hash(JSON.stringify({ tools_sha256, input_sha256 })), inputs, tools: toolFiles }
}
