#!/usr/bin/env node
// 錄音截止備援：週三／週五 17:30 與 18:15 跑。
//
// 為什麼：自動 lane 一卡住，狀態就寫「負責：Code」，但沒有任何程式會接手；EP57–EP60 每集都是
// 等到本人開罵，才由 Claude 手寫快速稿（EP60：15:04 原料齊，19:4x 才有稿）。
// 這支在截止點檢查「有沒有可錄稿」，沒有就直接叫一個 Claude 用現有原料寫備援稿，
// 寫完自己過固定單元檢查，再推手機；不碰正常 lane 的 state、不寫 Notion、不 commit。
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { acquireGuard, releaseGuard } from './cowork-session-guard.mjs'
import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { notifyLaneResult } from './lib/production-notify.mjs'
import { runAuthorChild } from './run-podcast-author-job.mjs'
import { runBiaotaiPreview } from './podcast-biaotai-preview.mjs'
import { resolvePriorFriday } from './lib/previous-friday.mjs'
import { PREVIEW_COMPLETE_FILE, readCompletePreview } from './lib/biaotai-preview-complete.mjs'
import { acceptanceIdentity } from './lib/acceptance-identity.mjs'

const PODCAST_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WORKSPACE_ROOT = path.resolve(PODCAST_DIR, '../../..')
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
const taipeiDate = (now) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(now)

export function todaysEpisode(podcastDir, now) {
  const registry = readJson(path.join(podcastDir, 'episode-registry.json'))
  const today = taipeiDate(now)
  const hit = Object.entries(registry?.episodes ?? {}).find(([, entry]) => entry?.air_date === today)
  if (!hit || !['wed', 'fri'].includes(hit[1].slot_type)) return null
  return { episodeArg: hit[0], slotType: hit[1].slot_type, airDate: today }
}

// 與 checker 同一個 resolver：同一天兩集時兩邊都沒有勝出者，原料不列前集、checker 報輸入問題（Codex R11 H1）。
function previousFriday(podcastDir, target) {
  const registry = readJson(path.join(podcastDir, 'episode-registry.json'))
  if (!registry?.episodes) return null
  return resolvePriorFriday(registry.episodes, { airDate: target.airDate, episode: Number(target.episodeArg.slice(2)) }).prior?.episodeArg ?? null
}

// 只列實際存在的檔：缺件就讓主筆知道缺，不叫它憑空補。
export function materialList(podcastDir, target) {
  const ep = target.episodeArg
  const prior = target.slotType === 'fri' ? previousFriday(podcastDir, target) : null
  const candidates = [
    ['受眾與口吻 canonical', 'audience-and-tone.md'],
    ['奎叔口吻 canonical', 'voice-profile-奎叔.md'],
    ['集型與固定段落鐵則（§1、§4.1）', 'ep-planning-checklist.md'],
    ['本集研究交接', `${ep}/cowork/brief.research.json`],
    ['本集共享研究', `${ep}/cowork/shared-research.json`],
    ['盤後大盤資料', `${ep}/editorial-intake-sources/postclose/market-pack.postclose.json`],
    ['盤後族群榜資料', `${ep}/editorial-intake-sources/postclose/sector-board.postclose.json`],
    ['本人持倉確認', `${ep}/holdings-source.md`],
    ...(target.slotType === 'fri' ? [
      ['上週公開主張開獎結果', `${ep}/verdicts.computed.json`],
      ['上週公開主張原文', prior && `${prior}/published-calls.json`],
      ['上週預告事件', prior && `${prior}/event-forward-register.json`],
      ['上週每週台股大小事預告', prior && `${prior}/每週台股大小事/editorial.json`],
      // 早版只有帶完成標記的才給模型；半套檔當作沒有（Codex R10 H2）。
      ['本週誰先表態掃描（錄前早版）', readCompletePreview(podcastDir, ep) && `${ep}/biaotai-preview/biaotai-scan.md`],
    ] : [
      ['本週族群榜', `${ep}/sector-board.json`],
    ]),
  ]
  return candidates.filter(([, rel]) => rel).map(([label, rel]) => ({ label, rel, exists: fs.existsSync(path.join(podcastDir, rel)) }))
}

export function buildBrief(podcastDir, target, materials) {
  const out = `${target.episodeArg}/fallback/fallback-draft.md`
  const checker = target.slotType === 'fri'
    ? `node tools/check-friday-fixed-units.mjs ${target.episodeArg} --script ${out} --apply-anyway`
    : `node tools/check-fixed-units.mjs ${target.episodeArg} --script ${out} --apply-anyway`
  return [
    `# 錄音截止備援稿 · ${target.episodeArg}（${target.airDate} ${target.slotType === 'fri' ? '週五' : '週三'}）`,
    '',
    '自動主筆 lane 到截止點還沒交出可錄稿。你的工作：用下面已存在的原料，寫一份本人今晚可以直接念的完整口播稿。',
    `工作目錄：${podcastDir}。只寫 ${out}（不存在的目錄自己建）；不改任何其他檔、不寫 Notion、不 commit、不 push。`,
    '',
    '## 原料（只用存在的；缺的照實寫在稿尾的「缺件」小節，不准憑記憶補數字）',
    ...materials.map((m) => `- ${m.label}：${m.exists ? m.rel : `（缺）${m.rel}`}`),
    '',
    '## 稿件硬規則（本人多次糾正過，違反就是重寫）',
    '- 先讀 audience-and-tone.md 與 voice-profile-奎叔.md，照它們寫。開場先丟本週主角與衝突，結尾回扣開場。',
    '- 第一段大盤週報只用累計口徑：週漲跌、最多三個必要數字，挑一個真正的轉折點；禁止週一到週五逐日各一行。',
    '- 週五第一段要有下週行事曆：法說會、營收／財報、除權息、國際大事四類逐類交代（有事件講日期＋為什麼留意＋觀點，沒有就明說沒有）。',
    '- 週五第二段：上週公開主張每一檔都點名開獎（失準更要講）；上週預告事件每件放 <!-- event-review:事件id -->、上週每週台股大小事 preview 每格放 <!-- weekly-preview:事件id -->，還沒到期就講哪天對；有「誰先表態」單元並點到榜上個股。',
    '- 倍數（本益比等）一定講清楚是什麼倍數、用哪段獲利，最好換算成股價；常見詞（法說會、權證、大盤）不用解釋。',
    '- 不准有流程旁白、自我說明、「攤開講」「放上桌」這類 AI 味用語；不要粗體；不要把「資料來源」放進口播。',
    '- 持倉只講 holdings-source.md 已確認的事實。',
    '',
    '## 交稿前',
    `- 跑：${checker}`,
    '- 有 BLOCK 就改到 PASS；最後一行印出 checker 結果。',
  ].join('\n')
}

const MIN_DRAFT_BYTES = 3000 // 一集口播稿至少數千字；低於這個量就是沒寫完或只寫了標題

// 正文 gate 的三態結果：PASS／CONTENT_BLOCK（稿不合格，重寫才有用）／CHECKER_ERROR（檢查器自己壞了：
// 崩潰、語法錯、逾時、集型設定不適用）。只有 CLI 正常跑完寫出、且綁同一份稿 SHA 的結果檔才算 PASS 或
// CONTENT_BLOCK；其餘一律 CHECKER_ERROR——不扣寫稿次數、不動稿、不叫模型（Codex R7 新 F1）。
// 跑一次 check-fixed-units 並讀結構化結果。結果必須綁本次目標的集數、集型、播出日（Codex R8 F1：
// registry 中途被改成另一集型時，同一份稿可能用錯的規則 PASS），稿件模式另綁稿件 bytes SHA。
function runFixedUnits(podcastDir, target, { draft = null, timeoutMs = 60_000 }) {
  const dir = draft ? path.dirname(draft) : path.join(podcastDir, target.episodeArg, 'fallback')
  fs.mkdirSync(dir, { recursive: true })
  const verdictFile = path.join(dir, `.verdict-${process.pid}-${crypto.randomUUID()}.json`)
  const mode = draft ? ['--script', draft] : ['--inputs-only']
  const run = spawnSync(process.execPath, [path.join(podcastDir, 'tools/check-fixed-units.mjs'), target.episodeArg,
    ...mode, '--apply-anyway', '--verdict', verdictFile], { cwd: podcastDir, encoding: 'utf8', timeout: timeoutMs })
  let verdict = null
  try { verdict = JSON.parse(fs.readFileSync(verdictFile, 'utf8')) } catch { verdict = null } finally { fs.rmSync(verdictFile, { force: true }) }
  const detail = { exit: run.status, signal: run.signal ?? null, error: run.error ? String(run.error.code ?? run.error.message) : null,
    stderr_tail: String(run.stderr ?? '').slice(-2000), verdict_status: verdict?.status ?? null,
    verdict_identity: verdict ? { episode: verdict.episode, slot_type: verdict.slot_type, air_date: verdict.air_date,
      contract_identity: verdict.contract_identity ?? null, pinned_contract_identity: target.contractIdentity ?? null } : null }
  // 驗收契約版本也要相同：集數／集型／播出日不變、只改 episode-types 的段落規則，同一份稿可能從不合格變成合格
  // （Codex R9 N1）。target.contractIdentity 是 runner 開工時釘住的值，沒釘住就一律不採用。
  const identity = verdict?.protocol === 'fixed-units-verdict/v1' && verdict.episode === target.episodeArg
    && verdict.slot_type === target.slotType && verdict.air_date === target.airDate
    && /^[0-9a-f]{64}$/.test(target.contractIdentity ?? '') && verdict.contract_identity === target.contractIdentity
  const bytes = draft ? verdict?.script_sha256 === sha256File(draft) : verdict?.mode === 'inputs-only'
  return { verdict: identity && bytes ? verdict : null, run, detail, identityMismatch: Boolean(verdict) && !identity }
}

function checkerError({ run, detail, identityMismatch }) {
  const reason = identityMismatch
    ? `檢查契約與本次目標不符（${JSON.stringify(detail.verdict_identity)}）`
    : `檢查程式沒有正常跑完（exit ${run.status}${run.signal ? `，signal ${run.signal}` : ''}${detail.error ? `，${detail.error}` : ''}${detail.verdict_status ? `，結果 ${detail.verdict_status}` : ''}）`
  return { status: 'CHECKER_ERROR', ok: false, detail, issues: [reason] }
}

const inputUnavailable = (verdict, run, detail) => verdict?.status === 'INPUT_UNAVAILABLE' && run.status === 3
  && Array.isArray(verdict.issues) && verdict.issues.length
  ? { status: 'INPUT_UNAVAILABLE', ok: false, issues: verdict.issues, detail } : null

export function checkDraft(podcastDir, target, draft, { timeoutMs = 60_000 } = {}) {
  const result = runFixedUnits(podcastDir, target, { draft, timeoutMs })
  const { verdict, run, detail } = result
  if (verdict?.status === 'PASS' && run.status === 0) return { status: 'PASS', ok: true, issues: [], detail }
  if (verdict?.status === 'CONTENT_BLOCK' && run.status === 1 && Array.isArray(verdict.issues) && verdict.issues.length) {
    return { status: 'CONTENT_BLOCK', ok: false, issues: verdict.issues, detail }
  }
  return inputUnavailable(verdict, run, detail) ?? checkerError(result)
}

// 叫模型之前：驗收母體讀得到嗎？讀不到就不寫稿、不扣額度（Codex R8 F2）。
export function checkInputs(podcastDir, target, { timeoutMs = 60_000 } = {}) {
  const result = runFixedUnits(podcastDir, target, { timeoutMs })
  const { verdict, run, detail } = result
  if (verdict?.status === 'INPUTS_READY' && run.status === 0) return { status: 'INPUTS_READY', ok: true, issues: [], detail }
  return inputUnavailable(verdict, run, detail) ?? checkerError(result)
}
// 測試替身只回 { ok, issues } 時視為正常跑完的內容結果。
const verdictOf = (check) => check?.status ?? (check?.ok ? 'PASS' : 'CONTENT_BLOCK')

function recordingReady(podcastDir, episodeArg) {
  const run = spawnSync(process.execPath, [path.join(podcastDir, 'tools/check-recording-ready.mjs'), episodeArg],
    { cwd: podcastDir, encoding: 'utf8', timeout: 10 * 60_000 })
  return run.status === 0
}

const MAX_FALLBACK_ATTEMPTS = 2
const sha256File = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const CHECKER_FILES = ['tools/check-fixed-units.mjs', 'tools/lib/friday-fixed-units.mjs', 'tools/lib/wednesday-sector-board.mjs']
// 檢查程式實際讀的榜單 JSON（正式與錄前早版）：brief 只列 md，JSON 換了也要讓舊收據失效。
const checkerInputs = (target) => [`${target.episodeArg}/biaotai-scan.json`, `${target.episodeArg}/biaotai-preview/biaotai-scan.json`,
  `${target.episodeArg}/biaotai-preview/${PREVIEW_COMPLETE_FILE}`,
  `${target.episodeArg}/sector-board.json`]

// 成功收據綁「寫稿當下的原料與檢查程式」：原料更正（例如本人補持倉）或檢查程式改版後，舊收據不再有效。
export function fallbackInputDigest(podcastDir, target) {
  const entries = [
    ['contract_identity', target.contractIdentity ?? null],
    ...materialList(podcastDir, target).map((m) => [m.rel, m.exists ? sha256File(path.join(podcastDir, m.rel)) : null]),
    ...[...CHECKER_FILES, ...checkerInputs(target)].map((rel) => [rel, fs.existsSync(path.join(podcastDir, rel)) ? sha256File(path.join(podcastDir, rel)) : null]),
  ]
  return crypto.createHash('sha256').update(JSON.stringify(entries)).digest('hex')
}

export async function runDeadline({ podcastDir = PODCAST_DIR, now = new Date(), deps = {} } = {}) {
  const target = todaysEpisode(podcastDir, now)
  if (!target) return { status: 'NOT_DUE' }
  // 開工釘住驗收契約；讀不了就留 null，之後每個 verdict 都會因身分不符被當檢查器問題，不會誤放行。
  try { target.contractIdentity = acceptanceIdentity(loadEpisodeContract({ podcastDir, episodeArg: target.episodeArg })) } catch { target.contractIdentity = null }
  const isReady = deps.recordingReady ?? recordingReady
  if (isReady(podcastDir, target.episodeArg)) return { status: 'NORMAL_LANE_READY', episode: target.episodeArg }
  const dir = path.join(podcastDir, target.episodeArg, 'fallback')
  const draft = path.join(dir, 'fallback-draft.md')
  const receiptFile = path.join(dir, 'receipt.json')
  const prior = readJson(receiptFile)
  // 已有稿件只在「同一份 bytes 有通過的驗收收據」時才算寫好；沒收據或失敗收據的舊稿不能二次放行。
  // 收據只證明「當時」過。檢查程式間接讀的規則檔（episode-types、registry、helper）列舉不完——
  // R4、R5、R6 三次都是補清單、三次都被穿過——所以捷徑一律當場重跑同一個正文 gate，現在不過就當失效、重寫。
  // input_digest 仍保留：本人補持倉這類原料更正，正文 gate 不一定看得出來，但稿子必須重寫。
  // FALLBACK_PENDING_VERIFY＝模型寫完稿時檢查器壞了：稿保留，這一 tick 只重驗，不重寫。
  let staleIssues = null
  if (fs.existsSync(draft) && fs.statSync(draft).size > 0 && ['FALLBACK_DRAFT_WRITTEN', 'FALLBACK_PENDING_VERIFY'].includes(prior?.status)
      && prior.draft_sha256 === sha256File(draft) && prior.input_digest === fallbackInputDigest(podcastDir, target)) {
    const recheck = (deps.checkDraft ?? checkDraft)(podcastDir, target, draft)
    const verdict = verdictOf(recheck)
    const rel = path.relative(podcastDir, draft)
    if (verdict === 'CHECKER_ERROR') {
      return { status: 'FALLBACK_CHECKER_ERROR', episode: target.episodeArg, draft: rel, check_issues: recheck.issues, checker: recheck.detail ?? null }
    }
    // 指紋相同不代表當初那份原料可判：寫稿時檢查器壞掉（只能回 CHECKER_ERROR）而原料其實也壞，收據就會綁著
    // 壞原料存成待驗。只修好檢查器、原料不動時，指紋仍相同，這裡才會看到 INPUT_UNAVAILABLE——此時不能把
    // 待驗稿判成不合格（Codex R9 N4 推翻了「此分支被指紋支配」的說法）。
    if (verdict === 'INPUT_UNAVAILABLE') {
      return { status: 'FALLBACK_INPUT_UNAVAILABLE', episode: target.episodeArg, draft: rel, check_issues: recheck.issues }
    }
    if (verdict === 'PASS' && prior.status === 'FALLBACK_DRAFT_WRITTEN') {
      return { status: 'FALLBACK_ALREADY_WRITTEN', episode: target.episodeArg, draft: rel }
    }
    // 待驗稿的結果落定：次數維持模型實際呼叫的那一次，不另扣。
    fs.writeFileSync(receiptFile, `${JSON.stringify({ ...prior, status: verdict === 'PASS' ? 'FALLBACK_DRAFT_WRITTEN' : 'FALLBACK_CHECK_FAILED',
      checked_at: now.toISOString(), check_issues: recheck.issues, verified_after_checker_error: true }, null, 2)}\n`)
    if (verdict === 'PASS') return { status: 'FALLBACK_DRAFT_WRITTEN', episode: target.episodeArg, draft: rel, check_issues: [], verified_after_checker_error: true }
    staleIssues = recheck.issues
  }
  const attempts = readJson(receiptFile)?.attempts ?? 0
  if (attempts >= MAX_FALLBACK_ATTEMPTS) {
    return { status: 'FALLBACK_ATTEMPTS_EXHAUSTED', episode: target.episodeArg, attempts, reason: prior?.reason ?? prior?.status ?? null }
  }
  // 跟正常主筆搶同一把 writer guard（ep<N>/cowork/.session-lock）：持有期間涵蓋掃描、模型與驗收。
  let guard
  try {
    guard = (deps.acquire ?? acquireGuard)({ podcastDirArg: podcastDir, episodeArg: target.episodeArg, actor: 'claude-code' })
  } catch (error) {
    if (String(error?.message ?? '').includes('BUSY')) return { status: 'GUARD_BUSY', episode: target.episodeArg }
    throw error
  }
  let keepGuard = false
  fs.mkdirSync(dir, { recursive: true })
  const writeReceipt = (fields) => fs.writeFileSync(receiptFile, `${JSON.stringify({
    attempts: attempts + 1, checked_at: now.toISOString(), ...fields,
  }, null, 2)}\n`)
  try {
    // 先做備援自己負責的確定性補產（缺榜時跑錄前早版 scan），再判輸入：順序反過來時，缺榜會被當成
    // 輸入不可用而永遠走不到補產（Codex R9 N2，c22f10b 引入的回歸）。
    const biaotaiRc = readCompletePreview(podcastDir, target.episodeArg)
      ? 'PREVIEW_ALREADY_WRITTEN'
      : ((deps.biaotai ?? runBiaotaiPreview)(podcastDir, target)?.status ?? null)
    // 驗收母體讀不到時重寫沒用：不 rename 舊稿、不扣次數、不叫模型。檢查器自己壞了（CHECKER_ERROR）
    // 不代表輸入有問題：照常寫稿，寫完驗不了就存待驗（R7 F1 的語意）。
    const inputs = (deps.checkInputs ?? checkInputs)(podcastDir, target)
    if (inputs.status === 'INPUT_UNAVAILABLE') {
      return { status: 'FALLBACK_INPUT_UNAVAILABLE', episode: target.episodeArg, draft: null, check_issues: inputs.issues,
        biaotai_preview_rc: biaotaiRc, ...(staleIssues ? { stale_receipt_issues: staleIssues } : {}) }
    }
    if (fs.existsSync(draft)) fs.renameSync(draft, path.join(dir, `fallback-draft.rejected-${attempts}.md`))
    const materials = materialList(podcastDir, target)
    // 收據記「模型開始寫之前看到的原料」：稿件依據的是這一版。寫稿期間原料若被改（或壞掉後修好），
    // 下一次比對才分得出要重寫還是只重驗。
    const inputDigestBefore = fallbackInputDigest(podcastDir, target)
    const brief = path.join(dir, `brief-${attempts + 1}.md`)
    fs.writeFileSync(brief, `${buildBrief(podcastDir, target, materials)}\n`)
    const run = deps.runModel ?? ((briefFile) => runAuthorChild('/bin/bash',
      [path.join(WORKSPACE_ROOT, 'scripts/launch-claude.sh'), '--local', briefFile],
      { cwd: WORKSPACE_ROOT, log: path.join(dir, 'model.log'), timeoutMs: 40 * 60_000,
        env: { ...process.env, CLAUDE_MODEL: 'claude-opus-5-5', CLAUDE_CODE_EFFORT_LEVEL: 'medium' } }))
    const result = await run(brief)
    const base = {
      episode: target.episodeArg,
      model_exit: result?.code ?? null,
      biaotai_preview_rc: biaotaiRc,
      missing_materials: materials.filter((m) => !m.exists).map((m) => m.rel),
      ...(staleIssues ? { stale_receipt_issues: staleIssues } : {}),
    }
    // 模型群組還活著：保留 guard，正常主筆與下一輪備援都不會在它寫到一半時進來。
    if (result?.group_gone === false) {
      keepGuard = true
      writeReceipt({ status: 'FALLBACK_GROUP_ALIVE', reason: 'model group still alive' })
      return { ...base, status: 'FALLBACK_GROUP_ALIVE', draft: null }
    }
    const size = fs.existsSync(draft) ? fs.statSync(draft).size : 0
    if (result?.code !== 0 || size < MIN_DRAFT_BYTES) {
      const reason = result?.code !== 0 ? `model exit ${result?.code}` : `稿件只有 ${size} bytes`
      writeReceipt({ status: 'FALLBACK_FAILED', reason, draft_sha256: size ? sha256File(draft) : null })
      return { ...base, status: 'FALLBACK_FAILED', draft: size ? path.relative(podcastDir, draft) : null, reason }
    }
    const check = (deps.checkDraft ?? checkDraft)(podcastDir, target, draft)
    if (['CHECKER_ERROR', 'INPUT_UNAVAILABLE'].includes(verdictOf(check))) {
      writeReceipt({ status: 'FALLBACK_PENDING_VERIFY', draft_sha256: sha256File(draft), input_digest: inputDigestBefore,
        model_exit: result.code, check_issues: check.issues, checker: check.detail ?? null })
      const pendingStatus = verdictOf(check) === 'INPUT_UNAVAILABLE' ? 'FALLBACK_INPUT_UNAVAILABLE' : 'FALLBACK_CHECKER_ERROR'
      return { ...base, status: pendingStatus, draft: path.relative(podcastDir, draft), check_issues: check.issues,
        checker: check.detail ?? null, pending_verify: true }
    }
    const status = verdictOf(check) === 'PASS' ? 'FALLBACK_DRAFT_WRITTEN' : 'FALLBACK_CHECK_FAILED'
    writeReceipt({ status, draft_sha256: sha256File(draft), input_digest: inputDigestBefore,
      model_exit: result.code, check_issues: check.issues })
    return { ...base, status, draft: path.relative(podcastDir, draft), check_issues: check.issues }
  } finally {
    if (!keepGuard) (deps.release ?? releaseGuard)({ podcastDirArg: podcastDir, episodeArg: target.episodeArg, token: guard.token })
  }
}

async function main() {
  const result = await runDeadline()
  console.log(JSON.stringify(result, null, 2))
  if (['FALLBACK_DRAFT_WRITTEN', 'FALLBACK_FAILED', 'FALLBACK_CHECK_FAILED', 'FALLBACK_CHECKER_ERROR', 'FALLBACK_INPUT_UNAVAILABLE', 'FALLBACK_GROUP_ALIVE', 'FALLBACK_ATTEMPTS_EXHAUSTED'].includes(result.status)) {
    const sent = await notifyLaneResult({ podcastDir: PODCAST_DIR, lane: 'deadline', result })
    console.log(`notify: ${sent.action}`)
  }
  return ['FALLBACK_FAILED', 'FALLBACK_CHECK_FAILED', 'FALLBACK_CHECKER_ERROR', 'FALLBACK_INPUT_UNAVAILABLE', 'FALLBACK_GROUP_ALIVE', 'FALLBACK_ATTEMPTS_EXHAUSTED'].includes(result.status) ? 1 : 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main()
}
