// CI 的官方原件閉包：從 canonical index 的結算引用導出，不依本機 cache 或一次執行讀到多少。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { CANONICAL_RESEARCH_MAINLINE_INDEX } from './research-mainline-strategy.mjs'

export const RAW_MANIFEST_PATH = 'data/strategy-evaluation/research-mainline-raw-manifest.json'
const SHA = /^[a-f0-9]{64}$/u
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const fail = message => { throw new Error(`research-mainline raw manifest：${message}`) }

function read(root, rel, expected = null) {
  if (typeof rel !== 'string' || rel !== path.posix.normalize(rel) || path.isAbsolute(rel)
      || rel.startsWith('../') || rel.includes('\\')) fail(`非法 path ${rel}`)
  const target = path.resolve(root, rel)
  const physical = path.relative(fs.realpathSync(root), fs.realpathSync(target))
  if (physical.startsWith('../') || path.isAbsolute(physical) || fs.lstatSync(target).isSymbolicLink()
      || !fs.statSync(target).isFile()) fail(`非 root 內一般檔案 ${rel}`)
  const raw = fs.readFileSync(target)
  const receipt = { path: rel, sha256: hash(raw), bytes: raw.length }
  if (expected !== null && (!SHA.test(expected) || receipt.sha256 !== expected)) fail(`SHA 漂移 ${rel}`)
  return { raw, receipt }
}

export function deriveResearchMainlineRawManifest(podcastDir) {
  const artifacts = new Map()
  const rawFiles = new Map()
  const settlements = []
  const rawHashes = (value, label) => {
    for (const h of Array.isArray(value) ? value : [value]) {
      if (!SHA.test(h ?? '')) fail(`非法 raw SHA ${label}`)
      const rel = `data/raw/${h}.json`
      const { raw, receipt } = read(podcastDir, rel, h)
      try { JSON.parse(raw) } catch { fail(`raw 不是 JSON ${rel}`) }
      rawFiles.set(rel, receipt)
    }
  }
  const scanRawRefs = value => {
    if (!value || typeof value !== 'object') return
    for (const [key, child] of Object.entries(value)) {
      if (['raw_sha256', 'twse_source_sha256', 'tpex_source_sha256'].includes(key)) rawHashes(child, key)
      else scanRawRefs(child)
    }
  }
  const load = (rel, expected = null) => {
    const { raw, receipt } = read(podcastDir, rel, expected)
    artifacts.set(rel, receipt)
    try { return JSON.parse(raw) } catch { fail(`artifact 不是 JSON ${rel}`) }
  }
  const index = load(CANONICAL_RESEARCH_MAINLINE_INDEX)
  // Raw closure is rooted in indexed settlement refs. The strategy gate separately
  // verifies policy/issuance fields; unrelated active-policy edits are not raw dependencies.
  artifacts.delete(CANONICAL_RESEARCH_MAINLINE_INDEX)
  if (!Array.isArray(index.entries)) fail('index 缺 entries')
  for (const entry of index.entries) {
    if (entry.settlement_ref === null) continue
    if (!entry.settlement_ref?.path || !SHA.test(entry.settlement_ref.sha256 ?? '')) fail('settlement_ref 不合法')
    const ref = entry.settlement_ref
    const settlement = load(ref.path, ref.sha256)
    settlements.push(ref)
    if (!Array.isArray(settlement.source_refs)) fail(`${ref.path} 缺 source_refs`)
    for (const source of settlement.source_refs) {
      if (!source?.path || !SHA.test(source.sha256 ?? '')) fail(`${ref.path} source_ref 不合法`)
      if (/^data\/raw\/[a-f0-9]{64}\.json$/u.test(source.path ?? '')) {
        const h = path.posix.basename(source.path, '.json')
        if (source.sha256 !== h) fail(`source SHA 與檔名不符 ${source.path}`)
        rawHashes(h, source.path)
      } else {
        const loaded = read(podcastDir, source.path, source.sha256)
        artifacts.set(source.path, loaded.receipt)
      }
    }
    if (settlement.status !== 'CLOSED_POSITIONS') continue
    const evidence = settlement.price_evidence_ref
    if (!/^ep\d+\/reveal-daily\.json$/u.test(evidence?.path ?? '') || !SHA.test(evidence?.sha256 ?? '')) fail(`${ref.path} 缺 price_evidence_ref`)
    const daily = load(evidence.path, evidence.sha256)
    const ep = path.posix.dirname(evidence.path)
    const lock = load(`${ep}/definition-lock.json`)
    const scan = load(`${ep}/reveal-scan-contract.json`)
    const snapshot = lock.scoring_population?.source_published_snapshot
    if (!snapshot?.path || !SHA.test(snapshot.sha256 ?? '')) fail(`${ep}/definition-lock.json 缺 source_published_snapshot`)
    load(snapshot.path, snapshot.sha256)
    if (!daily.official_source_sha256 || typeof daily.official_source_sha256 !== 'object') fail(`${evidence.path} 缺 official_source_sha256`)
    for (const hashes of Object.values(daily.official_source_sha256)) {
      rawHashes(hashes.twse, 'daily TWSE')
      rawHashes(hashes.tpex, 'daily TPEx')
    }
    scanRawRefs(scan)
  }
  const sorted = map => [...map.values()].sort((a, b) => a.path.localeCompare(b.path, 'en'))
  return {
    contract_version: 'research-mainline-raw-manifest-v1',
    index_path: CANONICAL_RESEARCH_MAINLINE_INDEX,
    settlement_refs: settlements,
    artifacts: sorted(artifacts),
    raw: sorted(rawFiles),
  }
}

export function checkResearchMainlineRawManifest(podcastDir) {
  const { raw } = read(podcastDir, RAW_MANIFEST_PATH)
  let manifest
  try { manifest = JSON.parse(raw) } catch { fail('manifest 不是 JSON') }
  const expected = deriveResearchMainlineRawManifest(podcastDir)
  if (!isDeepStrictEqual(manifest, expected)) fail('manifest 與當前 settlement → price evidence → official raw 閉包不一致；需 review 後重建')
  return manifest
}
