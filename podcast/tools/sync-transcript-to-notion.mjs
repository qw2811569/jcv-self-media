#!/usr/bin/env node
// sync-transcript-to-notion.mjs — 用 canonical 本機逐字稿取代 Notion 的口播稿區
//
// 內容 bytes 只在本機檔案、這支程式與 Notion REST API 之間流動，不經 LLM 工具參數。
// 預設只讀：抓 live page、落檔、跑 diff。加 --apply 才會保留「節目描述＋divider」、
// 備份 divider 後的完整 block tree、插入 canonical blocks，再 archive 舊內容。
//
// F4 / 跨次同步漂移防護:
// 每次成功 apply 後會把 live tail hash 寫進 local-only sidecar；下次 fresh fetch 若與
// 「腳本上次推上去的」不同，apply 會 exit 3，避免覆蓋使用者直接在 Notion 做的訂正。
// --expect-live-tail-sha256 另保留為單次 check → apply 的 compare-and-swap guard。
//
// 用法：
//   node tools/sync-transcript-to-notion.mjs \
//     --page-id <notion-page-id> \
//     --transcript ep41/EP41-2026-07-29.notion.md \
//     --source-transcript ep41/EP41-2026-07-29.txt \
//     --out-dir ../../../../.tmp/ep41 \
//     --expect-title-prefix 'EP.41｜'
//
//   # 修前快照與 diff
//   node tools/sync-transcript-to-notion.mjs ... 
//
//   # 寫入、live readback、正向 diff，並跑一字負向 fixture
//   node tools/sync-transcript-to-notion.mjs ... --apply --negative-test
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { isCanonicalTranscriptHeading } from './lib/transcript-reading-heading.mjs'

const API_BASE = 'https://api.notion.com/v1'
const DEFAULT_NOTION_VERSION = '2022-06-28'
const DEFAULT_DESCRIPTION_HEADING = '節目描述'
const LEGACY_TRANSCRIPT_HEADING = '逐字稿（含短影音標示）'
const EXPECTED_LEGACY_SECTION_PREFIXES = [
  '第一段 大盤週報',
  '第二段 追蹤名單深度追蹤＋AI 浪潮專題',
  '第三段 持倉概況＋本週動作',
]
const ASR_MARKER = '〔ASR·待確認〕'
const MAX_BLOCK_TEXT_CHARS = 1999
const MUTATION_INTERVAL_MS = 375
let lastMutationAt = 0
let appendOnlyActive = false

function usage(exitCode = 0) {
  const out = exitCode === 0 ? console.log : console.error
  out([
    '用法：node sync-transcript-to-notion.mjs \\',
    '  --page-id <id> --transcript <file> --out-dir <dir> [options]',
    '',
    'Options:',
    '  --apply                         寫入；未加時只抓取、落檔、diff',
    '  --append-only                   保留快照前綴，只追加；不同或未知頁尾一律停',
    '  --prefix-snapshot <file>        check 建立的前綴快照；預設 <out-dir>/notion-append-prefix.json',
    '  --expect-prefix-snapshot-sha256 <hex>  append-only apply 必帶的快照檔 SHA-256',
    '  --negative-test                 在 canonical tmp 複本故意改一字，確認 diff 會失敗',
    '  --source-transcript <file>      原始含時間碼逐字稿；驗證每行、無前綴與抽樣 10 行',
    '  --expect-title-prefix <text>    live page 標題必須以此開頭',
    '  --expect-live-tail-sha256 <hex>  重同步既有逐字稿時的 compare-and-swap guard',
    '  --accept-malformed-live-markers  只搭配精確 live-tail hash，接受已知的舊 marker 異常',
    '  --accept-live-drift             明確覆蓋 sidecar 偵測到的外部編輯（高風險）',
    `  --description-heading <text>    預設：${DEFAULT_DESCRIPTION_HEADING}`,
    '  --removed-blocks-file <file>    預設：<out-dir>/notion-ep41-removed-blocks.json',
    '  --reference-page-id <id>        只讀抓參考頁並驗證其 divider 後以 heading_1 開始',
    '  --expect-reference-title-prefix <text>',
    '  --config <file>                 預設：~/.codex/config.toml',
    '  --help',
  ].join('\n'))
  process.exit(exitCode)
}

function parseArgs(argv) {
  const options = {
    apply: false,
    negativeTest: false,
    descriptionHeading: DEFAULT_DESCRIPTION_HEADING,
    config: path.join(os.homedir(), '.codex', 'config.toml'),
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--apply') options.apply = true
    else if (arg === '--append-only') options.appendOnly = true
    else if (arg === '--prefix-snapshot') options.prefixSnapshot = argv[++i]
    else if (arg === '--expect-prefix-snapshot-sha256') options.expectPrefixSnapshotSha256 = argv[++i]
    else if (arg === '--accept-live-drift') options.acceptLiveDrift = true
    else if (arg === '--accept-malformed-live-markers') {
      options.acceptMalformedLiveMarkers = true
    }
    else if (arg === '--corrections') options.corrections = argv[++i]
    else if (arg === '--negative-test') options.negativeTest = true
    else if (arg === '--help') usage(0)
    else if (arg === '--page-id') options.pageId = argv[++i]
    else if (arg === '--transcript') options.transcript = argv[++i]
    else if (arg === '--source-transcript') options.sourceTranscript = argv[++i]
    else if (arg === '--out-dir') options.outDir = argv[++i]
    else if (arg === '--expect-title-prefix') options.expectTitlePrefix = argv[++i]
    else if (arg === '--expect-live-tail-sha256') {
      options.expectLiveTailSha256 = argv[++i]
    }
    else if (arg === '--description-heading') options.descriptionHeading = argv[++i]
    else if (arg === '--removed-blocks-file') options.removedBlocksFile = argv[++i]
    else if (arg === '--reference-page-id') options.referencePageId = argv[++i]
    else if (arg === '--expect-reference-title-prefix') {
      options.expectReferenceTitlePrefix = argv[++i]
    }
    else if (arg === '--config') options.config = argv[++i]
    else throw new Error(`未知參數：${arg}`)
  }
  for (const key of ['pageId', 'transcript', 'outDir']) {
    if (!options[key]) throw new Error(`缺少 --${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`)
  }
  options.transcript = path.resolve(options.transcript)
  if (options.sourceTranscript) options.sourceTranscript = path.resolve(options.sourceTranscript)
  options.outDir = path.resolve(options.outDir)
  options.removedBlocksFile = path.resolve(
    options.removedBlocksFile ||
      path.join(options.outDir, 'notion-ep41-removed-blocks.json'),
  )
  options.config = path.resolve(options.config)
  if (options.appendOnly) {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(options.pageId)) {
      throw new Error('--append-only 必須綁定 exact UUID --page-id')
    }
    if (!options.expectTitlePrefix) throw new Error('--append-only 必須帶 --expect-title-prefix')
    if (options.acceptLiveDrift || options.acceptMalformedLiveMarkers || options.expectLiveTailSha256 ||
        options.referencePageId || options.removedBlocksFile !== path.join(options.outDir, 'notion-ep41-removed-blocks.json') ||
        options.descriptionHeading !== DEFAULT_DESCRIPTION_HEADING) {
      throw new Error('--append-only 不接受取代模式的 override／reference／刪除備份選項')
    }
    options.prefixSnapshot = path.resolve(options.prefixSnapshot || path.join(options.outDir, 'notion-append-prefix.json'))
    if (options.apply && !options.expectPrefixSnapshotSha256) {
      throw new Error('--append-only --apply 必須帶 --expect-prefix-snapshot-sha256（先 check）')
    }
    if (options.expectPrefixSnapshotSha256 && !/^[0-9a-f]{64}$/u.test(options.expectPrefixSnapshotSha256)) {
      throw new Error('--expect-prefix-snapshot-sha256 必須是 64 位小寫 SHA-256')
    }
  } else if (options.prefixSnapshot || options.expectPrefixSnapshotSha256) {
    throw new Error('前綴快照選項只能搭配 --append-only')
  }
  if (
    options.expectLiveTailSha256 &&
    !/^[0-9a-f]{64}$/u.test(options.expectLiveTailSha256)
  ) {
    throw new Error('--expect-live-tail-sha256 必須是 64 位小寫 SHA-256')
  }
  if (options.acceptMalformedLiveMarkers && !options.expectLiveTailSha256) {
    throw new Error(
      '--accept-malformed-live-markers 必須搭配 --expect-live-tail-sha256，綁定精確 live 版本',
    )
  }
  return options
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function writeJsonDurable(file, value) {
  const temporary = `${file}.tmp-${process.pid}`
  const serialized = `${JSON.stringify(value, null, 2)}\n`
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(temporary, serialized, { mode: 0o600 })
  const fd = fs.openSync(temporary, 'r')
  try {
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(temporary, file)
  const readback = fs.readFileSync(file, 'utf8')
  if (readback !== serialized) throw new Error(`刪除備份落檔 readback 不一致：${file}`)
  return {
    path: file,
    bytes: Buffer.byteLength(readback),
    sha256: sha256(readback),
  }
}

function decodeTomlString(rawValue) {
  const raw = rawValue.trim()
  if (raw.startsWith("'")) {
    const end = raw.lastIndexOf("'")
    if (end <= 0) throw new Error('Notion MCP header 的 TOML literal string 未閉合')
    return raw.slice(1, end).replace(/''/g, "'")
  }
  if (raw.startsWith('"')) {
    let escaped = false
    for (let i = 1; i < raw.length; i += 1) {
      const char = raw[i]
      if (char === '"' && !escaped) return JSON.parse(raw.slice(0, i + 1))
      escaped = char === '\\' && !escaped
      if (char !== '\\') escaped = false
    }
    throw new Error('Notion MCP header 的 TOML basic string 未閉合')
  }
  throw new Error('OPENAPI_MCP_HEADERS 必須是 TOML quoted string')
}

function readTomlValue(file, sectionName, keyName) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/)
  let section = ''
  for (const line of lines) {
    const heading = line.match(/^\s*\[([^\]]+)\]\s*$/)
    if (heading) {
      section = heading[1]
      continue
    }
    if (section !== sectionName) continue
    const assignment = line.match(/^\s*([A-Za-z0-9_-]+)\s*=\s*(.+)$/)
    if (assignment?.[1] === keyName) return decodeTomlString(assignment[2])
  }
  return null
}

function loadNotionHeaders(configPath) {
  if (process.env.NOTION_TOKEN) {
    return {
      headers: {
        Authorization: `Bearer ${process.env.NOTION_TOKEN}`,
        'Notion-Version': process.env.NOTION_VERSION || DEFAULT_NOTION_VERSION,
        'Content-Type': 'application/json',
      },
      source: 'NOTION_TOKEN environment',
    }
  }

  const rawHeaders =
    process.env.OPENAPI_MCP_HEADERS ||
    readTomlValue(configPath, 'mcp_servers.notion.env', 'OPENAPI_MCP_HEADERS')
  if (!rawHeaders) {
    throw new Error(
      '找不到 notion MCP 的 OPENAPI_MCP_HEADERS；請檢查 ~/.codex/config.toml 或 NOTION_TOKEN',
    )
  }

  let parsed
  try {
    parsed = JSON.parse(rawHeaders)
  } catch {
    throw new Error('OPENAPI_MCP_HEADERS 不是合法 JSON（值不會輸出）')
  }
  const authorization = parsed.Authorization || parsed.authorization
  if (!/^Bearer\s+\S+$/u.test(authorization || '')) {
    throw new Error('OPENAPI_MCP_HEADERS 缺少 Bearer Authorization（值不會輸出）')
  }
  return {
    headers: {
      Authorization: authorization,
      'Notion-Version': parsed['Notion-Version'] || DEFAULT_NOTION_VERSION,
      'Content-Type': 'application/json',
    },
    source: 'Codex notion MCP config',
  }
}

async function notionRequest(headers, method, endpoint, body, attempt = 0) {
  // 此模式的失敗路徑也不能 archive/unarchive/delete；在 HTTP 邊界擋住誤接的舊 helper。
  if (appendOnlyActive && method !== 'GET' &&
      !(method === 'PATCH' && /^\/blocks\/[^/]+\/children$/u.test(endpoint) &&
        Array.isArray(body?.children) && !Object.hasOwn(body, 'archived'))) {
    throw new Error('APPEND_ONLY_DELETE_FORBIDDEN: 只允許 append children，禁止 delete/archive/update')
  }
  if (method !== 'GET') {
    const waitMs = Math.max(0, MUTATION_INTERVAL_MS - (Date.now() - lastMutationAt))
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs))
    lastMutationAt = Date.now()
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const raw = await response.text()
  let payload
  try {
    payload = raw ? JSON.parse(raw) : {}
  } catch {
    payload = { message: raw.slice(0, 500) }
  }
  if (response.status === 429 && attempt < 5) {
    const retryAfterSeconds = Number(response.headers.get('retry-after'))
    const retryMs = Number.isFinite(retryAfterSeconds)
      ? Math.max(1000, retryAfterSeconds * 1000)
      : 1500 * (attempt + 1)
    await new Promise((resolve) => setTimeout(resolve, retryMs))
    return notionRequest(headers, method, endpoint, body, attempt + 1)
  }
  if (!response.ok) {
    throw new Error(
      `${method} ${endpoint} -> HTTP ${response.status}: ${payload.message || payload.code || 'unknown error'}`,
    )
  }
  return payload
}

async function fetchPage(headers, pageId) {
  return notionRequest(headers, 'GET', `/pages/${encodeURIComponent(pageId)}`)
}

async function fetchAllChildren(headers, blockId) {
  const blocks = []
  let cursor
  do {
    const params = new URLSearchParams({ page_size: '100' })
    if (cursor) params.set('start_cursor', cursor)
    const page = await notionRequest(
      headers,
      'GET',
      `/blocks/${encodeURIComponent(blockId)}/children?${params}`,
    )
    blocks.push(...(page.results || []))
    cursor = page.has_more ? page.next_cursor : null
  } while (cursor)
  return blocks
}

function pageTitle(page) {
  for (const property of Object.values(page.properties || {})) {
    if (property?.type === 'title') {
      return (property.title || []).map((item) => item.plain_text || item.text?.content || '').join('')
    }
  }
  return ''
}

function blockText(block) {
  const richText = block?.[block.type]?.rich_text || []
  return richText.map((item) => item.plain_text ?? item.text?.content ?? '').join('')
}

function richTextRuns(block) {
  const richText = block?.[block.type]?.rich_text || []
  const runs = []
  for (const item of richText) {
    const content = item.plain_text ?? item.text?.content ?? ''
    const strikethrough = Boolean(item.annotations?.strikethrough)
    const previous = runs.at(-1)
    if (previous && previous.strikethrough === strikethrough) {
      previous.content += content
    } else if (content) {
      runs.push({ content, strikethrough })
    }
  }
  return runs
}

function blockMarkdownText(block) {
  return richTextRuns(block)
    .map((run) => (run.strikethrough ? `~~${run.content}~~` : run.content))
    .join('')
}

function textRichText(content, strikethrough = false) {
  return {
    type: 'text',
    text: { content },
    annotations: {
      bold: false,
      italic: false,
      strikethrough,
      underline: false,
      code: false,
      color: 'default',
    },
  }
}

function plainTextRichText(content) {
  return [textRichText(content)]
}

function markdownRichText(content) {
  const richText = []
  let cursor = 0
  let strikethrough = false
  while (cursor < content.length) {
    const markerIndex = content.indexOf('~~', cursor)
    const end = markerIndex === -1 ? content.length : markerIndex
    if (end > cursor) richText.push(textRichText(content.slice(cursor, end), strikethrough))
    if (markerIndex === -1) break
    strikethrough = !strikethrough
    cursor = markerIndex + 2
  }
  if (strikethrough) throw new Error('canonical 含未閉合的 ~~ 刪除線標記')
  if (!richText.length && content) richText.push(textRichText(content))
  return richText
}

function makeParagraph(content) {
  return {
    object: 'block',
    type: 'paragraph',
    paragraph: { rich_text: markdownRichText(content) },
  }
}

function makeHeading1(content) {
  return {
    object: 'block',
    type: 'heading_1',
    heading_1: {
      rich_text: plainTextRichText(content),
      is_toggleable: false,
    },
  }
}

function makeHeading3(content) {
  return {
    object: 'block',
    type: 'heading_3',
    heading_3: {
      rich_text: plainTextRichText(content),
      is_toggleable: false,
    },
  }
}

function isTranscriptMarkerLine(line) {
  return /^## (?:🎬 短影片 #\d+｜.*|這裡結束(?:（.*）)?)$/u.test(line)
}

function buildTranscriptBlocks(source) {
  if (source.includes('\r')) {
    throw new Error('canonical 逐字稿含 CR/CRLF；先轉成 LF，避免換行正規化造成假 0-diff')
  }
  const sourceEndsWithNewline = source.endsWith('\n')
  const lines = source.split('\n')
  if (sourceEndsWithNewline) lines.pop()

  const titleMatch = lines[0]?.match(/^# (.+)$/u)
  if (!titleMatch) throw new Error('canonical 第一行必須是「# 逐字稿…」')
  if (!isCanonicalTranscriptHeading(titleMatch[1])) {
    throw new Error(`canonical heading_1 格式不符：${JSON.stringify(titleMatch[1])}`)
  }
  if (lines[1] !== '') throw new Error('canonical heading_1 後必須恰有一個空白行')

  const blocks = [makeHeading1(titleMatch[1])]
  let paragraphLines = []

  const flushParagraph = () => {
    if (!paragraphLines.length) return
    let chunk = []
    for (const line of paragraphLines) {
      if (Array.from(line).length > MAX_BLOCK_TEXT_CHARS) {
        throw new Error(`單行超過 ${MAX_BLOCK_TEXT_CHARS} 字，無法在不改內容下切成 paragraph`)
      }
      const candidate = [...chunk, line].join('\n')
      if (Array.from(candidate).length > MAX_BLOCK_TEXT_CHARS) {
        blocks.push(makeParagraph(chunk.join('\n')))
        chunk = [line]
      } else {
        chunk.push(line)
      }
    }
    if (chunk.length) blocks.push(makeParagraph(chunk.join('\n')))
    paragraphLines = []
  }

  for (const line of lines.slice(2)) {
    if (isTranscriptMarkerLine(line)) {
      flushParagraph()
      blocks.push(makeHeading3(line.slice(3)))
    } else if (/^#{1,6} /u.test(line)) {
      throw new Error(`canonical 含不支援的 heading：${JSON.stringify(line)}`)
    } else {
      paragraphLines.push(line)
    }
  }
  flushParagraph()

  if (!blocks.length) throw new Error('canonical 逐字稿是空的')
  return {
    blocks,
    sourceEndsWithNewline,
    lineCount: lines.length,
    title: titleMatch[1],
  }
}

function locateDescriptionBoundary(blocks, descriptionHeading) {
  const headingIndexes = []
  blocks.forEach((block, index) => {
    if (
      ['heading_2', 'paragraph'].includes(block.type) &&
      blockText(block) === descriptionHeading
    ) {
      headingIndexes.push(index)
    }
  })
  if (headingIndexes.length !== 1) {
    throw new Error(`找到 ${headingIndexes.length} 個「${descriptionHeading}」，拒絕猜保留範圍`)
  }
  if (headingIndexes[0] !== 0) {
    throw new Error(`「${descriptionHeading}」不在第一個 block，拒絕改動`)
  }
  const dividerIndex = blocks.findIndex(
    (block, index) => index > headingIndexes[0] && block.type === 'divider',
  )
  if (dividerIndex === -1) {
    throw new Error(`「${descriptionHeading}」後找不到 divider，拒絕改動`)
  }
  return {
    headingIndex: headingIndexes[0],
    dividerIndex,
    divider: blocks[dividerIndex],
    prefixEnd: dividerIndex + 1,
    prefix: blocks.slice(0, dividerIndex + 1),
    tail: blocks.slice(dividerIndex + 1),
  }
}

function reconstructTranscript(blocks, sourceEndsWithNewline) {
  if (blocks[0]?.type !== 'heading_1') {
    throw new Error('逐字稿第一個 block 不是 heading_1')
  }
  const bodyLines = blocks.slice(1).map((block) => {
    if (block.type === 'paragraph') return blockMarkdownText(block)
    if (block.type === 'heading_3') return `## ${blockMarkdownText(block)}`
    throw new Error(`不能從 ${block.type} 重建逐字稿`)
  })
  const text = `# ${blockMarkdownText(blocks[0])}\n\n${bodyLines.join('\n')}`
  return sourceEndsWithNewline ? `${text}\n` : text
}

function renderGenericTail(blocks, sourceEndsWithNewline) {
  const lines = blocks.map((block) => {
    const text = blockMarkdownText(block)
    if (block.type === 'heading_1') return `# ${text}`
    if (block.type === 'heading_2') return `## ${text}`
    if (block.type === 'heading_3') {
      return /^(?:🎬 短影片 #\d+｜|這裡結束)/u.test(text)
        ? `## ${text}`
        : `### ${text}`
    }
    if (block.type === 'paragraph') return text
    if (block.type === 'bulleted_list_item') return `- ${text}`
    if (block.type === 'numbered_list_item') return `1. ${text}`
    if (block.type === 'divider') return '---'
    if (block.type === 'callout') return `> ${text}`
    return `<!-- unsupported:${block.type}:${block.id} -->`
  })
  const text = lines.join('\n')
  return sourceEndsWithNewline ? `${text}\n` : text
}

function blockDescriptor(block) {
  return {
    type: block.type,
    text: blockText(block),
    markdown: blockMarkdownText(block),
  }
}

function stableBlockProjection(block) {
  return {
    id: block.id,
    type: block.type,
    has_children: Boolean(block.has_children),
    payload: block[block.type],
  }
}

function stableBlocksHash(blocks) {
  return sha256(JSON.stringify(blocks.map(stableBlockProjection)))
}

function blockTypeCounts(blocks) {
  return blocks.reduce((counts, block) => {
    counts[block.type] = (counts[block.type] || 0) + 1
    return counts
  }, {})
}

function runUnifiedDiff(canonicalPath, actualPath, outputPath) {
  const result = spawnSync('/usr/bin/diff', ['-u', canonicalPath, actualPath], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  const exitCode = result.status ?? 2
  const command = `$ /usr/bin/diff -u ${canonicalPath} ${actualPath}`
  const body = `${result.stdout || ''}${result.stderr || ''}`
  const completeOutput = [
    command,
    `exit_code=${exitCode}`,
    body || '(no diff output)\n',
  ].join('\n')
  fs.writeFileSync(outputPath, completeOutput)
  if (exitCode > 1) throw new Error(`diff 執行失敗，詳見 ${outputPath}`)
  return { exitCode, completeOutput }
}

function sameLengthCharMismatches(canonical, actual) {
  const left = Array.from(canonical)
  const right = Array.from(actual)
  if (left.length !== right.length) {
    return {
      comparable: false,
      canonicalChars: left.length,
      notionChars: right.length,
      mismatches: [],
    }
  }

  const mismatches = []
  let line = 1
  let column = 1
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      const from = Math.max(0, index - 12)
      const to = Math.min(left.length, index + 13)
      mismatches.push({
        codepoint_index: index,
        line,
        column,
        canonical: left[index],
        notion: right[index],
        canonical_context: left.slice(from, to).join(''),
        notion_context: right.slice(from, to).join(''),
      })
    }
    if (left[index] === '\n') {
      line += 1
      column = 1
    } else {
      column += 1
    }
  }
  return {
    comparable: true,
    canonicalChars: left.length,
    notionChars: right.length,
    mismatches,
  }
}

function markerSummary(blocks) {
  const headings = blocks
    .filter((block) => block.type === 'heading_3')
    .map((block) => blockText(block))
  return {
    heading_3_order: headings,
    short_video_starts: headings.filter((text) => /^🎬 短影片 #\d+｜/u.test(text)).length,
    short_video_ends: headings.filter((text) => /^這裡結束/u.test(text)).length,
  }
}

function strikethroughRuns(blocks) {
  return blocks.flatMap((block) =>
    richTextRuns(block)
      .filter((run) => run.strikethrough)
      .map((run) => ({
        block_type: block.type,
        content: run.content,
      })),
  )
}

function rawStrikethroughEvidence(blocks) {
  return blocks.flatMap((block) => {
    const richText = block?.[block.type]?.rich_text || []
    return richText
      .filter((item) => item.annotations?.strikethrough === true)
      .map((item) => ({
        block_id: block.id,
        block_type: block.type,
        raw_rich_text: item,
      }))
  })
}

function strikethroughSummary(blocks) {
  const runs = strikethroughRuns(blocks)
  return {
    run_count: runs.length,
    contents: runs.map((run) => run.content),
    literal_double_tilde_count: blocks.reduce(
      (count, block) => count + (blockText(block).match(/~~/gu)?.length || 0),
      0,
    ),
  }
}

function validateLegacyTail(tail) {
  if (tail.some((block) => block.type === 'heading_1')) {
    throw new Error('divider 後已出現 heading_1，但內容不等於 canonical；拒絕猜測覆蓋')
  }
  const sectionIndexes = EXPECTED_LEGACY_SECTION_PREFIXES.map((prefix) =>
    tail.findIndex(
      (block) => block.type === 'heading_2' && blockText(block).startsWith(prefix),
    ),
  )
  if (sectionIndexes.some((index) => index === -1)) {
    throw new Error(
      `舊口播稿三段不完整：indexes=${JSON.stringify(sectionIndexes)}，拒絕改動`,
    )
  }
  if (!(sectionIndexes[0] < sectionIndexes[1] && sectionIndexes[1] < sectionIndexes[2])) {
    throw new Error(`舊口播稿三段順序不符：indexes=${JSON.stringify(sectionIndexes)}`)
  }
  const legacyHeadingIndex = tail.findIndex(
    (block) =>
      block.type === 'heading_2' && blockText(block) === LEGACY_TRANSCRIPT_HEADING,
  )
  if (legacyHeadingIndex === -1) {
    throw new Error(`找不到舊 heading_2「${LEGACY_TRANSCRIPT_HEADING}」`)
  }
  if (legacyHeadingIndex <= sectionIndexes[2]) {
    throw new Error('舊逐字稿 heading_2 不在第三段口播稿之後')
  }
  if (tail[legacyHeadingIndex + 1]?.type !== 'callout') {
    throw new Error('舊逐字稿 heading_2 後不是 ASR callout')
  }
  const legacyBodyCount = tail.length - legacyHeadingIndex - 2
  if (legacyBodyCount !== 11) {
    throw new Error(`舊逐字稿 body 預期 11 blocks，實際 ${legacyBodyCount}`)
  }
  return {
    sectionIndexes,
    legacyHeadingIndex,
    legacyCalloutIndex: legacyHeadingIndex + 1,
    legacyBodyCount,
  }
}

function validateTranscriptRevisionTail(tail, { acceptMalformedMarkers = false } = {}) {
  const first = tail[0]
  if (first?.type !== 'heading_1') {
    throw new Error(`既有逐字稿第一個 block 不是 heading_1：${first?.type || 'missing'}`)
  }
  const heading = blockText(first)
  if (
    !isCanonicalTranscriptHeading(heading)
  ) {
    throw new Error(`既有逐字稿 heading_1 格式不符：${JSON.stringify(heading)}`)
  }
  const unsupported = tail.filter(
    (block, index) =>
      (index > 0 && block.type === 'heading_1') ||
      !['heading_1', 'heading_3', 'paragraph'].includes(block.type),
  )
  if (unsupported.length) {
    throw new Error(
      `既有逐字稿含不支援或重複的 blocks：${unsupported.map((block) => block.type).join(',')}`,
    )
  }
  const markerKinds = tail
    .filter((block) => block.type === 'heading_3')
    .map((block) => {
      const text = blockText(block)
      if (/^🎬 短影片 #\d+｜/u.test(text)) return 'start'
      if (/^這裡結束/u.test(text)) return 'end'
      return `unknown:${text}`
    })
  const expectedMarkerKinds = ['start', 'end', 'start', 'end']
  const acceptedMalformedMarkerKinds = ['start', 'end', 'unknown:']
  const markerKindsJson = JSON.stringify(markerKinds)
  const markersExact = markerKindsJson === JSON.stringify(expectedMarkerKinds)
  const acceptedKnownMalformedMarkers =
    acceptMalformedMarkers &&
    markerKindsJson === JSON.stringify(acceptedMalformedMarkerKinds)
  if (!markersExact && !acceptedKnownMalformedMarkers) {
    throw new Error(`既有逐字稿短影音標記順序不符：${JSON.stringify(markerKinds)}`)
  }
  let narrationLines = 0
  let acceptedBlankNarrationLines = 0
  for (const block of tail.filter((item) => item.type === 'paragraph')) {
    for (const line of blockText(block).split('\n')) {
      if (acceptMalformedMarkers && line === '') {
        acceptedBlankNarrationLines += 1
        continue
      }
      narrationLines += 1
      if (!/^\[\d{2}:\d{2}\] /u.test(line)) {
        throw new Error(`既有逐字稿旁白行缺少 [MM:SS]：${JSON.stringify(line)}`)
      }
      if (/^\[\d{2}:\d{2}\] 奎叔：/u.test(line)) {
        throw new Error('既有逐字稿仍有「奎叔：」；先確認 live 手改已回寫 canonical')
      }
    }
  }
  return {
    heading_1: heading,
    transcript_blocks: tail.length,
    narration_lines: narrationLines,
    markers: markerSummary(tail),
    marker_validation: {
      exact: markersExact,
      accepted_known_malformed: acceptedKnownMalformedMarkers,
      kinds: markerKinds,
      accepted_blank_narration_lines: acceptedBlankNarrationLines,
    },
    strikethrough: strikethroughSummary(tail),
  }
}

function readRemovedBlocksBackup({ file, pageId, boundary }) {
  if (!fs.existsSync(file)) return null
  const raw = fs.readFileSync(file, 'utf8')
  const payload = JSON.parse(raw)
  if (payload.page_id !== pageId) {
    throw new Error(`刪除備份 page_id 不符：${payload.page_id}`)
  }
  if (payload.preserved_prefix?.sha256 !== stableBlocksHash(boundary.prefix)) {
    throw new Error('刪除備份的節目描述 hash 與 live page 不符')
  }
  if (!Array.isArray(payload.removed_blocks)) {
    throw new Error('刪除備份缺少 removed_blocks array')
  }
  if (payload.removed_top_level_block_count !== payload.removed_blocks.length) {
    throw new Error('刪除備份 count 與 removed_blocks array 不符')
  }
  return {
    payload,
    meta: {
      path: file,
      bytes: Buffer.byteLength(raw),
      sha256: sha256(raw),
      topLevelBlockCount: payload.removed_top_level_block_count,
      recursiveBlockCount: payload.removed_recursive_block_count,
    },
  }
}

function classifyLiveTail({
  tail,
  expectedBlocks,
  backup,
  acceptMalformedLiveMarkers = false,
}) {
  const expectedDescriptors = expectedBlocks.map(blockDescriptor)
  const liveDescriptors = tail.map(blockDescriptor)
  if (JSON.stringify(liveDescriptors) === JSON.stringify(expectedDescriptors)) {
    return { kind: 'synced' }
  }

  let legacyError
  try {
    return { kind: 'legacy', legacyShape: validateLegacyTail(tail) }
  } catch (error) {
    legacyError = error
  }

  const newBlocks = tail.slice(0, expectedBlocks.length)
  if (
    JSON.stringify(newBlocks.map(blockDescriptor)) ===
    JSON.stringify(expectedDescriptors)
  ) {
    if (!backup) {
      throw new Error('live page 是中斷後混合狀態，但找不到刪除前備份')
    }
    const backupOldBlocks = backup.payload.removed_blocks
    const backupById = new Map(backupOldBlocks.map((block, index) => [block.id, { block, index }]))
    const visibleOldBlocks = tail.slice(expectedBlocks.length)
    let previousIndex = -1
    for (const block of visibleOldBlocks) {
      const entry = backupById.get(block.id)
      if (!entry) throw new Error(`混合狀態含不在刪除備份內的 block：${block.id}`)
      if (entry.index <= previousIndex) throw new Error('混合狀態的舊 blocks 順序不符備份')
      if (
        JSON.stringify(stableBlockProjection(entry.block)) !==
        JSON.stringify(stableBlockProjection(block))
      ) {
        throw new Error(`混合狀態的舊 block payload 漂移：${block.id}`)
      }
      previousIndex = entry.index
    }
    const visibleIds = new Set(visibleOldBlocks.map((block) => block.id))
    const hiddenOldBlocks = backupOldBlocks.filter((block) => !visibleIds.has(block.id))
    return {
      kind: 'interrupted-apply',
      newBlocks,
      visibleOldBlocks,
      hiddenOldBlocks,
      legacyError: legacyError.message,
    }
  }

  try {
    return {
      kind: 'transcript-revision',
      previousTranscriptShape: validateTranscriptRevisionTail(tail, {
        acceptMalformedMarkers: acceptMalformedLiveMarkers,
      }),
      legacyError: legacyError.message,
    }
  } catch (revisionError) {
    throw new Error(
      `live tail 既非舊版、canonical、可恢復混合狀態，也非可審核的既有逐字稿：` +
        `${legacyError.message}；${revisionError.message}`,
    )
  }
}

function snapshot({
  stage,
  outDir,
  canonicalPath,
  canonical,
  page,
  blocks,
  boundary,
  expectedBlocks,
  sourceEndsWithNewline,
}) {
  const pagePath = path.join(outDir, `notion-redo-${stage}-page.json`)
  const blocksPath = path.join(outDir, `notion-redo-${stage}-blocks.json`)
  const textPath = path.join(outDir, `notion-redo-${stage}.txt`)
  const diffPath = path.join(outDir, `notion-redo-${stage}.diff.txt`)
  const charDiffPath = path.join(outDir, `notion-redo-${stage}-char-diff.json`)
  const exactShape =
    JSON.stringify(boundary.tail.map(blockDescriptor)) ===
    JSON.stringify(expectedBlocks.map(blockDescriptor))
  const reconstructableTranscript =
    boundary.tail[0]?.type === 'heading_1' &&
    boundary.tail.every((block, index) =>
      index === 0
        ? block.type === 'heading_1'
        : ['paragraph', 'heading_3'].includes(block.type),
    )
  const text = exactShape || reconstructableTranscript
    ? reconstructTranscript(boundary.tail, sourceEndsWithNewline)
    : renderGenericTail(boundary.tail, sourceEndsWithNewline)

  writeJson(pagePath, page)
  writeJson(blocksPath, blocks)
  fs.writeFileSync(textPath, text)
  const diff = runUnifiedDiff(canonicalPath, textPath, diffPath)
  const charDiff = sameLengthCharMismatches(canonical, text)
  writeJson(charDiffPath, charDiff)
  return {
    pagePath,
    blocksPath,
    textPath,
    diffPath,
    charDiffPath,
    text,
    diffExit: diff.exitCode,
    charDiff,
    exactShape,
    totalBlockCount: blocks.length,
    preservedBlockCount: boundary.prefixEnd,
    tailBlockCount: boundary.tail.length,
    preservedHash: stableBlocksHash(boundary.prefix),
    tailTypeCounts: blockTypeCounts(boundary.tail),
    markers: markerSummary(boundary.tail),
    strikethrough: strikethroughSummary(boundary.tail),
  }
}

function sourceLines(source, label) {
  if (source.includes('\r')) throw new Error(`${label} 含 CR/CRLF`)
  const endsWithNewline = source.endsWith('\n')
  const lines = source.split('\n')
  if (endsWithNewline) lines.pop()
  return { lines, endsWithNewline }
}

function validateTimecodes(
  canonical,
  sourceTranscriptPath,
  outDir,
  sampleFileName = 'notion-timecode-sample-10.json',
  {
    acceptMalformedMarkers = false,
    mismatchReportFile = null,
  } = {},
) {
  const { lines: canonicalLines } = sourceLines(canonical, 'canonical')
  const narration = []
  let insideShort = false
  let startCount = 0
  let endCount = 0
  const acceptedUnknownMarkerLines = []
  const acceptedBlankNarrationLines = []
  const unregisteredDifferences = []

  canonicalLines.forEach((line, index) => {
    const lineNumber = index + 1
    if (lineNumber === 1 || lineNumber === 2) return
    if (/^## 🎬 短影片 #\d+｜/u.test(line)) {
      if (insideShort) throw new Error(`短影音 start 巢狀出現：canonical line ${lineNumber}`)
      insideShort = true
      startCount += 1
      return
    }
    if (/^## 這裡結束/u.test(line)) {
      if (!insideShort) throw new Error(`短影音 end 沒有 start：canonical line ${lineNumber}`)
      insideShort = false
      endCount += 1
      return
    }
    if (acceptMalformedMarkers && /^##(?: .*)?$/u.test(line)) {
      acceptedUnknownMarkerLines.push(lineNumber)
      return
    }
    if (acceptMalformedMarkers && line === '') {
      acceptedBlankNarrationLines.push(lineNumber)
      return
    }
    const lineWithoutMarkdownStrike = line.replace(/~~/gu, '')
    const match = lineWithoutMarkdownStrike.match(/^\[(\d{2}:\d{2})\] (.*)$/u)
    if (!match) throw new Error(`旁白行缺少 [MM:SS]：canonical line ${lineNumber}`)
    const hasPrefix = match[2].startsWith('奎叔：')
    if (hasPrefix) {
      throw new Error(`旁白不應有「奎叔：」：canonical line ${lineNumber}`)
    }
    narration.push({
      canonicalLineNumber: lineNumber,
      timecode: match[1],
      canonicalLine: line,
      insideShort,
      hasPrefix,
    })
  })
  if (insideShort && !acceptMalformedMarkers) {
    throw new Error('canonical 短影音 start 沒有結束')
  }
  // 支數不寫死：一集 3-4 支是規範建議值，實際幾支是編輯決定
  // （EP41 用戶自己把 #2 拿掉，剩 1 支）。真正要守的是 start 與 end 必須成對且交錯。
  if (!acceptMalformedMarkers && startCount !== endCount) {
    throw new Error(`短影音標記未成對：${startCount} start / ${endCount} end`)
  }

  const rawSource = fs.readFileSync(sourceTranscriptPath, 'utf8')
  const { lines: originalLines } = sourceLines(rawSource, 'source transcript')
  if (originalLines.length !== narration.length) {
    throw new Error(
      `時間碼旁白數與原始逐字稿不符：canonical=${narration.length}, source=${originalLines.length}`,
    )
  }

  narration.forEach((item, index) => {
    const original = originalLines[index]
    const originalMatch = original.match(/^\[(\d{2}:\d{2})\] (.*)$/u)
    if (!originalMatch) throw new Error(`原始逐字稿 line ${index + 1} 缺少 [MM:SS]`)
    if (originalMatch[1] !== item.timecode) {
      throw new Error(
        `時間碼順序不符：canonical line ${item.canonicalLineNumber}=${item.timecode}, source line ${index + 1}=${originalMatch[1]}`,
      )
    }
    const canonicalPayload = item.canonicalLine
      .replace(/~~/gu, '')
      .replace(/^\[\d{2}:\d{2}\] /u, '')
      .replace(/^奎叔：/u, '')
      .split(ASR_MARKER)
      .join('')
    // 已登錄的修正：term_map 由 draft/research 驗證；live_edit_map 則逐字保留
    // sidecar 上線前已存在的 Notion 使用者訂正，並綁定來源 live-tail hash。
    // 為什麼不是直接放寬比對：每一個差異仍必須有一筆「asr→correct」登錄。
    // 亂改一個字仍然會紅——牙齒還在，只是換成「必須報備」。
    const correctedSource = applyTermMap(originalMatch[2], REGISTERED_CORRECTION_MAP)
    const normalizedCandidate = applyTermMap(
      canonicalPayload,
      REGISTERED_CORRECTION_MAP,
    )
    if (
      canonicalPayload !== originalMatch[2] &&
      normalizedCandidate !== correctedSource
    ) {
      unregisteredDifferences.push({
        canonical_line_number: item.canonicalLineNumber,
        source_line_number: index + 1,
        timecode: item.timecode,
        source_payload: originalMatch[2],
        registered_term_map_payload: correctedSource,
        live_or_canonical_payload: canonicalPayload,
        normalized_live_or_canonical_payload: normalizedCandidate,
      })
      return
    }
    item.sourceLineNumber = index + 1
    item.sourceLine = original
    item.normalizedMatch = true
  })
  if (unregisteredDifferences.length) {
    if (mismatchReportFile) writeJson(mismatchReportFile, unregisteredDifferences)
    throw new Error(
      `canonical 不只新增 ASR/刪除線/已登錄專有名詞修正：` +
        `${unregisteredDifferences.length} 行` +
        (mismatchReportFile ? `，詳見 ${mismatchReportFile}` : ''),
    )
  }

  const sampleIndexes = Array.from(
    new Set(
      Array.from({ length: 10 }, (_, index) =>
        Math.round((index * (narration.length - 1)) / 9),
      ),
    ),
  )
  if (sampleIndexes.length !== 10) throw new Error('無法建立 10 行分布式時間碼抽樣')
  const samples = sampleIndexes.map((index) => narration[index])
  const samplePath = path.join(outDir, sampleFileName)
  writeJson(samplePath, {
    canonical_path: path.resolve(sourceTranscriptPath),
    strategy: '10 evenly distributed narration lines, sequence-aligned to source',
    samples,
  })
  return {
    narrationLines: narration.length,
    prefixedNarrationLines: narration.filter((item) => item.hasPrefix).length,
    shortVideoNarrationLines: narration.filter((item) => item.insideShort).length,
    shortVideoStarts: startCount,
    shortVideoEnds: endCount,
    acceptedMalformedMarkers: acceptMalformedMarkers,
    acceptedUnknownMarkerLines,
    acceptedBlankNarrationLines,
    asrMarkerCount: canonical.split(ASR_MARKER).length - 1,
    allSourceLinesMatched: true,
    sampleCount: samples.length,
    samplePath,
  }
}

async function blockTrees(headers, blocks) {
  const trees = []
  for (const block of blocks) {
    const tree = { ...block }
    if (block.has_children) {
      tree.children = await blockTrees(headers, await fetchAllChildren(headers, block.id))
    }
    trees.push(tree)
  }
  return trees
}

function countBlockTree(blocks) {
  return blocks.reduce(
    (count, block) => count + 1 + countBlockTree(block.children || []),
    0,
  )
}

async function saveRemovedBlocksBackup({
  headers,
  file,
  page,
  canonicalPath,
  boundary,
  reason = 'EP41 replace oral-script sections and legacy transcript with canonical timed transcript',
}) {
  const removedTrees = await blockTrees(headers, boundary.tail)
  const payload = {
    schema_version: 1,
    created_at: new Date().toISOString(),
    page_id: page.id,
    page_title: pageTitle(page),
    reason,
    canonical_path: canonicalPath,
    preserved_prefix: {
      block_count: boundary.prefixEnd,
      divider_id: boundary.divider.id,
      sha256: stableBlocksHash(boundary.prefix),
      blocks: boundary.prefix.map(stableBlockProjection),
    },
    removed_top_level_block_count: boundary.tail.length,
    removed_recursive_block_count: countBlockTree(removedTrees),
    removed_blocks: removedTrees,
  }
  const durable = writeJsonDurable(file, payload)
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (parsed.removed_top_level_block_count !== boundary.tail.length) {
    throw new Error('刪除備份 top-level block count readback 不一致')
  }
  if (parsed.removed_blocks.length !== boundary.tail.length) {
    throw new Error('刪除備份 blocks array readback 不完整')
  }
  return {
    ...durable,
    topLevelBlockCount: parsed.removed_top_level_block_count,
    recursiveBlockCount: parsed.removed_recursive_block_count,
  }
}

async function inspectReferencePage({
  headers,
  pageId,
  expectTitlePrefix,
  descriptionHeading,
  outDir,
}) {
  const page = await fetchPage(headers, pageId)
  const title = pageTitle(page)
  if (expectTitlePrefix && !title.startsWith(expectTitlePrefix)) {
    throw new Error(
      `參考頁名不符：預期 prefix=${JSON.stringify(expectTitlePrefix)}，實際=${JSON.stringify(title)}`,
    )
  }
  const blocks = await fetchAllChildren(headers, pageId)
  writeJson(path.join(outDir, 'notion-reference-ep39-page.json'), page)
  writeJson(path.join(outDir, 'notion-reference-ep39-blocks.json'), blocks)
  const boundary = locateDescriptionBoundary(blocks, descriptionHeading)
  const first = boundary.tail[0]
  if (first?.type !== 'heading_1') {
    throw new Error(`參考頁 divider 後第一個 block 不是 heading_1：${first?.type || 'missing'}`)
  }
  const transcriptTitle = blockText(first)
  if (!isCanonicalTranscriptHeading(transcriptTitle)) {
    throw new Error(`參考頁 heading_1 格式不符：${JSON.stringify(transcriptTitle)}`)
  }
  for (const prefix of EXPECTED_LEGACY_SECTION_PREFIXES) {
    if (boundary.tail.some((block) => blockText(block).startsWith(prefix))) {
      throw new Error(`參考頁仍有口播稿段落：${prefix}`)
    }
  }
  const summary = {
    page_id: pageId,
    page_title: title,
    preserved_description_blocks: boundary.prefixEnd,
    transcript_blocks: boundary.tail.length,
    transcript_first_block_type: first.type,
    transcript_heading: transcriptTitle,
    transcript_type_counts: blockTypeCounts(boundary.tail),
    markers: markerSummary(boundary.tail),
  }
  writeJson(path.join(outDir, 'notion-reference-ep39-summary.json'), summary)
  return summary
}

async function patchArchived(headers, blockId, archived) {
  return notionRequest(headers, 'PATCH', `/blocks/${encodeURIComponent(blockId)}`, { archived })
}

async function appendChildren({
  headers,
  parentId,
  children,
  initialAfter,
  created,
  knownIds,
}) {
  let after = initialAfter
  for (let offset = 0; offset < children.length; offset += 100) {
    const chunk = children.slice(offset, offset + 100)
    const body = { children: chunk }
    if (after) body.after = after
    await notionRequest(
      headers,
      'PATCH',
      `/blocks/${encodeURIComponent(parentId)}/children`,
      body,
    )
    const liveBlocks = await fetchAllChildren(headers, parentId)
    const newBlocks = liveBlocks.filter((block) => !knownIds.has(block.id))
    if (newBlocks.length !== chunk.length) {
      throw new Error(`Notion append ID 差集得到 ${newBlocks.length}/${chunk.length} blocks`)
    }
    if (
      JSON.stringify(newBlocks.map(blockDescriptor)) !==
      JSON.stringify(chunk.map(blockDescriptor))
    ) {
      throw new Error('Notion append ID 差集的 type/text/order 與送出 chunk 不符')
    }
    for (const block of newBlocks) {
      created.push(block)
      knownIds.add(block.id)
    }
    after = newBlocks.at(-1)?.id
  }
  return created
}

function assertPrefixUnchanged(beforeBoundary, afterBoundary) {
  const before = beforeBoundary.prefix.map(stableBlockProjection)
  const after = afterBoundary.prefix.map(stableBlockProjection)
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    throw new Error('節目描述＋divider 的 block ids/type/payload 有變動')
  }
}

function assertInterimResult({
  beforeBoundary,
  interimBlocks,
  interimBoundary,
  expectedBlocks,
}) {
  assertPrefixUnchanged(beforeBoundary, interimBoundary)
  const inserted = interimBoundary.tail.slice(0, expectedBlocks.length)
  if (
    JSON.stringify(inserted.map(blockDescriptor)) !==
    JSON.stringify(expectedBlocks.map(blockDescriptor))
  ) {
    throw new Error('archive 舊 blocks 前，插入內容的 type/text/order readback 不一致')
  }
  const oldTail = interimBoundary.tail.slice(expectedBlocks.length)
  if (
    JSON.stringify(oldTail.map(stableBlockProjection)) !==
    JSON.stringify(beforeBoundary.tail.map(stableBlockProjection))
  ) {
    throw new Error('archive 前舊 blocks 的 ids/type/payload/order 已漂移')
  }
}

async function discoverCreatedBlocks({
  headers,
  pageId,
  beforeBlocks,
  descriptionHeading,
  expectedBlocks,
  createdBlocks,
}) {
  const current = await fetchAllChildren(headers, pageId)
  const boundary = locateDescriptionBoundary(current, descriptionHeading)
  const beforeIds = new Set(beforeBlocks.map((block) => block.id))
  const candidates = boundary.tail.filter((block) => !beforeIds.has(block.id))
  if (!candidates.length) return
  const candidateDescriptors = candidates.map(blockDescriptor)
  const expectedDescriptors = expectedBlocks
    .slice(0, candidates.length)
    .map(blockDescriptor)
  if (JSON.stringify(candidateDescriptors) !== JSON.stringify(expectedDescriptors)) {
    throw new Error('rollback 發現非本工具預期的新 blocks；拒絕自動 archive 未知內容')
  }
  const known = new Set(createdBlocks.map((block) => block.id))
  for (const block of candidates) {
    if (!known.has(block.id)) createdBlocks.push(block)
  }
}

async function rollback({
  headers,
  pageId,
  beforeBlocks,
  oldBlocks,
  createdBlocks,
}) {
  const failures = []
  for (const block of [...createdBlocks].reverse()) {
    try {
      await patchArchived(headers, block.id, true)
    } catch (error) {
      failures.push(`archive-new ${block.id}: ${error.message}`)
    }
  }
  for (const block of oldBlocks) {
    try {
      await patchArchived(headers, block.id, false)
    } catch (error) {
      failures.push(`restore-old ${block.id}: ${error.message}`)
    }
  }
  if (failures.length) throw new Error(`rollback 不完整：${failures.join(' | ')}`)
  const restored = await fetchAllChildren(headers, pageId)
  if (
    JSON.stringify(restored.map(stableBlockProjection)) !==
    JSON.stringify(beforeBlocks.map(stableBlockProjection))
  ) {
    throw new Error('rollback readback 與 mutation 前 blocks 不一致')
  }
}

function assertApplyResult({
  beforeBoundary,
  afterBlocks,
  afterBoundary,
  expectedBlocks,
  canonical,
  sourceEndsWithNewline,
}) {
  assertPrefixUnchanged(beforeBoundary, afterBoundary)
  const expectedDescriptors = expectedBlocks.map(blockDescriptor)
  const actualDescriptors = afterBoundary.tail.map(blockDescriptor)
  if (JSON.stringify(expectedDescriptors) !== JSON.stringify(actualDescriptors)) {
    throw new Error('回讀 block type/text/order 與 canonical 產物不一致')
  }
  const expectedStrikeRuns = strikethroughRuns(expectedBlocks)
  const actualStrikeRuns = strikethroughRuns(afterBoundary.tail)
  if (JSON.stringify(expectedStrikeRuns) !== JSON.stringify(actualStrikeRuns)) {
    throw new Error('回讀 strikethrough annotations 與 canonical 刪除線不一致')
  }
  if (afterBoundary.tail.some((block) => blockText(block).includes('~~'))) {
    throw new Error('回讀仍含字面 ~~，刪除線沒有轉成 annotations')
  }

  if (afterBoundary.tail[0]?.type !== 'heading_1') {
    throw new Error('回讀逐字稿第一個 block 不是 heading_1')
  }
  if (afterBoundary.tail.some((block) => block.type === 'heading_2')) {
    throw new Error('回讀 divider 後仍有 heading_2')
  }
  if (afterBoundary.tail.some((block) => block.type === 'callout')) {
    throw new Error('回讀 divider 後仍有 ASR callout')
  }
  for (const prefix of EXPECTED_LEGACY_SECTION_PREFIXES) {
    if (afterBlocks.some((block) => blockText(block).startsWith(prefix))) {
      throw new Error(`回讀仍殘留舊口播稿 heading：${prefix}`)
    }
  }
  if (afterBlocks.some((block) => blockText(block) === LEGACY_TRANSCRIPT_HEADING)) {
    throw new Error(`回讀仍殘留舊 heading_2：${LEGACY_TRANSCRIPT_HEADING}`)
  }

  const reconstructed = reconstructTranscript(afterBoundary.tail, sourceEndsWithNewline)
  if (reconstructed !== canonical) throw new Error('回讀逐字稿與 canonical 不一致')
}

function runNegativeTest(canonicalPath, canonical, actualPath, outDir) {
  const chars = Array.from(canonical)
  const narrationMarker = canonical.indexOf('\n\n[')
  const narrationStart = Array.from(
    canonical.slice(0, narrationMarker === -1 ? 0 : narrationMarker),
  ).length
  const index = chars.findIndex(
    (char, charIndex) =>
      charIndex > narrationStart + 2 &&
      !/[\s#\[\]0-9:]/u.test(char),
  )
  if (index === -1) throw new Error('無法建立 canonical 一字負向 fixture')
  const original = chars[index]
  const replacement = original === '測' ? '驗' : '測'
  chars[index] = replacement

  const mutatedPath = path.join(outDir, 'notion-negative-canonical-one-char.md')
  const diffPath = path.join(outDir, 'notion-negative.diff.txt')
  fs.writeFileSync(mutatedPath, chars.join(''))
  const result = runUnifiedDiff(mutatedPath, actualPath, diffPath)
  if (result.exitCode === 0) throw new Error('負向 fixture 沒有被 diff 擋下')
  const prefix = chars.slice(0, index).join('')
  const line = prefix.split('\n').length
  const column = Array.from(prefix.split('\n').at(-1) || '').length + 1
  if (sha256(fs.readFileSync(canonicalPath)) !== sha256(canonical)) {
    throw new Error('負向測試意外改到 canonical 原檔')
  }
  return {
    codepointIndex: index,
    line,
    column,
    original,
    replacement,
    mutatedPath,
    comparedAgainst: actualPath,
    diffPath,
    diffExit: result.exitCode,
    canonicalSourceUnchanged: true,
  }
}

// ── F4：真正的漂移防護（2026-07-30 實作，此前只有註解）────────────────────
// Codex 原本的 --expect-live-tail-sha256 擋的是「讀 hash 到寫入之間」的競態：
// caller 剛讀完 hash 再傳進來，所以永遠相符——擋不住「使用者在兩次同步之間改了 Notion」。
// 實際事故：2026-07-30 用戶在 Notion 訂正了一批 ASR 誤字，下一次同步整批蓋掉，
// 而且 archive 備份是更早的版本，訂正無法從備份救回。
//
// 真正要比的是「腳本自己上次推上去長什麼樣」，那必須由腳本持久化，不能由 caller 提供。
// sidecar 不進 git（同 raw-backup-receipt 的理由）：它是這台機器的同步狀態，
// 乾淨 clone 拿到一份別人機器的 sidecar 只會製造假的「無漂移」。
const SYNC_STATE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../data/notion-sync-state.json')

function readSyncState(pageId) {
  try { return (JSON.parse(fs.readFileSync(SYNC_STATE, 'utf8')) || {})[pageId] || null }
  catch { return null }
}

function writeSyncState(pageId, record) {
  let all = {}
  try { all = JSON.parse(fs.readFileSync(SYNC_STATE, 'utf8')) || {} } catch { /* 首次 */ }
  all[pageId] = record
  fs.mkdirSync(path.dirname(SYNC_STATE), { recursive: true })
  fs.writeFileSync(SYNC_STATE, `${JSON.stringify(all, null, 2)}\n`)
}

/** live 與「上次推上去的」不符 ⇒ 有人在 Notion 上改過。fail-closed。 */
function assertNoExternalEdit({ pageId, liveTailSha256, apply, accept }) {
  const prev = readSyncState(pageId)
  if (!prev) {
    console.log('live_drift=UNKNOWN（本機沒有上次同步紀錄，第一次跑）')
    return
  }
  if (prev.live_tail_sha256 === liveTailSha256) {
    console.log('live_drift=NONE（與上次同步結果一致）')
    return
  }
  console.error('')
  console.error('live_drift=DETECTED — Notion 上的逐字稿跟腳本上次推的不一樣。')
  console.error(`  上次同步：${prev.synced_at}`)
  console.error(`  上次推上去的 tail sha256：${prev.live_tail_sha256}`)
  console.error(`  現在 live 的 tail sha256：${liveTailSha256}`)
  console.error('  → 幾乎可以確定是有人直接在 Notion 編輯過（訂正錯字、調格式…）。')
  console.error('  直接同步會把那些編輯整批蓋掉，而且 archive 備份救不回更早的版本。')
  console.error('')
  console.error('  先把 live 的改動撈回 canonical 檔，兩邊一致後再同步。')
  console.error('  真的確定要覆蓋，才加 --accept-live-drift。')
  if (apply && !accept) {
    const e = new Error('live 已被外部編輯，拒絕覆蓋（要覆蓋請加 --accept-live-drift）')
    e.exitCode = 3
    throw e
  }
}

let TERM_MAP = []
let LIVE_EDIT_MAP = []
let REGISTERED_CORRECTION_MAP = []
let LIVE_EDIT_MAP_SOURCE = null

function loadCorrectionMaps(file) {
  if (!file) {
    return {
      termMap: [],
      liveEditMap: [],
      liveEditMapSource: null,
    }
  }
  const d = JSON.parse(fs.readFileSync(file, 'utf8'))
  const readMap = (key) =>
    (d[key] || [])
      .map((x) => [x.asr, x.correct])
      .filter(([asr, correct]) => asr && correct)
      .sort((a, b) => b[0].length - a[0].length)
  return {
    termMap: readMap('term_map'),
    liveEditMap: readMap('live_edit_map'),
    liveEditMapSource: d.live_edit_map_source || null,
  }
}

function applyTermMap(line, map) {
  let out = line
  for (const [wrong, right] of map) out = out.split(wrong).join(right)
  return out
}

// Append-only 快照獨立於取代模式的 description boundary 與 sidecar。
// 首次 check 的整頁原件由操作者核對；此後不能重新猜界線或覆寫這份快照。
function orderedJson(value) {
  return JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item)
}

function appendPrefixEntries(trees) {
  const treeProjection = (block) => ({
    ...stableBlockProjection(block),
    archived: Boolean(block.archived),
    in_trash: Boolean(block.in_trash),
    children: (block.children || []).map(treeProjection),
  })
  return trees.map((block, index) => ({
    index,
    id: block.id,
    type: block.type,
    has_children: Boolean(block.has_children),
    payload_sha256: sha256(orderedJson(block[block.type])),
    tree_sha256: sha256(orderedJson(treeProjection(block))),
  }))
}

function readAppendSnapshot(options, canonicalSha256) {
  if (!fs.existsSync(options.prefixSnapshot)) {
    if (options.apply || options.expectPrefixSnapshotSha256) throw new Error('APPEND_SNAPSHOT_MISSING: 先 check 建立快照')
    return null
  }
  const raw = fs.readFileSync(options.prefixSnapshot, 'utf8')
  const hash = sha256(raw)
  if (options.expectPrefixSnapshotSha256 && hash !== options.expectPrefixSnapshotSha256) {
    throw new Error('APPEND_SNAPSHOT_HASH_MISMATCH: 快照檔 hash 不符')
  }
  const snapshot = JSON.parse(raw)
  if (snapshot.schema !== 'notion-append-prefix/v1' || snapshot.page_id !== options.pageId ||
      snapshot.canonical_sha256 !== canonicalSha256 || !Array.isArray(snapshot.blocks) ||
      !Number.isInteger(snapshot.prefix_count) || snapshot.prefix_count !== snapshot.blocks.length ||
      snapshot.prefix_sha256 !== sha256(orderedJson(snapshot.blocks)) ||
      snapshot.blocks.some((block, index) => block.index !== index || !block.id || !block.type ||
        !/^[0-9a-f]{64}$/u.test(block.payload_sha256 || '') || !/^[0-9a-f]{64}$/u.test(block.tree_sha256 || '')) ||
      new Set(snapshot.blocks.map((block) => block.id)).size !== snapshot.blocks.length) {
    throw new Error('APPEND_SNAPSHOT_INVALID: schema／exact page／canonical／前綴結構不符')
  }
  return { snapshot, hash }
}

function classifyAppendTail(tail, expectedBlocks, canonical, sourceEndsWithNewline) {
  if (!tail.length) return 'append'
  if (tail[0].type !== 'heading_1' || !isCanonicalTranscriptHeading(blockText(tail[0]))) {
    throw new Error('APPEND_UNKNOWN_TAIL: 前綴後有不認得的頁尾')
  }
  if (tail.some((block) => block.has_children) ||
      orderedJson(tail.map(blockDescriptor)) !== orderedJson(expectedBlocks.map(blockDescriptor)) ||
      reconstructTranscript(tail, sourceEndsWithNewline) !== canonical) {
    throw new Error('APPEND_DIFFERENT_TRANSCRIPT: 已有不同逐字稿或額外頁尾；禁止取代')
  }
  return 'synced'
}

async function inspectAppendPage({ headers, options, binding, expectedBlocks, canonical, sourceEndsWithNewline }) {
  const page = await fetchPage(headers, options.pageId)
  const title = pageTitle(page)
  if (!title.startsWith(options.expectTitlePrefix) || (binding && title !== binding.snapshot.page_title)) {
    throw new Error('APPEND_PAGE_TITLE_MISMATCH: exact page 標題與 check 不符')
  }
  const blocks = await fetchAllChildren(headers, options.pageId)
  let prefixCount = binding?.snapshot.prefix_count
  if (prefixCount === undefined) {
    const transcriptIndex = blocks.findIndex((block) => block.type === 'heading_1' &&
      isCanonicalTranscriptHeading(blockText(block)))
    prefixCount = transcriptIndex < 0 ? blocks.length : transcriptIndex
    if (blocks.slice(0, prefixCount).some((block) => block.type === 'heading_1' && /逐字稿/u.test(blockText(block)))) {
      throw new Error('APPEND_UNKNOWN_TAIL: 不認得的逐字稿 heading，拒絕當成原稿前綴')
    }
  }
  const prefixTrees = await blockTrees(headers, blocks.slice(0, prefixCount))
  const entries = appendPrefixEntries(prefixTrees)
  if (binding && orderedJson(entries) !== orderedJson(binding.snapshot.blocks)) {
    throw new Error('APPEND_PREFIX_CHANGED: 前綴 block id／type／payload／子區塊／順序漂移')
  }
  const state = classifyAppendTail(blocks.slice(prefixCount), expectedBlocks, canonical, sourceEndsWithNewline)
  return { page, title, blocks, prefixTrees, entries, prefixCount, state }
}

async function runAppendOnly({ options, canonical, canonicalSha256, expectedBlocks, sourceEndsWithNewline, timecodeValidation }) {
  let binding = readAppendSnapshot(options, canonicalSha256)
  const auth = loadNotionHeaders(options.config)
  const inspect = () => inspectAppendPage({ headers: auth.headers, options, binding, expectedBlocks, canonical, sourceEndsWithNewline })
  const before = await inspect()
  writeJson(path.join(options.outDir, 'notion-append-before-page.json'), before.page)
  writeJson(path.join(options.outDir, 'notion-append-before-blocks.json'), before.blocks)
  writeJson(path.join(options.outDir, 'notion-append-before-prefix-trees.json'), before.prefixTrees)
  if (!binding) {
    const snapshot = {
      schema: 'notion-append-prefix/v1',
      created_at: new Date().toISOString(),
      page_id: options.pageId,
      page_title: before.title,
      canonical_sha256: canonicalSha256,
      prefix_count: before.prefixCount,
      prefix_sha256: sha256(orderedJson(before.entries)),
      blocks: before.entries,
    }
    fs.mkdirSync(path.dirname(options.prefixSnapshot), { recursive: true })
    fs.writeFileSync(options.prefixSnapshot, `${JSON.stringify(snapshot, null, 2)}\n`, { flag: 'wx', mode: 0o600 })
    binding = readAppendSnapshot(options, canonicalSha256)
  }
  const plan = {
    mode: 'append-only',
    page_id: options.pageId,
    page_title: before.title,
    canonical_path: options.transcript,
    canonical_sha256: canonicalSha256,
    prefix_snapshot: options.prefixSnapshot,
    prefix_snapshot_sha256: binding.hash,
    prefix_sha256: binding.snapshot.prefix_sha256,
    preserved_blocks: before.prefixCount,
    append_blocks: before.state === 'synced' ? 0 : expectedBlocks.length,
    append_type_counts: before.state === 'synced' ? {} : blockTypeCounts(expectedBlocks),
    existing_transcript_blocks: before.blocks.length - before.prefixCount,
    delete_blocks: 0,
    archive_blocks: 0,
    live_state: before.state,
    mutation_performed: false,
    timecode_validation: timecodeValidation,
  }
  writeJson(path.join(options.outDir, 'notion-append-only-check-summary.json'), plan)
  console.log(`auth_source=${auth.source}`)
  console.log(`append_only_plan=${JSON.stringify(plan)}`)
  if (!options.apply) {
    console.log('CHECK_ONLY: live Notion 未修改；apply 必帶此 prefix_snapshot_sha256')
    return
  }

  // fresh fetch 緊接在 mutation 前；固定快照不會被 apply 重寫。
  const fresh = await inspect()
  if (sha256(fs.readFileSync(options.transcript)) !== canonicalSha256) {
    throw new Error('APPEND_CANONICAL_CHANGED: 寫入前來源檔已變')
  }
  const createdBlocks = []
  try {
    if (fresh.state === 'append') {
      await appendChildren({
        headers: auth.headers,
        parentId: options.pageId,
        children: expectedBlocks,
        created: createdBlocks,
        knownIds: new Set(fresh.blocks.map((block) => block.id)),
      })
    }
    const after = await inspect()
    const readbackAt = new Date().toISOString()
    if (after.state !== 'synced' || after.blocks.length !== after.prefixCount + expectedBlocks.length) {
      throw new Error('APPEND_READBACK_MISMATCH: 新增區塊不完整')
    }
    const reconstructed = reconstructTranscript(after.blocks.slice(after.prefixCount), sourceEndsWithNewline)
    if (reconstructed !== canonical) throw new Error('APPEND_READBACK_BYTES_MISMATCH: canonical bytes 不符')
    writeJson(path.join(options.outDir, 'notion-append-after-page.json'), after.page)
    writeJson(path.join(options.outDir, 'notion-append-after-blocks.json'), after.blocks)
    writeJson(path.join(options.outDir, 'notion-append-after-prefix-trees.json'), after.prefixTrees)
    const actualPath = path.join(options.outDir, 'notion-append-after.txt')
    fs.writeFileSync(actualPath, reconstructed)
    const summary = {
      ...plan,
      mutation_performed: createdBlocks.length > 0,
      append_blocks: createdBlocks.length,
      fresh_prefix_sha256: sha256(orderedJson(fresh.entries)),
      after_prefix_sha256: sha256(orderedJson(after.entries)),
      prefix_sha256_match: true,
      total_blocks: after.blocks.length,
      transcript_blocks: expectedBlocks.length,
      transcript_block_ids: after.blocks.slice(after.prefixCount).map((block) => block.id),
      created_block_ids: createdBlocks.map((block) => block.id),
      readback_at: readbackAt,
      readback_sha256: sha256(reconstructed),
      readback_bytes_match: true,
      negative_test: options.negativeTest ? runNegativeTest(options.transcript, canonical, actualPath, options.outDir) : null,
    }
    writeJson(path.join(options.outDir, 'notion-append-only-summary.json'), summary)
    // task-local：取代模式仍只讀原 sidecar，不會把追加頁冒充 description/divider 頁。
    const statePath = path.join(options.outDir, 'notion-append-sync-state.json')
    writeJsonDurable(statePath, { [options.pageId]: summary })
    console.log(`readback_at=${readbackAt}`)
    console.log(`appended_blocks=${createdBlocks.length}｜deleted_blocks=0｜archived_blocks=0`)
    console.log(`sync_state_written=${statePath}`)
    console.log('PASS: append-only 全頁讀回，前綴原樣、逐字稿 bytes 相符')
  } catch (error) {
    // 部分追加也不能以 archive 清掉；留下現場與收據，下一次遇到不同頁尾即停。
    let failureReadbackAt = null
    let failureReadbackError = null
    try {
      const blocks = await fetchAllChildren(auth.headers, options.pageId)
      failureReadbackAt = new Date().toISOString()
      writeJson(path.join(options.outDir, 'notion-append-failed-blocks.json'), blocks)
    } catch (caught) { failureReadbackError = caught.message }
    writeJson(path.join(options.outDir, 'notion-append-only-failure.json'), {
      page_id: options.pageId, prefix_snapshot_sha256: binding.hash,
      error: error.message, created_block_ids: createdBlocks.map((block) => block.id),
      delete_blocks: 0, archive_blocks: 0, readback_at: failureReadbackAt, readback_error: failureReadbackError,
    })
    throw error
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  appendOnlyActive = Boolean(options.appendOnly)
  const correctionMaps = loadCorrectionMaps(options.corrections)
  TERM_MAP = correctionMaps.termMap
  LIVE_EDIT_MAP = correctionMaps.liveEditMap
  LIVE_EDIT_MAP_SOURCE = correctionMaps.liveEditMapSource
  REGISTERED_CORRECTION_MAP = [...TERM_MAP, ...LIVE_EDIT_MAP].sort(
    (a, b) => b[0].length - a[0].length,
  )
  if (
    LIVE_EDIT_MAP.length &&
    (
      LIVE_EDIT_MAP_SOURCE?.page_id !== options.pageId ||
      !/^[0-9a-f]{64}$/u.test(LIVE_EDIT_MAP_SOURCE?.live_tail_sha256 || '')
    )
  ) {
    throw new Error('live_edit_map 缺少相符 page_id／64 位來源 live_tail_sha256')
  }
  if (!fs.existsSync(options.transcript)) throw new Error(`逐字稿不存在：${options.transcript}`)
  if (options.sourceTranscript && !fs.existsSync(options.sourceTranscript)) {
    throw new Error(`原始時間碼逐字稿不存在：${options.sourceTranscript}`)
  }
  fs.mkdirSync(options.outDir, { recursive: true })

  const canonical = fs.readFileSync(options.transcript, 'utf8')
  const canonicalSha256 = sha256(canonical)
  const {
    blocks: expectedBlocks,
    sourceEndsWithNewline,
    lineCount,
    title: transcriptHeading,
  } = buildTranscriptBlocks(canonical)
  const canonicalSpeakerPrefixCount = canonical.match(/奎叔：/gu)?.length || 0
  if (canonicalSpeakerPrefixCount !== 0) {
    throw new Error(`canonical 旁白仍有 ${canonicalSpeakerPrefixCount} 個「奎叔：」`)
  }
  const expectedStrikethrough = strikethroughSummary(expectedBlocks)
  // 段數不寫死：刪除線是編輯決定，會隨集數與用戶手改變動（2026-07-30 由 6 變 7）。
  // 寫死常數的 gate 只會在正常編輯時誤報，然後被人關掉——誤報一樣會殺死 gate。
  // 真正要守的是：canonical 有幾段，推上去就必須是幾段，且不得殘留字面 `~~`。
  const canonicalRunCount = (canonical.match(/~~[^~]+~~/gu) || []).length
  if (expectedStrikethrough.run_count !== canonicalRunCount) {
    throw new Error(
      `刪除線段數不一致：canonical 檔 ${canonicalRunCount} 段，轉成 blocks 後 ${expectedStrikethrough.run_count} 段`,
    )
  }
  if (expectedStrikethrough.literal_double_tilde_count !== 0) {
    throw new Error('canonical block 產物仍含字面 ~~')
  }
  const timecodeValidation = options.sourceTranscript
    ? validateTimecodes(canonical, options.sourceTranscript, options.outDir)
    : null
  if (options.appendOnly) {
    return runAppendOnly({ options, canonical, canonicalSha256, expectedBlocks, sourceEndsWithNewline, timecodeValidation })
  }
  const auth = loadNotionHeaders(options.config)

  console.log(
    `mode=${options.apply ? 'apply' : 'check'}｜` +
      `term_map=${TERM_MAP.length} 組｜live_edit_map=${LIVE_EDIT_MAP.length} 組`,
  )
  console.log(`auth_source=${auth.source}`)
  console.log(`page_id=${options.pageId}`)
  console.log(`canonical_chars=${Array.from(canonical).length}`)
  console.log(`canonical_bytes=${Buffer.byteLength(canonical)}`)
  console.log(`canonical_lines=${lineCount}`)
  console.log(`canonical_sha256=${canonicalSha256}`)
  console.log(`expected_transcript_blocks=${expectedBlocks.length}`)
  console.log(`expected_markers=${JSON.stringify(markerSummary(expectedBlocks))}`)
  console.log(`canonical_speaker_prefix_count=${canonicalSpeakerPrefixCount}`)
  console.log(`expected_strikethrough=${JSON.stringify(expectedStrikethrough)}`)
  if (timecodeValidation) {
    console.log(`timecoded_narration_lines=${timecodeValidation.narrationLines}`)
    console.log(`timecode_all_source_lines_match=${timecodeValidation.allSourceLinesMatched}`)
    console.log(`timecode_sample_count=${timecodeValidation.sampleCount}`)
  }

  let referenceSummary = null
  if (options.referencePageId) {
    referenceSummary = await inspectReferencePage({
      headers: auth.headers,
      pageId: options.referencePageId,
      expectTitlePrefix: options.expectReferenceTitlePrefix,
      descriptionHeading: options.descriptionHeading,
      outDir: options.outDir,
    })
    console.log(`reference_page_id=${referenceSummary.page_id}`)
    console.log(`reference_transcript_first_block_type=${referenceSummary.transcript_first_block_type}`)
    console.log(`reference_transcript_blocks=${referenceSummary.transcript_blocks}`)
  }

  const beforePage = await fetchPage(auth.headers, options.pageId)
  const beforeTitle = pageTitle(beforePage)
  if (options.expectTitlePrefix && !beforeTitle.startsWith(options.expectTitlePrefix)) {
    throw new Error(
      `頁名不符：預期 prefix=${JSON.stringify(options.expectTitlePrefix)}，實際=${JSON.stringify(beforeTitle)}`,
    )
  }
  const beforeBlocks = await fetchAllChildren(auth.headers, options.pageId)
  writeJson(path.join(options.outDir, 'notion-emergency-live-blocks.json'), beforeBlocks)
  const beforeBoundary = locateDescriptionBoundary(
    beforeBlocks,
    options.descriptionHeading,
  )
  let backupRecord = readRemovedBlocksBackup({
    file: options.removedBlocksFile,
    pageId: options.pageId,
    boundary: beforeBoundary,
  })
  const liveTailSha256 = stableBlocksHash(beforeBoundary.tail)
  console.log(`live_tail_sha256=${liveTailSha256}`)
  if (
    options.acceptMalformedLiveMarkers &&
    options.expectLiveTailSha256 !== liveTailSha256
  ) {
    throw new Error(
      `--accept-malformed-live-markers 綁定的 live tail 不符：` +
        `expected=${options.expectLiveTailSha256}, actual=${liveTailSha256}`,
    )
  }
  if (
    options.acceptMalformedLiveMarkers &&
    LIVE_EDIT_MAP.length &&
    LIVE_EDIT_MAP_SOURCE.live_tail_sha256 !== liveTailSha256
  ) {
    throw new Error(
      `live_edit_map 來源 hash 不符目前 live：` +
        `source=${LIVE_EDIT_MAP_SOURCE.live_tail_sha256}, actual=${liveTailSha256}`,
    )
  }
  let liveState = classifyLiveTail({
    tail: beforeBoundary.tail,
    expectedBlocks,
    backup: backupRecord,
    acceptMalformedLiveMarkers: options.acceptMalformedLiveMarkers,
  })

  if (['legacy', 'transcript-revision'].includes(liveState.kind) && !backupRecord) {
    await saveRemovedBlocksBackup({
      headers: auth.headers,
      file: options.removedBlocksFile,
      page: beforePage,
      canonicalPath: options.transcript,
      boundary: beforeBoundary,
      reason:
        liveState.kind === 'transcript-revision'
          ? 'EP41 replace prior live transcript revision with updated canonical transcript'
          : undefined,
    })
    backupRecord = readRemovedBlocksBackup({
      file: options.removedBlocksFile,
      pageId: options.pageId,
      boundary: beforeBoundary,
    })
    liveState = classifyLiveTail({
      tail: beforeBoundary.tail,
      expectedBlocks,
      backup: backupRecord,
      acceptMalformedLiveMarkers: options.acceptMalformedLiveMarkers,
    })
  }
  assertNoExternalEdit({
    pageId: options.pageId,
    liveTailSha256,
    apply: options.apply,
    accept: options.acceptLiveDrift,
  })
  let liveRevisionTimecodeValidation = null
  if (liveState.kind === 'transcript-revision') {
    if (!options.sourceTranscript) {
      throw new Error('重同步既有逐字稿必須提供 --source-transcript 做逐行驗證')
    }
    liveRevisionTimecodeValidation = validateTimecodes(
      reconstructTranscript(beforeBoundary.tail, sourceEndsWithNewline),
      options.sourceTranscript,
      options.outDir,
      'notion-live-timecode-sample-10.json',
      {
        acceptMalformedMarkers:
          liveState.previousTranscriptShape?.marker_validation
            ?.accepted_known_malformed === true,
        mismatchReportFile: path.join(
          options.outDir,
          'notion-live-unregistered-differences.json',
        ),
      },
    )
    if (options.apply) {
      if (!options.expectLiveTailSha256) {
        throw new Error(
          `重同步既有逐字稿前必須帶 --expect-live-tail-sha256 ${liveTailSha256}`,
        )
      }
      if (options.expectLiveTailSha256 !== liveTailSha256) {
        throw new Error(
          `live tail 已漂移：expected=${options.expectLiveTailSha256}, actual=${liveTailSha256}`,
        )
      }
    }
  }
  const alreadySynced = liveState.kind === 'synced'
  const legacyShape = liveState.legacyShape || null
  const previousTranscriptShape = liveState.previousTranscriptShape || null
  const removedBackup = backupRecord?.meta || null

  const snapshotStage =
    liveState.kind === 'interrupted-apply'
      ? 'resume-before'
      : liveState.kind === 'synced'
        ? 'final-check'
        : 'before'
  const before = snapshot({
    stage: snapshotStage,
    outDir: options.outDir,
    canonicalPath: options.transcript,
    canonical,
    page: beforePage,
    blocks: beforeBlocks,
    boundary: beforeBoundary,
    expectedBlocks,
    sourceEndsWithNewline,
  })
  console.log(`page_title=${beforeTitle}`)
  console.log(`before_total_blocks=${beforeBlocks.length}`)
  console.log(`before_preserved_description_blocks=${before.preservedBlockCount}`)
  console.log(`before_removal_candidates=${before.tailBlockCount}`)
  console.log(`live_state=${liveState.kind}`)
  if (previousTranscriptShape?.marker_validation?.accepted_known_malformed) {
    console.log(
      `live_marker_override=ACCEPTED_KNOWN_MALFORMED ` +
        `${JSON.stringify(previousTranscriptShape.marker_validation.kinds)}`,
    )
  }
  if (liveState.kind === 'interrupted-apply') {
    console.log(`resume_new_blocks=${liveState.newBlocks.length}`)
    console.log(`resume_visible_old_blocks=${liveState.visibleOldBlocks.length}`)
    console.log(`resume_already_archived_old_blocks=${liveState.hiddenOldBlocks.length}`)
  }
  console.log(`before_diff_exit=${before.diffExit}`)
  console.log(`before_diff_file=${before.diffPath}`)
  if (removedBackup) {
    console.log(`removed_blocks_backup=${removedBackup.path}`)
    console.log(`removed_blocks_backup_sha256=${removedBackup.sha256}`)
    console.log(`removed_blocks_backup_count=${removedBackup.topLevelBlockCount}`)
  }

  if (!options.apply) {
    writeJson(path.join(options.outDir, 'notion-redo-check-summary.json'), {
      mode: 'check',
      page_id: options.pageId,
      page_title: beforeTitle,
      canonical: {
        path: options.transcript,
        chars: Array.from(canonical).length,
        bytes: Buffer.byteLength(canonical),
        lines: lineCount,
        sha256: canonicalSha256,
        heading_1: transcriptHeading,
        expected_blocks: expectedBlocks.length,
        speaker_prefix_count: canonicalSpeakerPrefixCount,
        strikethrough: expectedStrikethrough,
      },
      reference: referenceSummary,
      timecode_validation: timecodeValidation,
      live_revision_timecode_validation: liveRevisionTimecodeValidation,
      live: {
        total_blocks: before.totalBlockCount,
        preserved_description_blocks: before.preservedBlockCount,
        removal_candidates: before.tailBlockCount,
        description_sha256: before.preservedHash,
        diff_exit: before.diffExit,
        diff_file: before.diffPath,
        already_synced: alreadySynced,
        state: liveState.kind,
        tail_sha256: liveTailSha256,
        legacy_shape: legacyShape,
        previous_transcript_shape: previousTranscriptShape,
        strikethrough: before.strikethrough,
        interrupted_apply:
          liveState.kind === 'interrupted-apply'
            ? {
                canonical_blocks: liveState.newBlocks.length,
                visible_old_blocks: liveState.visibleOldBlocks.length,
                already_archived_old_blocks: liveState.hiddenOldBlocks.length,
              }
            : null,
      },
      removed_blocks_backup: removedBackup,
      mutation_performed: false,
    })
    console.log('CHECK_ONLY: live Notion 未修改')
    return
  }

  const archivedOldBlocks = []
  const createdBlocks = []
  let rollbackBeforeBlocks = beforeBlocks
  let rollbackOldBlocks = archivedOldBlocks
  let oldBlocksAlreadyArchived = 0
  let createdBlocksBeforeThisRun = 0
  if (liveState.kind === 'interrupted-apply') {
    createdBlocks.push(...liveState.newBlocks)
    createdBlocksBeforeThisRun = liveState.newBlocks.length
    oldBlocksAlreadyArchived = liveState.hiddenOldBlocks.length
    rollbackOldBlocks = [...liveState.hiddenOldBlocks]
    rollbackBeforeBlocks = [
      ...beforeBoundary.prefix,
      ...backupRecord.payload.removed_blocks,
    ]
  }
  try {
    if (['legacy', 'transcript-revision'].includes(liveState.kind)) {
      await appendChildren({
        headers: auth.headers,
        parentId: options.pageId,
        children: expectedBlocks,
        initialAfter: beforeBoundary.divider.id,
        created: createdBlocks,
        knownIds: new Set(beforeBlocks.map((block) => block.id)),
      })
      const interimBlocks = await fetchAllChildren(auth.headers, options.pageId)
      const interimBoundary = locateDescriptionBoundary(
        interimBlocks,
        options.descriptionHeading,
      )
      assertInterimResult({
        beforeBoundary,
        interimBlocks,
        interimBoundary,
        expectedBlocks,
      })
    }

    if (!alreadySynced) {
      const oldBlocksToArchive =
        liveState.kind === 'interrupted-apply'
          ? liveState.visibleOldBlocks
          : beforeBoundary.tail
      for (const block of oldBlocksToArchive) {
        await patchArchived(auth.headers, block.id, true)
        archivedOldBlocks.push(block)
        if (liveState.kind === 'interrupted-apply') rollbackOldBlocks.push(block)
      }
    }

    const afterPage = await fetchPage(auth.headers, options.pageId)
    const afterBlocks = await fetchAllChildren(auth.headers, options.pageId)
    const afterBoundary = locateDescriptionBoundary(
      afterBlocks,
      options.descriptionHeading,
    )
    assertApplyResult({
      beforeBoundary,
      afterBlocks,
      afterBoundary,
      expectedBlocks,
      canonical,
      sourceEndsWithNewline,
    })
    const after = snapshot({
      stage: 'after',
      outDir: options.outDir,
      canonicalPath: options.transcript,
      canonical,
      page: afterPage,
      blocks: afterBlocks,
      boundary: afterBoundary,
      expectedBlocks,
      sourceEndsWithNewline,
    })
    if (after.diffExit !== 0) throw new Error('寫入後 unified diff 仍有差異')
    if (!after.exactShape) throw new Error('寫入後 block shape 不是 canonical shape')
    if (sha256(fs.readFileSync(options.transcript)) !== canonicalSha256) {
      throw new Error('同步期間 canonical 原檔發生變動')
    }
    const strikethroughEvidencePath = path.join(
      options.outDir,
      'notion-strikethrough-evidence.json',
    )
    const strikethroughEvidence = rawStrikethroughEvidence(afterBoundary.tail)
    writeJson(strikethroughEvidencePath, strikethroughEvidence)
    if (strikethroughEvidence.length !== expectedStrikethrough.run_count) {
      throw new Error(
        `回讀 raw strikethrough items 預期 ${expectedStrikethrough.run_count}，實際 ${strikethroughEvidence.length}`,
      )
    }

    const beforePrefixHash = before.preservedHash
    const afterPrefixHash = after.preservedHash
    const summary = {
      page_id: options.pageId,
      page_title: pageTitle(afterPage),
      method: 'Notion REST API via token from Codex notion MCP config',
      canonical: {
        path: options.transcript,
        chars: Array.from(canonical).length,
        bytes: Buffer.byteLength(canonical),
        lines: lineCount,
        sha256: canonicalSha256,
        heading_1: transcriptHeading,
        speaker_prefix_count: canonicalSpeakerPrefixCount,
        strikethrough: expectedStrikethrough,
      },
      reference: referenceSummary,
      timecode_validation: timecodeValidation,
      live_revision_timecode_validation: liveRevisionTimecodeValidation,
      removed_blocks_backup: removedBackup,
      mutation: {
        action: alreadySynced
          ? 'noop-already-synced'
          : liveState.kind === 'interrupted-apply'
            ? 'resume-interrupted-apply-and-complete'
            : liveState.kind === 'transcript-revision'
              ? 'replace-prior-transcript-revision-after-description-divider'
              : 'replace-everything-after-description-divider',
        archived_old_blocks_this_run: archivedOldBlocks.length,
        old_blocks_already_archived_before_run: oldBlocksAlreadyArchived,
        archived_old_blocks_total:
          archivedOldBlocks.length + oldBlocksAlreadyArchived,
        canonical_blocks_present: createdBlocks.length,
        created_blocks_this_run:
          createdBlocks.length - createdBlocksBeforeThisRun,
        preserved_description_blocks: beforeBoundary.prefixEnd,
        before_prefix_sha256: beforePrefixHash,
        after_prefix_sha256: afterPrefixHash,
        prefix_sha256_match: beforePrefixHash === afterPrefixHash,
        legacy_shape: legacyShape,
        previous_transcript_shape: previousTranscriptShape,
        expected_live_tail_sha256: options.expectLiveTailSha256 || null,
        actual_live_tail_sha256_before_mutation: liveTailSha256,
        recovered_interrupted_apply: liveState.kind === 'interrupted-apply',
      },
      before: {
        diff_exit: before.diffExit,
        diff_file: before.diffPath,
        char_mismatches: before.charDiff,
        total_blocks: before.totalBlockCount,
        tail_blocks: before.tailBlockCount,
        tail_type_counts: before.tailTypeCounts,
        markers: before.markers,
        strikethrough: before.strikethrough,
      },
      after: {
        diff_exit: after.diffExit,
        diff_file: after.diffPath,
        total_blocks: after.totalBlockCount,
        transcript_blocks: after.tailBlockCount,
        transcript_type_counts: after.tailTypeCounts,
        markers: after.markers,
        strikethrough: after.strikethrough,
        raw_strikethrough_evidence_path: strikethroughEvidencePath,
        raw_strikethrough_item_count: strikethroughEvidence.length,
        speaker_prefix_count: afterBoundary.tail.reduce(
          (count, block) => count + (blockText(block).match(/奎叔：/gu)?.length || 0),
          0,
        ),
        heading_1_ok: afterBoundary.tail[0]?.type === 'heading_1',
        heading_2_after_divider: afterBoundary.tail.filter(
          (block) => block.type === 'heading_2',
        ).length,
        callouts_after_divider: afterBoundary.tail.filter(
          (block) => block.type === 'callout',
        ).length,
        legacy_oral_script_headings_present: EXPECTED_LEGACY_SECTION_PREFIXES.some(
          (prefix) => afterBlocks.some((block) => blockText(block).startsWith(prefix)),
        ),
        legacy_transcript_heading_present: afterBlocks.some(
          (block) => blockText(block) === LEGACY_TRANSCRIPT_HEADING,
        ),
      },
    }

    if (options.negativeTest) {
      summary.negative_test = runNegativeTest(
        options.transcript,
        canonical,
        after.textPath,
        options.outDir,
      )
    }
    writeJson(path.join(options.outDir, 'notion-redo-summary.json'), summary)

    console.log(`sync_action=${summary.mutation.action}`)
    console.log(`archived_old_blocks_this_run=${archivedOldBlocks.length}`)
    console.log(`archived_old_blocks_total=${summary.mutation.archived_old_blocks_total}`)
    console.log(`canonical_blocks_present=${createdBlocks.length}`)
    console.log(`created_blocks_this_run=${summary.mutation.created_blocks_this_run}`)
    console.log(`preserved_description_blocks=${beforeBoundary.prefixEnd}`)
    console.log(`preserved_prefix_sha256_match=${beforePrefixHash === afterPrefixHash}`)
    console.log(`after_total_blocks=${afterBlocks.length}`)
    console.log(`after_transcript_blocks=${after.tailBlockCount}`)
    console.log(`after_diff_exit=${after.diffExit}`)
    console.log(`after_marker_summary=${JSON.stringify(after.markers)}`)
    console.log(`after_strikethrough_summary=${JSON.stringify(after.strikethrough)}`)
    console.log(`after_speaker_prefix_count=${summary.after.speaker_prefix_count}`)
    console.log(`strikethrough_evidence_file=${strikethroughEvidencePath}`)
    console.log(`after_diff_file=${after.diffPath}`)
    if (summary.negative_test) {
      console.log(`negative_changed_line=${summary.negative_test.line}`)
      console.log(`negative_changed_column=${summary.negative_test.column}`)
      console.log(
        `negative_change=${JSON.stringify(summary.negative_test.original)}->${JSON.stringify(summary.negative_test.replacement)}`,
      )
      console.log(`negative_diff_exit=${summary.negative_test.diffExit}`)
      console.log(`negative_diff_file=${summary.negative_test.diffPath}`)
    }
    // 記下「這次推上去長什麼樣」——下次跑靠它判斷有沒有人在 Notion 動過（F4）
    const afterTailSha256 = stableBlocksHash(afterBlocks.slice(beforeBoundary.prefixEnd))
    writeSyncState(options.pageId, {
      synced_at: new Date().toISOString(),
      canonical_path: options.transcript,
      canonical_sha256: canonicalSha256,
      live_tail_sha256: afterTailSha256,
      note: '下次同步前會比對 live 與這個 hash；不一致代表有人直接改過 Notion，拒絕覆蓋',
    })
    console.log(`sync_state_written=${SYNC_STATE}`)
    console.log(`sync_state_live_tail_sha256=${afterTailSha256}`)
    console.log('PASS: live Notion readback 與 canonical 逐字相符，block type/order 相符')
  } catch (error) {
    console.error(`APPLY_FAIL: ${error.message}`)
    console.error('開始回復 mutation 前 blocks；舊 blocks 使用 archive/unarchive，可復原。')
    let discoveryError = null
    try {
      await discoverCreatedBlocks({
        headers: auth.headers,
        pageId: options.pageId,
        beforeBlocks,
        descriptionHeading: options.descriptionHeading,
        expectedBlocks,
        createdBlocks,
      })
    } catch (caught) {
      discoveryError = caught
      console.error(`ROLLBACK_DISCOVERY_WARN: ${caught.message}`)
    }
    try {
      await rollback({
        headers: auth.headers,
        pageId: options.pageId,
        beforeBlocks: rollbackBeforeBlocks,
        oldBlocks: rollbackOldBlocks,
        createdBlocks,
      })
      console.error('ROLLBACK_OK')
    } catch (rollbackError) {
      throw new Error(
        `原錯誤：${error.message}；rollback 失敗：${rollbackError.message}` +
          (discoveryError ? `；discovery：${discoveryError.message}` : ''),
      )
    }
    throw error
  }
}

main().catch((error) => {
  console.error(`ERROR: ${error.message}`)
  process.exitCode = Number.isInteger(error.exitCode) ? error.exitCode : 1
})
