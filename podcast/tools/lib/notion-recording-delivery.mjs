import crypto from 'node:crypto'
import { publicStyleText } from './public-style-rules.mjs'
import { isSectorBoardCue } from './wednesday-sector-board.mjs'

const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
const textOf = value => (value ?? []).map(x => x.plain_text ?? x.text?.content ?? '').join('')
const pageTitle = page => textOf(Object.values(page.properties ?? {}).find(p => p.type === 'title')?.title)
const blockText = block => block.type === 'divider' ? null : textOf(block[block.type]?.rich_text)
const notionBlock = ({ text, type }) => text === null
  ? { object: 'block', type: 'divider', divider: {} }
  : { object: 'block', type, [type]: { rich_text: [{ type: 'text', text: { content: text } }] } }
// Legacy pages may contain Markdown-derived headings/list items. Preserve them;
// EP60+ new recording pages use typed headings and verify those types on readback.
const validBlock = b => ['paragraph', 'divider', 'heading_1', 'heading_2', 'heading_3', 'bulleted_list_item', 'numbered_list_item'].includes(b.type) && !b.has_children
const key = id => String(id).replaceAll('-', '')
// 讀回指紋含 block 型別：文字相同、只把標題轉成段落，指紋也會變。
export const readbackDigest = blocks => hash(blocks.map(b => ({ type: b.type, text: blockText(b) })))

// Project only public copy. Store internal fingerprints locally, never on the page.
export function recordingProjection(script, titleText) {
  const section = name => new RegExp(`^##\\s+${name}\\s*\n([\\s\\S]*?)(?=^##\\s|$(?![\\s\\S]))`, 'mu').exec(titleText)?.[1]?.trim()
  const title = section('推薦標題')?.split('\n').find(x => x.trim())?.trim()
  // title-and-description.md keeps machine-only numeric backup between lint
  // markers. It is useful to the local gates, never reader-facing Notion copy.
  // Strip it before hashing/projecting so an existing page can be revalidated
  // against the same public projection instead of being treated as owner drift.
  const description = section('節目描述')
    ?.replace(/\n?<!-- lint-ignore-start -->[\s\S]*?<!-- lint-ignore-end -->\s*/u, '\n')
    .trim()
  const publicScript = publicStyleText(script)
  if (!title || !description || publicScript.malformed || !publicScript.text.trim()) throw Error('NOTION_PROJECTION_INVALID')
  const episodeNumber = Number(/^EP[.\s]*(\d+)(?=[^0-9]|$)/u.exec(title)?.[1])
  if (!Number.isSafeInteger(episodeNumber) || episodeNumber <= 0) throw Error('NOTION_PROJECTION_TITLE_EP_INVALID')
  // Markdown list markers are presentation, not reader text. Notion stores a
  // bulleted_list_item's content without the leading `- `, so normalize here
  // before comparing the live page with the public projection.
  const split = (t, scriptSection = false) => t.split(/\n+/u).map(raw => {
    const line = raw.trim()
    const heading = /^(#{1,6})\s+(.+)$/u.exec(line)
    const text = line.replace(/^#{1,6}\s+/u, '').replace(/^[-*]\s+/u, '').trim()
    if (!text || /^[-*_]{3,}$/u.test(text)) return null
    // 與週三固定單元 gate 同一個判準：gate 通過的起點句，在錄音頁一定是 heading。
    const fixedUnit = scriptSection && isSectorBoardCue(text)
    return { text, type: heading ? `heading_${Math.min(heading[1].length, 3)}` : fixedUnit ? 'heading_3' : 'paragraph' }
  }).filter(Boolean)
  const blocks = [...split(description), { text: null, type: 'divider' }, ...split(publicScript.text, true)]
  const lines = blocks.map(block => block.text)
  if (lines.some(x => x !== null && x.length > 1900)) throw Error('NOTION_PARAGRAPH_TOO_LONG')
  // EP59 and older may already have paragraph-only receipts. Do not reinterpret
  // those pages or trigger a rewrite while the host is editing an old episode.
  const layoutVersion = episodeNumber >= 60 ? 2 : 1
  return { title, episode: `ep${episodeNumber}`, paragraphs: lines, blocks, layout_version: layoutVersion,
    sha256: layoutVersion === 2 ? hash({ title, blocks }) : hash({ title, lines }) }
}

async function children(client, pageId) {
  const results = []
  let cursor
  do {
    const response = await client.call('API_get_block_children', { block_id: pageId, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) })
    results.push(...response.results)
    cursor = response.has_more ? response.next_cursor : null
  } while (cursor)
  return results
}

// No automatic overwrite of an existing or owner-edited page. A partially-created
// page resumes by exact prefix readback, including a lost append response.
export async function syncRecordingNotion({ client, episode, projection, prior = null, save, databaseId = '2f241c31-5276-80b9-aacb-dec0a438b0a8' }) {
  if (projection.episode !== episode) throw Error('NOTION_PROJECTION_EPISODE_MISMATCH')
  let state = prior ? structuredClone(prior) : { episode, projection_sha256: projection.sha256, status: 'PENDING' }
  if (state.episode !== episode || state.projection_sha256 !== projection.sha256) throw Error('NOTION_SOURCE_CHANGED_REVIEW_REQUIRED')
  if (!state.page_id && state.status === 'CREATING') throw Error('NOTION_CREATE_UNCERTAIN_RECONCILE_REQUIRED')
  if (!state.page_id) {
    const matches = []
    let cursor
    do {
      const result = await client.call('API_post_search', { query: `EP.${Number(episode.slice(2))}`, filter: { property: 'object', value: 'page' }, ...(cursor ? { start_cursor: cursor } : {}) })
      matches.push(...result.results.filter(p => new RegExp(`^EP[.\\s]*${Number(episode.slice(2))}(?:[^0-9]|$)`, 'iu').test(pageTitle(p))))
      cursor = result.has_more ? result.next_cursor : null
    } while (cursor)
    if (matches.length) throw Error('NOTION_EXISTING_PAGE_REVIEW_REQUIRED')
    // Persist intent before external mutation. A lost create response must not cause
    // duplicate pages: the next run's search will stop for an explicit reconciliation.
    state.status = 'CREATING'; await save(state)
    const database = await client.call('API_retrieve_a_database', { database_id: databaseId })
    const dataSourceId = database.data_sources?.[0]?.id
    const schema = dataSourceId ? await client.call('API_retrieve_a_data_source', { data_source_id: dataSourceId }) : database
    const titleKey = Object.entries(schema.properties ?? {}).find(([, p]) => p.type === 'title')?.[0]
    if (!titleKey) throw Error('NOTION_TITLE_PROPERTY_MISSING')
    const page = await client.call('API_post_page', {
      parent: dataSourceId ? { type: 'data_source_id', data_source_id: dataSourceId } : { database_id: databaseId },
      properties: { [titleKey]: { title: [{ text: { content: projection.title } }] } },
    })
    state = { ...state, parent_id: dataSourceId ?? databaseId, page_id: page.id, page_url: page.url, status: 'APPENDING', managed_ids: [], paragraphs: [] }
    await save(state)
  }
  const page = await client.call('API_retrieve_a_page', { page_id: state.page_id })
  const parent = page.parent?.database_id ?? page.parent?.data_source_id
  if (pageTitle(page) !== projection.title || page.archived || page.in_trash || key(parent) !== key(state.parent_id ?? databaseId)) throw Error('NOTION_OWNER_EDIT_OR_PAGE_STATE')
  let blocks = await children(client, state.page_id)
  const actual = blocks.map(blockText)
  const matches = (block, i) => validBlock(block) && blockText(block) === projection.paragraphs[i]
    && (projection.layout_version !== 2 || block.type === projection.blocks[i].type)
  if (actual.length > projection.paragraphs.length || blocks.some((b, i) => !matches(b, i))) throw Error('NOTION_OWNER_EDIT_PRESERVED')
  if ((state.managed_ids ?? []).some((id, i) => key(blocks[i]?.id) !== key(id))) throw Error('NOTION_MANAGED_BLOCKS_CHANGED')
  if (state.status === 'DELIVERED' && actual.length !== projection.paragraphs.length) throw Error('NOTION_OWNER_EDIT_PRESERVED')
  // A shorter page can only be resumed when all previously acknowledged blocks exist.
  if (actual.length < (state.paragraphs?.length ?? 0)) throw Error('NOTION_OWNER_EDIT_PRESERVED')
  while (blocks.length < projection.paragraphs.length) {
    const start = blocks.length
    const next = projection.layout_version === 2
      ? projection.blocks.slice(start, start + 80)
      : projection.paragraphs.slice(start, start + 80).map(text => ({ text, type: text === null ? 'divider' : 'paragraph' }))
    await client.call('API_patch_block_children', { block_id: state.page_id, children: next.map(notionBlock) })
    blocks = await children(client, state.page_id)
    const texts = blocks.map(blockText)
    if (blocks.length !== Math.min(start + 80, projection.paragraphs.length) || blocks.some((b, i) => !matches(b, i)) || texts.some((s, i) => s !== projection.paragraphs[i])) throw Error('NOTION_READBACK_MISMATCH')
    state = { ...state, status: 'APPENDING', managed_ids: blocks.map(b => b.id), paragraphs: texts }
    await save(state)
  }
  const finalPage = await client.call('API_retrieve_a_page', { page_id: state.page_id })
  const finalBlocks = await children(client, state.page_id)
  if (pageTitle(finalPage) !== projection.title || finalPage.archived || finalPage.in_trash || key(finalPage.parent?.database_id ?? finalPage.parent?.data_source_id) !== key(state.parent_id ?? databaseId) || finalBlocks.length !== projection.paragraphs.length || finalBlocks.some((b, i) => !matches(b, i))) throw Error('NOTION_FINAL_READBACK_MISMATCH')
  state = { ...state, status: 'DELIVERED', managed_ids: finalBlocks.map(b => b.id), paragraphs: projection.paragraphs,
    layout_version: projection.layout_version, readback_at: new Date().toISOString(),
    readback_sha256: readbackDigest(finalBlocks) }
  await save(state)
  return state
}
