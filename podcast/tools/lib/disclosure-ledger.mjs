// 持倉／已下車 揭露狀態的解析與對帳（純函式，不碰網路、不碰 process）
//
// 為什麼獨立成模組：這些規則原本內嵌在 collect-weekly-scorecard.mjs，而那支有 top-level
// await 與網路呼叫，測不動。規則測不動 = 只能靠人重讀註解確認，遲早漂掉。
//
// 語意提醒：state 是對外的利益揭露標籤，不是母體進出。已下車的股票仍留在追蹤池、
// 報酬照算（先例：8046 南電）。真正退出母體走 tracking-universe 的「已結算退出」。

import { assertIsoDate } from './episode-artifacts.mjs'

export function parseDisclosureLedger(raw) {
  const allowed = new Set(raw?.states ?? [])
  if (!allowed.size) throw new Error('holdings-disclosure-ledger 缺 states')
  if (!Array.isArray(raw.events) || !raw.events.length) {
    throw new Error('holdings-disclosure-ledger 缺 events')
  }
  raw.events.forEach((event, index) => {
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
  })
  return raw.events
}

// 某檔在 asOf 當期的狀態 = 所有 effective_date <= asOf 的事件中日期最大的那筆；
// 同日多筆取檔案順序較後者（append-only，後寫的是更新的揭露）。
// 沒有任何事件的股票不會出現在回傳的 Map 裡（是「不存在」，不是空字串）。
export function resolveMarkers(events, asOf) {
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

// ledger 是權威，前卡是見證。兩邊在「前卡自己的截止日」上必須一致。
// 兩個方向都要擋：ledger 漏記了某次揭露、或有人手改了卡繞過 ledger。
export function assertLedgerMatchesCard(events, prior, hint = '') {
  if (!prior) return
  const expected = resolveMarkers(events, prior.cardDate)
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
