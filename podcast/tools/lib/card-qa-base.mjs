// card-qa-base.mjs — 所有卡共用的視覺 QA 斷言（P0-4 §B · R33 三方簽字）
//
// 為什麼要共用：每集自己寫一支 shot.mjs，EP40 那支有 15 類斷言 254 行，
// 最少的一支只有 22 行純截圖零 QA。**前集修過的斷言不會繼承**——
// EP40 花整晚修出來的全名檢查、禁「手」字、破折號規則，EP42 從零開始寫就全沒了。
//
// 這裡只收**通用**斷言（任何卡都該過的）。該集特有的（必列全名清單、
// 特定口徑句）走 episode config 走資料，不走程式碼——否則又變成每集複製貼上。
//
// gate 側 `tools/check-card-qa.mjs` 直接呼叫這支，**不依賴 episode-local shot.mjs 存在**。

/** 在 page context 內跑的通用檢查。回傳純資料，判定留給呼叫端。 */
export const GENERIC_QA_FN = () => {
  const cards = [...document.querySelectorAll('.card')]
  const out = {
    cardCount: cards.length,
    sizes: cards.map((c) => ({ width: Math.round(c.getBoundingClientRect().width), height: Math.round(c.getBoundingClientRect().height) })),
    overflow: [],
    clipping: [],
    scrollNoCut: [],
    safeAreaErrors: [],
    weekdayErrors: [],
    weekdayMatches: [],
    unpairedDates: [],
    emDash: 0,
    fonts: {},
    dupFootnotes: [],
  }

  // 同一份卡內，footer 左欄與 caveat 不該出現一模一樣的句子。
  // 拆頁時把整段複製、沒跟著改內容＝IG 輪播連看兩張看到同樣小字，等於白佔版面。
  // （2026-07-31 EP42：02/03 的殖利率 caveat、04/05 的 CDS footer 各重複一次，都是使用者抓到的）
  {
    const seen = new Map()
    for (const [sel, label] of [['.foot > span:first-child', 'footer 左欄'], ['.cav', 'caveat'], ['.gate-note', '註記']]) {
      cards.forEach((card, i) => {
        const el = card.querySelector(sel)
        const t = el?.textContent?.trim()
        if (!t || t.length < 8) return
        const key = `${label}｜${t}`
        if (seen.has(key)) out.dupFootnotes.push(`${label}在 card ${seen.get(key)} 與 card ${i + 1} 完全相同：「${t.slice(0, 24)}…」`)
        else seen.set(key, i + 1)
      })
    }
  }

  // 溢出：元素超出卡片邊界。
  // **浮水印要排除**——它是刻意定位到邊界外／跨界的裝飾層，報它是誤判。
  // 誤報跟漏報一樣會讓人學會忽略 gate（fixture #16／#24 的教訓）。
  const DECOR = '.wm, .watermark, [data-decor]'
  cards.forEach((card, i) => {
    const cr = card.getBoundingClientRect()
    for (const el of card.querySelectorAll('*')) {
      if (el.closest(DECOR)) continue
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      if (r.right > cr.right + 1 || r.left < cr.left - 1 || r.bottom > cr.bottom + 1 || r.top < cr.top - 1) {
        out.overflow.push(`card ${i + 1}: <${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ')[0]}` : ''}> 超出邊界`)
        break   // 一張卡報一次就夠，不然滿版都是
      }
    }
  })

  // 裁字：scrollHeight > clientHeight 代表內容被切掉。
  // 浮水印會製造假的 scroll，量測前先隱藏再還原。
  const wms = [...document.querySelectorAll(DECOR)]
  const wmDisplay = wms.map((e) => e.style.display)
  wms.forEach((e) => { e.style.display = 'none' })
  // scrollHeight > clientHeight **不等於**內容被切。
  // 尾端 margin 也會撐大 scrollHeight，但畫面上什麼都沒少。
  // 實測 EP38：三張卡 scrollHeight 超出 17~32px，但逐元素查沒有任何一個底部越界——
  // 那是 margin 不是裁字。只看 scrollHeight 會製造假警報，而誤報會讓人學會忽略 gate。
  // 所以要求兩個條件同時成立：scroll 超出 **且** 有可見元素真的越界。
  cards.forEach((card, i) => {
    const scrolls = card.scrollWidth > card.clientWidth || card.scrollHeight > card.clientHeight
    if (!scrolls) return
    const cr = card.getBoundingClientRect()
    const cut = []
    for (const el of card.querySelectorAll('*')) {
      if (el.closest(DECOR)) continue
      const b = el.getBoundingClientRect()
      if (b.width === 0 || b.height === 0) continue
      const overBottom = b.bottom - cr.top - card.clientHeight
      const overRight = b.right - cr.left - card.clientWidth
      if (overBottom > 1 || overRight > 1) {
        cut.push(`<${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ')[0]}` : ''}> 越界 ${Math.round(Math.max(overBottom, overRight))}px｜「${(el.innerText || '').slice(0, 20).replace(/\n/g, ' ')}」`)
        break
      }
    }
    if (cut.length) {
      out.clipping.push(`card ${i + 1}: ${cut[0]}`)
    } else {
      out.scrollNoCut.push(`card ${i + 1}: scrollHeight ${card.scrollHeight} > client ${card.clientHeight}，但無元素越界（尾端 margin，非裁字）`)
    }
  })
  wms.forEach((e, i) => { e.style.display = wmDisplay[i] })

  // 安全區：頂部與 footer 不得壓到邊
  cards.forEach((card, i) => {
    const cr = card.getBoundingClientRect()
    const top = card.querySelector('.top, .hd, header')
    const foot = card.querySelector('.foot, footer')
    if (top) {
      const y = top.getBoundingClientRect().top - cr.top
      if (y < 40) out.safeAreaErrors.push(`card ${i + 1} top=${Math.round(y)}px < 40`)
    }
    if (foot) {
      const b = foot.getBoundingClientRect().bottom - cr.top
      if (b > cr.height - 40) out.safeAreaErrors.push(`card ${i + 1} footer 距底 ${Math.round(cr.height - b)}px < 40`)
    }
  })

  const body = document.body.innerText

  // 星期必須跟日期算出來的一致（禁手打）。
  // 週三卡的 canonical 格式是中文全形 YYYY-MM-DD（星期X）；
  // 週五舊卡仍有英文 YYYY-MM-DD(Ddd)，兩種都要真的驗，不能把中文全報成「沒配星期」。
  const wd = /\b(\d{4}-\d{2}-\d{2})(?:\(([A-Za-z]{3})\)|（(星期[日一二三四五六])）)/g
  const zhWeekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
  let m
  while ((m = wd.exec(body)) !== null) {
    const [, date, renderedEn, renderedZh] = m
    const dateObj = new Date(`${date}T00:00:00Z`)
    const expectedEn = dateObj.toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' })
    const expectedZh = zhWeekdays[dateObj.getUTCDay()]
    const rendered = renderedEn ?? renderedZh
    const expected = renderedEn ? expectedEn : expectedZh
    out.weekdayMatches.push(renderedEn ? `${date}(${rendered})` : `${date}（${rendered}）`)
    if (rendered !== expected) out.weekdayErrors.push(`${date}: 卡上 ${rendered}、實際 ${expected}`)
  }
  // 孤立日期：有日期沒星期
  const rd = /\b\d{4}-\d{2}-\d{2}\b/g
  let r2
  while ((r2 = rd.exec(body)) !== null) {
    if (!/^(?:\([A-Za-z]{3}\)|（星期[日一二三四五六]）)/.test(body.slice(r2.index + r2[0].length))) {
      out.unpairedDates.push(r2[0])
    }
  }

  // 破折號：voice 規則禁用
  out.emDash = (body.match(/—/g) ?? []).length

  // 字型有沒有真的載入（沒載入會 fallback 成系統字，畫面完全不同）
  try {
    for (const f of document.fonts) out.fonts[f.family] = f.status === 'loaded'
  } catch { /* 舊瀏覽器沒有 document.fonts */ }

  return out
}

/** 判定：吃 GENERIC_QA_FN 的輸出，回傳 errors 陣列 */
export function evaluateGeneric(qa, { expectSize = null } = {}) {
  const errors = []
  if (!qa.cardCount) errors.push('找不到任何 .card 元素 — 卡的 class 慣例變了或 HTML 沒 render')
  // 尺寸判定移到呼叫端（允許清單由 config 宣告），這裡只在明確指定時檢查
  if (expectSize !== null) {
    for (const [i, s] of qa.sizes.entries()) {
      if (s.width !== expectSize || s.height !== expectSize) {
        errors.push(`card ${i + 1} 尺寸 ${s.width}x${s.height} ≠ ${expectSize}x${expectSize}`)
      }
    }
  }
  for (const e of qa.overflow) errors.push(`溢出：${e}`)
  for (const e of qa.clipping) errors.push(`裁字：${e}`)
  // scrollNoCut 只提示不判錯——那是版面留白不是內容被切
  for (const e of qa.safeAreaErrors) errors.push(`安全區：${e}`)
  for (const e of qa.weekdayErrors) errors.push(`星期錯：${e}`)
  for (const d of qa.unpairedDates) {
    errors.push(`日期沒配星期：${d}（禁手打星期；用 YYYY-MM-DD（星期X）或 YYYY-MM-DD(Ddd)）`)
  }
  if (qa.emDash) errors.push(`破折號 ${qa.emDash} 個 — voice 規則禁用`)
  const unloaded = Object.entries(qa.fonts).filter(([, ok]) => !ok).map(([f]) => f)
  if (unloaded.length) errors.push(`字型沒載入：${unloaded.join('、')} — 會 fallback 成系統字，畫面跟設計不同`)
  for (const d of qa.dupFootnotes ?? []) errors.push(`重複小字：${d}`)
  return errors
}
