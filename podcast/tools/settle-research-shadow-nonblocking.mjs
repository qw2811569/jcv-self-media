#!/usr/bin/env node
// Keep the existing internal settlement producer; its failure is a shadow receipt,
// not authority to block the public scanner trial or change a public verdict.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
const root = path.resolve(import.meta.dirname, '..')
const episode = process.argv[2]
if (!/^ep\d+$/.test(episode ?? '') || Number(episode.slice(2)) < 63) {
  console.error('BLOCK: shadow settlement wrapper requires ep63+'); process.exit(2)
}
const result = spawnSync(process.execPath, [path.join(root, 'tools/settle-research-mainline.mjs'), episode, '--write'],
  { cwd: root, encoding: 'utf8', timeout: 90_000, maxBuffer: 8 * 1024 * 1024 })
const receipt = { episode, attempted_at: new Date().toISOString(),
  status: result.status === 0 && !result.error ? 'SHADOW_SETTLEMENT_COMPLETED' : 'SHADOW_SETTLEMENT_FAILED',
  exit_code: result.status, error: result.error?.code ?? null, public_release_blocker: false,
  producer: 'tools/settle-research-mainline.mjs' }
fs.mkdirSync(path.join(root, episode), { recursive: true })
fs.writeFileSync(path.join(root, episode, 'research-mainline-shadow-settlement-attempt.json'), JSON.stringify(receipt, null, 2) + '\n')
process.stdout.write(result.stdout ?? '')
process.stderr.write(result.stderr ?? '')
console.log(JSON.stringify(receipt))
