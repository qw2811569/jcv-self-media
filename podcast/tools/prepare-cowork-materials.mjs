#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseDisclosureLedger, resolveMarkers } from './lib/disclosure-ledger.mjs'
import { assertIsolatedReplayRoot, requireExplicitReplayMode } from './check-replay-isolation.mjs'
import { findCurriculumWeek, loadCurriculum, resolveCurriculumValuationScopes, stampDate } from './check-industry-map-curriculum.mjs'

const DEFAULT_ROOT = path.resolve(import.meta.dirname, '..')
// 台股財務 collector 只吃四碼上市櫃代號。海外同業（AMKR、MU、000660.KS…）不是髒資料，
// 是這條產業鏈真的有的角色；把它們丟掉會讓「同層比較」少一半，當成台股送進 TaiwanStock API 則直接炸。
const TW_TICKER = /^\d{4}$/u
const SERIES_STATE_REL = 'data/industry-map-series-state.json'
const CURRICULUM_REL = 'data/industry-map-curriculum.json'
const VALUATION_REL = '產業地圖/data/valuation.json'
const SOURCE_FREEZE_NAME = 'source-freeze.json'

// 主筆一旦開始消費研究 brief，後到的盤後重跑不得覆寫同一集的研究原料。
// 這不是 writer guard：盤後 producer 不一定會拿那把鎖，所以用留在 episode/cowork
// 的 durable receipt 作為跨 lane 的 fail-closed 邊界；要重開新研究截點必須由 Code
// 明確移除並留下 review 紀錄，不能靠下一輪自動覆蓋。
export function assertResearchSourcesWritable({ podcastRoot = DEFAULT_ROOT, episodeArg } = {}) {
  const root = path.resolve(podcastRoot)
  const relative = `${episodeArg}/cowork/${SOURCE_FREEZE_NAME}`
  const target = path.join(root, relative)
  if (!fs.existsSync(target)) return { frozen: false, path: relative }
  let receipt
  try { receipt = JSON.parse(fs.readFileSync(target, 'utf8')) } catch (error) {
    throw new Error(`SOURCE_FREEZE_BLOCKED ${relative} 無法解析：${error.message}`)
  }
  if (receipt?.schema_version !== 'podcast-source-freeze/v1' || receipt.episode !== episodeArg) {
    throw new Error(`SOURCE_FREEZE_BLOCKED ${relative} 不是可辨識的 ${episodeArg} 凍結收據`)
  }
  throw new Error(
    `SOURCE_FREEZE_BLOCKED ${episodeArg} 已由主筆消費研究 brief（${String(receipt.created_at ?? 'unknown')}）；`
    + '保留現有原料，不重抓、不覆寫，需 Code 明確開新截點',
  )
}

function readSource(root, relative) {
  if (typeof relative !== 'string' || path.isAbsolute(relative) || relative.includes('\\') ||
      relative.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error(`研究來源不是 canonical relative path：${relative}`)
  }
  let current = root
  for (const part of relative.split('/')) {
    current = path.join(current, part)
    if (fs.lstatSync(current).isSymbolicLink()) throw new Error(`研究來源不得為 symlink：${relative}`)
  }
  const bytes = fs.readFileSync(current)
  return {
    value: JSON.parse(bytes),
    receipt: { path: relative, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length },
  }
}

// 當週機械課綱的研究名單：同層席位（chain 檔）＋本週估值範圍（valuation.json）。
// 這一段不論有沒有既有候選池都要跑：候選池是「選股研究」的產物，課綱是「這週要教什麼」，
// 兩者不是同一件事。只走其中一支，當週同業就會整批消失。
function resolveLessonPeers({ root, episodeArg, airDate, add, addExternal, sources }) {
  const state = readSource(root, SERIES_STATE_REL)
  const lessons = (state.value.episodes ?? []).filter((item) => item.episode === episodeArg)
  if (lessons.length !== 1) throw new Error('本集產業進度缺唯一 series entry，不能猜下一堂')
  const lesson = lessons[0]
  if (lesson.air_date !== airDate) {
    throw new Error(`本集產業進度 air_date=${String(lesson.air_date)} 與 registry ${stampDate(airDate)} 不符`)
  }
  sources.push(state.receipt)

  const season = loadCurriculum({ podcastDir: root })
  const week = findCurriculumWeek(season, airDate)
  if (!week) throw new Error(`25 週課表沒有 ${stampDate(airDate)} 這一週；先補課表，不得憑 state 猜本週研究名單`)
  if (lesson.chain_id !== week.chain_id) {
    throw new Error(`本集產業進度 chain_id=${String(lesson.chain_id)} 與課表 W${String(week.week).padStart(2, '0')} 的 ${String(week.chain_id)} 不符`)
  }
  sources.push(readSource(root, CURRICULUM_REL).receipt)

  // 支線／跨鏈／復盤／學員動手課沒有 reviewed chain 檔。缺就是缺，不借別條鏈的教材頂替，
  // 也不因此讓整條供料 throw——這些週次的研究名單改由本週估值範圍提供。
  if (week.chain_id === null) {
    if (lesson.chain_ref !== null) {
      throw new Error(`課表 W${String(week.week).padStart(2, '0')} 沒有 reviewed chain 檔，本集 chain_ref 必須是 null，不得借別條鏈的教材身分`)
    }
  } else {
    if (!lesson.chain_ref) throw new Error('本集產業進度缺 chain_ref，不能猜下一堂')
    const chain = readSource(root, lesson.chain_ref.path)
    if (chain.receipt.sha256 !== lesson.chain_ref.sha256) throw new Error('本集產業 chain SHA 漂移')
    sources.push(chain.receipt)
    const sourceById = new Map((chain.value.sources ?? []).map((source) => [source.id, source]))
    for (const member of chain.value.competition?.members ?? []) {
      if (TW_TICKER.test(String(member.ticker ?? ''))) {
        add(member.ticker, 'industry_peer')
        continue
      }
      addExternal({
        ticker: member.ticker,
        name: member.name ?? null,
        membership: 'industry_peer',
        research_refs: (member.source_ids ?? []).map((id) => sourceById.get(id)).filter(Boolean),
        gaps: ['台股財務 collector 只收四碼上市櫃代號：本檔的財務／行情不從 TaiwanStock API 取，也不從持倉推導；'
          + '要用數字請讀 official IR 原件，或依專案 fetch-us-market.py 的 expect／date gate 另抓。'],
      })
    }
  }

  const valuation = readSource(root, VALUATION_REL)
  sources.push(valuation.receipt)
  const valuationScopes = resolveCurriculumValuationScopes(season, week)
  for (const company of valuation.value.companies ?? []) {
    if (!(company.chains ?? []).some((label) => valuationScopes.includes(label))) continue
    if (TW_TICKER.test(String(company.ticker ?? ''))) {
      add(company.ticker, 'valuation_scope')
      continue
    }
    addExternal({
      ticker: company.ticker,
      name: company.name ?? null,
      membership: 'valuation_scope',
      research_refs: [],
      gaps: [`${VALUATION_REL} status=${String(company.status)}${company.pending_reason ? `：${company.pending_reason}` : ''}`],
    })
  }
  return week
}

export function resolveMaterialCandidates({ podcastRoot = DEFAULT_ROOT, episodeArg }) {
  if (!/^ep[1-9][0-9]*$/u.test(episodeArg)) throw new Error('episode 必須為 ep<N>')
  const root = path.resolve(podcastRoot)
  const { value: registry, receipt: registryReceipt } = readSource(root, 'episode-registry.json')
  const entry = registry.episodes?.[episodeArg]
  if (!entry || !['wed', 'fri'].includes(entry.slot_type)) throw new Error('registry 缺有效 episode/slot')
  const sources = [registryReceipt]
  const selected = new Map()
  const add = (id, membership) => {
    if (typeof id !== 'string' || !TW_TICKER.test(id)) throw new Error(`候選股票代號不合法：${id}`)
    if (!selected.has(id)) selected.set(id, [])
    if (!selected.get(id).includes(membership)) selected.get(id).push(membership)
  }
  const externals = new Map()
  const addExternal = ({ ticker, name, membership, research_refs = [], gaps = [] }) => {
    const code = String(ticker ?? '').trim()
    if (!code) throw new Error('海外同業缺代號，不得靜默丟掉')
    if (TW_TICKER.test(code)) throw new Error(`${code} 是四碼台股，不該走海外參照支線`)
    const record = externals.get(code) ?? { ticker: code, name: null, membership: [], research_refs: [], gaps: [] }
    if (name && !record.name) record.name = name
    if (!record.membership.includes(membership)) record.membership.push(membership)
    for (const ref of research_refs) {
      if (!record.research_refs.some((existing) => existing.id === ref.id)) record.research_refs.push(ref)
    }
    for (const gap of gaps) if (!record.gaps.includes(gap)) record.gaps.push(gap)
    externals.set(code, record)
  }
  const coverageParts = []

  const universePath = `${episodeArg}/research-mainline-candidate-universe-${entry.air_date}.json`
  const hasUniverse = fs.existsSync(path.join(root, universePath))
  if (hasUniverse) {
    const universe = readSource(root, universePath)
    if (universe.value.episode !== episodeArg || universe.value.selection_date !== entry.air_date ||
        !Array.isArray(universe.value.candidates) || !universe.value.candidates.length) {
      throw new Error('current candidate universe 身分或候選不合法')
    }
    sources.push(universe.receipt)
    for (const candidate of universe.value.candidates) add(candidate.stock_id, `current_universe:${candidate.disposition}`)
    coverageParts.push('本期研究候選池全數，包含同業及未選入案例；不是全市場選股排名。')
  }

  if (entry.slot_type === 'wed') {
    // 週三一律要有 intake：tracking_universe 住在那裡，少了它「追蹤中」那批會整批消失。
    const bases = ['preclose', 'late-start'].map((phase) => `${episodeArg}/editorial-intake.${phase}.json`)
      .filter((relative) => fs.existsSync(path.join(root, relative)))
    if (bases.length !== 1) throw new Error('候選原料必須有唯一 preclose 或 late-start intake')
    const intake = readSource(root, bases[0])
    sources.push(intake.receipt)
    resolveLessonPeers({ root, episodeArg, airDate: entry.air_date, add, addExternal, sources })
    const ledger = readSource(root, 'holdings-disclosure-ledger.json')
    sources.push(ledger.receipt)
    for (const [code, marker] of resolveMarkers(parseDisclosureLedger(ledger.value), entry.air_date)) {
      if (marker === '持倉') add(code, 'ledger_holding')
    }
    for (const stock of intake.value.tracking_universe ?? []) add(stock.stock_id, 'tracking_universe')
    coverageParts.push('本集機械課綱的同層席位與本週估值範圍、持倉揭露與追蹤池的聯集；'
      + '這是研究原料，教學順序與持倉身分都不當作買進訊號，也不改寫正式選股池。')
    if (externals.size) {
      coverageParts.push(`本週同層含海外角色 ${[...externals.keys()].join('、')}：`
        + '保留在 external_peers，附官方研究來源與缺口，不進台股財務 collector，也不當台股。')
    }
  } else if (!hasUniverse) {
    const bases = ['preclose', 'late-start'].map((phase) => `${episodeArg}/editorial-intake.${phase}.json`)
      .filter((relative) => fs.existsSync(path.join(root, relative)))
    if (bases.length !== 1) throw new Error('候選原料必須有唯一 preclose 或 late-start intake')
    const intake = readSource(root, bases[0])
    sources.push(intake.receipt)
    for (const candidate of intake.value.candidate_union ?? []) {
      add(candidate.stock_id, 'intake_candidate_union')
    }
    for (const lane of ['top', 'bottom']) {
      for (const candidate of intake.value.market_candidates?.[lane] ?? []) add(candidate.stock_id, `intake_${lane}`)
    }
    for (const stock of intake.value.tracking_universe ?? []) add(stock.stock_id, 'tracking_universe')
    coverageParts.push('尚無本期研究池：準備完整 intake 候選聯集（含法說事件、强弱樣本與追蹤池）的財務；'
      + '這份研究原料不是四象限預測，也不是全市場窮盡。')
  }

  const requestedPath = `${episodeArg}/editorial-intake-sources/research/material-coverage.json`
  if (fs.existsSync(path.join(root, requestedPath))) {
    const requested = readSource(root, requestedPath)
    if (requested.value.episode !== episodeArg || !Array.isArray(requested.value.additional_companies)) {
      throw new Error('研究補件範圍身分不符')
    }
    sources.push(requested.receipt)
    for (const company of requested.value.additional_companies) add(company.stock_id, `research_peer:${company.group}`)
    coverageParts.push('另含本集研究者明列的同業／持倉／原預測對照，補件名單不改寫正式選股池。')
  }
  if (!selected.size) throw new Error('沒有可產製的候選，不能交空表')
  // 候選代碼沒變，收盤後事件／財務可能已更新；快取也要綁這次研究截點。
  for (const phase of ['preclose', 'late-start', 'postclose-delta']) {
    const relative = `${episodeArg}/editorial-intake.${phase}.json`
    if (!sources.some((ref) => ref.path === relative) && fs.existsSync(path.join(root, relative))) {
      sources.push(readSource(root, relative).receipt)
    }
  }
  return {
    episodeArg, asOfDate: entry.air_date,
    stockIds: [...selected.keys()].sort(),
    coverage: coverageParts.join(''),
    membership: Object.fromEntries(selected),
    externalPeers: [...externals.values()].sort((a, b) => a.ticker.localeCompare(b.ticker)),
    sourceRefs: sources,
  }
}

export function resolveMaterialDocuments({ podcastRoot = DEFAULT_ROOT, selection }) {
  const root = path.resolve(podcastRoot)
  const ids = new Set(selection.stockIds)
  const byFile = new Map()
  // 文件網址不猜：用 MOPS 已公布的 filename 與同站官方下載表單。
  for (const ref of selection.sourceRefs.filter((r) => /editorial-intake\./u.test(r.path))) {
    const intake = readSource(root, ref.path).value
    const nested = intake.current_source_receipts ?? intake.source_receipts ?? []
    for (const source of nested.filter((r) => /^mops_conferences_/u.test(r.id ?? ''))) {
      const raw = readSource(root, source.path)
      if (raw.receipt.sha256 !== source.sha256) throw new Error('MOPS 文件名來源 SHA 漂移')
      for (const event of raw.value.events ?? []) {
        if (!ids.has(event.stock_id)) continue
        const files = event.presentation_files_zh?.length ? event.presentation_files_zh : event.presentation_files_en ?? []
        for (const filename of files) {
          if (!/^\d{12}[ME]\d{3}\.(?:pdf|ppt|pptx)$/u.test(filename) || !filename.startsWith(event.stock_id)) throw new Error('MOPS 文件名與公司不符')
          if (byFile.has(filename)) continue
          byFile.set(filename, {
            stock_id: event.stock_id, title: `${event.name} MOPS 法說簡報 ${filename}`,
            url: 'https://mopsov.twse.com.tw/server-java/FileDownLoad', mops_filename: filename,
            roster_ref: raw.receipt,
          })
        }
      }
    }
  }
  return [...byFile.values()].sort((a, b) => a.mops_filename.localeCompare(b.mops_filename))
}

export async function prepareCoworkMaterials({ podcastRoot = DEFAULT_ROOT, episodeArg, collect, collectDocuments, collectNews, fetchedAt = new Date().toISOString(), replay = false } = {}) {
  requireExplicitReplayMode(podcastRoot, replay)
  if (replay) assertIsolatedReplayRoot({ podcastDir: podcastRoot, episodeArg })
  // replay fixture 也要遵守同一條消費後不可覆寫規則；只有隔離 root 並由測試明示
  // 移除 receipt 才能重建，避免 replay 變成正式原料的繞道。
  assertResearchSourcesWritable({ podcastRoot, episodeArg })
  const selection = resolveMaterialCandidates({ podcastRoot, episodeArg })
  const producer = collect ?? (await import('./collect-candidate-financials.mjs')).collectCandidateFinancials
  const { confirmedDualMarketClosure } = await import('./lib/market-closure.mjs')
  const result = await producer({
    podcastRoot: path.resolve(podcastRoot), episodeArg,
    asOfDate: selection.asOfDate, stockIds: selection.stockIds, fetchedAt, write: true,
    // 休市錄音日遇 MOPS 單季端點整批 307：保留月營收／累計季報，
    // 單季逐檔標缺，不把缺件假作 complete；一般交易日仍照原政策熔斷。
    allowSystemicGap: Boolean(confirmedDualMarketClosure(selection.asOfDate)),
    // 海外同業一路帶到 collector 的 selectionContext：它不進 stockIds，但必須留在原料裡，
    // 否則「同層有誰」在下游只剩台股，海外角色會靜默消失。
    selectionContext: {
      coverage: selection.coverage,
      membership: selection.membership,
      external_peers: selection.externalPeers ?? [],
      source_refs: selection.sourceRefs,
    },
  })
  const documentSources = resolveMaterialDocuments({ podcastRoot, selection })
  let marketResult = null
  if (fs.existsSync(path.join(podcastRoot, 'data/sector-taxonomy.json'))) {
    const { collectResearchMarketHistory, buildResearchMarketHistory } = await import('./build-research-market-history.mjs')
    await collectResearchMarketHistory({ podcastRoot, episodeArg, asOfDate: selection.asOfDate, stockIds: selection.stockIds })
    marketResult = buildResearchMarketHistory({ podcastRoot, episodeArg, asOfDate: selection.asOfDate, stockIds: selection.stockIds })
  }
  let documentResult = null
  if (documentSources.length) {
    const documentProducer = collectDocuments ?? (await import('./collect-research-documents.mjs')).collectResearchDocuments
    documentResult = await documentProducer({
      podcastRoot, episodeArg, asOfDate: selection.asOfDate, sources: documentSources,
      selectionContext: { coverage: '本期已綁定 MOPS 名冊中研究對象的所有已登錄中文簡報（無中文時用英文）；保留同公司不同場次，供增量比對，並非完整歷年法說。', source_refs: selection.sourceRefs },
    })
  }
  let newsResult = null
  if (replay || Number(episodeArg.slice(2)) >= 53) {
    const newsProducer = collectNews ?? (await import('./collect-research-news.mjs')).collectResearchNews
    newsResult = await newsProducer({
      podcastRoot, episodeArg, asOfDate: selection.asOfDate, stockIds: selection.stockIds, fetchedAt,
      selectionContext: {
        coverage: selection.coverage,
        external_peers: selection.externalPeers ?? [],
        source_refs: selection.sourceRefs,
      },
    })
  }
  return { ...result, selection, documentResult, marketResult, newsResult }
}

// 供料成功與逐檔財務完整是兩件事；只報 manifest 已記錄的覆蓋，不改凍結來源。
export function formatFinancialCoverageSummary(manifest) {
  if (!Array.isArray(manifest?.candidates) || manifest.candidates.length === 0) {
    return 'FINANCIAL_COVERAGE unknown；缺少候選覆蓋資料，未宣稱財務完整。'
  }
  const candidates = manifest.candidates
  const complete = candidates.filter(candidate => candidate?.complete === true
    && Array.isArray(candidate.gaps) && candidate.gaps.length === 0).length
  const exhaustedIds = [...new Set(candidates.filter(candidate => Array.isArray(candidate?.gaps)
    && candidate.gaps.some(gap => gap?.field === 'mops_income_statement' && gap.reason === 'MOPS_TRANSPORT_EXHAUSTED'))
    .map(candidate => String(candidate.stock_id ?? 'unknown')))].sort()
  const cache = manifest.cache?.hit === true ? 'reused' : 'fresh'
  return `FINANCIAL_COVERAGE 財務完整=${complete}/${candidates.length} MOPS耗盡=${exhaustedIds.length}`
    + ` 股號=${exhaustedIds.join(',') || '無'} cache=${cache}`
    + '；僅供研究交付，不代表所有候選財務已齊。'
}

async function main() {
  let episodeArg
  let podcastRoot = DEFAULT_ROOT
  let replay = false
  const args = process.argv.slice(2)
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--replay') { if (replay) throw Error('duplicate --replay'); replay = true; continue }
    if (!['--episode', '--podcast-dir', '--write'].includes(args[i])) throw new Error(`未知參數 ${args[i]}`)
    if (args[i] === '--write') continue
    const value = args[++i]
    if (!value || value.startsWith('--')) throw new Error('參數缺值')
    if (args[i - 1] === '--episode') episodeArg = value
    else podcastRoot = path.resolve(value)
  }
  const { selection, manifest, manifestPath, newsResult } = await prepareCoworkMaterials({ podcastRoot, episodeArg, replay })
  console.log(`COWORK_MATERIALS_COLLECTED ${episodeArg} candidates=${selection.stockIds.length} path=${manifestPath}`)
  console.log(formatFinancialCoverageSummary(manifest))
  if (selection.externalPeers?.length) {
    console.log(`EXTERNAL_PEERS ${selection.externalPeers.map((peer) => `${peer.ticker}${peer.name ? `(${peer.name})` : ''}`).join(' ')}`
      + '；海外同業保留官方研究參照與缺口，不進台股財務 collector')
  }
  if (newsResult) {
    const news = newsResult.manifest
    const status = news.gaps.length || news.has_data_quality_gap ? 'NEWS_GAPS' : news.articles.length ? 'NEWS_DISCOVERY' : 'NEWS_EMPTY'
    console.log(`${status} articles=${news.articles.length} gaps=${news.gaps.length} path=${newsResult.manifestPath}; RSS 僅為研究線索，完整觀點由研究者補讀原文`)
  }
  console.log(selection.coverage)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`COWORK_MATERIALS_BLOCKED ${error.message}`); process.exitCode = 1 })
}
