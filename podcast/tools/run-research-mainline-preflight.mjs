#!/usr/bin/env node
// Independent of the long-running card worker lock: warn about a missing
// Friday research decision; after cutoff, record only a validated MISSED fact.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { reconcileResearchMainlineDeadline } from './lib/research-mainline-deadline.mjs'
import { notifyLaneResult } from './lib/production-notify.mjs'

const root = path.resolve(import.meta.dirname, '..')
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await reconcileResearchMainlineDeadline({ podcastDir: root })
    if (result.status !== 'NOT_DUE') {
      console.log(JSON.stringify({ lane: 'mainline', ...result }))
      const receipt = await notifyLaneResult({ podcastDir: root, lane: 'mainline', result,
        episodeHint: result.episode ?? null })
      if (receipt.action !== 'ignored') console.log(JSON.stringify({ lane: 'mainline-notify', ...receipt }))
      if (['send_failed', 'notify_error'].includes(receipt.action)) process.exitCode = 3
      else if (result.status !== 'ISSUED_VERIFIED') process.exitCode = 4
    }
  } catch (error) {
    console.error(`MAINLINE_PREFLIGHT_ERROR ${error.message}`)
    process.exitCode = 3
  }
}
