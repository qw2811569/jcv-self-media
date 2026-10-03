// Q2 出處 v2（Codex R8 §4 × Claude R9；與 scan_biaotai.py 的 validate_q2_publication_evidence 同一契約）：
// 本人確認證明「卡有發出」，recorded_at 是「何時得知」，不得當 source_published_at。
// 兩語言同一份語義由 podcast/tests/fixtures/q2-provenance-parity.json 對帳：同一份 baseline bytes，
// JS（本檔）與 Python（validate_policy_week_record）都必須得到表上寫死的結論（Codex R11 H6）。
export const Q2_PUBLICATION_PROVENANCE_CONTRACT = 'q2-publication-provenance/v2'
const Q2_OWNER_EVIDENCE = new Set(['owner_confirmed_exact_ledger', 'owner_confirmed_reviewed_post'])
const Q2_PROOF_REF_ROLES = new Set(['owner_confirmation', 'card_html', 'card_asset'])
export const Q2_V2_BASELINE_FIELDS = [
  'publication_provenance_contract', 'source_episode', 'source_selection_week_end', 'source_selection_week_end_label',
  'source_published_calls_path', 'source_published_calls_sha256', 'source_scan_path', 'source_scan_sha256',
  'source_publication_evidence', 'source_published_at', 'source_owner_confirmation_recorded_at',
  'source_publication_proof_refs', 'public_q2_stock_ids',
].sort()

// 與 scan_biaotai.py 的 Q2_ISO_DATETIME_RE 同一格式（時分秒與時區範圍寫在 regex 裡）；
// Date.parse 會把 2026-02-30 正規化成 3/2，所以「這一天存在」另驗。
const ISO_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{3}|\.\d{6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/
const daysInMonth = (year, month) => [31, (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28,
  31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]

// 合法回傳該時刻；格式不符（24 時、60 秒、時區 ±24 由 regex 擋）或日曆上不存在（2/30）回傳 null。
export function strictIsoDatetime(value) {
  const match = typeof value === 'string' ? ISO_DATETIME.exec(value) : null
  if (!match) return null
  const [year, month, day] = match.slice(1, 4).map(Number)
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null
  return new Date(value)
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
// 與 scan_biaotai.py 的 date.fromisoformat＋date_label 同一判定：先過固定格式，再驗「這一天存在」。
function realDay(value) {
  const match = typeof value === 'string' ? ISO_DAY.exec(value) : null
  if (!match) return null
  const [year, month, day] = match.slice(1).map(Number)
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null
  const moment = new Date(0)
  moment.setUTCFullYear(year, month - 1, day)
  return `${value}(${WEEKDAYS[moment.getUTCDay()]})`
}

const taipeiDay = (moment) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(moment)

// Python 比字串用 Unicode code point，JS 的 < 比 UTF-16 code unit：U+E000 與 U+10000 兩邊排出相反的順序
// （Codex R13 H6）。所有要跟 Python sorted() 對齊的字串比較都走這裡。
export function codePointCompare(a, b) {
  const left = Array.from(a)
  const right = Array.from(b)
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const diff = left[index].codePointAt(0) - right[index].codePointAt(0)
    if (diff) return diff
  }
  return left.length - right.length
}

// 與 scan_biaotai.py canonical_proof_refs 同序：(path, role, sha256, bytes) 嚴格遞增＝已排序且不重複。
const refKeyLess = (a, b) => {
  for (const key of ['path', 'role', 'sha256']) {
    if (a[key] !== b[key]) return codePointCompare(a[key], b[key]) < 0
  }
  return a.bytes < b.bytes
}

// 整個 q2_entry_baseline 的共同語義（Codex R12 H6）：CLI 原本只驗日期／label 的 regex、來源欄位是字串、
// 席位是陣列，Python 的 validate_policy_week_record 另外要求席位是排序後不重複的字串、來源日在日曆上存在且早於本期、
// label 的星期與日期一致、來源身分不得為空。兩邊對同一份 bytes 的結論由 tests/fixtures/q2-provenance-parity.json 宣告。
// 範圍：JS 這邊是單集 scan 的 capability 檢查，一定有前集，所以不接受 Python 早期週次允許的「空 baseline」。
export function q2BaselineError(baseline, selectionDay) {
  if (!baseline || typeof baseline !== 'object' || Array.isArray(baseline)) return 'q2_entry_baseline 缺正式 published calls／source scan provenance'
  const ids = baseline.public_q2_stock_ids
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string') || ids.some((id, index) => index > 0 && !(codePointCompare(ids[index - 1], id) < 0))) {
    return 'q2_entry_baseline public_q2_stock_ids 必須是排序後的不重複字串'
  }
  const label = realDay(baseline.source_selection_week_end)
  if (!label) return 'q2_entry_baseline source_selection_week_end 須是日曆上存在的 YYYY-MM-DD'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(selectionDay ?? '') || !(baseline.source_selection_week_end < selectionDay)) {
    return 'q2_entry_baseline 必須早於本期選擇日'
  }
  if (baseline.source_selection_week_end_label !== label) return 'q2_entry_baseline source date label 與日期不一致'
  for (const field of ['source_episode', 'source_published_calls_path', 'source_scan_path']) {
    if (typeof baseline[field] !== 'string' || !baseline[field]) return `q2_entry_baseline 缺正式 published calls／source scan provenance（${field} 必須是非空字串）`
  }
  for (const field of ['source_published_calls_sha256', 'source_scan_sha256']) {
    if (typeof baseline[field] !== 'string' || !/^[0-9a-f]{64}$/.test(baseline[field])) return `q2_entry_baseline 缺正式 published calls／source scan provenance（${field} 不合法）`
  }
  return q2PublicationProvenanceError(baseline, selectionDay)
}

// 單一 proof ref 的形狀；null 表示合法。檔案雜湊與 symlink 由呼叫端在 root 內另驗。
export function q2ProofRefShapeError(ref) {
  const keys = ref && typeof ref === 'object' && !Array.isArray(ref) ? Object.keys(ref).sort().join(',') : ''
  if (keys !== 'bytes,path,role,sha256' || !Q2_PROOF_REF_ROLES.has(ref.role)
    || typeof ref.path !== 'string' || !ref.path.startsWith('podcast/') || ref.path.includes('\\')
    || ref.path.split('/').some((part) => part === '' || part === '.' || part === '..')
    || typeof ref.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(ref.sha256)
    // JSON 數值語義：JSON.parse 把 8912.0 與 8912 讀成同一個數；Python 側同樣接受值為整數的 float（Codex R13 H6）。
    || !Number.isSafeInteger(ref.bytes) || ref.bytes < 0) {
    return `Q2 baseline proof ref 形狀不合法：${JSON.stringify(ref)}`
  }
  return null
}

// 回傳 null 表示出處合法；否則回傳錯誤訊息。只檢查出處種類、時間與 refs 組成。
// selectionDay 是 scan 本期選擇日（YYYY-MM-DD）。
export function q2PublicationProvenanceError(baseline, selectionDay) {
  if (!Object.hasOwn(baseline, 'publication_provenance_contract')) {
    return typeof baseline.source_published_at === 'string' && baseline.source_published_at.length > 0
      ? null
      : 'q2_entry_baseline 缺正式 published calls／source scan provenance'
  }
  if (baseline.publication_provenance_contract !== Q2_PUBLICATION_PROVENANCE_CONTRACT) {
    return `q2_entry_baseline 出處契約版本不明：${String(baseline.publication_provenance_contract)}`
  }
  if (Object.keys(baseline).sort().join(',') !== Q2_V2_BASELINE_FIELDS.join(',')) {
    return 'q2_entry_baseline 欄位集合與 v2 契約不符（缺欄位或有未定義欄位）'
  }
  const evidence = baseline.source_publication_evidence
  const refs = baseline.source_publication_proof_refs
  if (!Q2_OWNER_EVIDENCE.has(evidence) && evidence !== 'published_at') {
    return `q2_entry_baseline source_publication_evidence 不合法：${String(evidence)}`
  }
  if (!Array.isArray(refs)) return 'q2_entry_baseline source_publication_proof_refs 必須是陣列'
  if (evidence === 'published_at') {
    return typeof baseline.source_published_at === 'string' && baseline.source_published_at.trim().length > 0 &&
      baseline.source_owner_confirmation_recorded_at === null && refs.length === 0
      ? null
      : 'q2_entry_baseline published_at 證據須有真發布時間，且不得帶本人確認欄位'
  }
  if (baseline.source_published_at !== null) return 'q2_entry_baseline 本人確認證據不得填 source_published_at'
  const recorded = strictIsoDatetime(baseline.source_owner_confirmation_recorded_at)
  if (!recorded) {
    return 'q2_entry_baseline source_owner_confirmation_recorded_at 須是帶時區的 ISO datetime，且日曆上存在'
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(selectionDay ?? '') || !(taipeiDay(recorded) < selectionDay)) {
    return 'q2_entry_baseline 本人確認必須嚴格早於本期選擇日（Asia/Taipei）'
  }
  for (const ref of refs) {
    const error = q2ProofRefShapeError(ref)
    if (error) return error
  }
  if (refs.some((ref, index) => index > 0 && !refKeyLess(refs[index - 1], ref))) {
    return 'q2_entry_baseline source_publication_proof_refs 必須排序且去重'
  }
  const roles = refs.map((ref) => ref.role)
  const count = (role) => roles.filter((value) => value === role).length
  const distinctAssets = new Set(refs.filter((ref) => ref.role === 'card_asset').map((ref) => ref.path)).size
  if (evidence === 'owner_confirmed_exact_ledger'
    ? roles.length !== 1 || count('owner_confirmation') !== 1
    : count('owner_confirmation') !== 1 || count('card_html') !== 1 || distinctAssets < 4) {
    return `q2_entry_baseline ${evidence} 的 proof refs 組成不合法`
  }
  return null
}
