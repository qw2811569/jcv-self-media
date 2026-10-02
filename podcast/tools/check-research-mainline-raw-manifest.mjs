#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { RAW_MANIFEST_PATH, deriveResearchMainlineRawManifest, checkResearchMainlineRawManifest } from './lib/research-mainline-raw-manifest.mjs'
import { loadResearchMainlinePriceEvidenceResolver } from './lib/research-mainline-price-evidence.mjs'

export function main(args = process.argv.slice(2), podcastDir = path.resolve(import.meta.dirname, '..')) {
  try {
    if (args.length !== 1 || !['--write', '--check', '--list', '--replay'].includes(args[0])) throw new Error('Usage: check-research-mainline-raw-manifest.mjs --write|--check|--list|--replay')
    const manifest = args[0] === '--write' ? deriveResearchMainlineRawManifest(podcastDir) : checkResearchMainlineRawManifest(podcastDir)
    if (args[0] === '--write') fs.writeFileSync(path.join(podcastDir, RAW_MANIFEST_PATH), `${JSON.stringify(manifest, null, 2)}\n`)
    if (args[0] === '--list') {
      for (const file of [...manifest.artifacts, ...manifest.raw]) console.log(`podcast/${file.path}`)
      return 0
    }
    if (args[0] === '--replay') {
      for (const ref of manifest.settlement_refs) {
        const settlement = JSON.parse(fs.readFileSync(path.join(podcastDir, ref.path)))
        if (settlement.status !== 'CLOSED_POSITIONS') continue
        const resolver = loadResearchMainlinePriceEvidenceResolver({ podcastDir, artifactRef: settlement.price_evidence_ref })
        for (const row of settlement.results) {
          for (const field of ['entry', 'exit']) {
            const source = row[`${field}_price_source`]
            if (resolver.resolve({ stock_id: row.stock_id, date: source.date, field: source.field }) !== row[`${field}_price`]) throw new Error(`${ref.path} ${field} price mismatch`)
          }
        }
      }
    }
    console.log(`PASS research-mainline raw manifest mode=${args[0]} raw=${manifest.raw.length} bytes=${manifest.raw.reduce((sum, file) => sum + file.bytes, 0)} artifacts=${manifest.artifacts.length}`)
    return 0
  } catch (error) { console.error(`FAIL: ${error.message}`); return 1 }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main()
