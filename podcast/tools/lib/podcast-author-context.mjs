import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const AUTHOR_CONTEXT_SCHEMA = 'podcast-author-context/v1'
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')

function sourceFile(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.split(/[\\/]/u).includes('..')) {
    throw Error(`AUTHOR_CONTEXT_UNSAFE_PATH ${String(relative)}`)
  }
  let current = root
  for (const part of relative.split('/')) {
    current = path.join(current, part)
    const stat = fs.lstatSync(current)
    if (stat.isSymbolicLink()) throw Error(`AUTHOR_CONTEXT_SYMLINK ${relative}`)
  }
  if (!fs.statSync(current).isFile()) throw Error(`AUTHOR_CONTEXT_EXPECTED_FILE ${relative}`)
  return current
}

function readBoundFile(root, input) {
  const bytes = fs.readFileSync(sourceFile(root, input.path))
  if (bytes.length !== input.bytes || sha(bytes) !== input.sha256) throw Error(`AUTHOR_CONTEXT_SOURCE_DRIFT ${input.path}`)
  return JSON.parse(bytes.toString('utf8'))
}

function documentIndex(root, inputs) {
  const manifestInput = inputs.find(input => input.role === 'research_documents')
  if (!manifestInput || manifestInput.consumable === false) return null
  const manifest = readBoundFile(root, manifestInput)
  if (!Array.isArray(manifest.documents)) throw Error('AUTHOR_CONTEXT_DOCUMENTS_INVALID')
  // A PDF can reuse an earlier receipt role when the same path was already
  // bound for another purpose. Path plus consumable status, not role spelling,
  // decides whether the author may open it.
  const allowed = new Map(inputs.filter(input => input.path !== manifestInput.path && input.consumable !== false).map(input => [input.path, input.role]))
  const counts = new Map()
  for (const doc of manifest.documents) {
    if (doc.pdf_path && allowed.has(doc.pdf_path)) counts.set(doc.pdf_path, (counts.get(doc.pdf_path) ?? 0) + 1)
  }
  return {
    manifest_path: manifestInput.path,
    manifest_sha256: manifestInput.sha256,
    as_of_date: manifest.as_of_date ?? null,
    retrieved_at: manifest.retrieved_at ?? null,
    complete: typeof manifest.complete === 'boolean' ? manifest.complete : null,
    retro_collected: typeof manifest.retro_collected === 'boolean' ? manifest.retro_collected : null,
    gaps: Array.isArray(manifest.gaps) ? manifest.gaps : [],
    selection_context: manifest.selection_context ?? null,
    documents: manifest.documents.map(doc => {
      const readable = typeof doc.pdf_path === 'string' && allowed.has(doc.pdf_path)
      return {
        stock_id: doc.stock_id ?? null,
        title: doc.title ?? null,
        mops_filename: doc.mops_filename ?? null,
        source_url: doc.source_url ?? null,
        source_date_label: doc.source_date_label ?? null,
        publication_time_verified: doc.publication_time_verified === true,
        page_count: doc.page_count ?? null,
        extraction_status: doc.extraction_status ?? null,
        warning: doc.warning ?? null,
        pdf_role: readable ? allowed.get(doc.pdf_path) : null,
        pdf_path: readable ? doc.pdf_path : null,
        shared_pdf_document_count: readable ? counts.get(doc.pdf_path) : 0,
        reading_status: readable ? 'BOUND_SOURCE' : 'NOT_BOUND_OR_WITHHELD',
      }
    }),
    warning: '同一 PDF bytes 可對應多筆 MOPS 清單；不得把清單筆數當成獨立原件數。公告時間未驗證者不可倒填成事前已知。',
  }
}

function sectorBoardIndex(source, input) {
  const board = source.board
  if (!Array.isArray(source.rows) || !Array.isArray(board?.strong_row_ids) || !Array.isArray(board?.weak_row_ids)) {
    throw Error('AUTHOR_CONTEXT_SECTOR_BOARD_INVALID')
  }
  const wanted = new Set([...board.strong_row_ids, ...board.weak_row_ids])
  if (wanted.size !== board.strong_row_ids.length + board.weak_row_ids.length) {
    throw Error('AUTHOR_CONTEXT_SECTOR_ROW_OVERLAP')
  }
  const rows = new Map()
  for (const row of source.rows) {
    const id = row?.security?.stock_id
    if (!wanted.has(id)) continue
    if (rows.has(id)) throw Error(`AUTHOR_CONTEXT_SECTOR_ROW_DUPLICATE ${id}`)
    rows.set(id, row)
  }
  const project = id => {
    const row = rows.get(id)
    if (!row) throw Error(`AUTHOR_CONTEXT_SECTOR_ROW_MISSING ${id}`)
    return {
      stock_id: id,
      name: row.security.name,
      market: row.security.market,
      official_industry_name: row.security.official_industry_name,
      leader_topic_label: row.memberships?.leader_topic_label ?? null,
      published_return_pct: row.measures?.published_return_pct ?? null,
      return_basis: row.measures?.return_basis ?? null,
      corporate_actions: row.measures?.corporate_actions ?? [],
      turnover_ntd: row.measures?.turnover_ntd ?? null,
      eligible: row.measures?.eligible ?? null,
    }
  }
  const marketCounts = market => {
    const universe = source.universe?.[market]
    if (!universe) throw Error(`AUTHOR_CONTEXT_SECTOR_UNIVERSE_MISSING ${market}`)
    return {
      endpoint_count: universe.endpoint_count,
      scanned_count: universe.scanned_count,
      return_eligible_count: universe.return_eligible_count,
      liquidity_eligible_count: universe.liquidity_eligible_count,
    }
  }
  const observed = source.rows.filter(row =>
    row.security?.security_type === 'ordinary' && row.measures?.return_status === 'ok'
    && Number.isFinite(row.measures?.published_return_pct))
  const ranked = observed.filter(row => row.measures.eligible === true)
    .sort((a, b) => b.measures.published_return_pct - a.measures.published_return_pct)
  const breadth = members => {
    const returns = members.map(row => row.measures.published_return_pct).sort((a, b) => a - b)
    const middle = returns.length ? (returns[Math.floor((returns.length - 1) / 2)] + returns[Math.floor(returns.length / 2)]) / 2 : null
    return {
      window_observed_count: members.length,
      window_advancing_count: members.filter(row => row.measures.published_return_pct > 0).length,
      window_declining_count: members.filter(row => row.measures.published_return_pct < 0).length,
      window_unchanged_count: members.filter(row => row.measures.published_return_pct === 0).length,
      window_median_return_pct: middle === null ? null : Number(middle.toFixed(3)),
    }
  }
  const rankRow = row => ({
    stock_id: row.security.stock_id,
    name: row.security.name,
    market: row.security.market,
    leader_topic_label: row.memberships?.leader_topic_label ?? null,
    published_return_pct: row.measures.published_return_pct,
  })
  const marketRanking = market => {
    const members = observed.filter(row => row.security.market === market)
    const liquid = ranked.filter(row => row.security.market === market)
    return {
      ...breadth(members),
      liquidity_eligible_count: liquid.length,
      strongest_five: liquid.slice(0, 5).map(rankRow),
      weakest_five: liquid.slice(-5).reverse().map(rankRow),
    }
  }
  const leaders = Array.isArray(board.leader_topic_ids) ? board.leader_topic_ids : []
  const topics = leaders.map((id, index) => {
    const members = observed.filter(row => row.memberships?.leader_topic_id === id)
    const liquid = ranked.filter(row => row.memberships?.leader_topic_id === id)
    return {
      topic_id: id,
      label: board.leader_topic_labels?.[index] ?? id,
      ...breadth(members),
      top20_liquid_return_count: ranked.slice(0, 20).filter(row => row.memberships?.leader_topic_id === id).length,
      top40_liquid_return_count: ranked.slice(0, 40).filter(row => row.memberships?.leader_topic_id === id).length,
      strongest_five: liquid.slice(0, 5).map(rankRow),
      weakest_five: liquid.slice(-5).reverse().map(rankRow),
    }
  })
  return {
    source_path: input.path,
    source_sha256: input.sha256,
    window: source.window,
    scan_contract: {
      claim_scope: source.scan_contract?.claim_scope,
      rank_metric: source.scan_contract?.rank_metric,
      return_basis: source.scan_contract?.return_basis,
      min_turnover_ntd: source.scan_contract?.min_turnover_ntd,
      turnover_window: source.scan_contract?.turnover_window,
      top_n: source.scan_contract?.top_n,
      leader_profile: source.scan_contract?.leader_profile,
      grouping_precedence: source.scan_contract?.grouping_precedence,
    },
    scanned_rows: source.rows.length,
    universe: { twse: marketCounts('twse'), tpex: marketCounts('tpex') },
    breadth_diagnostic: {
      basis: '窗口 published_return_pct，普通股、return_status=ok；漲跌家數是窗口報酬，不是單日漲跌。Top20/40 另限 eligible=true，報酬同分保留原件 rows 順序。',
      all_market: breadth(observed),
      leader_topics: topics,
      by_market: { twse: marketRanking('twse'), tpex: marketRanking('tpex') },
      all_market_top10_tpex_count: ranked.slice(0, 10).filter(row => row.security.market === 'tpex').length,
      all_market_bottom10_tpex_count: ranked.slice(-10).filter(row => row.security.market === 'tpex').length,
    },
    board: {
      view_kind: board.view_kind ?? null,
      producer_claims_to_challenge: (Array.isArray(board.claims) ? board.claims : []).map(claim => ({ ...claim, status: 'NOT_A_CONCLUSION' })),
      leader_topic_labels: board.leader_topic_labels ?? [],
      leader_topic_ids: leaders,
      display_precision: board.display_precision ?? null,
      strong: board.strong_row_ids.map(project),
      weak: board.weak_row_ids.map(project),
    },
    warning: '這是已綁全市場原檔的導覽與衍生統計，不是新的研究結論。Producer claim 只按流動性合格前 N 名的檔數提出，不能等同整類走強；用族群中位報酬、上漲家數與分市場強弱股反駁或支持。成交額 turnover_ntd 僅適用 scan_contract.turnover_window，不可當整個窗口成交額。卡面 7 強 3 弱是跨市場混排，不等於兩市場各自的強弱榜。',
  }
}

function safeSectorBoardIndex(root, inputs) {
  const input = inputs.find(item => item.role === 'sector_board')
  if (!input || input.consumable === false) return null
  // The bound source is authoritative: missing files, unsafe paths, malformed
  // JSON and SHA drift still stop the job before any model call.
  const source = readBoundFile(root, input)
  try { return sectorBoardIndex(source, input) }
  catch (error) {
    // Projection failure is visible in the author receipt, but cannot create
    // a second source gate after the bound file has passed integrity checks.
    return { status: 'UNAVAILABLE', reason: `${error.name}: ${error.message}` }
  }
}

// Only machine hashes and byte lengths are omitted from the model view. Every
// semantic field, including future source_policy and consumable flags, stays.
// The original brief remains the sole authority and must pass its checker.
export function authorContext(root, episode, phase, expectedBriefSha = null) {
  if (!/^ep\d+$/u.test(episode) || !['research', 'writing'].includes(phase)) throw Error('AUTHOR_CONTEXT_INVALID_TARGET')
  const relative = `${episode}/cowork/brief.${phase}.json`
  const bytes = fs.readFileSync(sourceFile(root, relative))
  const actual = sha(bytes)
  if (expectedBriefSha && actual !== expectedBriefSha) throw Error(`AUTHOR_CONTEXT_BRIEF_DRIFT ${relative}`)
  const brief = JSON.parse(bytes.toString('utf8'))
  if (brief.episode !== episode || brief.phase !== phase || !Array.isArray(brief.required_inputs)) {
    throw Error(`AUTHOR_CONTEXT_BRIEF_INVALID ${relative}`)
  }
  const inputs = brief.required_inputs
  const projected = inputs.map(({ sha256, bytes, ...semantic }) => {
    if (typeof semantic.role !== 'string' || typeof semantic.path !== 'string') throw Error('AUTHOR_CONTEXT_SOURCE_INDEX_INVALID')
    // The research pack is the only new writing input and needs an explicit
    // content identity in the model-facing view.
    return semantic.role === 'staged_research_pack' ? { ...semantic, sha256 } : semantic
  })
  const context = {
    schema_version: AUTHOR_CONTEXT_SCHEMA,
    derived_from: { path: relative, sha256: actual, required_inputs_sha256: sha(JSON.stringify(inputs)) },
    contract: { ...brief, required_inputs: projected },
    document_index: documentIndex(root, inputs),
    sector_board_index: phase === 'research' ? safeSectorBoardIndex(root, inputs) : null,
  }
  if (context.contract.required_inputs.length !== inputs.length) throw Error('AUTHOR_CONTEXT_SOURCE_COUNT_DRIFT')
  return context
}
