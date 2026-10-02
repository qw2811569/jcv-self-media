import fs from 'node:fs'
import path from 'node:path'

const CARD_IMAGE = /\.(?:png|jpe?g)$/iu
const CARD_HTML = /\.html?$/iu
const NON_CARD_SOURCE_ROOTS = new Set(['.editorial-intake-staging', 'editorial-intake-sources'])

const isRenderedCardArtifactRel = (rel) => {
  const normalized = String(rel).replaceAll('\\', '/').replace(/^\.\//, '')
  const segments = normalized.split('/')
  const [root] = segments
  return !NON_CARD_SOURCE_ROOTS.has(root) && !segments.slice(0, -1).includes('sources')
}

const toPosix = (value) => value.split(path.sep).join('/')

function walkFiles(root) {
  const files = []
  const visit = (dir, prefix = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(dir, entry.name)
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isSymbolicLink()) throw new Error(`card artifact discovery 不得靜默忽略 symlink：${rel}`)
      if (entry.isDirectory()) visit(abs, rel)
      else if (entry.isFile()) files.push({ rel: toPosix(rel), abs })
    }
  }
  visit(root)
  return files
}

function artifactPaths(value) {
  if (typeof value === 'string') return [value]
  if (value && typeof value === 'object') return Object.values(value).flatMap(artifactPaths)
  return []
}

function readJson(file, label, errors) {
  if (!fs.existsSync(file)) return null
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    errors.push(`${label} 不是合法 JSON：${error.message}`)
    return null
  }
}

/**
 * 卡圖 population 的獨立 applicability oracle。
 *
 * image=0 不能自行證明「沒有卡要審」；HTML、audience brief、deliverables、
 * publication snapshot 或既有 receipt 任一項都可能證明 rendered output 本應存在。
 */
export function inspectCardOutputApplicability(episodeDir, { receiptNames = [] } = {}) {
  const errors = []
  const files = walkFiles(episodeDir)
  const imageFiles = files.filter((file) => isRenderedCardArtifactRel(file.rel) && CARD_IMAGE.test(file.rel))
  const htmlFiles = files.filter((file) => isRenderedCardArtifactRel(file.rel) && CARD_HTML.test(file.rel))
  const signals = []

  if (htmlFiles.length) signals.push(`current HTML/HTM ${htmlFiles.length} 份`)

  const brief = readJson(path.join(episodeDir, 'audience-brief.json'), 'audience-brief.json', errors)
  if (Array.isArray(brief?.planned_outputs) && brief.planned_outputs.includes('carousel')) {
    signals.push('audience-brief planned_outputs=carousel')
  }
  if (Array.isArray(brief?.carousel_scopes) && brief.carousel_scopes.length) {
    signals.push(`audience-brief carousel_scopes ${brief.carousel_scopes.length} 組`)
  }

  const manifest = readJson(path.join(episodeDir, 'deliverables.json'), 'deliverables.json', errors)
  const declaredCardArtifacts = artifactPaths(manifest?.artifacts ?? {}).filter((rel) => (
    CARD_IMAGE.test(String(rel)) || CARD_HTML.test(String(rel))
  ))
  for (const rel of declaredCardArtifacts) {
    if (!isRenderedCardArtifactRel(rel)) errors.push(`deliverables 宣告的公開卡不得藏在來源目錄：${rel}`)
  }
  if (declaredCardArtifacts.length) {
    signals.push(`deliverables 宣告 card artifact ${declaredCardArtifacts.length} 份`)
  }

  const publication = readJson(path.join(episodeDir, 'published-calls.json'), 'published-calls.json', errors)
  const publicationArtifacts = [
    publication?.card_source,
    ...(Array.isArray(publication?.assets) ? publication.assets.map((asset) => asset?.file) : []),
  ].filter((rel) => CARD_IMAGE.test(String(rel)) || CARD_HTML.test(String(rel)))
  for (const rel of publicationArtifacts) {
    if (!isRenderedCardArtifactRel(rel)) errors.push(`published-calls 宣告的公開卡不得藏在來源目錄：${rel}`)
  }
  if (publicationArtifacts.length) {
    signals.push(`published-calls 宣告 card artifact ${publicationArtifacts.length} 份`)
  }

  for (const receiptName of receiptNames) {
    if (fs.existsSync(path.join(episodeDir, receiptName))) signals.push(`既有 ${receiptName}`)
  }

  return {
    files,
    imageFiles,
    htmlFiles,
    signals,
    errors,
    applies: imageFiles.length > 0 || signals.length > 0,
  }
}

export const isCardImageRel = (rel) => isRenderedCardArtifactRel(rel) && CARD_IMAGE.test(String(rel))
export const isCardHtmlRel = (rel) => isRenderedCardArtifactRel(rel) && CARD_HTML.test(String(rel))
