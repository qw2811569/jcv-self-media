#!/usr/bin/env node
// Urgent recording access: sync an unchanged, self-reviewed staged script to
// Notion with resumable intent/readback. This is not a recording-ready receipt.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openNotionClient } from './lib/notion-stdio-client.mjs'
import { recordingProjection, syncRecordingNotion } from './lib/notion-recording-delivery.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const episode = process.argv[2]
if (!/^ep\d+$/u.test(episode ?? '') || process.argv.length !== 3) {
  throw new Error('用法：node tools/sync-staged-recording-notion.mjs ep<N>')
}
const staged = path.join(root, episode, 'cowork', 'staged')
const receiptPath = path.join(root, episode, 'cowork', 'staged-notion-sync.json')
const projection = recordingProjection(
  fs.readFileSync(path.join(staged, 'broadcast-script.md'), 'utf8'),
  fs.readFileSync(path.join(staged, 'title-and-description.md'), 'utf8'),
)
const existing = fs.existsSync(receiptPath) ? JSON.parse(fs.readFileSync(receiptPath, 'utf8')) : null
if (existing && existing.projection_sha256 !== projection.sha256) {
  throw new Error('NOTION_SOURCE_CHANGED_REVIEW_REQUIRED')
}
const save = async state => {
  const temp = `${receiptPath}.${process.pid}.tmp`
  fs.writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 })
  fs.renameSync(temp, receiptPath)
}
const client = await openNotionClient()
try {
  const state = await syncRecordingNotion({ client, episode, projection, prior: existing, save })
  console.log(JSON.stringify({ episode, status: state.status, title: projection.title,
    url: state.page_url, paragraphs: state.paragraphs.length,
    projection_sha256: projection.sha256, readback_at: state.readback_at }, null, 2))
} finally {
  client.close()
}
