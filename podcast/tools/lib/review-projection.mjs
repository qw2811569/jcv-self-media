import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const REVIEW_PARENT_ID = '3ec41c31-5276-8171-a4b8-c8d04ee64396'
const HEX = /^[a-f0-9]{64}$/iu
const EP = /^ep([1-9]\d*)$/u
const sha = value => crypto.createHash('sha256').update(value).digest('hex')
const sameId = (a, b) => String(a ?? '').replaceAll('-', '').toLowerCase() === String(b ?? '').replaceAll('-', '').toLowerCase()
const textOf = rich => (rich ?? []).map(x => x.plain_text ?? x.text?.content ?? '').join('')
const pageTitle = page => textOf(Object.values(page.properties ?? {}).find(p => p.type === 'title')?.title)
const blockText = block => textOf(block[block.type]?.rich_text)
const block = content => ({ object: 'block', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content } }] } })

function dateWithWeekday(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/u.test(value)) throw Error('AIR_DATE_INVALID')
  const date = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) throw Error('AIR_DATE_INVALID')
  return `${value}(${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getUTCDay()]})`
}
function isoTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/u.test(value) || Number.isNaN(Date.parse(value))) throw Error('READBACK_AT_INVALID')
  dateWithWeekday(value.slice(0, 10))
  return value
}
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')) }
function validHash(value) { return typeof value === 'string' && HEX.test(value) }
function assert(value, code) { if (!value) throw Error(code) }
function taipeiDate(now) {
  assert(now instanceof Date && !Number.isNaN(now.valueOf()), 'CLOCK_INVALID')
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

function expectedEpisodes(root, now) {
  const today = taipeiDate(now)
  const boundary = days => {
    const date = new Date(`${today}T00:00:00.000Z`)
    date.setUTCDate(date.getUTCDate() + days)
    return date.toISOString().slice(0, 10)
  }
  const from = boundary(-7), through = boundary(1)
  const registry = readJson(path.join(root, 'episode-registry.json'))
  assert(registry.episodes && typeof registry.episodes === 'object' && !Array.isArray(registry.episodes), 'EPISODE_REGISTRY_INVALID')
  return Object.entries(registry.episodes)
    .filter(([episode, entry]) => EP.test(episode) && ['wed', 'fri'].includes(entry?.slot_type)
      && typeof entry.air_date === 'string' && entry.air_date >= from && entry.air_date <= through)
    .map(([episode, entry]) => ({ air_date: dateWithWeekday(entry.air_date), EP: episode.toUpperCase() }))
    .sort((a, b) => b.air_date.localeCompare(a.air_date) || Number(EP.exec(b.EP.toLowerCase())[1]) - Number(EP.exec(a.EP.toLowerCase())[1]))
}

// Excerpts are deliberately selected, never a whole canonical section.
// An exact source match makes a changed wording fail closed until reviewed.
const EXCERPTS = [
  ['voice-profile-奎叔.md', '例句：如果看到 X，我會把判斷改成 Y', '如果看到 X，我會把判斷改成 Y'],
  ['voice-profile-奎叔.md', '口吻：沒看錯就不要為了拆而拆；問句問完立刻自答。', '沒看錯就不要為了拆而拆'],
  ['voice-profile-奎叔.md', '禁用事實性主張：不可宣稱知道聽眾想法，例如「你一定覺得該買」。', '你一定覺得該買'],
  ['voice-lexicon-奎叔.md', '固定招呼語：大家好，歡迎收聽韭菜之聲，我是奎叔。', '大家好，歡迎收聽韭菜之聲，我是奎叔。'],
  ['voice-lexicon-奎叔.md', '禁用：不要把稿子迫使主持人唸過的話說成自發口吻；「先講清楚」已由本人明確否決。', '「先講清楚」是同一類'],
  ['voice-lexicon-奎叔.md', '口播不放免責聲明；免責留節目描述。', '口播不放免責聲明'],
  ['audience-and-tone.md', '先具名主角、給方向性答案；技術詞第一次出現就翻白話並接判斷。', '技術詞第一次出現：中文白話'],
  ['audience-and-tone.md', '禁用事實性主張：不可宣稱「受眾都是上班族」或自行補投資經驗。', '受眾都是上班族'],
  ['audience-and-tone.md', '受眾推論只能標 INFERRED，不可升格為 OBSERVED。', '模型推論不得升格成受眾事實'],
]

export function buildCriteria(root) {
  const files = ['voice-profile-奎叔.md', 'voice-lexicon-奎叔.md', 'audience-and-tone.md']
  const sources = Object.fromEntries(files.map(name => [name, fs.readFileSync(path.join(root, name))]))
  for (const [name, , anchor] of EXCERPTS) assert(sources[name].toString('utf8').includes(anchor), `CRITERIA_ANCHOR_CHANGED ${name}`)
  const body = [
    '用途：僅供 Cowork 審核口吻與品味；canonical 仍在本機。',
    ...files.map(name => `source_sha256 | ${name} | ${sha(sources[name])}`),
    ...EXCERPTS.map(([name, line]) => `${name} | ${line}`),
  ]
  assert(body.every(line => line.length <= 1900), 'CRITERIA_LINE_TOO_LONG')
  const criteria_sha256 = sha(JSON.stringify(body))
  return { criteria_sha256, lines: [`criteria_sha256=${criteria_sha256}`, ...body], sources: Object.fromEntries(files.map(name => [name, sha(sources[name])])) }
}

// 待審清單每個發布過的版本都依頁首 sha 存檔（發布程式先存檔、後寫 Notion），讓 intake 能用審稿頁自報的版本
// 找回「當時那一版」的 expect／row 來裁決，不必相信自報。只寫一次：同名檔已存在就比對內容，不同就報錯、絕不覆蓋。
// 檔案自帶驗證：lines[0] 的頁首必須等於 sha256(JSON.stringify(lines.slice(1)))，也等於檔名。
export const INDEX_ARCHIVE_REL = path.join('review', 'index-projections')
export const INDEX_ARCHIVE_SCHEMA = 'review-index-projection/1'
// 存檔只有一種正確寫法：{ schema, sha256, lines } 依這個順序、兩格縮排、結尾換行；sha256＝lines 頁首宣告的雜湊＝其餘行的雜湊。
// 發布端寫入與遇到同名檔、收件端讀取，都比對這一份 bytes，所以兩邊對「完整」的定義不會分岔。
export function canonicalIndexArchive(lines) {
  const match = /^projection_sha256=([a-f0-9]{64})$/u.exec(lines?.[0] ?? '')
  assert(match && match[1] === sha(JSON.stringify(lines.slice(1))), 'INDEX_PROJECTION_HEADER_MISMATCH')
  return { sha256: match[1], content: JSON.stringify({ schema: INDEX_ARCHIVE_SCHEMA, sha256: match[1], lines }, null, 2) + '\n' }
}
// 檢查一份存檔的原始 bytes 是否就是 expectedSha 那一版：不是有效 UTF-8（嚴格解碼，不把壞 byte 換成 U+FFFD）、壞 JSON、
// lines 不是字串陣列、頁首雜湊不符、與檔名不符、或 bytes 與標準寫法不同（schema／sha256／多餘欄位／排列／編碼），都回 { ok: false, reason }。
// 比的是 bytes，不是解碼後的字串：兩份不同的 bytes 可能解碼成同一串字。所以只收 Buffer：
// 收字串再編回 bytes，等於讓呼叫端先做一次有損解碼，壞 byte 會被洗成 U+FFFD 而通過；不是 Buffer 一律回 not_bytes。
export function checkIndexArchive(bytes, expectedSha) {
  if (!Buffer.isBuffer(bytes)) return { ok: false, reason: 'not_bytes' }
  let text
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return { ok: false, reason: 'encoding' } }
  let parsed
  try { parsed = JSON.parse(text) } catch { return { ok: false, reason: 'json' } }
  if (!Array.isArray(parsed?.lines) || !parsed.lines.every(line => typeof line === 'string')) return { ok: false, reason: 'lines' }
  let canonical
  try { canonical = canonicalIndexArchive(parsed.lines) } catch { return { ok: false, reason: 'header' } }
  if (canonical.sha256 !== expectedSha) return { ok: false, reason: 'filename' }
  if (!Buffer.from(canonical.content, 'utf8').equals(bytes)) return { ok: false, reason: 'metadata' }
  return { ok: true, lines: parsed.lines }
}
export function archiveIndexProjection(root, lines) {
  const { sha256, content } = canonicalIndexArchive(lines)
  const dir = path.join(root, INDEX_ARCHIVE_REL)
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${sha256}.json`)
  try {
    fs.writeFileSync(file, content, { flag: 'wx' })
    return { file, sha256, created: true }
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    // 同名檔已存在：原始 bytes 必須與這次要寫的完全相同（不先解碼）；壞 JSON、無效編碼、改過的 schema／sha256、不同的 lines 一律衝突。
    let existing = null
    try { existing = fs.readFileSync(file) } catch { existing = null }
    assert(existing !== null && existing.equals(Buffer.from(content, 'utf8')), 'INDEX_ARCHIVE_CONFLICT')
    return { file, sha256, created: false }
  }
}

export function buildReviewIndex(root, criteria_sha256, { now = new Date() } = {}) {
  assert(validHash(criteria_sha256), 'CRITERIA_SHA_INVALID')
  const expects = expectedEpisodes(root, now)
  const jobs = path.join(root, 'data', 'delivery-jobs')
  const rows = [], skipped = []
  for (const name of fs.readdirSync(jobs).filter(name => EP.test(name)).sort((a, b) => Number(EP.exec(b)[1]) - Number(EP.exec(a)[1]))) {
    const stateFile = path.join(jobs, name, 'latest.json')
    const receiptFile = path.join(root, name, 'cowork', 'delivery-receipt.json')
    if (!fs.existsSync(stateFile)) { skipped.push({ episode: name, reason: 'STATE_MISSING' }); continue }
    let state
    try { state = readJson(stateFile) } catch { skipped.push({ episode: name, reason: 'STATE_INVALID' }); continue }
    if (state.status !== 'DELIVERED') { skipped.push({ episode: name, reason: `STATE_${state.status ?? 'MISSING'}` }); continue }
    if (!fs.existsSync(receiptFile)) { skipped.push({ episode: name, reason: 'RECEIPT_MISSING' }); continue }
    try {
      const bytes = fs.readFileSync(receiptFile)
      let receipt
      try { receipt = JSON.parse(bytes) } catch { throw Error('RECEIPT_INVALID') }
      const notion = state.notion
      assert(state.episode === name && receipt.episode === name, 'EPISODE_MISMATCH')
      assert(notion?.status === 'DELIVERED', 'NOTION_NOT_DELIVERED')
      assert(typeof notion.page_id === 'string' && notion.page_id && typeof notion.parent_id === 'string' && notion.parent_id, 'C2_PAGE_ID_MISSING')
      assert(validHash(notion.projection_sha256) && validHash(notion.readback_sha256), 'C2_SHA_INVALID')
      assert(Array.isArray(notion.managed_ids) && notion.managed_ids.length > 0 && notion.managed_ids.every(id => typeof id === 'string' && id), 'C2_MANAGED_IDS_INVALID')
      assert(validHash(state.delivery_receipt_sha256) && sha(bytes) === state.delivery_receipt_sha256, 'RECEIPT_SHA_MISMATCH')
      assert(receipt.status === 'recording_ready' && receipt.notion?.status === 'content_readback_verified' && sameId(receipt.notion?.page_id, notion.page_id), 'RECEIPT_STATUS_OR_PAGE_MISMATCH')
      assert(receipt.checked_at === notion.readback_at, 'RECEIPT_READBACK_AT_MISMATCH')
      if (state.recording_version || receipt.recording_version) {
        assert(state.recording_version && receipt.recording_version, 'RECORDING_VERSION_ONE_SIDED')
        assert(validHash(state.recording_version.projection_sha256) && validHash(receipt.recording_version.projection_sha256), 'RECORDING_VERSION_SHA_INVALID')
        assert(state.recording_version.projection_sha256 === notion.projection_sha256 && receipt.recording_version.projection_sha256 === notion.projection_sha256, 'RECORDING_VERSION_MISMATCH')
      }
      rows.push({ air_date: dateWithWeekday(state.air_date), EP: name.toUpperCase(), page_id: notion.page_id,
        projection_sha256: notion.projection_sha256, readback_at: isoTime(notion.readback_at),
        receipt_status: `${receipt.status}/${receipt.notion.status}`, criteria_sha256 })
    } catch (error) { skipped.push({ episode: name, reason: error.message }) }
  }
  // The live EP56 write rejected bare JSON text; this prefix passed and also
  // gives Cowork an unambiguous row boundary.
  const body = [
    'selection_rule | 雲端先由 expect 行取目標日的預期 EP，再找 EP 與日期都相符的 row；任一步不唯一就回 no_episode，絕不拿舊集補今天。',
    ...expects.map(expect => `expect | ${JSON.stringify(expect)}`),
    ...rows.map(row => `row | ${JSON.stringify(row)}`),
  ]
  assert(body.every(line => line.length <= 1900), 'INDEX_ROW_TOO_LONG')
  return { expects, rows, skipped, lines: [`projection_sha256=${sha(JSON.stringify(body))}`, ...body] }
}

async function children(client, id) {
  const all = []; let cursor
  do {
    const result = await client.call('API_get_block_children', { block_id: id, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) })
    all.push(...result.results)
    cursor = result.has_more ? result.next_cursor : null
  } while (cursor)
  return all
}

export async function projectPage({ client, title, lines, write = false, parentId = REVIEW_PARENT_ID, rowCount = lines.length - 1 }) {
  assert(lines.length > 0 && lines.every(line => typeof line === 'string' && line.length <= 1900), 'PROJECTION_INVALID')
  const parent = await client.call('API_retrieve_a_page', { page_id: parentId })
  assert(sameId(parent.id, parentId) && !parent.archived && !parent.in_trash, 'REVIEW_PARENT_INVALID')
  const siblings = await children(client, parentId)
  const matches = siblings.filter(x => x.type === 'child_page' && x.child_page?.title === title)
  assert(matches.length <= 1, 'PROJECTION_DUPLICATE_PAGES')
  let pageId = matches[0]?.id
  let createdNow = false
  if (!pageId) {
    if (!write) return { action: 'create', page_id: null, rows: rowCount }
    const prefix = lines[0].split('=')[0]
    const created = await client.call('API_post_page', { parent: { type: 'page_id', page_id: parentId },
      properties: { title: { type: 'title', title: [{ type: 'text', text: { content: title } }] } },
      children: [block(`${prefix}=${sha(JSON.stringify([]))}`)] })
    pageId = created.id
    createdNow = true
  }
  {
    const page = await client.call('API_retrieve_a_page', { page_id: pageId })
    assert(sameId(page.id, pageId) && sameId(page.parent?.page_id, parentId) && pageTitle(page) === title && !page.archived && !page.in_trash, 'PROJECTION_PAGE_INVALID')
    const current = await children(client, pageId)
    assert(current.every(x => x.type === 'paragraph' && !x.has_children), 'PROJECTION_FOREIGN_BLOCK')
    const actual = current.map(blockText)
    if (JSON.stringify(actual) === JSON.stringify(lines)) return { action: 'noop', page_id: pageId, rows: rowCount, readback: actual }
    // An existing page must be self-consistent before replacing its managed content.
    const match = /^((?:projection|criteria)_sha256)=([a-f0-9]{64})$/u.exec(actual[0] ?? '')
    assert(match && match[2] === sha(JSON.stringify(actual.slice(1))), 'PROJECTION_OWNER_EDIT_PRESERVED')
    if (!write) return { action: 'update', page_id: pageId, rows: rowCount }
    for (let i = 1; i < Math.min(current.length, lines.length); i++) {
      if (actual[i] !== lines[i]) await client.call('API_update_a_block', { block_id: current[i].id, paragraph: block(lines[i]).paragraph })
    }
    for (let i = current.length; i < lines.length; i += 80) await client.call('API_patch_block_children', { block_id: pageId, children: lines.slice(i, i + 80).map(block) })
    for (const old of current.slice(lines.length)) await client.call('API_delete_a_block', { block_id: old.id })
    if (actual[0] !== lines[0]) await client.call('API_update_a_block', { block_id: current[0].id, paragraph: block(lines[0]).paragraph })
  }
  const page = await client.call('API_retrieve_a_page', { page_id: pageId })
  const readback = await children(client, pageId)
  assert(sameId(page.parent?.page_id, parentId) && pageTitle(page) === title && !page.archived && !page.in_trash, 'PROJECTION_FINAL_PAGE_MISMATCH')
  assert(readback.length === lines.length && readback.every((b, i) => b.type === 'paragraph' && !b.has_children && blockText(b) === lines[i]), 'PROJECTION_READBACK_MISMATCH')
  return { action: createdNow ? 'create' : 'update', page_id: pageId, rows: rowCount, readback: readback.map(blockText) }
}
