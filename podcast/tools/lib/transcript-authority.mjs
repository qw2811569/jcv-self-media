// 前集逐字稿的「權威」：哪一份 bytes 是下一集回看的實錄，要有明文選擇，不靠檔名猜。
// D-v2 第 4 項（D2）metadata 第二步（Codex R8 第三節 1、Claude R9 簽字）：
// - 選擇收據 ep<N>/transcript-selection.g<gen>.json 綁 exact path/SHA/bytes、review_status、理由與選擇者，寫一次不改；
// - 權威指標 ep<N>/transcript-authority.json 帶 generation，指向那張選擇收據；
// - review_status 只能照實：build-transcript 收據說 asr_draft 就是 asr_draft，沒有收據就是 unknown，
//   human_reviewed 必須另附綁同一 SHA 的審閱證據。mtime、副檔名、檔名都不是證據。
// 換一份（rebind，第三步）尚未實作：指標已存在時一律拒絕，不覆寫。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const TRANSCRIPT_AUTHORITY_SCHEMA = 'podcast-transcript-authority/v1'
export const TRANSCRIPT_SELECTION_SCHEMA = 'podcast-transcript-selection/v1'
const TRANSCRIPT_RECEIPT_SCHEMA = 'podcast-transcript-receipt/v1'
const REVIEW_STATUSES = new Set(['asr_draft', 'unknown', 'human_reviewed'])
const SHA = /^[a-f0-9]{64}$/u
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

function episodeOf(episode) {
  if (!/^ep[1-9][0-9]*$/u.test(String(episode))) throw Error(`TRANSCRIPT_AUTHORITY_EPISODE ${String(episode)}`)
  return episode
}

// root 內、逐段非 symlink 的一般檔；不存在時回 null，其他異常一律丟出。
function regularFile(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative)
    || relative.split(/[\\/]/u).some((part) => !part || part === '.' || part === '..')) {
    throw Error(`TRANSCRIPT_AUTHORITY_UNSAFE_PATH ${String(relative)}`)
  }
  let target = root
  for (const part of relative.split('/')) {
    target = path.join(target, part)
    let stat
    try { stat = fs.lstatSync(target) } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
    if (stat.isSymbolicLink()) throw Error(`TRANSCRIPT_AUTHORITY_SYMLINK ${relative}`)
  }
  if (!fs.lstatSync(target).isFile()) throw Error(`TRANSCRIPT_AUTHORITY_NOT_FILE ${relative}`)
  return target
}

function identity(root, relative) {
  const file = regularFile(root, relative)
  if (!file) return null
  const bytes = fs.readFileSync(file)
  return { path: relative, sha256: hash(bytes), bytes: bytes.length }
}

// 舊解析器的四層檔名規則，原樣保留；EP60 以前照舊依層挑，EP61 起只拿來圈候選。
export function transcriptCandidateTiers(names, episode) {
  const upper = episode.toUpperCase()
  const lower = episode.toLowerCase()
  const plainEpisodeTxt = names.filter((name) => name === `${upper}.txt`)
  const exactTranscriptTxt = names.filter((name) => name === `${upper}.逐字稿.txt`)
  const datedPlainTxt = names.filter((name) => {
    const lowerName = name.toLowerCase()
    return lowerName.endsWith('.txt') && lowerName.includes(lower) &&
      !lowerName.includes('.raw.') && !lowerName.includes('逐字稿') && !lowerName.includes('asr-prompt')
      && !lowerName.includes('audio-edit-filter') && !lowerName.includes('script-vs-delivery')
  })
  const markdownTranscript = names.filter((name) => name.toLowerCase() === `${lower}-逐字稿.md`)
  return [plainEpisodeTxt, exactTranscriptTxt, markdownTranscript, datedPlainTxt]
}

export function episodeFileNames(podcastDir, episode) {
  const directory = path.join(path.resolve(podcastDir), episode)
  try {
    return fs.readdirSync(directory).filter((name) => {
      try {
        const stats = fs.lstatSync(path.join(directory, name))
        return stats.isFile() && !stats.isSymbolicLink()
      } catch {
        return false
      }
    })
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

// build-transcript 收據若涵蓋這份 bytes，就照收據寫 review_status；否則 unknown。
function transcriptReceiptFor(root, episode) {
  const receiptPath = `${episode}/transcript-receipt.json`
  const id = identity(root, receiptPath)
  if (!id) return null
  const receipt = JSON.parse(fs.readFileSync(regularFile(root, receiptPath), 'utf8'))
  if (receipt.schema_version !== TRANSCRIPT_RECEIPT_SCHEMA || receipt.episode !== episode
    || receipt.review_status !== 'asr_draft' || !Array.isArray(receipt.outputs)) {
    throw Error(`TRANSCRIPT_AUTHORITY_RECEIPT_INVALID ${receiptPath}`)
  }
  return { id, receipt }
}

export function listTranscriptCandidates(podcastDir, episode) {
  const root = path.resolve(podcastDir)
  episodeOf(episode)
  const names = transcriptCandidateTiers(episodeFileNames(root, episode), episode).flat()
  const receipt = transcriptReceiptFor(root, episode)
  const groups = new Map()
  for (const name of [...new Set(names)].sort()) {
    const id = identity(root, `${episode}/${name}`)
    if (!id) continue
    const covered = receipt?.receipt.outputs.find((row) => row?.path === id.path && row.sha256 === id.sha256)
    const group = groups.get(id.sha256) ?? { sha256: id.sha256, bytes: id.bytes, paths: [], review_status: 'unknown', provenance: null }
    group.paths.push(id.path)
    if (covered) {
      group.review_status = 'asr_draft'
      group.provenance = { transcript_receipt: { path: receipt.id.path, sha256: receipt.id.sha256 } }
    }
    groups.set(id.sha256, group)
  }
  return [...groups.values()].sort((a, b) => a.paths[0].localeCompare(b.paths[0], 'en'))
}

const pointerRel = (episode) => `${episode}/transcript-authority.json`
const selectionRel = (episode, generation) => `${episode}/transcript-selection.g${generation}.json`

function readJsonExact(root, ref, label) {
  const id = identity(root, ref?.path)
  if (!id) throw Error(`TRANSCRIPT_AUTHORITY_MISSING ${label} ${String(ref?.path)}`)
  if (id.sha256 !== ref.sha256 || id.bytes !== ref.bytes) throw Error(`TRANSCRIPT_AUTHORITY_DRIFT ${label} ${ref.path}`)
  return JSON.parse(fs.readFileSync(regularFile(root, ref.path), 'utf8'))
}

function verifyReviewEvidence(root, evidence, selectedSha) {
  const id = identity(root, evidence?.path)
  if (!id || id.sha256 !== evidence.sha256 || id.bytes !== evidence.bytes) {
    throw Error(`TRANSCRIPT_AUTHORITY_REVIEW_EVIDENCE_DRIFT ${String(evidence?.path)}`)
  }
  const text = fs.readFileSync(regularFile(root, evidence.path), 'utf8')
  if (!text.split(/\r?\n/u).includes(`TRANSCRIPT_SHA256=${selectedSha}`)) {
    throw Error(`TRANSCRIPT_AUTHORITY_REVIEW_EVIDENCE_UNBOUND ${evidence.path}`)
  }
}

const SELECTION_FIELDS = ['candidates_at_selection', 'episode', 'generation', 'provenance', 'reason',
  'review_evidence', 'review_status', 'schema_version', 'selected', 'selected_by']
const CANDIDATE_FIELDS = ['bytes', 'paths', 'review_status', 'sha256']
const sameKeys = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && JSON.stringify(Object.keys(value).sort()) === JSON.stringify(keys)
// SHA.test 會把陣列等非字串隱式轉成字串，型別要先驗（Codex R12 H4）。
const isSha = (value) => typeof value === 'string' && SHA.test(value)
// 候選、選定與收據都是本集目錄下的單一檔名（episodeFileNames 只列一層）。歷史候選現在可能已不存在，
// 所以用字面規則驗，不靠檔案系統：本集前綴＋一段「真的能當檔名」的名字——不含斜線、反斜線、NUL 與其他控制字元
// （Node 的 path API 對 NUL 直接拒絕），不是 . 或 ..，UTF-8 不超過 255 bytes（APFS／ext4 的單一檔名上限）
// （Codex R12／R13 H4）。
const isEpisodeFile = (value, episode) => {
  if (typeof value !== 'string' || !value.startsWith(`${episode}/`)) return false
  const name = value.slice(episode.length + 1)
  return /^[^/\\\u0000-\u001f\u007f]+$/u.test(name) && !['.', '..'].includes(name) && Buffer.byteLength(name, 'utf8') <= 255
}

// 選擇當下的候選清單是 g1 契約的一部分（R9：選擇收據含「選擇當下的候選清單」）：欄位閉合、每列型別正確、
// SHA 不重複、同一路徑只能屬於一列、選定的 path 恰好落在一列且 SHA／bytes 與該列相同；asr_draft 才有
// provenance（Codex R11／R12 H4）。沒被選的列一樣驗：它們是審查紀錄的一部分。
function verifySelectionCandidates(selection, episode) {
  const rows = selection.candidates_at_selection
  const valid = Array.isArray(rows) && rows.length > 0 && rows.every((row) => sameKeys(row, CANDIDATE_FIELDS)
    && isSha(row.sha256) && Number.isSafeInteger(row.bytes) && row.bytes >= 0
    && (row.review_status === 'asr_draft' || row.review_status === 'unknown')
    && Array.isArray(row.paths) && row.paths.length > 0 && row.paths.every((item) => isEpisodeFile(item, episode)))
  const allPaths = valid ? rows.flatMap((row) => row.paths) : []
  if (!valid || new Set(rows.map((row) => row.sha256)).size !== rows.length || new Set(allPaths).size !== allPaths.length) {
    throw Error(`TRANSCRIPT_AUTHORITY_SELECTION_INVALID ${episode}（候選清單）`)
  }
  const { selected } = selection
  const owners = rows.filter((row) => row.paths.includes(selected.path))
  if (owners.length !== 1 || owners[0].sha256 !== selected.sha256 || owners[0].bytes !== selected.bytes
    || (selection.review_status !== 'human_reviewed' && selection.review_status !== owners[0].review_status)
    || (selection.provenance === null) !== (owners[0].review_status !== 'asr_draft')) {
    throw Error(`TRANSCRIPT_AUTHORITY_SELECTION_INVALID ${episode}（選定檔與候選清單不對應）`)
  }
  const receipt = selection.provenance?.transcript_receipt
  if (selection.provenance !== null && (!sameKeys(selection.provenance, ['transcript_receipt'])
    || !sameKeys(receipt, ['path', 'sha256']) || !isEpisodeFile(receipt.path, episode) || !isSha(receipt.sha256))) {
    throw Error(`TRANSCRIPT_AUTHORITY_SELECTION_INVALID ${episode}（provenance）`)
  }
}

// 選擇收據本身與它指向的 bytes：schema、選定檔目前的 SHA／bytes、審閱證據。讀權威與補完指標共用，
// 補完時必須在建立指標「之前」驗過（Codex R10 H4：先 link 再驗，驗不過也已留下一個不可用的指標）。
function verifySelectionRecord(root, episode, selection, generation) {
  const selected = selection?.selected
  if (!sameKeys(selection, SELECTION_FIELDS) || !sameKeys(selected, ['bytes', 'path', 'sha256'])) {
    throw Error(`TRANSCRIPT_AUTHORITY_SELECTION_INVALID ${episode}（欄位）`)
  }
  if (selection?.schema_version !== TRANSCRIPT_SELECTION_SCHEMA || selection.episode !== episode
    || selection.generation !== generation || !REVIEW_STATUSES.has(selection.review_status)
    || typeof selection.reason !== 'string' || !selection.reason.trim()
    || typeof selection.selected_by !== 'string' || !selection.selected_by.trim()
    || !isEpisodeFile(selected?.path, episode) || !isSha(selected.sha256) || !Number.isSafeInteger(selected.bytes)) {
    throw Error(`TRANSCRIPT_AUTHORITY_SELECTION_INVALID ${episode}`)
  }
  verifySelectionCandidates(selection, episode)
  const now = identity(root, selected.path)
  if (!now || now.sha256 !== selected.sha256 || now.bytes !== selected.bytes) {
    throw Error(`TRANSCRIPT_AUTHORITY_SELECTED_DRIFT ${selected.path}`)
  }
  if (selection.review_status === 'human_reviewed') verifyReviewEvidence(root, selection.review_evidence, selected.sha256)
  else if (selection.review_evidence != null) throw Error(`TRANSCRIPT_AUTHORITY_SELECTION_INVALID ${episode}`)
  return selected
}

// 首次消費擋下時、與 --list 揭露同樣五項（Codex R10 H3；R8 §3.1：path／SHA／bytes／provenance／review_status）。
export function formatTranscriptCandidates(groups) {
  return groups.map((group) => `${group.paths.join('＝')} sha256=${group.sha256} bytes=${group.bytes}`
    + ` review_status=${group.review_status} provenance=${group.provenance?.transcript_receipt?.path ?? '無'}`).join('；')
}

// 有指標就整條鏈驗到底；任何一環不符直接丟出，不退回檔名解析。沒有指標也沒有選擇收據時回 null。
export function readTranscriptAuthority(podcastDir, episode) {
  const root = path.resolve(podcastDir)
  episodeOf(episode)
  const pointerId = identity(root, pointerRel(episode))
  if (!pointerId) {
    if (episodeFileNames(root, episode).some((name) => /^transcript-selection\.g[0-9]+\.json$/u.test(name))) {
      throw Error(`TRANSCRIPT_AUTHORITY_POINTER_MISSING ${episode}`)
    }
    return null
  }
  const pointer = JSON.parse(fs.readFileSync(regularFile(root, pointerRel(episode)), 'utf8'))
  if (pointer.schema_version !== TRANSCRIPT_AUTHORITY_SCHEMA || pointer.episode !== episode
    || !Number.isSafeInteger(pointer.generation) || pointer.generation < 1
    || pointer.selection?.path !== selectionRel(episode, pointer.generation)) {
    throw Error(`TRANSCRIPT_AUTHORITY_POINTER_INVALID ${episode}`)
  }
  const selection = readJsonExact(root, pointer.selection, 'selection')
  const selected = verifySelectionRecord(root, episode, selection, pointer.generation)
  return {
    episode, generation: pointer.generation, path: selected.path, sha256: selected.sha256, bytes: selected.bytes,
    review_status: selection.review_status, pointer: pointerId,
  }
}

function writeExclusive(file, text) {
  const descriptor = fs.openSync(file, 'wx', 0o644)
  try { fs.writeFileSync(descriptor, text); fs.fsyncSync(descriptor) } finally { fs.closeSync(descriptor) }
}

// 選擇收據已寫出、指標還沒 link 就中斷時留下的狀態。只回傳 g1；更後面的 generation 屬於 rebind，不在這裡處理。
function orphanSelection(root, episode) {
  if (identity(root, pointerRel(episode))) return null
  const names = episodeFileNames(root, episode).filter((name) => /^transcript-selection\.g[0-9]+\.json$/u.test(name))
  if (names.length === 0) return null
  if (names.length !== 1 || names[0] !== 'transcript-selection.g1.json') {
    throw Error(`TRANSCRIPT_AUTHORITY_POINTER_MISSING ${episode}（不是單一 g1，不能自動補完）`)
  }
  const selection = JSON.parse(fs.readFileSync(regularFile(root, selectionRel(episode, 1)), 'utf8'))
  if (selection.schema_version !== TRANSCRIPT_SELECTION_SCHEMA || selection.episode !== episode || selection.generation !== 1
    || !isEpisodeFile(selection.selected?.path, episode) || !isSha(selection.selected?.sha256)) {
    throw Error(`TRANSCRIPT_AUTHORITY_SELECTION_INVALID ${episode}`)
  }
  return selection
}

function linkPointer(root, episode, generation) {
  const pointer = {
    schema_version: TRANSCRIPT_AUTHORITY_SCHEMA,
    episode,
    generation,
    selection: identity(root, selectionRel(episode, generation)),
  }
  // 先寫暫存再 link 成正式檔：link 遇到既有檔會失敗，兩個人同時選只會有一個成功。
  const temporary = path.join(root, episode, `.transcript-authority-${process.pid}-${Date.now()}.tmp`)
  writeExclusive(temporary, `${JSON.stringify(pointer, null, 2)}\n`)
  try { fs.linkSync(temporary, path.join(root, pointerRel(episode))) } finally { fs.unlinkSync(temporary) }
}

// 第一次選擇（generation 0→1）。呼叫者必須帶自己看過的 SHA：bytes 在選之前變了就拒絕。
// 上一次寫出選擇收據後、link 指標前中斷：同一個操作（同 path／SHA／理由／選擇者／審閱證據）重試時只補完
// 指標，不重寫、不覆蓋那張不可變的選擇收據；換成別的選擇一律拒絕（Codex R9 N7）。
export function selectTranscript({ podcastDir, episode, path: selectedPath, sha256, reason, selectedBy, reviewEvidence = null }) {
  const root = path.resolve(podcastDir)
  episodeOf(episode)
  if (typeof reason !== 'string' || !reason.trim()) throw Error('TRANSCRIPT_AUTHORITY_REASON_REQUIRED')
  if (typeof selectedBy !== 'string' || !selectedBy.trim()) throw Error('TRANSCRIPT_AUTHORITY_SELECTED_BY_REQUIRED')
  const orphan = orphanSelection(root, episode)
  if (orphan) {
    if (orphan.selected.path !== selectedPath || orphan.selected.sha256 !== sha256
      || orphan.reason !== reason.trim() || orphan.selected_by !== selectedBy.trim()
      || (orphan.review_evidence?.path ?? null) !== (reviewEvidence ?? null)) {
      throw Error(`TRANSCRIPT_AUTHORITY_INCOMPLETE_OTHER_SELECTION ${episode}：已有未完成的選擇 ${orphan.selected.path}，只接受同一操作重試`)
    }
    verifySelectionRecord(root, episode, orphan, 1)
    linkPointer(root, episode, 1)
    return readTranscriptAuthority(root, episode)
  }
  if (readTranscriptAuthority(root, episode)) {
    throw Error(`TRANSCRIPT_AUTHORITY_EXISTS ${episode}（換一份是 rebind，第三步尚未實作）`)
  }
  const candidates = listTranscriptCandidates(root, episode)
  const group = candidates.find((candidate) => candidate.paths.includes(selectedPath))
  if (!group) throw Error(`TRANSCRIPT_AUTHORITY_NOT_A_CANDIDATE ${String(selectedPath)}`)
  if (group.sha256 !== sha256) throw Error(`TRANSCRIPT_AUTHORITY_SHA_MISMATCH ${selectedPath}`)
  let reviewStatus = group.review_status
  let evidence = null
  if (reviewEvidence) {
    evidence = identity(root, reviewEvidence)
    if (!evidence) throw Error(`TRANSCRIPT_AUTHORITY_MISSING review_evidence ${reviewEvidence}`)
    verifyReviewEvidence(root, evidence, group.sha256)
    reviewStatus = 'human_reviewed'
  }
  const generation = 1
  const selection = {
    schema_version: TRANSCRIPT_SELECTION_SCHEMA,
    episode,
    generation,
    selected: { path: selectedPath, sha256: group.sha256, bytes: group.bytes },
    review_status: reviewStatus,
    review_evidence: evidence,
    provenance: group.provenance,
    reason: reason.trim(),
    selected_by: selectedBy.trim(),
    candidates_at_selection: candidates.map(({ sha256: sha, bytes, paths, review_status }) => ({ sha256: sha, bytes, paths, review_status })),
  }
  const selectionFile = path.join(root, selectionRel(episode, generation))
  writeExclusive(selectionFile, `${JSON.stringify(selection, null, 2)}\n`)
  linkPointer(root, episode, generation)
  return readTranscriptAuthority(root, episode)
}
