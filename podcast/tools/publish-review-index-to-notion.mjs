#!/usr/bin/env node
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { archiveIndexProjection, buildCriteria, buildReviewIndex, projectPage } from './lib/review-projection.mjs'

const THIS_FILE = fileURLToPath(import.meta.url)

// 先存檔、後寫 Notion：寫完 Notion 才當掉會留下「發布過卻沒存檔」的版本，引用它的審稿頁會被 intake 判成來歷不明。
// dry-run 不寫任何本機檔。
export async function publishReviewIndex({ root, client, write = false, now = new Date() }) {
  const criteria = buildCriteria(root)
  const index = buildReviewIndex(root, criteria.criteria_sha256, { now })
  const archived = write ? archiveIndexProjection(root, index.lines) : null
  const result = await projectPage({ client, title: '待審清單', lines: index.lines, write, rowCount: index.rows.length })
  return { mode: write ? 'write' : 'dry-run', ...result, archived, delivered: index.rows.length,
    skipped: index.skipped, criteria_sha256: criteria.criteria_sha256 }
}

if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE) {
  const args = process.argv.slice(2)
  if (args.some(arg => arg !== '--write') || args.length > 1) throw Error('USAGE: node tools/publish-review-index-to-notion.mjs [--write]')
  const { openNotionClient } = await import('./lib/notion-stdio-client.mjs')
  const client = await openNotionClient()
  try {
    const result = await publishReviewIndex({ root: path.resolve(path.dirname(THIS_FILE), '..'), client, write: args.includes('--write') })
    console.log(JSON.stringify(result, null, 2))
  } finally { client.close() }
}
