// Cowork 交接收據的對帳層。
//
// producer（tools/post-close-trigger.sh）仍是 .tmp/post-close/cowork-handoff-latest.json 的
// 原始 writer，本檔不取代它、也不在它沒寫過的時候代它生一份。這支只做一件事：在既有那份
// 收據上補一段「現在實際觀察到什麼」，並把被取代掉的那份 bytes 的 sha256 存進 history。
//
// 三條不可跨的線：
//   1. 永遠不碰 .tmp/post-close/latest.json（盤後錄音 raw witness）。
//   2. producer 欄位（run_id／status／prepare_exit_code／check_exit_code／checked_at）一字不改，
//      也不因為對帳結果好看就把它改成 READY——那正是這支要暴露的東西，不是要抹平的東西。
//   3. 本層不判定 recording_ready。它是 null + recording_readiness_assessed:false，
//      不是 false——「沒問過」跟「問過而且答案是不行」是兩件事，寫成 false 等於替
//      錄音綁定流程下了一個本層根本看不到依據的否定判決。
//
// history 不放在收據裡面：被取代的那一份是**原封不動的 bytes**，存進 sibling 的
// cowork-handoff-history/objects/<sha256>.json（content-addressed），收據裡只留指標。
// 理由是 producer 每輪寫的是一份全新 dict，inline 的歷史下一輪就被沖掉；而且把舊收據
// 反序列化再重新序列化之後，那個 sha256 已經驗不回原始 bytes 了。

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

import { checkCoworkStaged } from '../check-cowork-staged.mjs'
import { isReplayRootPath } from '../check-replay-isolation.mjs'
import { validateCoworkSelfReview } from './cowork-editorial-review.mjs'

export const HANDOFF_RECEIPT_RELATIVE = '.tmp/post-close/cowork-handoff-latest.json'
export const RAW_WITNESS_RELATIVE = '.tmp/post-close/latest.json'
export const RECONCILIATION_SCHEMA_VERSION = 'cowork-handoff-reconciliation/1'
// EP54 的漂移用明示 reconcile 補；自動 hook 從 EP55 起接上，不追溯改寫舊集收據。
export const AUTOMATIC_RECONCILE_FIRST_EPISODE = 55
export const RECONCILE_TRIGGERS = Object.freeze(['explicit', 'writing-prepare', 'guard-release'])

// 這把鎖現在是**兩個真實 writer 共用**的：本檔的 reconcile 與 producer 那支
// tools/lib/write-cowork-handoff-receipt.py。名字寫死在兩邊，所以測試有一條盯著它們相等。
export const RECEIPT_LOCK_DIRNAME = '.cowork-handoff-receipt.lock'
export const HISTORY_DIRNAME = 'cowork-handoff-history'
export const HISTORY_OBJECTS_DIRNAME = 'objects'
export const HISTORY_INDEX_BASENAME = 'index.jsonl'
// 本層對「這一集現在是什麼狀態」唯一會寫的兩個值。producer 寫的是 NOT_RECONCILED。
export const DELIVERY_STATE_DRIFT = 'DRIFT_REVALIDATION_REQUIRED'
export const DELIVERY_STATE_NO_DRIFT = 'OBSERVED_NO_LOCAL_DRIFT'
export const DELIVERY_STATE_NOT_RECONCILED = 'NOT_RECONCILED'

const EPISODE_RE = /^ep[1-9][0-9]*$/u

export class CoworkReceiptError extends Error {
  constructor(message, exitCode = 1) {
    super(message)
    this.name = 'CoworkReceiptError'
    this.exitCode = exitCode
  }
}

function fail(message, exitCode = 1) {
  throw new CoworkReceiptError(message, exitCode)
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

// 任一段是 symlink 就拒絕：收據與來源都住在 repo 內固定位置，容忍 symlink 等於讓外面
// 任意檔案冒充本集來源，對帳出來的 SHA 就不是這棵樹的事實。
function assertNoSymlinkWithin(root, target, label) {
  const relative = path.relative(root, target)
  if (relative === '' ) return
  if (relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    fail(`${label} 不在 podcast root 內，拒絕動作：${target}`)
  }
  let current = root
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part)
    let stats
    try {
      stats = fs.lstatSync(current)
    } catch (error) {
      if (error.code === 'ENOENT') return
      fail(`${label} 無法確認路徑：${error.message}`)
    }
    if (stats.isSymbolicLink()) fail(`${label} 路徑含 symlink，拒絕動作：${current}`)
  }
}

// 缺檔回 null（交呼叫端決定那算不算失敗）；symlink／非 regular file 一律 fail closed。
function readRegularFile(root, target, label) {
  assertNoSymlinkWithin(root, target, label)
  let stats
  try {
    stats = fs.lstatSync(target)
  } catch (error) {
    if (error.code === 'ENOENT') return null
    fail(`${label} 無法讀取：${error.message}`)
  }
  // symlink 不用在這裡再驗一次：assertNoSymlinkWithin 已經逐段走過同一條路徑，連 leaf 也走。
  // 這裡只擋 symlink 以外的非 regular file（目錄、fifo…），那是上面那支看不到的形狀。
  if (!stats.isFile()) fail(`${label} 必須是 regular file：${target}`)
  return fs.readFileSync(target)
}

function observeArtifact(root, relative, label) {
  const bytes = readRegularFile(root, path.join(root, relative), label)
  if (bytes === null) return { path: relative, present: false, sha256: null, bytes: null }
  return { path: relative, present: true, sha256: sha256(bytes), bytes: bytes.length, text: bytes.toString('utf8') }
}

function withoutText(artifact) {
  const { text: _text, ...rest } = artifact
  return rest
}

function equality(left, right) {
  if (!left.present || !right.present) return null
  return left.sha256 === right.sha256
}

export function receiptPathFor(podcastDir) {
  return path.join(path.resolve(podcastDir), ...HANDOFF_RECEIPT_RELATIVE.split('/'))
}

// 只讀本機檔案：三份 staged 來源、root 對應稿、delivery-receipt、review.md 自審，
// 外加既有 writing checker 的結果。不連網、不呼叫模型、不寫任何東西。
export function observeDeliveryReconciliation({
  podcastDir,
  episode,
  now = new Date(),
  trigger = 'explicit',
  stagedChecker = checkCoworkStaged,
  selfReviewValidator = validateCoworkSelfReview,
}) {
  const root = path.resolve(podcastDir)
  if (!EPISODE_RE.test(String(episode ?? ''))) fail('episode 必須是 ep<N>', 2)
  if (!RECONCILE_TRIGGERS.includes(trigger)) fail(`trigger 不合法：${String(trigger)}`, 2)
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) fail('now 不是合法日期', 2)

  const staged = {
    script: observeArtifact(root, `${episode}/cowork/staged/broadcast-script.md`, 'staged script'),
    research: observeArtifact(root, `${episode}/cowork/staged/research-pack.md`, 'staged research pack'),
    title: observeArtifact(root, `${episode}/cowork/staged/title-and-description.md`, 'staged title'),
  }
  const rootTwins = {
    script: observeArtifact(root, `${episode}/draft.md`, 'root script'),
    title: observeArtifact(root, `${episode}/title-and-description.md`, 'root title'),
  }
  const recordingBinding = observeArtifact(root, `${episode}/recording-binding.json`, 'recording binding')

  const drift = []

  // delivery-receipt 是 Cowork／Codex 那一側宣稱「交付到哪」的本地回執。它宣稱的 SHA 與
  // 現在檔案不同，就代表那份宣稱（含它裡面的 Notion 宣稱）已經不是講現在這一版。
  const deliveryArtifact = observeArtifact(root, `${episode}/cowork/delivery-receipt.json`, 'delivery receipt')
  let deliveryReceipt = null
  let deliveryParseError = null
  if (deliveryArtifact.present) {
    try {
      deliveryReceipt = JSON.parse(deliveryArtifact.text)
    } catch (error) {
      deliveryParseError = error.message
    }
  }
  const claimed = {
    script: deliveryReceipt?.script_sha256 ?? null,
    research: deliveryReceipt?.research_sha256 ?? null,
    title: deliveryReceipt?.title_sha256 ?? null,
  }
  const matches = {
    script: claimed.script === null || !staged.script.present ? null : claimed.script === staged.script.sha256,
    research: claimed.research === null || !staged.research.present ? null : claimed.research === staged.research.sha256,
    title: claimed.title === null || !staged.title.present ? null : claimed.title === staged.title.sha256,
  }
  const deliveryEpisodeMatches = deliveryReceipt === null ? null : deliveryReceipt.episode === episode
  const deliveryFresh = deliveryReceipt === null
    ? null
    : deliveryEpisodeMatches && Object.values(matches).every((value) => value === true)

  // 自審獨立驗一次：writing checker 在更前面的關卡就可能短路（例如 selection validation 失敗），
  // 那樣自審是否過期就永遠問不到。這裡直接拿現在的三份來源重驗 review.md 的當版綁定。
  const reviewArtifact = observeArtifact(root, `${episode}/cowork/review.md`, 'review.md')
  let selfReview = { validated: false, ok: null, errors: [], reason: null }
  if (!reviewArtifact.present) {
    selfReview = { validated: false, ok: null, errors: [], reason: 'review.md 不存在，無自審可驗' }
  } else if (!staged.script.present || !staged.research.present || !staged.title.present) {
    selfReview = { validated: false, ok: null, errors: [], reason: 'staged 三份來源不齊，無法驗自審是否綁當版' }
  } else {
    try {
      const result = selfReviewValidator({
        reviewText: reviewArtifact.text,
        episode,
        sources: { research: staged.research.text, script: staged.script.text, title: staged.title.text },
        now,
      })
      selfReview = { validated: true, ok: Boolean(result.ok), errors: [...(result.errors ?? [])], reason: null }
    } catch (error) {
      selfReview = { validated: false, ok: null, errors: [error.message], reason: '自審驗證器拋錯' }
    }
  }

  // 既有 writing checker：讀本機檔案、不寫檔。它拋錯也要照實記成一次「沒驗成」，
  // 不能因為它炸掉就讓對帳結果看起來乾淨。
  let writingCheck = { ran: false, ok: null, errors: [], scope: null }
  try {
    const result = stagedChecker({ podcastDir: root, episodeArg: episode, phase: 'writing' })
    writingCheck = {
      ran: true,
      ok: Boolean(result.ok),
      errors: [...(result.errors ?? [])],
      scope: result.check_scope ?? null,
    }
  } catch (error) {
    writingCheck = { ran: false, ok: null, errors: [error.message], scope: null }
  }

  if (!staged.script.present) drift.push('staged_script_missing')
  if (equality(rootTwins.script, staged.script) === false) drift.push('root_script_differs_from_staged')
  if (equality(rootTwins.title, staged.title) === false) drift.push('root_title_differs_from_staged')
  if (matches.script === false) drift.push('delivery_receipt_script_sha_stale')
  if (matches.research === false) drift.push('delivery_receipt_research_sha_stale')
  if (matches.title === false) drift.push('delivery_receipt_title_sha_stale')
  if (deliveryParseError !== null) drift.push('delivery_receipt_unparsable')
  if (deliveryEpisodeMatches === false) drift.push('delivery_receipt_episode_mismatch')
  if (selfReview.ok === false) drift.push('self_review_not_bound_to_current_sources')
  if (selfReview.validated === false) drift.push('self_review_not_verifiable')
  if (writingCheck.ok === false) drift.push('writing_check_failed')
  if (writingCheck.ran === false) drift.push('writing_check_did_not_run')

  const revalidationRequired = drift.length > 0

  return {
    schema_version: RECONCILIATION_SCHEMA_VERSION,
    observed_at: now.toISOString(),
    observer: 'run-cowork-handoff.mjs --mode reconcile',
    trigger,
    episode,
    scope: 'Local artifact observation only; not a recording-ready verdict, not mutual review, and not verification of remote Notion contents',
    state: revalidationRequired ? DELIVERY_STATE_DRIFT : DELIVERY_STATE_NO_DRIFT,
    // 本層沒有判定錄音就緒的依據，所以給 null 而不是 false。
    // false 是「問過了，不行」；null + assessed:false 是「這層根本不負責回答這題」。
    // 沒有錄音綁定 ≠ 不能錄——它只代表「還沒綁過一次已錄的音檔」。
    recording_ready: null,
    recording_readiness_assessed: false,
    recording_ready_basis: recordingBinding.present
      ? '本集有 recording-binding.json；本層不解讀它，可否錄音須另依當版錄前驗收與互審判定'
      : '本集無 recording-binding.json（代表尚未綁定已錄音檔，不代表不可錄）；錄音就緒不由本層判定',
    revalidation_required: revalidationRequired,
    sources: {
      script: withoutText(staged.script),
      research: withoutText(staged.research),
      title: withoutText(staged.title),
    },
    root_twins: {
      script: { ...withoutText(rootTwins.script), equals_staged: equality(rootTwins.script, staged.script) },
      title: { ...withoutText(rootTwins.title), equals_staged: equality(rootTwins.title, staged.title) },
    },
    delivery_receipt: {
      ...withoutText(deliveryArtifact),
      parse_error: deliveryParseError,
      claimed_status: deliveryReceipt?.status ?? null,
      claimed_checked_at: deliveryReceipt?.checked_at ?? null,
      claimed_sha256: claimed,
      matches_current_sources: matches,
      matches_episode: deliveryEpisodeMatches,
      fresh: deliveryFresh,
      // 這份回執寫的 status（例如 recording_ready）是**當時的歷史宣稱**，本輪沒有重新驗證過它。
      // 只有「它綁的三份 SHA 還是不是現在這版」可以被本層驗；其餘一律不當成現況。
      claim_state: deliveryReceipt === null
        ? 'absent'
        : (deliveryFresh === true
          ? 'historical-claim-bound-to-current-sources'
          : (deliveryFresh === false ? 'historical-claim-stale' : 'historical-claim-unverifiable')),
      claim_note: '回執欄位是交付當下的宣稱，非本輪驗證結果；本層只重算來源 SHA 是否仍相符',
    },
    self_review: selfReview,
    writing_check: writingCheck,
    notion: {
      // 本地回執說它同步過什麼，我們只轉述這個宣稱，並用「它綁的稿 SHA 是否還是現在這版」
      // 判斷這個宣稱新不新。遠端頁面本輪完全沒讀。
      local_claim: deliveryReceipt === null ? null : {
        page_id: deliveryReceipt.notion?.page_id ?? null,
        url: deliveryReceipt.notion?.url ?? null,
        status: deliveryReceipt.notion?.status ?? null,
        full_script_equal: deliveryReceipt.checks?.notion_full_script_equal ?? null,
        blocks: deliveryReceipt.checks?.notion_blocks ?? null,
      },
      local_claim_fresh: deliveryEpisodeMatches === null ? null
        : deliveryEpisodeMatches === false ? false
          : matches.script === null || matches.title === null ? null
            : matches.script && matches.title,
      remote_verified: false,
      note: '未連線 Notion；只讀本地 delivery-receipt 的宣稱，未驗遠端頁面內容',
    },
    drift,
    next_action: revalidationRequired
      ? '交 Code／Codex 逐項處理上列 drift 後重跑 writing check 與當版自審；本層只記錄觀察，不代為重建任何產出物'
      : '本輪觀察未見漂移；錄音就緒與 Notion 內容仍各自核對，不由本層代為宣稱',
  }
}

function readExistingReceipt(root, receiptPath) {
  const bytes = readRegularFile(root, receiptPath, 'cowork 交接收據')
  if (bytes === null) {
    fail(`post-close cowork 交接收據不存在，reconcile 不代 producer 生收據：${receiptPath}`)
  }
  let parsed
  try {
    parsed = JSON.parse(bytes.toString('utf8'))
  } catch (error) {
    fail(`cowork 交接收據解析失敗，保留原檔不覆寫：${error.message}`)
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail('cowork 交接收據頂層必須是物件，保留原檔不覆寫')
  }
  return { bytes, sha256: sha256(bytes), receipt: parsed }
}

// 序列化只靠 mkdir 的原子性：無逾時、無 mtime 搶奪。卡住就是卡住，要人工看一眼再刪，
// 跟 cowork-session-guard 同一個立場——自動搶鎖會讓「誰在寫」這件事變成猜的。
//
// 這把鎖現在**兩個真實 writer 都拿**（本檔的 reconcile、producer 的 python writer），
// 所以 read-modify-write 整段是序列化的。臨界區要短：觀察（讀 staged 三份、跑 checker）
// 一律在鎖外做完，鎖裡只有「重讀收據 → 存檔舊 bytes → 原子替換」。
export function withReceiptWriterLock(directory, action) {
  const lockDir = path.join(directory, RECEIPT_LOCK_DIRNAME)
  try {
    fs.mkdirSync(lockDir, { recursive: false })
  } catch (error) {
    if (error.code === 'EEXIST') {
      fail(`另一個收據 writer 正在進行（未寫入任何東西）：${lockDir}`)
    }
    fail(`無法建立收據 writer lock：${error.message}`)
  }
  try {
    return action()
  } finally {
    try { fs.rmdirSync(lockDir) } catch { /* best effort：留著只會擋下一次，不會弄髒收據 */ }
  }
}

export function historyDirFor(directory) {
  return path.join(directory, HISTORY_DIRNAME)
}

// 把「被取代的那一份」的**原始 bytes**存起來。content-addressed：檔名就是內容的 sha256，
// 所以同一份內容只會存一次，也沒有「兩個不同版本搶同一個檔名」這種碰撞。
// 已存在的同名檔一律重算 hash 驗過才複用；對不上就整個放棄（那代表有人動過 archive）。
export function archiveReceiptBytes({ root, directory, bytes, sha256Hex, now, archivedBy, episode, runId }) {
  const historyDir = historyDirFor(directory)
  const objectsDir = path.join(historyDir, HISTORY_OBJECTS_DIRNAME)
  const objectPath = path.join(objectsDir, `${sha256Hex}.json`)
  const indexPath = path.join(historyDir, HISTORY_INDEX_BASENAME)
  for (const [target, label] of [[historyDir, 'history 目錄'], [objectsDir, 'history objects 目錄'], [objectPath, 'history object'], [indexPath, 'history index']]) {
    assertNoSymlinkWithin(root, target, label)
  }
  fs.mkdirSync(objectsDir, { recursive: true })

  const existing = readRegularFile(root, objectPath, 'history object')
  if (existing === null) {
    const temporary = `${objectPath}.tmp-${process.pid}-${crypto.randomUUID()}`
    fs.writeFileSync(temporary, bytes, { flag: 'wx' })
    try {
      fs.renameSync(temporary, objectPath)
    } catch (error) {
      try { fs.unlinkSync(temporary) } catch { /* best effort */ }
      fail(`history object 寫入失敗，收據未動：${error.message}`)
    }
  } else if (sha256(existing) !== sha256Hex) {
    fail(`history object 內容與檔名 hash 不符，拒絕動作（archive 已被外力改過）：${objectPath}`)
  }

  const pointer = {
    archived_at: now.toISOString(),
    sha256: sha256Hex,
    bytes: bytes.length,
    path: path.relative(root, objectPath).split(path.sep).join('/'),
    archived_by: archivedBy,
  }
  fs.appendFileSync(indexPath, `${JSON.stringify({ ...pointer, episode: episode ?? null, run_id: runId ?? null })}\n`, 'utf8')
  return pointer
}

// 收據本身只留指標，不內嵌舊收據：內嵌會被 producer 下一輪整份沖掉，而且重新序列化之後
// 那個 sha256 已經對不回原始 bytes。要拿回原文就照 history[i].path 讀 object。
function buildNextReceipt({ prior, observation, archived, historyRelativeDir }) {
  const { history: priorHistory, ...rest } = prior
  const history = Array.isArray(priorHistory) ? [...priorHistory] : []
  if (archived !== null) history.push(archived)
  return {
    ...rest,
    status_scope: 'research-input-handoff-only',
    current_delivery_state: observation.state,
    current_observed_at: observation.observed_at,
    history_archive: {
      dir: historyRelativeDir,
      index: `${historyRelativeDir}/${HISTORY_INDEX_BASENAME}`,
      note: 'history[] 只是指標；被取代那一份的原始 bytes 在 dir/objects/<sha256>.json，producer 下一輪不會刪它',
    },
    history,
    delivery_reconciliation: observation,
  }
}

export function reconcileCoworkHandoffReceipt({
  podcastDir,
  episode,
  now = new Date(),
  trigger = 'explicit',
  dryRun = false,
  stagedChecker = checkCoworkStaged,
  selfReviewValidator = validateCoworkSelfReview,
}) {
  const root = path.resolve(podcastDir)
  if (!EPISODE_RE.test(String(episode ?? ''))) fail('episode 必須是 ep<N>', 2)
  const receiptPath = receiptPathFor(root)
  const directory = path.dirname(receiptPath)

  const existing = readExistingReceipt(root, receiptPath)
  if (existing.receipt.episode !== episode) {
    fail(
      `收據 episode=${JSON.stringify(existing.receipt.episode)} 與要求的 ${episode} 不符，` +
      '拒絕覆寫（歷史 reconcile 要對準收據本身那一集）',
    )
  }

  // 觀察在鎖外做完：它要讀 staged 三份來源、跑 writing checker 與自審驗證器，
  // 那是臨界區裡最不該待的東西。鎖裡只留 read-modify-write。
  const observation = observeDeliveryReconciliation({
    podcastDir: root, episode, now, trigger, stagedChecker, selfReviewValidator,
  })
  const historyRelativeDir = path.relative(root, historyDirFor(directory)).split(path.sep).join('/')

  if (dryRun) {
    return {
      receiptPath,
      written: false,
      dryRun: true,
      priorSha256: existing.sha256,
      observation,
      archived: null,
      // dry-run 不存檔也不追加指標：不預告一筆還沒發生的存檔。
      receipt: buildNextReceipt({ prior: existing.receipt, observation, archived: null, historyRelativeDir }),
    }
  }

  let archived = null
  let next = null
  withReceiptWriterLock(directory, () => {
    // producer 的 python writer 拿同一把鎖，所以這裡讀到的就是我要換掉的那一份，
    // 而且在我 rename 之前沒有別的 writer 能插進來。這次重讀是唯一的 snapshot 依據。
    const recheck = readExistingReceipt(root, receiptPath)
    if (recheck.sha256 !== existing.sha256) {
      // 拿到鎖之前 producer 已經寫過新的一輪：我手上的觀察是對舊那份做的，
      // 寫下去等於把新 run 蓋掉。整個放棄，重跑一次即可。
      fail('reconcile 期間收據已被別人改寫（sha256 不符），未寫入任何東西')
    }
    if (recheck.receipt.episode !== episode) {
      fail('reconcile 期間收據 episode 被改寫，未寫入任何東西')
    }
    archived = archiveReceiptBytes({
      root,
      directory,
      bytes: recheck.bytes,
      sha256Hex: recheck.sha256,
      now,
      archivedBy: `reconcile:${trigger}`,
      episode: recheck.receipt.episode ?? null,
      runId: recheck.receipt.run_id ?? null,
    })
    next = buildNextReceipt({ prior: recheck.receipt, observation, archived, historyRelativeDir })
    const temporary = path.join(directory, `${path.basename(receiptPath)}.reconcile-${process.pid}-${crypto.randomUUID()}`)
    fs.writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
    try {
      fs.renameSync(temporary, receiptPath)
    } catch (error) {
      try { fs.unlinkSync(temporary) } catch { /* best effort */ }
      fail(`收據原子替換失敗，原檔未動：${error.message}`)
    }
  })

  return {
    receiptPath, written: true, dryRun: false,
    priorSha256: existing.sha256, observation, receipt: next, archived,
  }
}

// 自動 hook 專用：任何失敗都只回報，絕不拋。呼叫端（writing prepare 成功之後、
// guard release 成功之後）的結果不得被對帳影響——release 已經完成了，鎖也已經釋放了。
export function tryAutomaticReconcile({
  podcastDir,
  episode,
  trigger,
  now = new Date(),
  firstEpisode = AUTOMATIC_RECONCILE_FIRST_EPISODE,
  reconcile = reconcileCoworkHandoffReceipt,
}) {
  // 隔離 replay root 自己那份收據不進自動對帳：replay 的結果不能長得像正式交付的一筆。
  // 判準用路徑而不是呼叫端傳來的旗標——旗標是宣稱，路徑是 assertIsolatedReplayRoot 實際強制的事實。
  if (isReplayRootPath(podcastDir)) {
    return { status: 'skipped', reason: `隔離 replay root 不自動對帳正式收據：${podcastDir}` }
  }
  if (!EPISODE_RE.test(String(episode ?? ''))) {
    return { status: 'skipped', reason: `episode 形狀不合法，未對帳：${String(episode)}` }
  }
  if (Number(String(episode).slice(2)) < firstEpisode) {
    return { status: 'skipped', reason: `ep${firstEpisode} 起才自動對帳；${episode} 只接受明示 --mode reconcile` }
  }
  try {
    const result = reconcile({ podcastDir, episode, now, trigger })
    return {
      status: 'reconciled',
      reason: null,
      receiptPath: result.receiptPath,
      revalidationRequired: result.observation.revalidation_required,
      state: result.observation.state,
      drift: result.observation.drift,
    }
  } catch (error) {
    const missingReceipt = error instanceof CoworkReceiptError && /交接收據不存在/u.test(error.message)
    return { status: missingReceipt ? 'skipped' : 'failed', reason: error.message }
  }
}

// 兩個 wrapper（writing prepare 結束、guard release 結束）共用同一支：同樣的 gate、
// 同樣的吞例外行為、同樣一行輸出。呼叫端不自己重寫一份，不然兩邊會慢慢長歪。
export function reportAutomaticReconcile({
  podcastDir, episode, trigger, now = new Date(), log = console, attempt = tryAutomaticReconcile,
}) {
  let result
  try {
    result = attempt({ podcastDir, episode, trigger, now })
  } catch (error) {
    // attempt 照約定不該拋；真拋了也只記一行，絕不讓它污染上游已完成的動作。
    result = { status: 'failed', reason: `對帳器本身拋錯：${error.message}` }
  }
  if (result.status === 'reconciled') {
    log.log(
      `COWORK_HANDOFF_RECONCILED ${episode} trigger=${trigger} ` +
      `revalidation_required=${result.revalidationRequired} drift=${result.drift.length} ` +
      `state=${result.state}`,
    )
  } else {
    log.log(`COWORK_HANDOFF_RECONCILE_${result.status.toUpperCase()} ${episode} trigger=${trigger} ${result.reason}`)
  }
  return result
}
