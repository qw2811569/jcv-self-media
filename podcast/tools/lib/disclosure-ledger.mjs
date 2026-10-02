// 持倉／已下車 揭露狀態的解析與對帳（純函式，不碰網路、不碰 process）
//
// 為什麼獨立成模組：這些規則原本內嵌在 collect-weekly-scorecard.mjs，而那支有 top-level
// await 與網路呼叫，測不動。規則測不動 = 只能靠人重讀註解確認，遲早漂掉。
//
// 語意提醒：state 是對外的利益揭露標籤，不是母體進出。已下車的股票仍留在追蹤池、
// 報酬照算（先例：8046 南電）。真正退出母體走 tracking-universe 的「已結算退出」。

import crypto from 'node:crypto'

import { assertIsoDate } from './episode-artifacts.mjs'

const SUPERSEDES_FIELDS = ['code', 'state', 'effective_date', 'episode']

function validateEvidence(event, index) {
  if (event.evidence != null && !Array.isArray(event.evidence)) {
    throw new Error(`holdings-disclosure-ledger events[${index}].evidence 必須是 array`)
  }
  const evidence = event.evidence ?? []
  evidence.forEach((item, evidenceIndex) => {
    const prefix = `holdings-disclosure-ledger events[${index}].evidence[${evidenceIndex}]`
    if (!item || typeof item !== 'object') throw new Error(`${prefix} 必須是 object`)
    if (!['host_statement', 'prior_card'].includes(item.type)) {
      throw new Error(`${prefix}.type 不支援：${item.type ?? '缺值'}`)
    }
    assertIsoDate(item.observed_at, `${prefix}.observed_at`)
    if (item.type === 'host_statement' && !String(item.quote ?? '').trim()) {
      throw new Error(`${prefix} host_statement 缺逐字 quote`)
    }
    if (item.type === 'prior_card') {
      assertIsoDate(item.card_date, `${prefix}.card_date`)
      if (!/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$)).+\.html$/.test(String(item.path ?? ''))) {
        throw new Error(`${prefix}.path 必須是 podcastDir 內的相對 HTML 路徑`)
      }
      const pathDate = item.path.match(/(20\d{2}-\d{2}-\d{2})\.html$/)?.[1]
      if (pathDate !== item.card_date) {
        throw new Error(`${prefix}.path 日期 ${pathDate ?? '無'} 與 card_date ${item.card_date} 不一致`)
      }
      if (!/^[a-f0-9]{64}$/.test(String(item.sha256 ?? ''))) {
        throw new Error(`${prefix}.sha256 必須釘住 prior_card 的 64 位小寫 SHA-256`)
      }
    }
  })
  return evidence
}

export function parseDisclosureLedger(raw) {
  const allowed = new Set(raw?.states ?? [])
  if (!allowed.size) throw new Error('holdings-disclosure-ledger 缺 states')
  if (!Array.isArray(raw.events) || !raw.events.length) {
    throw new Error('holdings-disclosure-ledger 缺 events')
  }
  const events = raw.events.map((event, index) => {
    for (const field of ['code', 'state', 'effective_date', 'episode', 'source']) {
      if (!event[field]) throw new Error(`holdings-disclosure-ledger events[${index}] 缺 ${field}`)
    }
    if (!/^\d{4}$/.test(event.code)) {
      throw new Error(`holdings-disclosure-ledger events[${index}] code 不是四位數字：${event.code}`)
    }
    if (!allowed.has(event.state)) {
      throw new Error(
        `holdings-disclosure-ledger events[${index}] state「${event.state}」不在 ${[...allowed].join('／')}`
      )
    }
    assertIsoDate(event.effective_date, `holdings-disclosure-ledger events[${index}].effective_date`)
    const disclosedAt = assertIsoDate(
      event.disclosed_at ?? event.effective_date,
      `holdings-disclosure-ledger events[${index}].disclosed_at`
    )
    const recordedAt = assertIsoDate(
      event.recorded_at ?? disclosedAt,
      `holdings-disclosure-ledger events[${index}].recorded_at`
    )
    const effectiveDateBasis = event.effective_date_basis ?? 'fact_effective_date'
    if (!['fact_effective_date', 'owner_confirmed_trade_date'].includes(effectiveDateBasis)) {
      throw new Error(
        `holdings-disclosure-ledger events[${index}].effective_date_basis 不支援：${effectiveDateBasis}`
      )
    }
    if (!(event.effective_date <= disclosedAt && disclosedAt <= recordedAt)) {
      throw new Error(
        `holdings-disclosure-ledger events[${index}] 時間軸必須 effective_date <= disclosed_at <= recorded_at：` +
        `${event.effective_date}／${disclosedAt}／${recordedAt}`
      )
    }
    if (event.event_id != null && !/^[a-z0-9][a-z0-9-]*$/.test(event.event_id)) {
      throw new Error(`holdings-disclosure-ledger events[${index}].event_id 格式不合法`)
    }
    const evidence = validateEvidence(event, index)
    if (effectiveDateBasis === 'owner_confirmed_trade_date' && !evidence.some((item) => (
      item.type === 'host_statement' && item.observed_at === recordedAt
    ))) {
      throw new Error(
        `holdings-disclosure-ledger events[${index}] owner_confirmed_trade_date 必附 observed_at=${recordedAt} 的 host_statement 逐字證據`
      )
    }
    if (disclosedAt > event.effective_date && !evidence.some((item) => (
      item.type === 'host_statement' && item.observed_at === recordedAt
    ))) {
      throw new Error(
        `holdings-disclosure-ledger events[${index}] 延遲知悉必附 observed_at=${recordedAt} 的 host_statement 逐字證據`
      )
    }
    if (disclosedAt < recordedAt && !evidence.some((item) => (
      item.type === 'prior_card' && item.observed_at === disclosedAt && item.card_date === disclosedAt
    ))) {
      throw new Error(
        `holdings-disclosure-ledger events[${index}] 回填知悉日 ${disclosedAt} 必附同日 prior_card witness`
      )
    }
    return {
      ...event,
      effective_date_basis: effectiveDateBasis,
      disclosed_at: disclosedAt,
      recorded_at: recordedAt,
    }
  })

  const ids = new Set()
  events.forEach((event, index) => {
    if (event.event_id) {
      if (ids.has(event.event_id)) throw new Error(`holdings-disclosure-ledger event_id 重複：${event.event_id}`)
      ids.add(event.event_id)
    }
    if (!event.supersedes) return
    const selector = event.supersedes
    let matches
    if (selector.event_id) {
      matches = events.slice(0, index).map((candidate, candidateIndex) => ({ candidate, candidateIndex }))
        .filter(({ candidate }) => candidate.event_id === selector.event_id)
    } else {
      for (const field of SUPERSEDES_FIELDS) {
        if (!selector[field]) {
          throw new Error(`holdings-disclosure-ledger events[${index}].supersedes 缺 ${field}`)
        }
      }
      matches = events.slice(0, index).map((candidate, candidateIndex) => ({ candidate, candidateIndex }))
        .filter(({ candidate }) => SUPERSEDES_FIELDS.every((field) => candidate[field] === selector[field]))
    }
    if (matches.length !== 1) {
      throw new Error(
        `holdings-disclosure-ledger events[${index}].supersedes 必須唯一命中一筆更早事件，實際 ${matches.length} 筆`
      )
    }
    const [{ candidate: target, candidateIndex }] = matches
    if (target.code !== event.code || target.state !== event.state) {
      throw new Error(
        `holdings-disclosure-ledger events[${index}].supersedes 只能更正同 code/state，` +
        `target=${target.code}/${target.state} correction=${event.code}/${event.state}`
      )
    }
    Object.defineProperty(event, '_supersedesIndex', { value: candidateIndex, enumerable: false })
  })
  return events
}

function activeEvents(events, disclosedBy = null) {
  const eligible = events
    .map((event, index) => ({ event, index }))
    .filter(({ event }) => disclosedBy == null || event.disclosed_at <= disclosedBy)
  const superseded = new Set(
    eligible.flatMap(({ event }) => Number.isInteger(event._supersedesIndex) ? [event._supersedesIndex] : [])
  )
  return eligible.filter(({ index }) => !superseded.has(index)).map(({ event }) => event)
}

function resolveEffectiveMarkers(events, asOf) {
  assertIsoDate(asOf, '揭露狀態 asOf')
  const latest = new Map()
  events.forEach((event, index) => {
    if (event.effective_date > asOf) return
    const held = latest.get(event.code)
    if (held && (held.effective_date > event.effective_date
      || (held.effective_date === event.effective_date && held.index > index))) return
    latest.set(event.code, { ...event, index })
  })
  return new Map([...latest].map(([code, event]) => [code, event.state]))
}

// 某檔在 asOf 當期的狀態 = 所有 effective_date <= asOf 的事件中日期最大的那筆；
// 同日多筆取檔案順序較後者（append-only，後寫的是更新的揭露）。
// 沒有任何事件的股票不會出現在回傳的 Map 裡（是「不存在」，不是空字串）。
export function resolveMarkers(events, asOf) {
  return resolveEffectiveMarkers(activeEvents(events), asOf)
}

// 歷史卡 witness 走「當時已知」軸：只讓 disclosed_at <= 卡截止日的事件進來，且只套用
// 當時已揭露的 supersedes。這跟 current card 的 resolveMarkers（事實軸）刻意不同。
export function resolveDisclosedMarkers(events, cardDate) {
  return resolveEffectiveMarkers(activeEvents(events, cardDate), cardDate)
}

// 從一張對帳單 HTML 爬出它印了什麼標記。**這不是資料來源**，是交叉見證。
//
// 只認整列 block 內的標記。舊版還有一段「以股號為中心取前 250／後 500 字元」的
// fallback，那會把隔壁列的已下車貼到本列頭上——利益揭露標到別檔，比沒標更糟。
// 不要以任何形式把它加回來。
export function parseCardMarkers(html, cardName = '對帳單') {
  const markers = new Map()
  const rowRe = /<div class="tr[^"]*"[^>]*data-code="(\d{4})"[^>]*>([\s\S]*?)(?=<div class="tr|<\/section>)/g
  let matched = 0
  for (const match of html.matchAll(rowRe)) {
    matched += 1
    if (/marker exit/.test(match[2])) markers.set(match[1], '已下車')
    else if (/marker hold/.test(match[2])) markers.set(match[1], '持倉')
  }
  // 舊版型（EP33/34/35/37，既有 6 張卡裡的 4 張）：沒有 data-code，代碼在 <div class="tn">
  // 裡的 <span class="tc">，標記是 class="thold"/"texit"。一樣 row-scoped——切出 .tn 那一塊，
  // 只認塊內的標記，絕不用鄰近字元視窗。
  if (!matched) {
    for (const match of html.matchAll(/<div class="tn">([\s\S]*?)<\/div>/g)) {
      const code = match[1].match(/<span class="tc">(\d{4})<\/span>/)?.[1]
      if (!code) continue
      matched += 1
      if (/class="texit"/.test(match[1])) markers.set(code, '已下車')
      else if (/class="thold"/.test(match[1])) markers.set(code, '持倉')
    }
  }
  if (!matched) {
    throw new Error(
      `${cardName} 一列都解析不出來（結構可能改過）；` +
      '拒絕當成「前卡沒有任何 marker」通過，否則揭露漂掉不會有人知道'
    )
  }
  return { markers, rowCount: matched }
}

// disclosed_at 不是可自由回填的逃生門。若一筆更正在 recorded_at 之後回稱「較早就已揭露」，
// 必須指向那天真的存在、且印著同 code/state 的舊卡。loadCard 由 caller 限制在 podcastDir。
export function assertDisclosureEvidence(events, loadCard) {
  if (typeof loadCard !== 'function') throw new Error('assertDisclosureEvidence 缺 loadCard')
  for (const event of events) {
    for (const evidence of event.evidence ?? []) {
      if (evidence.type !== 'prior_card') continue
      let html
      try {
        html = loadCard(evidence.path)
      } catch (error) {
        throw new Error(`prior_card witness 讀取失敗：${evidence.path}（${error.message}）`)
      }
      const actualSha = crypto.createHash('sha256').update(html).digest('hex')
      if (actualSha !== evidence.sha256) {
        throw new Error(
          `prior_card witness ${evidence.path} SHA-256 不符：expected=${evidence.sha256} actual=${actualSha}`
        )
      }
      const { markers } = parseCardMarkers(html, evidence.path)
      if (markers.get(event.code) !== event.state) {
        throw new Error(
          `prior_card witness ${evidence.path} 找不到 ${event.code} 的「${event.state}」標記`
        )
      }
    }
  }
}

// ledger 是權威，前卡是見證。兩邊在「前卡自己的截止日」上必須一致。
// 兩個方向都要擋：ledger 漏記了某次揭露、或有人手改了卡繞過 ledger。
export function assertLedgerMatchesCard(events, prior, hint = '') {
  if (!prior) return
  const disclosedBy = prior.disclosedBy ?? prior.cardDate
  assertIsoDate(disclosedBy, '前卡揭露知悉截止日')
  const expected = resolveEffectiveMarkers(activeEvents(events, disclosedBy), prior.cardDate)
  const codes = [...new Set([...expected.keys(), ...prior.markers.keys()])].sort()
  const diffs = codes
    .filter((code) => (expected.get(code) ?? '無') !== (prior.markers.get(code) ?? '無'))
    .map((code) => `${code}：ledger=${expected.get(code) ?? '無'}／${prior.cardName}=${prior.markers.get(code) ?? '無'}`)
  if (!diffs.length) return
  throw new Error(
    `揭露 ledger 與前一張卡在 ${prior.cardDate} 對不上：\n  ${diffs.join('\n  ')}\n` +
    `修法：確認事實後往 ledger append 事件（不要改卡）${hint ? `\n${hint}` : ''}`
  )
}
