import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const SHARED_RESEARCH_SCHEMA = 'shared-research/v1'
export const SHARED_RESEARCH_PATH = 'data/shared-research/latest.json'
const kinds = new Set(['company_research', 'industry_research', 'lesson', 'selection_outcome', 'reference'])
export const hash = value => crypto.createHash('sha256').update(value).digest('hex')
export const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
const dateOf = value => typeof value === 'string' && validDate(value.slice(0, 10)) ? value.slice(0, 10) : null
const text = value => typeof value === 'string' ? value : ''
const strings = value => Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
export const todayTaipei = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date())

export function packetHash({ as_of, sources, records, gaps }) {
  return hash(JSON.stringify({ as_of, sources, records, gaps }))
}

export function readContained(root, relative) {
  if (typeof relative !== 'string' || path.isAbsolute(relative)
    || relative.split(/[\\/]/u).some(part => !part || part === '.' || part === '..')) throw new Error('SHARED_RESEARCH_UNSAFE_PATH')
  const file = path.join(root, relative)
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 32_000_000) throw new Error(`SHARED_RESEARCH_INVALID_SOURCE ${relative}`)
  if (!fs.realpathSync(file).startsWith(`${fs.realpathSync(root)}${path.sep}`)) throw new Error('SHARED_RESEARCH_SOURCE_ESCAPE')
  return fs.readFileSync(file)
}

export function validatePacket(packet, { asOf, pinnedSha } = {}) {
  if (!packet || packet.schema_version !== SHARED_RESEARCH_SCHEMA || !validDate(packet.as_of)
    || !Array.isArray(packet.sources) || !Array.isArray(packet.records) || !Array.isArray(packet.gaps)
    || packet.source_sha !== packetHash(packet)) throw new Error('SHARED_RESEARCH_INVALID_PACKET')
  if (pinnedSha && packet.source_sha !== pinnedSha) throw new Error('SHARED_RESEARCH_PIN_MISMATCH')
  if (asOf && (!validDate(asOf) || packet.as_of > asOf)) throw new Error('SHARED_RESEARCH_FUTURE_PACKET')
  const sources = new Set()
  for (const source of packet.sources) {
    if (!source || !text(source.id) || !text(source.path) || sources.has(source.id)
      || !/^[a-f0-9]{64}$/u.test(source.sha256) || !Number.isSafeInteger(source.bytes) || source.bytes < 0) {
      throw new Error('SHARED_RESEARCH_INVALID_SOURCE_RECEIPT')
    }
    sources.add(source.id)
  }
  if (packet.gaps.some(item => typeof item !== 'string') || Buffer.byteLength(JSON.stringify(packet)) > 2 * 1024 * 1024) {
    throw new Error('SHARED_RESEARCH_INVALID_PACKET')
  }
  const ids = new Set()
  for (const record of packet.records) {
    if (!record || !text(record.id) || !kinds.has(record.kind) || !text(record.text)
      || !text(record.title) || !text(record.status) || typeof record.next_check !== 'string'
      || !Array.isArray(record.stock_codes) || record.stock_codes.some(code => typeof code !== 'string')
      || !Array.isArray(record.chain_ids) || record.chain_ids.some(id => typeof id !== 'string')
      || ids.has(record.id) || !validDate(record.as_of) || !validDate(record.available_on)
      || record.available_on > packet.as_of || record.as_of > packet.as_of
      || record.available_on < record.as_of
      || !Array.isArray(record.source_ids) || !record.source_ids.length
      || record.source_ids.some(id => !sources.has(id))) throw new Error('SHARED_RESEARCH_INVALID_RECORD')
    ids.add(record.id)
    if (record.window !== null && (!record.window || !validDate(record.window.start)
      || !validDate(record.window.end) || record.window.end < record.window.start
      || record.window.end > packet.as_of || !text(record.window.basis))) throw new Error('SHARED_RESEARCH_INVALID_WINDOW')
  }
  return packet
}

// A projection of named, explicit fields only. Never glob transcripts, dossiers,
// holdings or arbitrary review prose into a cross-product prompt.
export function compileSharedResearch({ podcastDir, asOf, collectedOn = todayTaipei() }) {
  if (!validDate(asOf)) throw new Error('SHARED_RESEARCH_REQUIRE_AS_OF')
  if (!validDate(collectedOn) || asOf !== collectedOn) throw new Error('SHARED_RESEARCH_CURRENT_SOURCE_CANNOT_BACKDATE')
  const sources = []
  const records = []
  const gaps = []
  // A broken optional knowledge source is quarantined, not replaced with stale
  // facts and not allowed to stop recording. Frozen packet corruption still fails.
  const attempt = (lane, operation) => {
    const counts = [sources.length, records.length]
    try {
      operation()
      const staged = { as_of: asOf, sources, records, gaps }
      validatePacket({ schema_version: SHARED_RESEARCH_SCHEMA, ...staged, source_sha: packetHash(staged) })
    } catch (error) {
      sources.length = counts[0]
      records.length = counts[1]
      gaps.push(`${lane} 未納入：${error.code || error.message.split(' ')[0]}；須修復原件後重建。`)
    }
  }
  const addSource = relative => {
    const bytes = readContained(podcastDir, relative)
    const source = { id: relative, path: relative, sha256: hash(bytes), bytes: bytes.length }
    if (!sources.some(item => item.id === source.id)) sources.push(source)
    return { value: JSON.parse(bytes), source }
  }
  const addRecord = (source, values) => {
    const sourceDate = dateOf(values.as_of)
    if (!sourceDate || sourceDate > asOf) {
      gaps.push(`排除日期缺失或晚於截點的研究：${values.id}`)
      return
    }
    records.push({
      id: values.id, kind: values.kind, as_of: sourceDate,
      // Existing files do not establish point-in-time availability. First
      // compilation date is conservative; it is never backdated to an event.
      available_on: collectedOn, stock_codes: strings(values.stock_codes), chain_ids: strings(values.chain_ids),
      status: text(values.status) || 'unverified', title: text(values.title), text: text(values.text),
      source_ids: [source.id], window: values.window ?? null, next_check: text(values.next_check),
    })
  }
  attempt('產業研究入口', () => {
  const { value: overview } = addSource('產業地圖/data/overview.json')
  for (const filename of overview.chain_files) {
    attempt(`產業鏈 ${filename}`, () => {
    const { value: chain, source } = addSource(`產業地圖/data/chains/${filename}`)
    const members = chain.competition?.members || []
    const codes = members.map(member => member.ticker).filter(code => /^\d{4}$/u.test(code))
    const citations = ids => strings(ids).map(id => (chain.sources || []).find(item => item.id === id))
      .filter(Boolean).map(item => `${item.organization}：${item.url}`).join('；')
    for (const claim of chain.current_claims || []) {
      addRecord(source, {
        id: `chain:${chain.id}:${claim.id}`, kind: 'industry_research', as_of: claim.as_of || chain.as_of,
        stock_codes: codes, chain_ids: [chain.id], status: `source-${claim.status || chain.status}`,
        title: chain.short_title || chain.title,
        text: `${claim.text}\n原研究類型：${claim.kind}。來源：${citations(claim.source_ids)}`,
        next_check: '用當期公告、產品曝險與價格期待重新核對，不沿用舊日期當現況。',
      })
    }
    for (const member of members) {
      addRecord(source, {
        id: `company:${chain.id}:${member.ticker}`, kind: 'company_research', as_of: chain.as_of,
        stock_codes: [member.ticker], chain_ids: [chain.id], status: 'sourced-research-not-ranking',
        title: `${member.name} ${member.ticker}｜${member.role}`,
        text: [`研究定位：${member.competitive_edge}`, `原研究證據：${member.receipt_subject}`,
          `待驗：${member.next_receipt}`, `失效條件：${member.invalidation}`,
          `來源：${citations(member.source_ids)}`, '研究席位不等於報酬排名；原檢查月份不等於買進月份。'].join('\n'),
        next_check: text(member.next_receipt),
      })
    }
    })
  }
  })

  attempt('延伸族群公司研究', () => {
    const { value, source } = addSource('產業地圖/data/valuation.json')
    for (const company of value.companies || []) {
      const research = company.research
      if (!research || !Array.isArray(research.sources) || !research.sources.length) continue
      addRecord(source, {
        id: `company:extension:${company.ticker}`, kind: 'company_research', as_of: research.as_of,
        stock_codes: [company.ticker], title: `${company.name} ${company.ticker}｜${research.role}`,
        status: 'sourced-extension-research-not-current-valuation',
        text: [`原研究：${research.fact}`, `競爭力判讀：${research.strength}`, `邊界：${research.limit}`,
          `失效條件：${research.invalidation}`, `來源：${research.sources.map(s => `${s.label}：${s.url}`).join('；')}`,
          '此筆只承接具日期的公司研究；價格、本益比與估值位置仍須按本次資料更新。'].join('\n'),
        next_check: text(research.next_receipt),
      })
    }
  })

  attempt('看板具日期與来源的公司研究', () => {
    const relative = 'src/data/companyProfiles.json'
    const bytes = readContained(path.resolve(podcastDir, '../../..'), relative)
    const source = { id: `workspace/${relative}`, path: `workspace/${relative}`, sha256: hash(bytes), bytes: bytes.length }
    sources.push(source)
    for (const [code, profile] of Object.entries(JSON.parse(bytes))) {
      if (!/^\d{4}$/u.test(code) || !validDate(profile.verified_on) || !text(profile.description)
        || !Array.isArray(profile.sources) || !profile.sources.length
        || profile.sources.some(url => typeof url !== 'string' || !url.startsWith('https://'))) continue
      addRecord(source, {
        id: `company:directory:${code}`, kind: 'company_research', as_of: profile.verified_on,
        stock_codes: [code], title: `${profile.name} ${code}｜${profile.industry}`,
        status: 'sourced-company-classification-not-ranking',
        text: `${profile.description}\n核對來源：${profile.sources.join('；')}`,
        next_check: '公司業務分類與具名訂單分開驗；無日期或無來源的其他公司描述留在原處，不升格為共用事實。',
      })
    }
  })

  attempt('已審研究教訓', () => {
  const ledgerPath = 'review/error-ledger.jsonl'
  const ledgerBytes = readContained(podcastDir, ledgerPath)
  const ledgerSource = { id: ledgerPath, path: ledgerPath, sha256: hash(ledgerBytes), bytes: ledgerBytes.length }
  sources.push(ledgerSource)
  for (const line of ledgerBytes.toString('utf8').split(/\r?\n/u).filter(line => line.trim())) {
    const item = JSON.parse(line)
    // Exclude editorial/operations and any private trade description. Generic
    // investment error classifications and the reviewed methodology lane remain.
    if (!/^P[124]$/u.test(item.primary_type || '') && item.group !== 'Cowork研究方法') continue
    addRecord(ledgerSource, {
      id: `lesson:${item.call_id}`, kind: 'lesson', as_of: item.reveal_date,
      title: `研究教訓｜${/^P[124]$/u.test(item.primary_type || '') ? item.primary_type : '研究方法'}`, status: 'reviewed-classification-only',
      // Free-form ledger evidence/actions can contain the host's private trades.
      // Share the classification and a reviewed method reminder, never that prose.
      text: '既有檢討曾記錄此類研究問題。重新比較同族個股的差異、原預測窗口、反例及基準；完整證據留在原檢討帳。方法提醒不等於新交易規則，也不能據此計算勝率。',
      next_check: '核對原檢討及當期原料，寫採用或反駁理由；不自動調參。',
    })
  }
  })

  attempt('歷史選股驗證', () => {
  // The newest report already retains all historical wins/misses/ties/abstains;
  // importing every report would repeatedly count the same original calls.
  const reports = fs.readdirSync(podcastDir).filter(name => /^ep[1-9]\d*$/u.test(name))
    .map(name => `${name}/selection-validation-report.json`).filter(relative => fs.existsSync(path.join(podcastDir, relative)))
    .map(relative => ({ relative, value: JSON.parse(readContained(podcastDir, relative)) }))
    .filter(({ value }) => dateOf(value.market_outcomes_through) && dateOf(value.market_outcomes_through) <= asOf)
    .sort((a, b) => b.value.market_outcomes_through.localeCompare(a.value.market_outcomes_through) || b.relative.localeCompare(a.relative))
  if (reports.length) {
    const { value: report, source } = addSource(reports[0].relative)
    if (report.schema_version !== 'selection-validation-report/v1') throw new Error('SHARED_RESEARCH_UNSUPPORTED_SELECTION_REPORT')
    for (const ref of report.source_refs || []) {
      if (hash(readContained(podcastDir, ref.path)) !== ref.sha256) throw new Error(`SHARED_RESEARCH_SOURCE_DRIFT ${ref.path}`)
    }
    const sourceDate = dateOf(report.market_outcomes_through)
    addRecord(source, {
      id: 'selection:method', kind: 'reference', as_of: sourceDate, status: report.decision?.status,
      title: '選股驗證的用途與限制', text: [JSON.stringify(report.method), ...(report.limitations || [])].join('\n'),
      next_check: text(report.decision?.next_action),
    })
    for (const call of report.calls || []) {
      const week = report.weeks?.find(item => item.source_episode === call.source_episode)
      addRecord(source, {
        id: `outcome:${call.call_id}`, kind: 'selection_outcome', as_of: sourceDate, stock_codes: [call.code],
        status: call.comparable === true ? 'historical-comparable' : 'historical-excluded',
        title: `${call.name} ${call.code}｜${call.call_id}`,
        text: JSON.stringify({ stance: call.issuance_contract?.stance, profile: call.issuance_profile,
          threshold: call.profile_snapshot?.threshold, rule_version: call.rule_version,
          baseline_verdict: call.baseline_verdict, final_verdict: call.final_verdict,
          exclusion_reason: call.exclusion_reason, publication_timing: call.publication_timing,
          outcome_metric_values: call.outcome_metric_values,
          limitation: '原週頻分類結果；不是成交回測、不是60日績效、不是當前交易指令。' }),
        window: week ? { start: dateOf(week.outcome_start), end: dateOf(week.outcome_end), basis: call.issuance_profile } : null,
        next_check: '核對原主張與反例；保持原評分尺，不挑贏家重新算勝率。',
      })
    }
  } else gaps.push('尚無截點內 selection-validation-report；不以錯誤帳代替完整結果。')
  })
  gaps.push('未導入無來源／無日期的公司描述；未導入私人持倉、錄音、口吻規範或任意研究全文。')
  const payload = { as_of: asOf, sources: sources.sort((a, b) => a.id.localeCompare(b.id)),
    records: records.sort((a, b) => a.id.localeCompare(b.id)), gaps }
  const packet = { schema_version: SHARED_RESEARCH_SCHEMA, ...payload, source_sha: packetHash(payload) }
  return validatePacket(packet)
}

export function writePacket(file, packet, { immutable = false } = {}) {
  validatePacket(packet)
  const bytes = `${JSON.stringify(packet, null, 2)}\n`
  if (fs.existsSync(file)) {
    if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink()) throw new Error('SHARED_RESEARCH_UNSAFE_OUTPUT')
    if (fs.readFileSync(file, 'utf8') === bytes) return { changed: false, source_sha: packet.source_sha }
    if (immutable) throw new Error('SHARED_RESEARCH_FROZEN_SNAPSHOT')
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  try {
    fs.writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 })
    if (immutable) fs.linkSync(temporary, file)
    else fs.renameSync(temporary, file)
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
  }
  return { changed: true, source_sha: packet.source_sha }
}

export function renderSharedResearch(packet, { codes = [], maxRecords = 12 } = {}) {
  validatePacket(packet)
  const wanted = new Set(codes)
  const selected = packet.records.filter(item => item.stock_codes.some(code => wanted.has(code))
    || item.kind === 'lesson' || item.id === 'selection:method')
    .sort((a, b) => Number(b.stock_codes.some(code => wanted.has(code))) - Number(a.stock_codes.some(code => wanted.has(code)))
      || b.as_of.localeCompare(a.as_of) || a.id.localeCompare(b.id)).slice(0, maxRecords)
  return [`共用研究版本：${packet.source_sha}；整理日：${packet.as_of}。各筆原研究日另列，不能當即時行情。`,
    ...selected.map(item => `\n### ${item.title}\nID：${item.id}｜${item.status}｜原研究日：${item.as_of}\n${item.text}\n下次核對：${item.next_check}`),
    '\n週頻與60日分開驗；教訓供研究參考，不自動改評分、課表或持倉。'].join('\n')
}
