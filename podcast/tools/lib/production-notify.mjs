#!/usr/bin/env node
// 製作流程狀態通知：稿件（delivery）與圖卡（cards）各自一則，狀態改變才送、同狀態去重。
// 沿用既有本機 macOS 通知中心（podcast-card-trigger.sh／post-close-trigger.sh 已用的 osascript
// 與 PODCAST_DISABLE_DESKTOP_ALERT 開關）；不新增付費服務、不取任何 recipient。
// 「sent」只代表本機 transport 接受了這則通知，不代表本人已讀；紀錄裡永遠這樣標。
// 通知失敗只記錄、下個 tick 重送同一則；絕不回頭重跑任何內容模型，也不改變 lane 的結果。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { loadEpisodeContract } from './episode-contract.mjs'
import { FRIDAY_PROCESS_TERMINAL_STATUSES } from './research-mainline-statuses.mjs'
import { readTelegramCredentials, telegramTransport, TELEGRAM_CHANNEL } from './telegram-transport.mjs'
import { readTelegramChannelConfig, safeErrorKind } from './telegram-channel-config.mjs'

const SEMANTICS = 'transport_accepted_not_read'
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
const failedSteps = result => (result.steps ?? []).filter(step => step.code !== 0).map(step => `${step.label} 未過`)
const list = value => (Array.isArray(value) ? value : value ? [value] : []).map(x => String(x).trim()).filter(Boolean)

// 來源綁定錯誤（inspector 的下一步是「交程式修復」）歸 Code；稿件／研究內容待修歸主筆。
const DELIVERY_BINDING = new Set(['INPUT_BLOCKED', 'WRITING_BINDING_BLOCKED'])
const DELIVERY_UPSTREAM = new Set(['RESEARCH_REQUIRED', 'RESEARCH_REPAIR_REQUIRED', 'WRITING_PREPARE_REQUIRED', 'WRITING_REQUIRED', 'WRITING_REVIEW_REQUIRED'])
const DELIVERY_CODE = new Set(['REPAIR_REQUIRED', 'RECORDING_REPAIR_REQUIRED', 'DELIVERY_REPAIR_REQUIRED', 'REVIEW_PROCESS_WAITING', 'AUTHOR_TRANSACTION_BLOCKED', 'INBOX_TRANSACTION_BLOCKED', 'WORKER_ERROR', 'INPUT_CHANGED'])
const CARD_DONE = new Set(['CARDS_VERIFIED', 'ALREADY_VERIFIED'])
const CARD_ROLES_BY_WEEKDAY = {
  3: ['weekly_scorecard', 'sector_board'],
  5: ['friday_carousel', 'weekly_taiwan_watch', 'weekly_event_review'],
}
const CARD_IMAGE_COUNT = { weekly_scorecard: 1, sector_board: 1,
  friday_carousel: 4, weekly_taiwan_watch: 4, weekly_event_review: 4 }
const CARD_UPSTREAM = new Set(['WAITING_RAW_DATA', 'WAITING_RESEARCH'])
const CARD_CODE = new Set(['INCOMPLETE', 'PRESENT_UNVERIFIED', 'REVIEW_REQUIRED', 'OUTPUT_CHANGED_REVIEW_REQUIRED', 'INPUT_CHANGED_REVIEW_REQUIRED', 'PROCESS_WAITING', 'REPAIR_REQUIRED', 'MANUAL_DRAFT_ATTENTION_REQUIRED', 'PROTECTED_SOURCE_CHANGED', 'RELEASE_BLOCKED', 'RELEASE_FROZEN_AWAITING_ATTESTATION', 'RELEASE_ATTESTATION_ATTENTION_REQUIRED', 'FINAL_DISPUTED', 'LAUNCHER_UNAVAILABLE', 'WAITING_DISK_SPACE', 'WORKER_ERROR', 'AUTHOR_TRANSACTION_BLOCKED', 'INBOX_TRANSACTION_BLOCKED'])

// 回傳 null＝過渡狀態（NOT_DUE／REVIEWING／RUNNING…），不通知也不動去重紀錄。
export function classifyLaneResult(lane, result = {}) {
  const status = String(result.status ?? '')
  const episode = result.episode ?? null
  // 製作排程本身停擺（殘鎖）：持有 PID 與鎖檔時間放進 missing，所以每次殘鎖事件的 signature 都不同，不會被上一次的去重壓掉。
  if (lane === 'ops') {
    if (status !== 'TICK_LOCK_HOLDER_DEAD') return null
    return { lane, episode: null, status, kind: 'blocked', owner: 'Code（殘鎖）',
      missing: [`持有 PID ${result.holder_pid ?? '未知'}`, `鎖檔時間 ${result.lock_since ?? '未知'}`],
      next: result.next_action ?? 'Code 先確認沒有 production tick 或 delivery repair 在跑，再清除殘鎖' }
  }
  // 錄音截止備援（podcast-recording-deadline.mjs）：正常 lane 截止點沒交稿，備援稿寫好或失敗都要讓本人知道。
  if (lane === 'deadline') {
    if (status === 'FALLBACK_DRAFT_WRITTEN') {
      return { lane, episode, status, kind: 'blocked', owner: '本人（可錄備援稿）',
        missing: list([`正常 lane 未交可錄稿；備援稿：${result.draft}`, ...(result.missing_materials ?? []).map((rel) => `缺原料：${rel}`)]),
        next: '先看備援稿；要上 Notion 跟 Claude 說一聲。' }
    }
    if (status === 'FALLBACK_FAILED' || status === 'FALLBACK_GROUP_ALIVE' || status === 'FALLBACK_ATTEMPTS_EXHAUSTED') {
      return { lane, episode, status, kind: 'blocked', owner: 'Code（備援稿失敗）',
        missing: list([result.reason ?? `model exit ${result.model_exit}`, ...(result.missing_materials ?? []).map((rel) => `缺原料：${rel}`)]),
        next: status === 'FALLBACK_GROUP_ALIVE' ? '備援模型程序還沒結束，鎖保留；先查 ep<N>/fallback/model.log。' : '看 ep<N>/fallback/model.log；這時已過截止點，直接手寫。' }
    }
    if (status === 'FALLBACK_INPUT_UNAVAILABLE') {
      return { lane, episode, status, kind: 'blocked', owner: 'Code（驗收輸入缺件）',
        missing: list([...(result.draft ? [`備援稿：${result.draft}`] : []), ...(result.check_issues ?? [])]),
        next: '前集開獎名單、預告或本集榜單讀不到或壞掉；重寫稿不會變好。補齊輸入後下一次排程只重驗，寫稿次數不扣。' }
    }
    if (status === 'FALLBACK_CHECKER_ERROR') {
      return { lane, episode, status, kind: 'blocked', owner: 'Code（檢查程式故障）',
        missing: list([`備援稿：${result.draft}`, ...(result.check_issues ?? [])]),
        next: '是檢查程式壞了，不是稿不合格；稿與寫稿次數都保留。修好 check-fixed-units 後下一次排程只重驗、不重寫。' }
    }
    if (status === 'FALLBACK_CHECK_FAILED') {
      return { lane, episode, status, kind: 'blocked', owner: '本人＋Code（備援稿有缺段）',
        missing: list([`備援稿：${result.draft}`, ...(result.check_issues ?? [])]),
        next: '稿已寫出但固定單元檢查沒過；Code 照缺項補齊後再交本人錄。' }
    }
    return null
  }
  // 錄音日預檢（podcast-recording-preflight.mjs）：前一晚與當天上午一次列完卡點，本人要回答的直接推手機。
  if (lane === 'preflight') {
    if (status === 'OWNER_INPUT_REQUIRED') {
      return { lane, episode, status, kind: 'blocked', owner: '本人（錄前確認）',
        missing: list(result.owner_asks), next: '回覆 Claude 後由 Claude 建 holdings-source.md；不用等到下午盤後才被問。' }
    }
    if (status === 'CODE_ACTION_REQUIRED') {
      return { lane, episode, status, kind: 'blocked', owner: 'Code（錄前預檢）',
        missing: list(result.code_issues), next: '錄音日 15:00 前處理；這些不處理，下午 lane 會一關一關卡住。' }
    }
    return null
  }
  if (lane === 'calendar') {
    if (['NOT_DUE', 'READY', 'WRITTEN', 'NOT_APPLICABLE'].includes(status)) return null
    return { lane, episode, status: 'INPUT_BLOCKED', kind: 'blocked', owner: 'Code（官方休市表）',
      missing: list(result.error ?? result.errors?.map(item => item.message) ?? result.path),
      next: result.next_action ?? '查當集 TWSE 原始休市表；不能猜交易日，也不能把缺件當成主動 CASH。' }
  }
  if (lane === 'mainline-startup') {
    if (status !== 'WRITER_STARTUP_FAILED') return null
    return { lane, episode, status, kind: 'blocked', owner: 'Code（研究主線程式啟動）',
      missing: list(result.error),
      next: result.next_action ?? '立即查 mainline-preflight.err.log 與選股 writer 的 import graph；這不是正常等待發行。' }
  }
  if (lane === 'mainline') {
    if (['NOT_DUE', 'ISSUED_VERIFIED'].includes(status)) return null
    if (status === 'WRITER_STARTUP_FAILED') return { lane, episode, status, kind: 'blocked',
      owner: 'Code（研究主線程式啟動）', missing: list(result.error),
      next: result.next_action ?? '立即查 mainline-preflight.err.log 與選股 writer 的 import graph；這不是正常等待發行。' }
    if (status === 'WRITER_ATTENTION_REQUIRED') return { lane, episode, status, kind: 'blocked',
      owner: 'Code（研究主線停住）', missing: list(result.writer_status),
      next: result.next_action ?? '立即核對 writer state 與當輪 log；不能把人工處理誤報為自動進行中。' }
    if (status === 'CALENDAR_RULING_REQUIRED') return { lane, episode, status, kind: 'blocked',
      owner: '本人（日曆裁決）', missing: list(result.error),
      next: result.next_action ?? '決定休市週要不發行或正式修訂結算規則；未裁決前不得發行或登記 MISSED。' }
    if (status === 'CALENDAR_EVIDENCE_REQUIRED') return { lane, episode, status, kind: 'blocked',
      owner: 'Code（官方日曆來源）', missing: list(result.error),
      next: result.next_action ?? '補齊當集 TWSE 原始休市表並重驗；不得推定交易日。' }
    if (status === 'TERMINAL_VERIFIED') {
      const terminal = result.settlement_status
      if (terminal === 'MISSED_ISSUANCE') {
        return { lane, episode, status: terminal, kind: 'missed', owner: '研究主線（Codex＋Claude）',
          missing: ['本週沒有事前 STOCK／CASH 決策；漏發不是主動留現金',
            ...(result.review_required ? ['前四週正式回顧未簽'] : [])],
          next: '漏發已登記；查當集研究主線結算與四週回顧，不得把圖卡空格當成推薦。' }
      }
      return { lane, episode, status: terminal ?? 'TERMINAL_STATUS_UNKNOWN', kind: 'blocked', owner: 'Code（研究主線契約）',
        missing: [terminal ? `研究主線以 ${terminal} 結案，並非事前 STOCK／CASH` : '結案類型缺失'],
        next: '核對正式結算類型與來源；不得把圖卡空格當成推薦。' }
    }
    if (['ISSUANCE_REQUIRED', 'FOUR_WEEK_REVIEW_REQUIRED', 'MISSED_RECORDING_REQUIRED'].includes(status)) {
      return { lane, episode, status, kind: 'blocked',
        owner: status === 'MISSED_RECORDING_REQUIRED'
          ? result.writer_status === 'DECISION_DISPUTED' ? 'Code（研究主線具名分歧與漏發登記）' : 'Code（研究主線漏發登記）'
          : '研究主線（Codex＋Claude）',
        missing: [status === 'FOUR_WEEK_REVIEW_REQUIRED' ? '前四週正式回顧'
          : status === 'MISSED_RECORDING_REQUIRED'
            ? result.writer_status === 'DECISION_DISPUTED' ? '雙方具名分歧，逾期漏發尚未登記' : '逾期漏發尚未登記'
            : '本集正式 STOCK／CASH 發行'],
        next: result.next_action ?? '研究主線決策未交；稿件與圖卡 lane 不會代寫' }
    }
    return { lane, episode, ...(result.target_date ? { target_date: result.target_date } : {}),
      status: 'INPUT_BLOCKED', kind: 'blocked', owner: 'Code（研究主線契約）',
      missing: list(result.error), next: result.next_action ?? '核對 registry、index 與正式 checker；不得補造事前推薦' }
  }
  if (lane === 'delivery') {
    const author = result.author ?? '主筆'
    const episodeNumber = Number(String(episode ?? '').replace(/^ep/u, ''))
    if (status === 'DELIVERED') {
      const version = result.recording_version
      // F6：EP60 起每條 DELIVERED 路徑都寫 recording_version；缺了就不是「唯一錄音版」，不能發完成。
      if (!version && episodeNumber >= 60) {
        return { lane, episode, status: 'DELIVERED_WITHOUT_RECORDING_VERSION', kind: 'blocked', owner: 'Code', missing: ['recording_version'],
          next: `收據缺 recording_version（網址＋投影指紋），不能宣稱唯一錄音版；Code 讀 data/delivery-jobs/${episode}/latest.json` }
      }
      const url = version?.url ?? result.notion?.page_url ?? null
      return { lane, episode, status, kind: 'done', owner: '本人（可錄音）', missing: [], url,
        next: url ? `唯一錄音版${version?.projection_sha256 ? `（${version.projection_sha256.slice(0, 12)}）` : ''}，稿件與標題已同步 Notion 並讀回：${url}` : '回執缺 Notion 網址，交 Code 檢查 latest.json' }
    }
    // EP60 起可錄先交：Claude 關鍵事實讀通過的當版稿一上 Notion 就通知；互審接著跑，不擋錄音。
    if (status === 'RECORDABLE_DELIVERED') {
      const recordable = result.recordable
      if (!recordable?.url || !/^[a-f0-9]{64}$/u.test(recordable.projection_sha256 ?? '')) {
        return { lane, episode, status, kind: 'blocked', owner: 'Code', missing: ['recordable 回執缺網址或投影指紋'],
          next: `Code 讀 data/delivery-jobs/${episode}/latest.json 的 recordable` }
      }
      return { lane, episode, status, kind: 'done', owner: '本人（可錄音）', missing: [], url: recordable.url,
        next: `可錄整稿（${recordable.projection_sha256.slice(0, 12)}）已上 Notion 並讀回：${recordable.url}。Claude 關鍵事實讀已過；Codex 跨模型反證接著跑，不擋錄音。` }
    }
    // F2：錄音頁停在較早版本。責任與優先順序在我們的交付時序，不歸主持人。
    const fork = result.notion_fork
    if (fork && ['RECORDABLE_PAGE_FORKED', 'DELIVERY_REPAIR_REQUIRED'].includes(status)) {
      return { lane, episode, status, kind: 'blocked', owner: 'Code（交付時序）', url: fork.page_url ?? null,
        missing: [`Notion 錄音頁是 ${fork.page_projection}，當版 ${fork.current_projection}${Number.isInteger(fork.changed_lines) ? `（${fork.changed_lines} 段不同${fork.first_changed ? `，第一處：${fork.first_changed}` : ''}）` : ''}`],
        next: result.next_action ?? 'Code 處理新版交付並回報差異；頁面保留，不自動覆寫。' }
    }
    // A real owner-only choice must be surfaced as a question, not buried in a
    // generic "author revise" notice. This never grants recording approval.
    if (typeof result.owner_question === 'string' && result.owner_question.trim()) {
      return { lane, episode, status, kind: 'blocked', owner: '本人（Code 接收）',
        missing: list(result.review_issues?.length ? result.review_issues : result.error),
        next: result.next_action ?? `請回答：${result.owner_question.trim()}` }
    }
    if (DELIVERY_BINDING.has(status)) {
      return { lane, episode, status, kind: 'blocked', owner: 'Code（來源綁定）', missing: list(result.errors?.length ? result.errors : result.error),
        next: result.next_action ?? 'Code 查 brief 綁定來源的實際差異；不重抓原料' }
    }
    if (DELIVERY_UPSTREAM.has(status)) {
      const missing = list(result.review_issues?.length ? result.review_issues : result.errors?.length ? result.errors : result.error)
      return { lane, episode, status, kind: 'blocked', owner: author, missing,
        next: result.next_action ?? `${author}修正後重簽當版自審；程式下一個 tick 自動接手` }
    }
    if (DELIVERY_CODE.has(status)) {
      return { lane, episode, status, kind: 'blocked', owner: 'Code', missing: list(result.error ?? result.errors),
        next: result.next_action ?? `Code 讀 data/delivery-jobs/${episode ?? '<ep>'}/latest.json 與當輪 log 修復` }
    }
    return null
  }
  if (lane === 'cards') {
    // Name every incomplete set first: a generic "repair then sign" notice hid
    // that EP58 下週族群表態 had zero images.
    const sets = Array.isArray(result.sets) ? result.sets : []
    const expectedRoles = Array.isArray(result.expected_roles) ? result.expected_roles : []
    const incomplete = sets.filter(s => s?.status !== 'PRESENT_UNVERIFIED')
      .map(s => `${s.label ?? s.role} ${s.images ?? 0}/${s.required_images ?? '?'} 張${(s.images ?? 0) > 0 ? '草稿（未驗收）' : ''}`)
    // The card worker declares the contract roles independently of its inventory.
    // A truncated inventory must not become a "done" notification via every([]).
    for (const role of expectedRoles) {
      if (!sets.some(s => s?.role === role)) incomplete.push(`${role === 'friday_carousel' ? '下週族群表態' : role} 未列入圖卡交付清單`)
    }
    if (CARD_DONE.has(status)) {
      if (expectedRoles.length === 0) incomplete.push('圖卡預期交付清單缺失')
      if (sets.length === 0) incomplete.push('圖卡交付清單缺失')
      if (expectedRoles.length && sets.some(s => !expectedRoles.includes(s?.role))) incomplete.push('圖卡交付清單含非預期角色')
      if (new Set(sets.map(s => s?.role)).size !== sets.length) incomplete.push('圖卡交付清單有重複角色')
      for (const set of sets) {
        const required = CARD_IMAGE_COUNT[set?.role]
        const label = set?.role === 'friday_carousel' ? '下週族群表態' : set?.label ?? set?.role ?? '未知卡組'
        const strictFridayInputs = set?.role === 'friday_carousel' && Number(String(episode ?? '').replace(/^ep/u, '')) >= 58
        if (!required || !Number.isInteger(set.images) || set.images < required || set.required_images !== required
          || (set.missing?.length ?? 0) > 0 || (strictFridayInputs && (set.input_missing?.length ?? 0) > 0)) {
          incomplete.push(`${label} ${set?.images ?? 0}/${required ?? '?'} 張或必要來源不齊`)
        }
      }
      // The notification/rollover audit must not trust a truncated worker-declared
      // expected_roles list. Derive the fixed Wednesday/Friday contract again.
      if (typeof result.air_date !== 'string') incomplete.push('圖卡播出日缺失')
      else {
        const date = new Date(`${result.air_date}T12:00:00Z`)
        const valid = /^\d{4}-\d{2}-\d{2}$/u.test(result.air_date)
          && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === result.air_date
        const slotType = result.slot_type
        const slotDay = slotType === 'wed' ? 3 : slotType === 'fri' ? 5 : null
        const fixed = valid ? CARD_ROLES_BY_WEEKDAY[slotDay ?? date.getUTCDay()] : null
        if (!fixed || (slotType != null && !slotDay) || (result.exception != null && !slotDay)) incomplete.push('圖卡播出日或集型無效')
        else if (slotDay && date.getUTCDay() !== slotDay && result.exception == null) incomplete.push('圖卡集型與播出日不符且無例外裁決')
        else {
          for (const role of fixed) {
            if (!expectedRoles.includes(role)) incomplete.push(`${role === 'friday_carousel' ? '下週族群表態' : role} 未列入預期交付清單`)
          }
          if (expectedRoles.some(role => !fixed.includes(role))) incomplete.push('預期交付清單含非本集型角色')
        }
      }
    }
    if (CARD_DONE.has(status) && !incomplete.length) {
      if (FRIDAY_PROCESS_TERMINAL_STATUSES.includes(result.process_settlement)) {
        const terminal = result.process_settlement
        return { lane, episode, status: terminal === 'MISSED_ISSUANCE'
          ? 'CARDS_VERIFIED_MAINLINE_MISSED' : `CARDS_VERIFIED_MAINLINE_${terminal}`,
          kind: terminal === 'MISSED_ISSUANCE' ? 'missed' : 'void',
          owner: terminal === 'MISSED_ISSUANCE' ? '研究主線（Codex＋Claude）' : '本人／研究主線',
          missing: [terminal === 'MISSED_ISSUANCE'
            ? '圖卡已驗收，但本週研究主線漏發；Q1 空格不是主動 CASH'
            : `圖卡已驗收，但本週研究主線 ${terminal}，沒有事前 STOCK／CASH；Q1 空格不是推薦`],
          next: `可檢視圖卡；同時查 ${episode ?? '<ep>'} 的正式 ${terminal} 結算，不得宣稱研究決策完成。` }
      }
      return { lane, episode, status: 'CARDS_VERIFIED', kind: 'done', owner: '本人（可檢視圖卡）', missing: [], url: null,
        next: `圖卡雙審與 gate 通過；看 data/card-jobs/${episode ?? '<ep>'}/latest.json` }
    }
    if (CARD_DONE.has(status)) return { lane, episode, status: 'SETS_INCOMPLETE', kind: 'blocked', owner: 'Code', missing: incomplete,
      next: `收據稱通過但交付母體不齊；Code 讀 data/card-jobs/${episode ?? '<ep>'}/latest.json，不得宣稱整集圖卡完成` }
    if (status === 'INPUT_BLOCKED') return { lane, episode, status, kind: 'blocked', owner: 'Code（來源綁定）',
      missing: [...incomplete, ...list(result.input_errors?.length ? result.input_errors : result.error ?? result.errors), ...failedSteps(result)],
      next: result.next_action ?? `Code 查 data/card-jobs/${episode ?? '<ep>'}/latest.json 的來源差異；不重抓原料` }
    if (status === 'WAITING_CARD_INPUT') {
      const waiting = (result.waiting_inputs ?? []).flatMap(w => list(w.missing))
      const needsMainline = waiting.some(item => /research-mainline-shadow-(?:issuance|settlement)/u.test(item))
      const needsEditorial = waiting.some(item => /audience-brief\.json/u.test(item))
      return { lane, episode, status, kind: 'blocked',
        owner: needsMainline ? '研究主線（Codex＋Claude）'
          : needsEditorial ? '上游企劃（Codex＋Claude）' : 'Code（週五 release lane）',
        missing: [...incomplete, ...waiting],
        next: needsMainline
          ? `研究主線尚無正式發行；release 不會代寫。${Number(String(episode ?? '').replace(/^ep/u, '')) >= 60
            ? 'EP60 起週五休市不取消選股，依官方日曆以當週最後開市日收盤結算；'
            : '依當版政策核對官方日曆；'}截止前須完成經驗證的 STOCK／CASH，逾時依規登記 MISSED／VOID，不能補造推薦。`
          : needsEditorial
            ? result.next_action ?? '主筆補當集受眾簡報；圖卡下個 tick 接續，稿件與錄音不等圖卡。'
            : result.next_action ?? 'Code 產出缺少的上游檔後，圖卡由下一個 tick 自動接續' }
    }
    if (CARD_UPSTREAM.has(status)) return { lane, episode, status, kind: 'blocked', owner: '盤後原料／主筆研究', missing: [...incomplete, ...list(result.error ?? result.errors), ...failedSteps(result)],
      next: result.next_action ?? `上游原料或研究包備妥後，圖卡由下一個 tick 自動接手；檢查紀錄在 data/card-jobs/${episode ?? '<ep>'}/` }
    if (CARD_CODE.has(status)) return { lane, episode, status, kind: 'blocked', owner: 'Code', missing: [...incomplete, ...list(result.error ?? result.errors ?? result.changed), ...failedSteps(result)],
      next: result.next_action ?? (status === 'WORKER_ERROR'
        ? 'Code 查當輪 production tick 的 error；latest.json 可能仍是上輪成功回執，不得把它當本輪完成。'
        : `Code 讀 data/card-jobs/${episode ?? '<ep>'}/latest.json 與當輪 log 修復`) }
    return null
  }
  return null
}

export function renderNotification(event) {
  // 集號未能判定時明說，不冒用任何集號（例如 tick 崩潰且 registry 也讀不到）。
  const ep = (event.episode ?? '').toUpperCase()
    || (event.lane === 'mainline' && event.status === 'FOUR_WEEK_REVIEW_REQUIRED' ? '前四週回顧' : '集數未能判定')
  const laneName = event.lane === 'delivery' ? '稿件' : ['mainline', 'mainline-startup'].includes(event.lane) ? '研究主線'
    : event.lane === 'calendar' ? '官方休市表' : '圖卡'
  const title = event.lane === 'ops' ? '韭菜之聲｜製作排程停擺（殘鎖）'
    : event.lane === 'mainline' && event.status === 'INPUT_BLOCKED' && /^\d{4}-\d{2}-\d{2}$/u.test(event.target_date ?? '')
    ? `韭菜之聲｜${event.target_date} 週五研究主線卡關（集號未就緒）`
    : event.status === 'CARDS_VERIFIED_MAINLINE_MISSED'
    ? `韭菜之聲｜${ep} 圖卡已驗收／研究漏發`
    : event.status.startsWith('CARDS_VERIFIED_MAINLINE_VOID_')
      ? `韭菜之聲｜${ep} 圖卡已驗收／研究未發行`
    : event.status === 'RECORDABLE_DELIVERED'
      ? `韭菜之聲｜${ep} 可錄稿已交`
    : `韭菜之聲｜${ep} ${laneName}${event.kind === 'done' ? '完成' : event.kind === 'missed' ? '漏發' : '卡關'}`
  // macOS notification only shows the first 900 chars. Keep the actionable
  // instruction ahead of potentially long SHA/bytes drift details.
  const parts = [`狀態 ${event.status}`, `負責：${event.owner}`, `下一步：${event.next}`]
  if (event.missing.length) parts.push(`缺：${event.missing.join('；')}`)
  const body = parts.join('｜')
  return { title, body }
}

// 既有 macOS 通知中心。文字走 argv，不拼進 AppleScript 原始碼，避免引號注入。
export function macosTransport({ env = process.env, run = spawnSync } = {}) {
  const disabled = env.PODCAST_DISABLE_DESKTOP_ALERT === '1'
  const transport = async ({ title, body }) => {
    if (disabled) return { outcome: 'disabled', channel: 'macos-notification-center' }
    const r = run('/usr/bin/osascript', ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv)', '-e', 'end run', title, body.slice(0, 900)], { encoding: 'utf8', timeout: 10_000 })
    if (r.status === 0) return { outcome: 'sent', channel: 'macos-notification-center' }
    return { outcome: 'failed', channel: 'macos-notification-center', error: String(r.error?.message ?? r.stderr ?? `exit ${r.status}`).trim().slice(0, 300) }
  }
  // 讓去重知道「現在是否停用」：停用期間同狀態不反覆記錄；取消停用後同狀態要真的送一次。
  transport.disabled = disabled
  return transport
}

function paths(podcastDir) {
  const dir = path.join(path.resolve(podcastDir), 'data', 'production-notify')
  return { dir, state: path.join(dir, 'state.json'), secondaryDir: path.join(dir, 'secondary-state'), log: path.join(dir, 'log.jsonl'), flow: path.join(dir, 'flow-test.json') }
}
function readState(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) { if (error.code === 'ENOENT') return {}; throw error }
}
function writeState(file, value) {
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
  fs.renameSync(temp, file)
}

// R054 次要通道（Telegram）：三個條件都成立才啟用——旗標檔存在、enabled:true、env_file 是絕對路徑。
// 憑證先讀 env，缺的才從 env_file 補。讀旗標失敗就當沒有次要通道，永不影響主通道。
// 次要通道建不起來時一律回空（主通道照常），但除了「沒設定／刻意停用」之外都要在 stderr 留種類
// （tick／delivery 的 stderr 進 launchd 錯誤日誌）：旗標壞掉、憑證檔讀不了、transport 建不起來，都不能無聲略過。
// 三種分開記，只印白名單形狀的種類，不印內容。readCredentials／makeTransport 只供測試替換。
export function secondaryTransports(podcastDir, { env = process.env, readCredentials = readTelegramCredentials, makeTransport = telegramTransport } = {}) {
  if (env.PODCAST_DISABLE_TELEGRAM_ALERT === '1') return []
  const config = readTelegramChannelConfig(podcastDir)
  if (config.state === 'invalid') { process.stderr.write(`TELEGRAM_CHANNEL_CONFIG_INVALID ${config.reason}\n`); return [] }
  if (config.state !== 'enabled') return []
  let credentials
  try { credentials = readCredentials({ env, envFile: config.envFile }) } catch (error) {
    process.stderr.write(`TELEGRAM_CHANNEL_CREDENTIALS_READ_FAILED ${safeErrorKind(error)}\n`); return []
  }
  try { return [{ channel: TELEGRAM_CHANNEL, transport: makeTransport({ credentials }) }] } catch (error) {
    process.stderr.write(`TELEGRAM_CHANNEL_TRANSPORT_INIT_FAILED ${safeErrorKind(error)}\n`); return []
  }
}

// 紀錄只存通知層自己定義的錯誤種類；transport 回傳的字串不可信（可能含帶 token 的 API 網址）。
const SECONDARY_ERRORS = /^(?:TELEGRAM_CREDENTIALS_MISSING|TIMEOUT|NETWORK_ERROR|HTTP_\d{3}_OK_(?:true|false)|TRANSPORT_THREW|SECONDARY_DEADLINE)$/u
const secondaryError = error => (typeof error === 'string' && SECONDARY_ERRORS.test(error) ? error : 'TRANSPORT_ERROR_UNLISTED')
// 同一狀態前 6 次失敗每則都重送；之後距上次嘗試滿一小時才再送。時鐘倒退時從倒退後的時間重新起算一小時。
const SECONDARY_FAST_RETRIES = 6
const SECONDARY_SLOW_RETRY_MS = 60 * 60_000
// 單則次要通道最多等這麼久（Telegram transport 自己 10 秒逾時，再留 2 秒）；不守 abort 的 transport 也只佔用這麼久。
export const SECONDARY_DEADLINE_MS = 12_000

// 次要通道紀錄：每個 key 一個檔，寫入用 temp＋rename。不同 key 不共用任何檔，跨 process 不會互相覆蓋；
// 同一 key 若兩個 process 同時處理，可能各送一次（重複一次），之後照常去重。主通道的 state.json 完全不碰。
export function secondaryStateFile(podcastDir, secondaryKey) {
  const safe = secondaryKey.replace(/[^A-Za-z0-9_-]/gu, '_')
  const hash = crypto.createHash('sha256').update(secondaryKey).digest('hex').slice(0, 8)
  return path.join(paths(podcastDir).secondaryDir, `${safe}-${hash}.json`)
}
function readRecord(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) { if (error.code === 'ENOENT') return null; throw error }
}

async function notifySecondary({ p, podcastDir, key, lane, event, message, signature, now, channel, transport, deadlineMs }) {
  const secondaryKey = `${key}#${channel}`
  const file = secondaryStateFile(podcastDir, secondaryKey)
  const prior = readRecord(file)
  if (prior !== null && prior?.key !== secondaryKey) throw Error('SECONDARY_STATE_KEY_MISMATCH')
  const same = prior?.signature === signature
  if (same && prior.outcome === 'sent') return
  const failedBefore = same && prior.outcome === 'failed' ? prior.failed_sends ?? 0 : 0
  if (failedBefore >= SECONDARY_FAST_RETRIES) {
    const lastAt = Date.parse(prior.at)
    if (Number.isFinite(lastAt) && now.getTime() < lastAt) {
      // 時鐘倒退：以現在重新起算，這次不送；不讓倒退把重送拖到時鐘追上舊紀錄。
      fs.mkdirSync(path.dirname(file), { recursive: true })
      writeState(file, { ...prior, at: now.toISOString(), reanchored_from: prior.at })
      return
    }
    if (Number.isFinite(lastAt) && now.getTime() - lastAt < SECONDARY_SLOW_RETRY_MS) return
  }
  let timer
  const deadline = new Promise(resolve => { timer = setTimeout(resolve, deadlineMs, { outcome: 'failed', error: 'SECONDARY_DEADLINE' }) })
  let sent
  // 逾時後 transport 才回來的結果一律不看、不寫：這一則已記成 SECONDARY_DEADLINE，之後照重送規則再試。
  try { sent = await Promise.race([Promise.resolve().then(() => transport(message)), deadline]) } catch { sent = { outcome: 'failed', error: 'TRANSPORT_THREW' } } finally { clearTimeout(timer) }
  const outcome = sent?.outcome === 'sent' ? 'sent' : 'failed'
  const record = { key: secondaryKey, lane, episode: event.episode, status: event.status, signature, outcome, channel,
    error: outcome === 'failed' ? secondaryError(sent?.error) : null, semantics: SEMANTICS,
    at: now.toISOString(), title: message.title, failed_sends: outcome === 'failed' ? failedBefore + 1 : 0 }
  fs.appendFileSync(p.log, JSON.stringify(record) + '\n')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  writeState(file, record)
}

// 次要通道本身壞掉（例如紀錄檔毀損）：盡力留一行 log，讓「沒推到手機」查得到原因。這次不送，避免重複推播。
function logSecondaryFault(p, key, channel, now) {
  try {
    fs.appendFileSync(p.log, JSON.stringify({ key: `${key}#${channel ?? 'unknown'}`, outcome: 'failed', channel: channel ?? null,
      error: 'SECONDARY_FAULT', semantics: SEMANTICS, at: now.toISOString() }) + '\n')
  } catch { /* 連 log 都寫不進去就放棄；主通道照常 */ }
}

// 次要通道在背景送，呼叫端（tick、lane、人工 delivery）完全不等它。同 key 同通道正在送時，只記下最新的一則，
// 前一則結束後同一個迴圈接著處理（同狀態會被去重，新狀態一定會送）；中間被更新的舊待送則直接被取代。
// 各入口都沒有 process.exit()，Node 會等背景送完（每則最多 SECONDARY_DEADLINE_MS）才結束。
const inflight = new Map()
const pendingLatest = new Map()
function launchSecondary(args, entry) {
  const id = `${args.p.dir}\0${args.key}#${entry?.channel}`
  if (inflight.has(id)) { pendingLatest.set(id, { args, entry }); return }
  const run = (async () => {
    let next = { args, entry }
    while (next) {
      try {
        await notifySecondary({ ...next.args, channel: next.entry.channel, transport: next.entry.transport })
      } catch { logSecondaryFault(next.args.p, next.args.key, next.entry?.channel, next.args.now) }
      next = pendingLatest.get(id)
      pendingLatest.delete(id)
      // 「沒有待送」與「清掉在途標記」在同一個同步步驟完成，新來的一則不會掉進兩者之間的空檔。
      if (!next) inflight.delete(id)
    }
  })()
  inflight.set(id, run)
}
// 等目前所有背景送出結束（測試，或日後需要在結束前確定送完的呼叫端用）。
export async function settleSecondaries() {
  while (inflight.size) await Promise.allSettled([...inflight.values()])
}

// 同一 process 內依 key 序列化：同 key 並行呼叫排隊，後到者讀得到前者寫下的紀錄而去重；
// 不同 key（稿件 vs 圖卡）互不等待。跨 process：production tick 與人工 delivery 共用 OS 鎖（production-lock）；
// research-mainline 的 preflight／startup／calendar 入口沒取這把鎖，state.json 仍有跨 process lost update 的既有風險。
const queues = new Map()
function serialized(key, fn) {
  const run = (queues.get(key) ?? Promise.resolve()).then(fn)
  const tail = run.catch(() => {})
  queues.set(key, tail)
  tail.then(() => { if (queues.get(key) === tail) queues.delete(key) })
  return run
}

// 主通道：狀態改變才送；同一 signature 已送出就去重（停用中也去重，但取消停用後會補送一次）。
async function sendPrimary({ p, key, lane, event, message, signature, now, transport }) {
  const prior = readState(p.state)[key]
  const same = prior?.signature === signature
  const failedBefore = same && prior.outcome === 'failed' ? prior.failed_sends ?? 0 : 0
  const dedupe = same && (prior.outcome === 'sent' || (prior.outcome === 'disabled' && transport.disabled === true))
  if (dedupe) return { action: 'deduped', key, status: event.status, outcome: prior.outcome }
  let sent
  try { sent = await transport(message) } catch (error) { sent = { outcome: 'failed', error: error.message } }
  const outcome = ['sent', 'disabled'].includes(sent?.outcome) ? sent.outcome : 'failed'
  const record = { key, lane, episode: event.episode, episode_resolved: Boolean(event.episode), status: event.status, kind: event.kind, owner: event.owner, url: event.url ?? null,
    signature, outcome, channel: sent?.channel ?? null, error: outcome === 'failed' ? String(sent?.error ?? 'unknown') : null,
    semantics: SEMANTICS, at: now.toISOString(), title: message.title, body: message.body,
    failed_sends: outcome === 'failed' ? failedBefore + 1 : 0 }
  fs.appendFileSync(p.log, JSON.stringify(record) + '\n')
  // transport 期間另一條 lane 可能已寫入 state：寫回前重讀最新再只改自己的 key（讀、改、寫之間沒有 await）。
  const latest = readState(p.state)
  latest[key] = record
  writeState(p.state, latest)
  return { action: outcome === 'failed' ? 'send_failed' : 'notified', ...record }
}

// 失敗會在下個 tick 重送；運輸故障不能把已完成稿卡永久消音。
// episodeHint：lane 結果沒帶集號時（WORKER_ERROR、INBOX_TRANSACTION_BLOCKED），由正式入口傳入已驗 registry 的集號；
// 仍無法判定就以「集數未能判定」送出，不 quiet ignore。
// 永不 throw：通知壞掉不能吃掉稿件或圖卡的成功。
export async function notifyLaneResult({ podcastDir, lane, result, now = new Date(), transport = macosTransport(), episodeHint = null,
  secondaries = undefined, secondaryDeadlineMs = SECONDARY_DEADLINE_MS }) {
  try {
    const classified = classifyLaneResult(lane, result)
    if (!classified) return { action: 'ignored', status: result?.status ?? null }
    // The four-week review belongs to the completed cohort, not whichever
    // episode happens to be active when a ten-minute tick runs.
    const reviewAcrossEpisodes = lane === 'mainline' && classified.status === 'FOUR_WEEK_REVIEW_REQUIRED'
      && classified.episode === null
    const event = { ...classified, episode: reviewAcrossEpisodes ? null : classified.episode ?? episodeHint ?? null }
    const p = paths(podcastDir)
    const key = `${lane}:${event.episode ?? 'unresolved'}`
    return await serialized(`${p.state}\0${key}`, async () => {
      fs.mkdirSync(p.dir, { recursive: true })
      const message = renderNotification(event)
      const signature = digest({ lane, episode: event.episode, status: event.status, owner: event.owner, missing: event.missing, next: event.next, url: event.url ?? null })
      const channels = secondaries === undefined ? secondaryTransports(podcastDir) : Array.isArray(secondaries) ? secondaries : []
      // 主通道先開始送（transport 同步被叫到）；次要通道在背景送，不影響主通道的判斷、回傳與耗時。
      const primary = sendPrimary({ p, key, lane, event, message, signature, now, transport })
      for (const entry of channels) launchSecondary({ p, podcastDir, key, lane, event, message, signature, now, deadlineMs: secondaryDeadlineMs }, entry)
      return await primary
    })
  } catch (error) {
    return { action: 'notify_error', error: error.message }
  }
}

// lane 結果沒帶集號時的後備：只取通過 loadEpisodeContract 驗證的 registry active 集號；讀不到回 null，不猜。
export function episodeHintFromRegistry(podcastDir) {
  try { return loadEpisodeContract({ podcastDir, episodeArg: 'auto' }).episodeArg } catch { return null }
}

// 「已回報」＝這次真的送出（或停用中如實記錄），或同狀態先前已送出；失敗、ignored、失敗達上限都不算。
export const notifyReported = n => n?.action === 'notified' || (n?.action === 'deduped' && n.outcome !== 'failed')

// tick 出口碼：卡關 lane 全都已回報＝4（shell 不再發通用警示）；
// 已完成卻沒送達或卡關沒回報＝3（shell 發通用警示）。
export function tickExitCode(results, reported) {
  const stuck = Object.entries(results).filter(([lane, r]) => ['blocked', 'missed'].includes(classifyLaneResult(lane, r)?.kind)
    || /BLOCKED|REPAIR_REQUIRED|REVIEW_REQUIRED|PROCESS_WAITING|WORKER_ERROR|CHANGED|UNAVAILABLE|WAITING_CARD_INPUT/u.test(r?.status ?? ''))
  const unreportedDone = Object.entries(results).some(([lane, r]) => classifyLaneResult(lane, r)?.kind === 'done' && reported[lane] !== true)
  if (unreportedDone) return 3
  if (!stuck.length) return 0
  return stuck.every(([lane]) => reported[lane] === true) ? 4 : 3
}

// 人工入口（delivery CLI --repair 等）與排程走同一個通知入口：成功、卡關、崩潰都回報，崩潰後照樣 throw。
export async function runAndNotify({ podcastDir, lane, run, episodeHint = null, transport, log = () => {} }) {
  const notify = result => notifyLaneResult({ podcastDir, lane, result, episodeHint, ...(transport ? { transport } : {}) })
  let value
  try { value = await run() } catch (error) {
    log(await notify({ status: 'WORKER_ERROR', error: error.message }))
    throw error
  }
  log(await notify(value))
  return value
}

// 真機流程測試：最多一次。先以 wx 建 marker 再送，崩潰也不會重送第二次。
export async function sendFlowTest({ podcastDir, now = new Date(), transport = macosTransport() }) {
  const p = paths(podcastDir)
  fs.mkdirSync(p.dir, { recursive: true })
  let fd
  try { fd = fs.openSync(p.flow, 'wx', 0o600) } catch (error) {
    if (error.code === 'EEXIST') return { action: 'already_sent', marker: p.flow, prior: readState(p.flow) }
    throw error
  }
  fs.closeSync(fd)
  const message = { title: '韭菜之聲｜流程測試', body: '流程測試：只驗本機通知管道，不代表任何集數的稿件或圖卡狀態。' }
  let sent
  try { sent = await transport(message) } catch (error) { sent = { outcome: 'failed', error: error.message } }
  const record = { ...message, outcome: sent?.outcome ?? 'failed', channel: sent?.channel ?? null, error: sent?.error ?? null, semantics: SEMANTICS, at: now.toISOString() }
  writeState(p.flow, record)
  return { action: 'flow_test', ...record }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] !== '--flow-test' || process.argv.length !== 3) {
    console.error('用法：node tools/lib/production-notify.mjs --flow-test（最多送一次「流程測試」）')
    process.exitCode = 2
  } else {
    const r = await sendFlowTest({ podcastDir: path.resolve(import.meta.dirname, '../..') })
    console.log(JSON.stringify(r, null, 2))
    if (r.outcome === 'failed') process.exitCode = 1
  }
}
