#!/usr/bin/env node
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openNotionClient } from './lib/notion-stdio-client.mjs'
import { buildCriteria, projectPage } from './lib/review-projection.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
if (args.some(arg => arg !== '--write') || args.length > 1) throw Error('USAGE: node tools/publish-voice-criteria-to-notion.mjs [--write]')
const write = args.includes('--write')
const criteria = buildCriteria(root)
const client = await openNotionClient()
try {
  const result = await projectPage({ client, title: '口吻品味準則（投影）', lines: criteria.lines, write })
  console.log(JSON.stringify({ mode: write ? 'write' : 'dry-run', ...result,
    criteria_sha256: criteria.criteria_sha256, source_sha256: criteria.sources }, null, 2))
} finally { client.close() }
