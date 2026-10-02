#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const REPLAY_RECEIPT_FILE = 'replay-receipt.json'
export const REPLAY_RECEIPT_SCHEMA_VERSION = 'isolated-replay-receipt/1'
export class ReplayIsolationError extends Error {}
const fail = message => { throw new ReplayIsolationError(message) }
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
export const isReplayRootPath = root => /\/\.tmp\/friday-replay-[A-Za-z0-9-]+\/docs\/self-media\/podcast$/u.test(path.resolve(root))
export function requireExplicitReplayMode(root, replay) {
  if ((isReplayRootPath(root) || fs.existsSync(path.join(root, REPLAY_RECEIPT_FILE))) && replay !== true) fail('REPLAY_FLAG_REQUIRED')
}

function regular(root, relative) {
  if (path.isAbsolute(relative) || relative.split('/').some(p => !p || p === '.' || p === '..')) fail('UNSAFE_REPLAY_PATH')
  let current = root
  for (const part of relative.split('/')) {
    current = path.join(current, part)
    if (fs.lstatSync(current).isSymbolicLink()) fail('REPLAY_SYMLINK')
  }
  if (!fs.statSync(current).isFile()) fail('REPLAY_NOT_REGULAR')
  const bytes = fs.readFileSync(current)
  return { bytes, json: JSON.parse(bytes), sha256: hash(bytes) }
}

// Tools must be real copies: market-fetch writes beside its module. This layout
// survives the Mac-to-Cowork mount without mistaking import.meta.dirname for production.
export function assertIsolatedReplayRoot({ podcastDir, episodeArg }) {
  const root = path.resolve(podcastDir)
  if (fs.realpathSync(root) !== root || fs.lstatSync(root).isSymbolicLink()) fail('REPLAY_SYMLINK')
  if (!isReplayRootPath(root)) fail('REPLAY_ROOT_OUTSIDE_DEDICATED_LAYOUT')
  const r = regular(root, REPLAY_RECEIPT_FILE).json
  const keys = ['schema_version', 'mode', 'source_episode', 'air_date', 'historical_as_of', 'replay_built_at', 'operator', 'reason', 'source_preclose', 'refetched_postclose']
  if (Object.keys(r).sort().join() !== keys.sort().join()) fail('REPLAY_RECEIPT_SCHEMA')
  if (r.schema_version !== REPLAY_RECEIPT_SCHEMA_VERSION || r.mode !== 'isolated-replay') fail('REPLAY_RECEIPT_MODE')
  if (!/^ep[1-9][0-9]*$/u.test(episodeArg ?? '') || r.source_episode !== episodeArg) fail('REPLAY_EPISODE_MISMATCH')
  const day = new Date(`${r.air_date}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(r.air_date ?? '') || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== r.air_date || r.historical_as_of !== r.air_date) fail('REPLAY_AIR_DATE')
  const now = Date.now(), built = Date.parse(r.replay_built_at)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u.test(r.replay_built_at ?? '') || !Number.isFinite(built) || built > now) fail('REPLAY_FUTURE_OR_INVALID_TIME')
  const builtDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(built))
  if (builtDay <= r.air_date) fail('REPLAY_NOT_HISTORICAL')
  if (![r.operator, r.reason].every(v => typeof v === 'string' && v.trim())) fail('REPLAY_OPERATOR_REASON')
  const registry = regular(root, 'episode-registry.json').json
  if (registry.episodes?.[episodeArg]?.air_date !== r.air_date) fail('REPLAY_REGISTRY_DATE')
  for (const [field, filename] of [['source_preclose', 'editorial-intake.preclose.json'], ['refetched_postclose', 'editorial-intake.postclose-delta.json']]) {
    const ref = r[field]
    if (ref?.path !== `${episodeArg}/${filename}` || !/^[a-f0-9]{64}$/u.test(ref.sha256 ?? '') || !Number.isInteger(ref.bytes)) fail('REPLAY_SOURCE_REF')
    const source = regular(root, ref.path)
    if (source.sha256 !== ref.sha256 || source.bytes.length !== ref.bytes) fail('REPLAY_SOURCE_DRIFT')
    if (source.json.air_date?.slice(0, 10) !== r.air_date) fail('REPLAY_SOURCE_DATE')
    if (field === 'refetched_postclose') {
      const fetched = Date.parse(source.json.built_at)
      if (!Number.isFinite(fetched) || fetched > built || fetched <= Date.parse(`${r.air_date}T23:59:59+08:00`)) fail('REPLAY_NOT_REAL_REFETCH')
    }
  }
  return { receipt: r, sourceEpisode: r.source_episode, airDate: r.air_date, replayBuiltAt: r.replay_built_at }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2), options = {}
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--check') continue
      if (!['--episode', '--podcast-dir'].includes(args[i]) || !args[i + 1]) fail('REPLAY_CLI_ARGUMENTS')
      const key = args[i++] === '--episode' ? 'episodeArg' : 'podcastDir'
      if (options[key]) fail('REPLAY_DUPLICATE_ARGUMENT')
      options[key] = args[i]
    }
    const result = assertIsolatedReplayRoot(options)
    console.log(`REPLAY_ISOLATION_PASS ${result.sourceEpisode} as_of=${result.airDate} actual=${result.replayBuiltAt}`)
  } catch (error) { console.error(`REPLAY_ISOLATION_BLOCKED ${error.message}`); process.exitCode = 1 }
}
