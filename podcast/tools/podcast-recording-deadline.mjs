#!/usr/bin/env node
// 錄音截止備援：週三／週五 17:30 與 18:15 跑。
//
// 為什麼：自動 lane 一卡住，狀態就寫「負責：Code」，但沒有任何程式會接手；EP57–EP60 每集都是
// 等到本人開罵，才由 Claude 手寫快速稿（EP60：15:04 原料齊，19:4x 才有稿）。
// 這支在截止點檢查「有沒有可錄稿」，沒有就直接叫一個 Claude 用現有原料寫備援稿，
// 寫完自己過固定單元檢查，再推手機；不碰正常 lane 的 state、不寫 Notion、不 commit。
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { notifyLaneResult } from './lib/production-notify.mjs'
import { runAuthorChild } from './run-podcast-author-job.mjs'
import { previewDir, runBiaotaiPreview } from './podcast-biaotai-preview.mjs'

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

function previousFriday(podcastDir, airDate) {
  const registry = readJson(path.join(podcastDir, 'episode-registry.json'))
  return Object.entries(registry?.episodes ?? {})
    .filter(([, entry]) => entry?.slot_type === 'fri' && entry.air_date < airDate)
    .sort((a, b) => a[1].air_date.localeCompare(b[1].air_date)).at(-1)?.[0] ?? null
}

// 只列實際存在的檔：缺件就讓主筆知道缺，不叫它憑空補。
export function materialList(podcastDir, target) {
  const ep = target.episodeArg
  const prior = target.slotType === 'fri' ? previousFriday(podcastDir, target.airDate) : null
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
      ['本週誰先表態掃描（錄前早版）', `${ep}/biaotai-preview/biaotai-scan.md`],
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
    : `（週三）自行對照 ep-planning-checklist §1 週三固定單元：第一段本週族群榜、第二段每週對帳單`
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

function checkDraft(podcastDir, target, draft) {
  if (target.slotType !== 'fri') return { ok: true, issues: [] }
  const run = spawnSync(process.execPath, [path.join(podcastDir, 'tools/check-friday-fixed-units.mjs'), target.episodeArg,
    '--script', draft, '--apply-anyway'], { cwd: podcastDir, encoding: 'utf8', timeout: 60_000 })
  const issues = String(run.stdout ?? '').split('\n').filter((line) => line.includes('BLOCK:')).map((line) => line.replace(/^\s*BLOCK:\s*/u, ''))
  return { ok: run.status === 0, issues: run.status === 0 ? [] : (issues.length ? issues : [`checker exit ${run.status}`]) }
}

function recordingReady(podcastDir, episodeArg) {
  const run = spawnSync(process.execPath, [path.join(podcastDir, 'tools/check-recording-ready.mjs'), episodeArg],
    { cwd: podcastDir, encoding: 'utf8', timeout: 10 * 60_000 })
  return run.status === 0
}

export async function runDeadline({ podcastDir = PODCAST_DIR, now = new Date(), deps = {} } = {}) {
  const target = todaysEpisode(podcastDir, now)
  if (!target) return { status: 'NOT_DUE' }
  const isReady = deps.recordingReady ?? recordingReady
  if (isReady(podcastDir, target.episodeArg)) return { status: 'NORMAL_LANE_READY', episode: target.episodeArg }
  // 正常主筆正持有 guard（正在寫或正在 prepare）：不另起備援，避免兩個模型同時讀寫同一批原料。
  if (fs.existsSync(path.join(podcastDir, target.episodeArg, 'cowork', '.session-lock'))) {
    return { status: 'NORMAL_AUTHOR_RUNNING', episode: target.episodeArg }
  }
  const dir = path.join(podcastDir, target.episodeArg, 'fallback')
  const draft = path.join(dir, 'fallback-draft.md')
  if (fs.existsSync(draft) && fs.statSync(draft).size > 0) {
    return { status: 'FALLBACK_ALREADY_WRITTEN', episode: target.episodeArg, draft: path.relative(podcastDir, draft) }
  }
  fs.mkdirSync(dir, { recursive: true })
  const lock = path.join(dir, '.lock')
  try { fs.mkdirSync(lock) } catch { return { status: 'FALLBACK_RUNNING', episode: target.episodeArg } }
  let keepLock = false
  try {
    const biaotaiRc = fs.existsSync(path.join(previewDir(podcastDir, target.episodeArg), 'biaotai-scan.json'))
      ? 'PREVIEW_ALREADY_WRITTEN'
      : ((deps.biaotai ?? runBiaotaiPreview)(podcastDir, target)?.status ?? null)
    const materials = materialList(podcastDir, target)
    const brief = path.join(dir, `brief-${now.toISOString().slice(11, 16).replace(':', '')}.md`)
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
    }
    // 模型群組還活著：保留鎖，下一輪不再起第二個備援去寫同一個檔。
    if (result?.group_gone === false) {
      keepLock = true
      return { ...base, status: 'FALLBACK_GROUP_ALIVE', draft: null }
    }
    // 只有「模型正常結束＋稿件非空＋固定單元檢查過」才算可錄；存在不等於可用。
    const size = fs.existsSync(draft) ? fs.statSync(draft).size : 0
    if (result?.code !== 0 || size < MIN_DRAFT_BYTES) {
      return { ...base, status: 'FALLBACK_FAILED', draft: size ? path.relative(podcastDir, draft) : null,
        reason: result?.code !== 0 ? `model exit ${result?.code}` : `稿件只有 ${size} bytes` }
    }
    const check = (deps.checkDraft ?? checkDraft)(podcastDir, target, draft)
    return {
      ...base,
      status: check.ok ? 'FALLBACK_DRAFT_WRITTEN' : 'FALLBACK_CHECK_FAILED',
      draft: path.relative(podcastDir, draft),
      check_issues: check.issues,
    }
  } finally {
    if (!keepLock) fs.rmSync(lock, { recursive: true, force: true })
  }
}

async function main() {
  const result = await runDeadline()
  console.log(JSON.stringify(result, null, 2))
  if (['FALLBACK_DRAFT_WRITTEN', 'FALLBACK_FAILED', 'FALLBACK_CHECK_FAILED', 'FALLBACK_GROUP_ALIVE'].includes(result.status)) {
    const sent = await notifyLaneResult({ podcastDir: PODCAST_DIR, lane: 'deadline', result })
    console.log(`notify: ${sent.action}`)
  }
  return ['FALLBACK_FAILED', 'FALLBACK_CHECK_FAILED', 'FALLBACK_GROUP_ALIVE'].includes(result.status) ? 1 : 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main()
}
