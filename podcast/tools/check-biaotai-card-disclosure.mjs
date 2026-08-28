#!/usr/bin/env node
// 卡面 consumer gate：新 scanner 的 ④ 有公開入席時，手工 HTML 必須含推導後的揭露句。
import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import {
  deriveQ4Disclosure,
  findEpisodeHtmlFiles,
  htmlDisclosureText,
  q4DisclosureCoverageError,
  q4HasPublicSeats,
} from './lib/biaotai-disclosure.mjs'

const epArg = process.argv[2]
if (!epArg) {
  console.error('用法：node tools/check-biaotai-card-disclosure.mjs ep44 [--podcast-dir <path>]')
  process.exit(2)
}
const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const optionIndex = process.argv.indexOf('--podcast-dir')
const podcastDir = optionIndex === -1
  ? path.resolve(toolsDir, '..')
  : path.resolve(process.argv[optionIndex + 1])
const epDir = path.join(podcastDir, epArg)
const scanPath = path.join(epDir, 'biaotai-scan.json')

try {
  if (!fs.existsSync(scanPath)) throw new Error(`找不到 ${epArg}/biaotai-scan.json`)
  const scan = JSON.parse(fs.readFileSync(scanPath, 'utf8'))
  if (!Object.hasOwn(scan, 'divergence_ranking')) {
    console.log(`PASS（不適用）: ${epArg} 是 Round 6 前的 scan，沒有 divergence_ranking`)
    process.exit(0)
  }
  if (!q4HasPublicSeats(scan)) {
    console.log(`PASS（不適用）: ${epArg} 的 ④ 沒有公開入席`)
    process.exit(0)
  }

  const asOf = scan?.metadata?.selection_week_end
  const authoritative = deriveQ4Disclosure(podcastDir, { asOf })
  if (!isDeepStrictEqual(scan.q4_disclosure, authoritative)) {
    const actual = scan?.q4_disclosure?.historical_record ?? null
    const expected = authoritative.historical_record
    throw new Error(
      `④ disclosure snapshot 已過期（as_of=${asOf}）：` +
      `scan=${JSON.stringify(actual)}；ledger=${JSON.stringify(expected)}`,
    )
  }

  const htmlFiles = fs.existsSync(epDir) ? findEpisodeHtmlFiles(epDir) : []
  if (!htmlFiles.length) throw new Error(`④ 有入席，但 ${epArg} 找不到卡 HTML`)
  const texts = htmlFiles.map((file) => htmlDisclosureText(fs.readFileSync(file, 'utf8')))
  const error = q4DisclosureCoverageError(scan, texts)
  if (error) throw new Error(error)
  console.log(`PASS: ④ 有入席，${htmlFiles.length} 份卡 HTML 至少一份含 disclosure 段`)
} catch (error) {
  console.error(`FAIL: ${error.message}`)
  process.exit(1)
}
