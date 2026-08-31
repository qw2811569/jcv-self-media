#!/usr/bin/env node
// 卡面 consumer gate：新 scanner 的 ④ 有公開入席時，手工 HTML 必須含推導後的揭露句。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import {
  deriveQ4Disclosure,
  findEpisodeHtmlFiles,
  htmlDisclosureText,
  q4DisclosureCoverageError,
  q4HasPublicSeats,
} from './lib/biaotai-disclosure.mjs'
import {
  findBiaotaiSelectionCardDataFiles,
  validateFormalScannerProvenance,
} from './lib/biaotai-formal-provenance.mjs'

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
const targetEpisode = epArg.toUpperCase()
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const inside = (root, target) => {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel))
}
const q4CardDataFiles = (root) => {
  const matches = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) walk(file)
      else if (entry.name === 'card-data.json') {
        const payload = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (payload?.q4_disclosure != null) matches.push(file)
      }
    }
  }
  walk(root)
  return matches
}

// 公開卡只需要讓聽眾看懂歷史成績，不必把帳本的 pending/opened 欄位逐字搬上去。
// 但精簡版仍由同一份 historical_record 機械生成；任何數字或其他 provenance 漂移照樣 fail closed。
const conciseQ4CardCopy = (historical) =>
  `④ 歷史 ${historical.opened_count} 筆：${historical.hit_count} 中、` +
  `${historical.tie_count} 平手、${historical.miss_count} 失準。`

const matchesAuthoritativeDisclosure = (actual, authoritative) => {
  if (!actual || typeof actual !== 'object' || Array.isArray(actual)) return false
  const acceptedCopies = new Set([
    authoritative.card_copy,
    conciseQ4CardCopy(authoritative.historical_record),
  ])
  if (!acceptedCopies.has(actual.card_copy)) return false
  return isDeepStrictEqual({ ...actual, card_copy: authoritative.card_copy }, authoritative)
}

try {
  if (!fs.existsSync(scanPath)) throw new Error(`找不到 ${epArg}/biaotai-scan.json`)
  const scan = JSON.parse(fs.readFileSync(scanPath, 'utf8'))
  if (!Object.hasOwn(scan, 'divergence_ranking')) {
    console.log(`PASS（不適用）: ${epArg} 是 Round 6 前的 scan，沒有 divergence_ranking`)
    process.exit(0)
  }
  const selectionCardDataFiles = findBiaotaiSelectionCardDataFiles(epDir)
  if (selectionCardDataFiles.length > 1) {
    throw new Error(
      `selection card-data carrier 必須唯一：${JSON.stringify(
        selectionCardDataFiles.map((file) => path.relative(epDir, file).split(path.sep).join('/')),
      )}`,
    )
  }
  const formalProvenance = validateFormalScannerProvenance({
    episodeDir: epDir,
    cardDataPath: selectionCardDataFiles[0],
  })
  if (formalProvenance.lane === 'thesis_led_editorial') {
    console.log(
      `PASS（不適用）: ${epArg} 走 thesis_led_editorial；` +
      '卡④是 research-role comparison，不套 formal scanner 的 Q4 歷史揭露；' +
      `provenance lane=${formalProvenance.lane}`,
    )
    process.exit(0)
  }
  if (!q4HasPublicSeats(scan)) {
    console.log(
      `PASS（不適用）: ${epArg} 的 ④ 沒有公開入席；` +
      `provenance lane=${formalProvenance.lane}`,
    )
    process.exit(0)
  }

  const asOf = scan?.metadata?.selection_week_end
  const authoritative = deriveQ4Disclosure(podcastDir, { asOf, beforeEpisode: targetEpisode })
  let disclosureCarrier = scan.q4_disclosure
  let disclosureCarrierLabel = `${epArg}/biaotai-scan.json（legacy）`
  let htmlFiles = []

  const targetLedgerPath = path.join(epDir, 'published-calls.json')
  if (fs.existsSync(targetLedgerPath)) {
    const targetLedger = JSON.parse(fs.readFileSync(targetLedgerPath, 'utf8'))
    if (String(targetLedger?.episode ?? '').toUpperCase() !== targetEpisode) {
      throw new Error(`${epArg}/published-calls.json episode 與目錄不符`)
    }
    const cardSource = String(targetLedger?.card_source ?? '').trim()
    if (cardSource) {
      const cardHtml = path.resolve(podcastDir, cardSource)
      if (!inside(epDir, cardHtml) || !fs.existsSync(cardHtml) || !fs.statSync(cardHtml).isFile()) {
        throw new Error(`canonical card_source 不在 ${epArg}/ 內或不存在：${cardSource}`)
      }
      if (!/\.html?$/i.test(cardHtml)) throw new Error(`canonical card_source 不是 HTML：${cardSource}`)
      const realEpDir = fs.realpathSync(epDir)
      if (!inside(realEpDir, fs.realpathSync(cardHtml))) {
        throw new Error(`canonical card_source 經 symlink 離開 ${epArg}/：${cardSource}`)
      }

      const cardDataPath = path.join(path.dirname(cardHtml), 'card-data.json')
      if (!fs.existsSync(cardDataPath)) throw new Error(`canonical card 缺 sibling card-data.json：${cardSource}`)
      if (!inside(realEpDir, fs.realpathSync(cardDataPath))) {
        throw new Error(`card-data.json 經 symlink 離開 ${epArg}/`)
      }
      const cardData = JSON.parse(fs.readFileSync(cardDataPath, 'utf8'))
      const q4Carriers = q4CardDataFiles(epDir)
      if (q4Carriers.length !== 1 || path.resolve(q4Carriers[0]) !== path.resolve(cardDataPath)) {
        const labels = q4Carriers.map((file) => path.relative(epDir, file).split(path.sep).join('/'))
        throw new Error(`episode 內 q4_disclosure carrier 必須唯一且是 canonical sibling：${JSON.stringify(labels)}`)
      }
      if (String(cardData?.episode ?? '').toUpperCase() !== targetEpisode) {
        throw new Error(`canonical card-data episode 與 ${targetEpisode} 不符`)
      }
      if (cardData?.generated_from?.['biaotai-scan.json'] !== sha256(scanPath)) {
        throw new Error('canonical card-data 沒有 pin current biaotai-scan.json SHA-256')
      }
      if (!cardData?.q4_disclosure || typeof cardData.q4_disclosure !== 'object' || Array.isArray(cardData.q4_disclosure)) {
        throw new Error('canonical card-data 缺 q4_disclosure；不得 fallback 到 selection-time scan')
      }
      disclosureCarrier = cardData.q4_disclosure
      disclosureCarrierLabel = path.relative(podcastDir, cardDataPath).split(path.sep).join('/')
      htmlFiles = [cardHtml]
    }
  }

  if (!matchesAuthoritativeDisclosure(disclosureCarrier, authoritative)) {
    const actual = disclosureCarrier?.historical_record ?? null
    const expected = authoritative.historical_record
    throw new Error(
      `④ disclosure snapshot 已過期（carrier=${disclosureCarrierLabel}；as_of=${asOf}；before_episode=${targetEpisode}）：` +
      `actual=${JSON.stringify(actual)}；ledger=${JSON.stringify(expected)}`,
    )
  }

  if (!htmlFiles.length) htmlFiles = fs.existsSync(epDir) ? findEpisodeHtmlFiles(epDir) : []
  if (!htmlFiles.length) throw new Error(`④ 有入席，但 ${epArg} 找不到卡 HTML`)
  const texts = htmlFiles.map((file) => htmlDisclosureText(fs.readFileSync(file, 'utf8')))
  const error = q4DisclosureCoverageError({ ...scan, q4_disclosure: disclosureCarrier }, texts)
  if (error) throw new Error(error)
  console.log(
    `PASS: ④ 有入席，${disclosureCarrierLabel} 與 canonical HTML disclosure 都符合 prior-ledger authority；` +
    `provenance lane=${formalProvenance.lane}`,
  )
} catch (error) {
  console.error(`FAIL: ${error.message}`)
  process.exit(1)
}
