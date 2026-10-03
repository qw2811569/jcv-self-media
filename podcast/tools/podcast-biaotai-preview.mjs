#!/usr/bin/env node
// 週五錄前「誰先表態」早版：資料一齊（T86 約 16:00–18:10 公布）就跑，給主筆與備援主筆當可消費輸入。
//
// 為什麼：正式榜單在 release lane（錄音後）才跑，所以週五稿的「誰先表態」單元一直沒有可核對的名單；
// scan_biaotai 時鐘門檻已改 15:00，資料完整度仍由它自己的雙市場檢查守著。
// 早版只寫 ep<N>/biaotai-preview/（每次嘗試一個私有 generations/<id>/，成功才換上完成標記），不寫 biaotai-history、
// 不寫 policy ledger、不碰正式 ep<N>/biaotai-scan.json；
// 晚間正式 release 若與早版不同，照實並陳。
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  discardPreviewGeneration, newPreviewGeneration, publishPreviewGeneration, readCompletePreview,
} from './lib/biaotai-preview-complete.mjs'

const PODCAST_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SELECTION_POLICY = 'data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json'
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
const taipeiDate = (now) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(now)
const shift = (iso, days) => {
  const d = new Date(`${iso}T12:00:00+08:00`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export const previewDir = (podcastDir, episodeArg) => path.join(podcastDir, episodeArg, 'biaotai-preview')

export function fridayTarget(podcastDir, now) {
  const today = taipeiDate(now)
  const registry = readJson(path.join(podcastDir, 'episode-registry.json'))
  const hit = Object.entries(registry?.episodes ?? {}).find(([, entry]) => entry?.air_date === today && entry?.slot_type === 'fri')
  return hit ? { episodeArg: hit[0], slotType: 'fri', airDate: today } : null
}

// 週報酬基期＝上週最後交易日：先試上週五，遇休市（例 2026-09-25 中秋）往前一天再試。
// 每次嘗試寫自己的 generation：失敗只丟掉自己那份，上一份完整版與它的標記都不動（Codex R11 H2）。
export function runBiaotaiPreview(podcastDir, target, { spawn = spawnSync } = {}) {
  if (target.slotType !== 'fri') return { status: 'NOT_FRIDAY' }
  let last = null
  for (const back of [7, 8, 9]) {
    const generation = newPreviewGeneration(podcastDir, target.episodeArg)
    let published = false
    try {
      const run = spawn('python3', [path.join(podcastDir, 'tools/scan_biaotai.py'),
        '--episode', target.episodeArg, '--week-start', shift(target.airDate, -4), '--week-end', target.airDate,
        '--price-start', shift(target.airDate, -back),
        '--selection-policy', path.join(podcastDir, SELECTION_POLICY),
        '--output-dir', generation.dir, '--no-history-write', '--no-policy-ledger-write'],
      { cwd: podcastDir, encoding: 'utf8', timeout: 15 * 60_000 })
      last = run
      if (run.status === 0) {
        published = publishPreviewGeneration(podcastDir, target.episodeArg, generation.id)
        if (!published) return { status: 'PREVIEW_NOT_READY', reason: 'scanner 回成功但早版 JSON／markdown 不齊，不發布' }
        return { status: 'PREVIEW_WRITTEN', price_start: shift(target.airDate, -back), dir: path.relative(podcastDir, generation.dir) }
      }
    } finally {
      if (!published) discardPreviewGeneration(podcastDir, target.episodeArg, generation.id)
    }
  }
  const tail = String(last?.stdout ?? '').concat(String(last?.stderr ?? '')).trim().split('\n').slice(-1)[0] ?? ''
  return { status: 'PREVIEW_NOT_READY', reason: tail.slice(0, 200) }
}

async function main() {
  const target = fridayTarget(PODCAST_DIR, new Date())
  if (!target) { console.log(JSON.stringify({ status: 'NOT_DUE' })); return 0 }
  if (readCompletePreview(PODCAST_DIR, target.episodeArg)) {
    console.log(JSON.stringify({ status: 'PREVIEW_ALREADY_WRITTEN', episode: target.episodeArg })); return 0
  }
  const result = runBiaotaiPreview(PODCAST_DIR, target)
  console.log(JSON.stringify({ episode: target.episodeArg, ...result }))
  return result.status === 'PREVIEW_WRITTEN' ? 0 : 3 // 3＝資料還沒齊，下一個 tick 再試
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main()
}
