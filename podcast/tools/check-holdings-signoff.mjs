#!/usr/bin/env node
// check-holdings-signoff.mjs — 持倉段的人工簽核 receipt（R25 Codex P0-9／P0-10）
//
// 爆炸鏈（Codex R25）：研究候選、現股、權證、已賣／剩餘部位混在一起 →
// 候選被講成已買、部分出場被講成全出 → **聽眾收到錯誤的利益揭露**。
//
// Calibrate 實測：持倉**零結構化 artifact**，只存在於 draft.md 的散文裡——
// 它們本來就沒有分開的地方可以混。
//
// Qwen R26 判「傷害是 P0 但可控性極低，唯一 control 是人工 sign-off，不能機械化」。
// 對，機器不知道你到底買了沒。但**「不能機械化」不等於「不留紀錄」**：
//   機器能驗的：簽核有沒有綁到「現在這一版持倉段」、段內每個代號有沒有被登記、
//               每筆有沒有標清楚是現股／權證／研究候選、持有／已出場
//   機器驗不了的：那些登記是不是真的（只有本人知道）
//
// EP47 前只有「簽核綁持倉段指紋＋四碼 coverage」的 legacy 模式。
// EP48 起 expected 必須先由本人／證據建立在獨立的 holdings-disclosure-contract.json，
// 再與 draft 的 holdings:claim anchors、具名 review receipt 做雙向 exact equality。
// 公司名掃描只作 actual-surface lint，絕不反過來替 contract 產 expected。
// 段外改動不失效——否則每次修稿都要重簽，那是誤擋，人就學會無腦重簽。
//
// 用法：
//   node tools/check-holdings-signoff.mjs ep42
//   node tools/check-holdings-signoff.mjs --dir <path> [--print-hash]
//   node tools/check-holdings-signoff.mjs ep42 --sign 奎叔
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : d }
const epArg = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null
const dir = arg('--dir', epArg ? path.join(podcastDir, epArg) : null)
if (!dir) { console.error('用法：node tools/check-holdings-signoff.mjs ep42｜--dir <path>'); process.exit(2) }
if (!fs.existsSync(dir)) { console.error(`找不到 ${dir}`); process.exit(2) }

const draftPath = path.join(dir, 'draft.md')
if (!fs.existsSync(draftPath)) {
  console.log('沒有 draft.md — 持倉簽核不適用')
  process.exit(0)
}
const draft = fs.readFileSync(draftPath, 'utf8')

// 持倉段用明確標記界定。沒有標記就找不到段——那本身要說清楚，不是靜默略過。
const SECTION = /<!--\s*holdings:start\s*-->([\s\S]*?)<!--\s*holdings:end\s*-->/
const m = draft.match(SECTION)
if (!m) {
  // 稿裡有講持倉但沒標記段落，跟「這集不談持倉」是兩件事
  //
  // 但偵測前要先扣掉固定收尾詞：check-ep-deliverables 強制每一集收尾寫
  // 「祝大家買進就漲停，賣出就跌停」，那句必然含「買進」。不扣掉的話，
  // 一個 gate 要求你寫的字會讓另一個 gate 判你違規——任何沒有持倉段的集數
  // 都會被誤報卡死（EP44 實例）。扣的是那一整行，不是「買進」兩個字，
  // 所以正文裡真的講「買進成本」「買進部位」仍然抓得到。
  const OUTRO_LINE = /^韭菜之聲[，,]\s*祝大家買進就漲停[，,]\s*賣出就跌停[。.]?\s*我是奎叔[，,]\s*(?:下)?星期[三五]見[。.]?$/gm
  const scanText = draft.replace(OUTRO_LINE, '')
  const mentions = /持倉|部位|成本|出場|買進|抱著/.test(scanText)
  if (mentions) {
    console.error('❌ 稿裡提到持倉相關字眼，但沒有 <!-- holdings:start/end --> 標記')
    console.error('   沒有界定的段就無法綁簽核——研究候選、現股、權證、已出場會混在散文裡（Codex R25 P0-9）')
    process.exit(1)
  }
  console.log('沒有持倉段 — 不適用')
  process.exit(0)
}
const section = m[1]
const sectionSha = crypto.createHash('sha256').update(section.trim()).digest('hex')

if (process.argv.includes('--print-hash')) {
  console.log(`section_sha256=${sectionSha}`)
  process.exit(0)
}

const receiptPath = path.join(dir, 'holdings-signoff.json')
const signBy = arg('--sign')
const episodeNumber = Number((epArg ?? path.basename(dir)).match(/ep(\d+)/i)?.[1] ?? 0)
const NAME_COVERAGE_SINCE_EPISODE = 48
const normalizeName = (value) => String(value ?? '').normalize('NFKC').replace(/\*/g, '').trim()
const aliasesForName = (value) => {
  const canonical = normalizeName(value)
  return [...new Set([canonical, canonical.replace(/-KY$/i, '')].filter((name) => name.length >= 2))]
}
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const findOccurrences = (text, alias) => {
  if (/^[\x00-\x7f]+$/.test(alias)) {
    const pattern = new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(alias)}(?![A-Za-z0-9])`, 'giu')
    return [...text.matchAll(pattern)].map((match) => match.index)
  }
  const indexes = []
  let start = 0
  while ((start = text.indexOf(alias, start)) !== -1) {
    indexes.push(start)
    start += alias.length
  }
  return indexes
}

const populationErrors = []
const universe = []
if (episodeNumber >= NAME_COVERAGE_SINCE_EPISODE) {
  const scanPath = path.join(dir, 'biaotai-scan.json')
  const stockNamesPath = path.join(podcastDir, 'data', 'stock-names.json')
  try {
    if (fs.existsSync(scanPath)) {
      const scan = JSON.parse(fs.readFileSync(scanPath, 'utf8'))
      if (!Array.isArray(scan.evidence) || !scan.evidence.length) {
        populationErrors.push('biaotai-scan.json.evidence 必須是非空官方 universe；空 universe 不能拿來證明沒有個股')
      } else {
        for (const item of scan.evidence) {
          if (/^[1-9]\d{3}$/.test(String(item?.stock_id ?? '')) && normalizeName(item?.name)) {
            universe.push({ code: String(item.stock_id), name: normalizeName(item.name) })
          }
        }
      }
    } else if (fs.existsSync(stockNamesPath)) {
      const names = JSON.parse(fs.readFileSync(stockNamesPath, 'utf8'))
      for (const [code, item] of Object.entries(names)) {
        if (/^[1-9]\d{3}$/.test(code) && normalizeName(item?.name)) {
          universe.push({ code, name: normalizeName(item.name) })
        }
      }
    } else {
      populationErrors.push('EP48 起持倉 entity coverage 缺 biaotai-scan.json，且找不到 data/stock-names.json fallback')
    }
  } catch (error) {
    populationErrors.push(`個股 universe 讀取失敗：${error.message}`)
  }
  if (!universe.length && !populationErrors.length) {
    populationErrors.push('個股 universe 解析後是空集合')
  }
}

const normalizedSection = section.normalize('NFKC')
const explicitCodes = [...new Set(normalizedSection.match(/\b(?:[1-9]\d{3}|\d{6})\b/g) ?? [])]
const universeByCode = new Map(universe.map((item) => [item.code, item]))
const subjectsByCode = new Map()
for (const code of explicitCodes) {
  // 四碼年份等一般數字只有出現在官方 universe 才算個股；六碼保留為商品代號候選。
  if (code.length === 4 && !universeByCode.has(code) && episodeNumber >= NAME_COVERAGE_SINCE_EPISODE) continue
  const item = universeByCode.get(code)
  subjectsByCode.set(code, {
    code,
    name: item?.name ?? '',
    aliases: item ? aliasesForName(item.name) : [],
    matched_by: 'code',
    index: normalizedSection.indexOf(code),
  })
}

if (episodeNumber >= NAME_COVERAGE_SINCE_EPISODE && universe.length) {
  const entriesByAlias = new Map()
  for (const item of universe) {
    for (const alias of aliasesForName(item.name)) {
      if (!entriesByAlias.has(alias)) entriesByAlias.set(alias, [])
      entriesByAlias.get(alias).push(item)
    }
  }
  const occupied = []
  for (const [alias, candidates] of [...entriesByAlias].sort(([a], [b]) => b.length - a.length || a.localeCompare(b))) {
    for (const index of findOccurrences(normalizedSection, alias)) {
      const end = index + alias.length
      if (occupied.some(([left, right]) => index >= left && end <= right)) continue
      occupied.push([index, end])
      const uniqueCandidates = [...new Map(candidates.map((item) => [item.code, item])).values()]
      const explicitMatches = uniqueCandidates.filter((item) => explicitCodes.includes(item.code))
      const resolved = uniqueCandidates.length === 1 ? uniqueCandidates[0]
        : explicitMatches.length === 1 ? explicitMatches[0]
          : null
      if (!resolved) {
        populationErrors.push(`公司名「${alias}」對應多個代號（${uniqueCandidates.map((item) => item.code).join('、')}），段內未用代號消歧`)
        continue
      }
      const prior = subjectsByCode.get(resolved.code)
      subjectsByCode.set(resolved.code, {
        code: resolved.code,
        name: resolved.name,
        aliases: aliasesForName(resolved.name),
        matched_by: prior ? 'code+name' : 'name',
        index: Math.min(prior?.index ?? Infinity, index),
      })
    }
  }
}

const actualSubjects = [...subjectsByCode.values()].sort((a, b) => a.index - b.index || a.code.localeCompare(b.code))

const positionMatchesSubject = (position, subject) => {
  if (String(position?.code ?? '').trim() === subject.code) return true
  const positionName = normalizeName(position?.name)
  return subject.aliases.some((alias) => positionName === alias || positionName.startsWith(alias))
}

const nowStamp = () => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Taipei',
  dateStyle: 'short',
  timeStyle: 'medium',
}).format(new Date())
const isObject = (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const exactKeys = (value, expected, label, errors) => {
  if (!isObject(value)) {
    errors.push(`${label} 必須是 object`)
    return false
  }
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
    errors.push(`${label} 欄位必須精確為 ${wanted.join('/')}（收到 ${actual.join('/') || '空'}）`)
    return false
  }
  return true
}
const printFailure = (errors) => {
  console.error(`\n❌ ${errors.length} 項：`)
  for (const error of errors) console.error(`   ${error}`)
  console.error('\nFAIL: 持倉段未經確認，不得錄音／交付')
  process.exit(1)
}

const discoverTranscriptRels = (root, errors) => {
  const out = []
  const visit = (current, prefix = '') => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(current, entry.name)
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isSymbolicLink()) {
        errors.push(`final transcript discovery 不接受 symlink：${rel}`)
      } else if (entry.isDirectory()) {
        visit(abs, rel)
      } else if (entry.isFile()) {
        const base = path.basename(rel)
        if (/\.srt$/iu.test(base) || (/(?:逐字稿|transcript|字幕)/iu.test(base) && /\.(?:md|txt)$/iu.test(base))) out.push(rel)
      }
    }
  }
  visit(root)
  return out
}

// EP48 起 expected population 必須來自 draft 之外的具名 contract。
// 名稱掃描只當 actual-surface lint；不得再拿 actual prose 自己生成 expected。
if (episodeNumber >= NAME_COVERAGE_SINCE_EPISODE) {
  const errors = [...populationErrors]
  const contractPath = path.join(dir, 'holdings-disclosure-contract.json')
  let contract = null
  let contractRaw = null
  if (!fs.existsSync(contractPath)) {
    errors.push('缺 holdings-disclosure-contract.json — expected claims 不得從被審 draft／receipt 自己推導')
  } else {
    try {
      contractRaw = fs.readFileSync(contractPath)
      contract = JSON.parse(contractRaw.toString('utf8'))
    } catch (error) {
      errors.push(`holdings-disclosure-contract.json 讀取失敗：${error.message}`)
    }
  }

  const claims = Array.isArray(contract?.claims) ? contract.claims : []
  const contractIds = []
  const contractIssuerCodes = new Set()
  const contractInstrumentCodes = new Set()
  if (contract && exactKeys(contract, [
    'schema_version', 'episode', 'scope', 'declared_by', 'declared_at', 'claims', 'no_disclosures',
  ], 'holdings-disclosure-contract', errors)) {
    if (contract.schema_version !== 'holdings-disclosure/v1') errors.push('contract.schema_version 必須是 holdings-disclosure/v1')
    if (contract.episode !== `EP${episodeNumber}`) errors.push(`contract.episode 必須是 EP${episodeNumber}`)
    if (contract.scope !== 'episode_disclosures') errors.push('contract.scope 必須是 episode_disclosures（不是完整私人帳戶）')
    if (!String(contract.declared_by ?? '').trim()) errors.push('contract.declared_by 是空的')
    if (!String(contract.declared_at ?? '').trim()) errors.push('contract.declared_at 是空的')
    if (!Array.isArray(contract.claims)) errors.push('contract.claims 必須是陣列')
    const allowedKinds = new Set(['equity', 'warrant', 'research_candidate'])
    const allowedStates = new Set(['holding', 'partial_exit', 'exited', 'not_held'])
    const seenClaimIds = new Set()
    for (const [index, claim] of claims.entries()) {
      const label = `contract.claims[${index}]`
      if (!exactKeys(claim, [
        'claim_id', 'issuer_code', 'issuer_name', 'instrument_code', 'kind', 'state', 'source_refs', 'surface_quote',
      ], label, errors)) continue
      const claimId = String(claim.claim_id ?? '').trim()
      const issuerCode = String(claim.issuer_code ?? '').trim()
      const instrumentCode = claim.instrument_code == null ? null : String(claim.instrument_code).trim()
      if (!new RegExp(`^EP${episodeNumber}-H\\d{2,}$`).test(claimId)) errors.push(`${label}.claim_id 格式錯誤`)
      if (seenClaimIds.has(claimId)) errors.push(`contract.claim_id 重複：${claimId}`)
      seenClaimIds.add(claimId)
      contractIds.push(claimId)
      if (!/^[1-9]\d{3}$/.test(issuerCode)) errors.push(`${label}.issuer_code 必須是四碼 canonical issuer code`)
      else contractIssuerCodes.add(issuerCode)
      if (instrumentCode !== null && !/^\d{6}$/.test(instrumentCode)) errors.push(`${label}.instrument_code 必須是 null 或六碼商品代號`)
      if (instrumentCode) contractInstrumentCodes.add(instrumentCode)
      if (!allowedKinds.has(claim.kind)) errors.push(`${label}.kind=${JSON.stringify(claim.kind)} 不在 closed enum`)
      if (!allowedStates.has(claim.state)) errors.push(`${label}.state=${JSON.stringify(claim.state)} 不在 closed enum`)
      if (!Array.isArray(claim.source_refs) || !claim.source_refs.length || claim.source_refs.some((ref) => !String(ref).trim())) {
        errors.push(`${label}.source_refs 必須是非空字串陣列；machine 不可替 owner 猜真實持倉`)
      }
      const quote = String(claim.surface_quote ?? '').trim()
      if (!quote || !normalizedSection.includes(quote.normalize('NFKC'))) {
        errors.push(`${label}.surface_quote 不在 current holdings section`)
      }
      const official = universeByCode.get(issuerCode)
      if (!official) {
        errors.push(`${label}.issuer_code=${issuerCode} 不在 current security universe`)
      } else {
        const officialAliases = aliasesForName(official.name)
        if (!officialAliases.includes(normalizeName(claim.issuer_name))) {
          errors.push(`${label}.issuer_name=${JSON.stringify(claim.issuer_name)} 與 universe ${official.name} 不一致`)
        }
        if (quote && !officialAliases.some((alias) => quote.normalize('NFKC').includes(alias)) && !quote.includes(issuerCode)) {
          errors.push(`${label}.surface_quote 沒有 issuer 名稱或代號 ${issuerCode}`)
        }
      }
    }
    if (claims.length) {
      if (contract.no_disclosures !== null) errors.push('contract.claims 非空時 no_disclosures 必須是 null')
    } else {
      if (!exactKeys(contract.no_disclosures, ['reviewed_by', 'reason'], 'contract.no_disclosures', errors)) {
        // exactKeys 已記錯
      } else {
        if (!String(contract.no_disclosures.reviewed_by ?? '').trim()) errors.push('no_disclosures.reviewed_by 是空的')
        if (String(contract.no_disclosures.reason ?? '').trim().length < 8) errors.push('no_disclosures.reason 至少 8 字')
      }
    }
  }

  const anchorIds = [...normalizedSection.matchAll(/<!--\s*holdings:claim\s+([A-Za-z0-9._-]+)\s*-->/g)].map((match) => match[1])
  if (new Set(anchorIds).size !== anchorIds.length) errors.push('holdings:claim anchor 有重複 claim_id')
  const sortedContractIds = [...contractIds].sort()
  const sortedAnchorIds = [...anchorIds].sort()
  if (JSON.stringify(sortedContractIds) !== JSON.stringify(sortedAnchorIds)) {
    errors.push(`contract claim IDs 與 surface anchors 不相等（contract=${sortedContractIds.join('、') || '空'}；surface=${sortedAnchorIds.join('、') || '空'}）`)
  }

  const uncontractedSubjects = contract ? actualSubjects.filter((subject) => (
    subject.code.length === 6
      ? !contractInstrumentCodes.has(subject.code)
      : !contractIssuerCodes.has(subject.code)
  )) : []
  if (uncontractedSubjects.length) {
    errors.push(`surface 有 contract 未登記的 subject：${uncontractedSubjects.map((subject) => `${subject.name || '商品'} ${subject.code}`).join('、')}`)
  }
  for (const issuerCode of contractIssuerCodes) {
    if (!actualSubjects.some((subject) => subject.code === issuerCode)) {
      errors.push(`contract issuer ${issuerCode} 未在 current section 的 entity lint 找到`)
    }
  }
  if (contract && !claims.length && actualSubjects.length) errors.push('contract 宣告 no_disclosures，但 current section 仍辨識到個股／商品 subject')

  const contractSha = contractRaw ? crypto.createHash('sha256').update(contractRaw).digest('hex') : null
  if (signBy) {
    if (errors.length) printFailure(errors)
    const receipt = {
      schema_version: 'holdings-signoff/v2',
      reviewed_at: nowStamp(),
      reviewed_by: signBy,
      contract_sha256: contractSha,
      section_sha256: sectionSha,
      reviews: claims.map((claim) => ({ claim_id: claim.claim_id, status: 'TODO', note: '' })),
      open_findings: [],
    }
    fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
    console.log(`TEMPLATE WRITTEN: ${path.basename(dir)}（${claims.length} claims）`)
    console.log('  ⚠ 每筆 status 仍是 TODO；人工逐筆改成 approved 並填 note 前，verify 必紅。')
    process.exit(0)
  }

  console.log(`=== 持倉簽核 v2（${path.basename(dir)}）===\n`)
  console.log(`expected contract ${claims.length} claims｜surface ${anchorIds.length} anchors｜entity lint ${actualSubjects.length} subjects`)
  if (!fs.existsSync(receiptPath)) {
    errors.push('沒有 holdings-signoff.json — contract／surface 尚未經具名人工確認')
  } else {
    let receipt = null
    try { receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8')) } catch (error) {
      errors.push(`holdings-signoff.json 讀取失敗：${error.message}`)
    }
    if (receipt && exactKeys(receipt, [
      'schema_version', 'reviewed_at', 'reviewed_by', 'contract_sha256', 'section_sha256', 'reviews', 'open_findings',
    ], 'holdings-signoff', errors)) {
      if (receipt.schema_version !== 'holdings-signoff/v2') errors.push('receipt.schema_version 必須是 holdings-signoff/v2')
      if (!String(receipt.reviewed_by ?? '').trim()) errors.push('receipt.reviewed_by 是空的')
      if (!String(receipt.reviewed_at ?? '').trim()) errors.push('receipt.reviewed_at 是空的')
      if (receipt.contract_sha256 !== contractSha) errors.push('contract 在簽核後改過（contract_sha256 不符）')
      if (receipt.section_sha256 !== sectionSha) errors.push('持倉段在簽核後改過（section_sha256 不符）')
      if (!Array.isArray(receipt.reviews)) errors.push('receipt.reviews 必須是陣列')
      const reviews = Array.isArray(receipt.reviews) ? receipt.reviews : []
      const reviewIds = []
      for (const [index, review] of reviews.entries()) {
        const label = `receipt.reviews[${index}]`
        if (!exactKeys(review, ['claim_id', 'status', 'note'], label, errors)) continue
        reviewIds.push(review.claim_id)
        if (review.status !== 'approved') errors.push(`${label}.status=${JSON.stringify(review.status)}；只有 approved 可放行`)
        if (!String(review.note ?? '').trim()) errors.push(`${label}.note 是空的；逐筆要留下實際審核 finding 或 none`)
      }
      if (new Set(reviewIds).size !== reviewIds.length) errors.push('receipt.reviews claim_id 重複')
      if (JSON.stringify([...reviewIds].sort()) !== JSON.stringify(sortedContractIds)) {
        errors.push(`contract claim IDs 與 receipt review IDs 不相等（receipt=${[...reviewIds].sort().join('、') || '空'}）`)
      }
      if (!Array.isArray(receipt.open_findings)) errors.push('receipt.open_findings 必須是陣列')
      else if (receipt.open_findings.length) errors.push('receipt 自承仍有 open_findings — unresolved finding 不得被印成 PASS')
    } else if (receipt && !isObject(receipt)) {
      errors.push('holdings-signoff.json 必須是 JSON object')
    }
  }

  // 錄後是另一個 relation：draft contract 與實際播出內容可能都非空、hash 也都 current，
  // 但語意仍可相反。Machine 不替主持人判語意，只在已有錄音綁定＋逐字稿時，要求
  // 一份逐 claim 的人工 reconciliation，並驗 exact coverage／current hashes／unresolved=0。
  const bindingPath = path.join(dir, 'recording-binding.json')
  const transcriptRels = discoverTranscriptRels(dir, errors)
  if (fs.existsSync(bindingPath) && transcriptRels.length) {
    const reconciliationPath = path.join(dir, 'holdings-reconciliation.json')
    if (!fs.existsSync(reconciliationPath)) {
      errors.push(`已有 recording-binding 與 ${transcriptRels.length} 份 transcript artifact，但缺 holdings-reconciliation.json`)
    } else {
      let reconciliation = null
      let binding = null
      try { reconciliation = JSON.parse(fs.readFileSync(reconciliationPath, 'utf8')) } catch (error) {
        errors.push(`holdings-reconciliation.json 讀取失敗：${error.message}`)
      }
      try { binding = JSON.parse(fs.readFileSync(bindingPath, 'utf8')) } catch (error) {
        errors.push(`recording-binding.json 讀取失敗：${error.message}`)
      }
      if (reconciliation && exactKeys(reconciliation, [
        'schema_version', 'episode', 'reviewed_at', 'reviewed_by', 'owner_confirmed_by',
        'contract_sha256', 'draft_section_sha256', 'transcript_rel', 'transcript_sha256',
        'recording_audio_sha256', 'reviews', 'open_findings',
      ], 'holdings-reconciliation', errors)) {
        if (reconciliation.schema_version !== 'holdings-reconciliation/v1') errors.push('reconciliation.schema_version 必須是 holdings-reconciliation/v1')
        if (reconciliation.episode !== `EP${episodeNumber}`) errors.push(`reconciliation.episode 必須是 EP${episodeNumber}`)
        if (!String(reconciliation.reviewed_at ?? '').trim()) errors.push('reconciliation.reviewed_at 是空的')
        if (!String(reconciliation.reviewed_by ?? '').trim()) errors.push('reconciliation.reviewed_by 是空的')
        if (!String(reconciliation.owner_confirmed_by ?? '').trim()) errors.push('reconciliation.owner_confirmed_by 是空的；實際帳戶狀態只能由 owner／券商證據確認')
        if (reconciliation.contract_sha256 !== contractSha) errors.push('reconciliation.contract_sha256 與 current contract 不符')
        if (reconciliation.draft_section_sha256 !== sectionSha) errors.push('reconciliation.draft_section_sha256 與 current holdings section 不符')

        const transcriptRel = String(reconciliation.transcript_rel ?? '')
        if (!transcriptRels.includes(transcriptRel)) {
          errors.push(`reconciliation.transcript_rel=${JSON.stringify(transcriptRel)} 不是 current transcript artifact`)
        } else {
          const transcriptPath = path.join(dir, transcriptRel)
          const transcriptRaw = fs.readFileSync(transcriptPath)
          const transcriptSha = crypto.createHash('sha256').update(transcriptRaw).digest('hex')
          if (reconciliation.transcript_sha256 !== transcriptSha) errors.push('reconciliation.transcript_sha256 與 current transcript 不符')
          const transcriptText = transcriptRaw.toString('utf8').normalize('NFKC')
          const reviewRows = Array.isArray(reconciliation.reviews) ? reconciliation.reviews : []
          if (!Array.isArray(reconciliation.reviews)) errors.push('reconciliation.reviews 必須是陣列')
          const reconciliationIds = []
          const allowedRelations = new Set(['same', 'changed', 'omitted', 'unclear'])
          for (const [index, review] of reviewRows.entries()) {
            const label = `reconciliation.reviews[${index}]`
            if (!exactKeys(review, ['claim_id', 'relation', 'transcript_quote', 'audio_anchor', 'resolution'], label, errors)) continue
            reconciliationIds.push(review.claim_id)
            if (!allowedRelations.has(review.relation)) errors.push(`${label}.relation=${JSON.stringify(review.relation)} 不在 closed enum`)
            if (review.relation === 'unclear') errors.push(`${label}.relation=unclear；語意未裁決不得交付`)
            if (!String(review.audio_anchor ?? '').trim()) errors.push(`${label}.audio_anchor 是空的；人工複核必須留下音檔定位`)
            if (String(review.resolution ?? '').trim().length < 8) errors.push(`${label}.resolution 至少 8 字`)
            if (review.relation === 'omitted') {
              if (review.transcript_quote !== null) errors.push(`${label}.relation=omitted 時 transcript_quote 必須是 null`)
            } else {
              const quote = String(review.transcript_quote ?? '').trim().normalize('NFKC')
              if (!quote || !transcriptText.includes(quote)) errors.push(`${label}.transcript_quote 不在 current transcript`)
            }
          }
          if (new Set(reconciliationIds).size !== reconciliationIds.length) errors.push('reconciliation.reviews claim_id 重複')
          if (JSON.stringify([...reconciliationIds].sort()) !== JSON.stringify(sortedContractIds)) {
            errors.push(`contract claim IDs 與 reconciliation review IDs 不相等（reconciliation=${[...reconciliationIds].sort().join('、') || '空'}）`)
          }
        }

        const bindingAudioSha = String(binding?.audio?.sha256 ?? '')
        if (!/^[a-f0-9]{64}$/u.test(bindingAudioSha)) {
          errors.push('recording-binding.audio.sha256 缺失或格式錯誤')
        } else {
          if (reconciliation.recording_audio_sha256 !== bindingAudioSha) errors.push('reconciliation.recording_audio_sha256 與 recording-binding 不符')
          const audioRel = String(binding?.audio?.rel ?? '')
          const audioPath = path.isAbsolute(audioRel)
            ? audioRel
            : audioRel.startsWith(`${path.basename(dir)}/`)
              ? path.resolve(path.dirname(dir), audioRel)
              : path.resolve(dir, audioRel)
          const dirPrefix = `${path.resolve(dir)}${path.sep}`
          if (!audioRel || !(audioPath === path.resolve(dir) || audioPath.startsWith(dirPrefix)) || !fs.existsSync(audioPath) || !fs.statSync(audioPath).isFile()) {
            errors.push(`recording-binding audio 不在 current episode 或不存在：${audioRel || '空'}`)
          } else {
            const currentAudioSha = crypto.createHash('sha256').update(fs.readFileSync(audioPath)).digest('hex')
            if (currentAudioSha !== bindingAudioSha) errors.push('recording-binding audio 已漂移')
          }
        }
        if (!Array.isArray(reconciliation.open_findings)) errors.push('reconciliation.open_findings 必須是陣列')
        else if (reconciliation.open_findings.length) errors.push('reconciliation 自承仍有 open_findings — final handoff 必須 BLOCK')
      } else if (reconciliation && !isObject(reconciliation)) {
        errors.push('holdings-reconciliation.json 必須是 JSON object')
      }
    }
  }
  if (errors.length) printFailure(errors)
  console.log('\nPASS: independent contract、surface anchors 與具名 reviews 雙向 exact，且錄後 reconciliation（若適用）已解決')
  process.exit(0)
}

// EP47 以前只做 legacy code coverage，避免把已發布歷史集硬遷移成新 contract。
if (signBy) {
  const receipt = {
    _purpose: 'legacy 持倉段簽核（EP47 以前）。EP48 起改用 independent holdings-disclosure-contract。',
    reviewed_at: nowStamp(),
    reviewed_by: signBy,
    section_sha256: sectionSha,
    positions: actualSubjects.map((subject) => ({
      code: subject.code,
      name: subject.name || 'TODO',
      kind: 'TODO(equity|warrant|research_candidate)',
      state: 'TODO(holding|partial_exit|exited|not_held)',
    })),
  }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  console.log(`SIGNED (legacy): ${path.basename(dir)} 持倉段（${actualSubjects.length} 個代號）`)
  process.exit(0)
}

console.log(`=== 持倉簽核 legacy（${path.basename(dir)}）===\n`)
console.log(`持倉段 ${section.trim().split('\n').length} 行｜四至六碼代號 ${actualSubjects.length} 個`)
const errors = []
if (!fs.existsSync(receiptPath)) {
  errors.push('沒有 holdings-signoff.json — 持倉段沒有人確認過')
} else {
  let receipt = null
  try { receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8')) } catch (error) {
    errors.push(`holdings-signoff.json 讀取失敗：${error.message}`)
  }
  if (!isObject(receipt)) {
    errors.push('holdings-signoff.json 必須是 JSON object')
  } else {
    if (!String(receipt.reviewed_by ?? '').trim()) errors.push('reviewed_by 是空的 — 沒具名就不是簽核')
    if (receipt.section_sha256 !== sectionSha) errors.push('持倉段在簽核後改過（section 指紋不符）')
    const positions = Array.isArray(receipt.positions) ? receipt.positions : []
    if (!Array.isArray(receipt.positions)) errors.push('positions 必須是陣列')
    const missing = actualSubjects.filter((subject) => !positions.some((position) => positionMatchesSubject(position, subject)))
    if (missing.length) errors.push(`段內代號未被 positions 覆蓋：${missing.map((subject) => subject.code).join('、')}`)
    const todo = positions.filter((position) => /TODO/.test(`${position.kind}${position.state}`))
    if (todo.length) errors.push(`${todo.length} 筆 kind／state 還是 TODO`)
  }
}
if (errors.length) printFailure(errors)
if (!actualSubjects.length) console.warn('WARN_LEGACY_HOLDINGS_POPULATION EP47 以前沒有 independent expected contract；0-code PASS 僅為歷史相容，不可當新集樣板')
console.log('\nPASS (legacy): 持倉段簽核 hash 與代號 coverage 未漂移')
