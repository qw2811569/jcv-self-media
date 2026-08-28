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
export const GENERIC_QA_FN = async () => {
  const cards = [...document.querySelectorAll('.card')]
  const paintFromStyle = (style, { includeFill = false } = {}) => {
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.95) return null
    if (style.backgroundImage !== 'none') return 'background-image'
    const parseColor = (value) => {
      const match = value?.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/)
      if (!match) return null
      const alpha = match[4] == null ? 1 : Number(match[4])
      return alpha >= 0.95 ? `rgb(${Number(match[1])}, ${Number(match[2])}, ${Number(match[3])})` : null
    }
    return parseColor(style.backgroundColor) || (includeFill ? parseColor(style.fill) : null)
  }
  const pseudoPaintAt = (element, pseudo) => {
    const style = getComputedStyle(element, pseudo)
    if (style.content === 'none' || style.content === 'normal') return null
    const rect = element.getBoundingClientRect()
    const px = (value) => Number.parseFloat(value)
    const insetCover = [style.top, style.right, style.bottom, style.left]
      .every((value) => Number.isFinite(px(value)) && Math.abs(px(value)) <= 1)
    const sizeCover = px(style.width) >= rect.width * 0.95 && px(style.height) >= rect.height * 0.95
    if (!['absolute', 'fixed'].includes(style.position) || (!insetCover && !sizeCover)) return null
    return paintFromStyle(style)
  }
  const opaqueBackgroundAt = (card, x, y) => {
    for (const element of document.elementsFromPoint(x, y)) {
      if (element !== card && !card.contains(element)) continue
      // pseudo-element 不會出現在 elementsFromPoint 清單；要從 origin element 另查。
      const pseudoPaint = pseudoPaintAt(element, '::after') || pseudoPaintAt(element, '::before')
      if (pseudoPaint) return pseudoPaint
      const style = getComputedStyle(element)
      if (['IMG', 'VIDEO', 'CANVAS'].includes(element.tagName)) return 'replaced-content'
      const paint = paintFromStyle(style, { includeFill: element.namespaceURI === 'http://www.w3.org/2000/svg' })
      if (paint) return paint
    }
    return 'transparent'
  }
  const cardBoxes = cards.map((card) => {
    const rect = card.getBoundingClientRect()
    const inset = Math.max(4, Math.min(rect.width, rect.height) * 0.01)
    return [
      [rect.left + window.scrollX + inset, rect.top + window.scrollY + inset],
      [rect.right + window.scrollX - inset, rect.top + window.scrollY + inset],
      [rect.left + window.scrollX + inset, rect.bottom + window.scrollY - inset],
      [rect.right + window.scrollX - inset, rect.bottom + window.scrollY - inset],
    ]
  })
  // elementsFromPoint 只接受 viewport 座標；後面的卡若在首屏外，直接量會得到空陣列。
  // 逐角捲到可見區再 hit-test，才能同時支援直式長卡與多張垂直堆疊 HTML。
  const originalScroll = { x: window.scrollX, y: window.scrollY }
  const root = document.documentElement
  const originalScrollBehavior = root.style.scrollBehavior
  root.style.scrollBehavior = 'auto'
  const nextPaint = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const cornerColors = []
  for (let cardIndex = 0; cardIndex < cards.length; cardIndex += 1) {
    const colors = []
    for (const [docX, docY] of cardBoxes[cardIndex]) {
      window.scrollTo(
        Math.max(0, docX - window.innerWidth / 2),
        Math.max(0, docY - window.innerHeight / 2),
      )
      await nextPaint()
      colors.push(opaqueBackgroundAt(cards[cardIndex], docX - window.scrollX, docY - window.scrollY))
    }
    cornerColors.push(colors)
  }
  window.scrollTo(originalScroll.x, originalScroll.y)
  root.style.scrollBehavior = originalScrollBehavior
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
    colors: cards.map((card) => getComputedStyle(card).backgroundColor),
    cornerColors,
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

  // 垂直重心（§I 第 7-9 條，2026-08-01 立）
  //
  // 為什麼要放在共用層而不是每集的 shot.mjs：這支檔頭記載過同一個病——
  // 「每集自寫的結果是 EP40 有 15 類斷言、另一支只有 22 行純截圖」。
  // 2026-08-01 EP42 循環融資卡第一版就是這樣：Codex 自刻一套版面，
  // 內容全擠在上半部、下 1/3 空白，用戶當場退「都太靠上面了」。
  // 程式的出界檢查抓不到這個——絕對定位塞不爆 parent、不觸發 scroll，
  // 所以要另量每個文字塊的 bounding box 落在哪（§I 第 9 條原文）。
  out.balance = []
  cards.forEach((card, i) => {
    const cr = card.getBoundingClientRect()
    if (!cr.height) return
    // 「有東西」的塊＝看得見的文字葉節點 **＋ 插畫**。
    // ⚠ 插畫一定要算進來：它視覺上就是佔著那塊版面。只算文字的話，
    //   「大標 → 插畫 → 數字列」這種正常編輯版面會被誤判成中段空洞
    //   （2026-08-01 first cut 就這樣誤報 EP42 卡 06 的天秤那塊 294px）。
    //   誤報跟漏報一樣會讓人學會忽略 gate。
    // ghost 章號／浮水印靠 opacity < 0.2 排除——它們是底紋不是內容。
    const blocks = [...card.querySelectorAll('*')].filter((el) => {
      const st = getComputedStyle(el)
      if (st.display === 'none' || st.visibility === 'hidden') return false
      if (Number(st.opacity) < 0.2) return false                 // ghost 章號／浮水印
      const tagName = el.tagName?.toUpperCase()
      const isArt = tagName === 'IMG' || tagName === 'SVG' ||
        st.backgroundImage !== 'none'
      if (isArt) {
        const r = el.getBoundingClientRect()
        return r.width > 40 && r.height > 40                     // 排掉 icon 級小圖
      }
      if (el.querySelector('*')) return false                    // 文字只取葉節點，避免容器灌水
      const t = el.textContent?.trim()
      return !!t && t.length >= 2
    })
    if (!blocks.length) return
    const scale = 1080 / cr.height                               // 一律換算回 1080 基準

    // ⚠ 別量「最低內容塊底緣」——卡底永遠有 bridge／folio，那條斷言恆真、永遠不會紅
    //   （2026-08-01 first cut 就是這樣寫的，mutation 測出來過關才發現）。
    // 用戶抱怨的「太靠上」，實體是**中段空洞**：內容擠在上半，中間一大段沒東西，
    // 底下只剩一行 footer。所以要量的是**相鄰內容塊之間的最大垂直間隙**。
    const spans = blocks
      .map((el) => {
        const r = el.getBoundingClientRect()
        return { top: (r.top - cr.top) * scale, bottom: (r.bottom - cr.top) * scale }
      })
      .filter((s) => s.bottom > 0 && s.top < 1080)
      .sort((a, b) => a.top - b.top)

    // 掃描線：合併重疊/相鄰區間，剩下的空檔就是真空洞
    let maxGap = 0
    let gapAt = null
    let reach = spans[0].bottom
    for (const s of spans.slice(1)) {
      const gap = s.top - reach
      if (gap > maxGap) { maxGap = gap; gapAt = Math.round(reach) }
      reach = Math.max(reach, s.bottom)
    }
    out.balance.push({
      card: i + 1,
      firstTop: Math.round(spans[0].top),
      maxGap: Math.round(maxGap),
      gapAt,
    })
  })

  // 字型有沒有真的載入（沒載入會 fallback 成系統字，畫面完全不同）
  try {
    for (const f of document.fonts) out.fonts[f.family] = f.status === 'loaded'
  } catch { /* 舊瀏覽器沒有 document.fonts */ }

  return out
}

/**
 * 量每個可見文字節點的 computed font-size。
 *
 * 只取元素自己的 direct text node：像 `<td>股名<span class="mini">理由</span></td>`
 * 會分別量到 td 與 mini，不會用父層字級把真正的小字蓋掉。門檻與語意分類由
 * episode config 傳入，讓同一支 gate 可區分正文與註記，同時把既有 DESIGN LOCK
 * 的衝突明列出來，不用靠作者目測或 grep CSS 猜實際渲染值。
 */
export const FONT_SIZE_QA_FN = (policy = {}) => {
  const bodyMin = Number(policy.body_min_px)
  const annotationMin = Number(policy.annotation_min_px)
  const annotationSelectors = Array.isArray(policy.annotation_selectors) ? policy.annotation_selectors : []
  const ignoreSelectors = Array.isArray(policy.ignore_selectors)
    ? policy.ignore_selectors
    : ['.wm', '.watermark', '[data-decor]']
  const lockedExemptions = Array.isArray(policy.locked_exemptions) ? policy.locked_exemptions : []
  const configErrors = []

  if (!Number.isFinite(bodyMin) || bodyMin <= 0) configErrors.push('font_size.body_min_px 必須是正數')
  if (!Number.isFinite(annotationMin) || annotationMin <= 0) configErrors.push('font_size.annotation_min_px 必須是正數')

  const allSelectorRecords = [
    ...annotationSelectors.map((selector) => ({ kind: 'annotation', selector })),
    ...ignoreSelectors.map((selector) => ({ kind: 'ignore', selector })),
    ...lockedExemptions.map((entry) => ({ kind: 'locked', selector: entry?.selector })),
  ]
  for (const record of allSelectorRecords) {
    try {
      if (typeof record.selector !== 'string' || !record.selector.trim()) throw new Error('空 selector')
      document.querySelector(record.selector)
    } catch (error) {
      configErrors.push(`font_size ${record.kind} selector 無效：${String(record.selector)}（${error.message}）`)
    }
  }
  for (const entry of lockedExemptions) {
    if (typeof entry?.reason !== 'string' || !entry.reason.trim()) {
      configErrors.push(`font_size locked_exemptions「${entry?.selector ?? '未知'}」缺 reason`)
    }
  }

  const matchesAny = (el, selectors) => selectors.some((selector) => el.matches(selector) || el.closest(selector))
  const lockedFor = (el) => lockedExemptions.find((entry) => (
    el.matches(entry.selector) || el.closest(entry.selector)
  ))
  const elementLabel = (el) => {
    const classes = typeof el.className === 'string'
      ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2)
      : []
    return `<${el.tagName.toLowerCase()}${classes.map((name) => `.${name}`).join('')}>`
  }

  const violations = []
  const locked = []
  const cards = [...document.querySelectorAll('.card')]
  cards.forEach((card, cardIndex) => {
    const role = card.dataset.role || `card-${cardIndex + 1}`
    for (const el of card.querySelectorAll('*')) {
      if (matchesAny(el, ignoreSelectors)) continue
      const text = [...el.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent.trim())
        .filter(Boolean)
        .join(' ')
      if (!text) continue
      const style = getComputedStyle(el)
      const rect = el.getBoundingClientRect()
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue
      if (rect.width === 0 || rect.height === 0) continue

      const tier = matchesAny(el, annotationSelectors) ? 'annotation' : 'body'
      const minimum = tier === 'annotation' ? annotationMin : bodyMin
      const actual = Number.parseFloat(style.fontSize)
      if (!Number.isFinite(actual) || actual + 0.01 >= minimum) continue
      const row = {
        card: cardIndex + 1,
        role,
        tier,
        minimum,
        actual: Math.round(actual * 100) / 100,
        element: elementLabel(el),
        text: text.replace(/\s+/g, ' ').slice(0, 72),
      }
      const exemption = lockedFor(el)
      if (exemption) locked.push({ ...row, reason: exemption.reason, exemption_selector: exemption.selector })
      else violations.push(row)
    }
  })

  return { bodyMin, annotationMin, configErrors, violations, locked }
}

/**
 * 量實際 browser 換行，不改 HTML/CSS。
 *
 * 這不是中文斷詞器：只驗 episode config 明列的「不可拆短語」、數詞＋量詞，
 * 以及整行只剩一個有意義字元的明顯孤兒。規則 opt-in，避免拿大字典回溯判紅舊卡。
 */
export const PROSE_LINE_BREAK_QA_FN = (policy = {}) => {
  const configErrors = []
  const violations = []
  const allowedKeys = new Set([
    'selectors',
    'protected_phrases',
    'quantity_units',
    'check_single_glyph_lines',
    'ignore_selectors',
  ])
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    return {
      inspected: 0,
      configErrors: ['prose_line_breaks 必須是 object'],
      violations,
    }
  }
  const unknownKeys = Object.keys(policy).filter((key) => !allowedKeys.has(key))
  if (unknownKeys.length) configErrors.push(`prose_line_breaks 有未知欄位：${unknownKeys.join('、')}`)

  const selectors = Array.isArray(policy.selectors) ? policy.selectors : []
  const protectedPhrases = Array.isArray(policy.protected_phrases) ? policy.protected_phrases : []
  const quantityUnits = Array.isArray(policy.quantity_units) ? policy.quantity_units : []
  const ignoreSelectors = Array.isArray(policy.ignore_selectors) ? policy.ignore_selectors : []
  const checkSingleGlyphLines = policy.check_single_glyph_lines === true
  if (!Array.isArray(policy.selectors) || !selectors.length) {
    configErrors.push('prose_line_breaks.selectors 必須是非空陣列')
  }
  for (const [field, values, minimumLength] of [
    ['protected_phrases', protectedPhrases, 2],
    ['quantity_units', quantityUnits, 1],
    ['ignore_selectors', ignoreSelectors, 1],
  ]) {
    if (Object.hasOwn(policy, field) && !Array.isArray(policy[field])) {
      configErrors.push(`prose_line_breaks.${field} 必須是陣列`)
      continue
    }
    for (const value of values) {
      if (typeof value !== 'string' || [...value.trim()].length < minimumLength) {
        configErrors.push(`prose_line_breaks.${field} 含空白或過短項目：${String(value)}`)
      }
    }
    if (new Set(values).size !== values.length) {
      configErrors.push(`prose_line_breaks.${field} 不得重複`)
    }
  }
  if (Object.hasOwn(policy, 'check_single_glyph_lines') && typeof policy.check_single_glyph_lines !== 'boolean') {
    configErrors.push('prose_line_breaks.check_single_glyph_lines 必須是 boolean')
  }
  if (!protectedPhrases.length && !quantityUnits.length && !checkSingleGlyphLines) {
    configErrors.push('prose_line_breaks 至少要啟用 protected_phrases、quantity_units 或 check_single_glyph_lines 一項')
  }

  const allSelectors = [...selectors, ...ignoreSelectors]
  for (const selector of allSelectors) {
    try {
      if (typeof selector !== 'string' || !selector.trim()) throw new Error('空 selector')
      document.querySelector(selector)
    } catch (error) {
      configErrors.push(`prose_line_breaks selector 無效：${String(selector)}（${error.message}）`)
    }
  }
  if (configErrors.length) return { inspected: 0, configErrors, violations }

  const elements = [...new Set(selectors.flatMap((selector) => [...document.querySelectorAll(selector)]))]
  if (!elements.length) {
    return {
      inspected: 0,
      configErrors: ['prose_line_breaks selectors 沒有命中任何元素'],
      violations,
    }
  }
  const ignored = (node) => ignoreSelectors.some((selector) => node.parentElement?.closest(selector))
  const visible = (node) => {
    const element = node.parentElement
    if (!element) return false
    const style = getComputedStyle(element)
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0
  }
  const sameLine = (left, right) => {
    const overlap = Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top)
    return overlap > Math.min(left.height, right.height) * 0.3
  }
  const elementLabel = (element) => {
    const classes = typeof element.className === 'string'
      ? element.className.trim().split(/\s+/u).filter(Boolean).slice(0, 2)
      : []
    return `<${element.tagName.toLowerCase()}${classes.map((name) => `.${name}`).join('')}>`
  }
  const characters = (element) => {
    const rows = []
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    let node
    while ((node = walker.nextNode())) {
      if (ignored(node) || !visible(node)) continue
      for (let offset = 0; offset < node.data.length;) {
        const codePoint = node.data.codePointAt(offset)
        const character = String.fromCodePoint(codePoint)
        const width = character.length
        if (!/\s/u.test(character)) {
          const range = document.createRange()
          range.setStart(node, offset)
          range.setEnd(node, offset + width)
          const rect = [...range.getClientRects()].find((candidate) => candidate.width > 0 && candidate.height > 0)
          if (rect) {
            rows.push({
              character,
              top: rect.top,
              bottom: rect.bottom,
              height: rect.height,
            })
          }
        }
        offset += width
      }
    }
    return rows
  }
  const withBreakMarks = (rows) => rows.map((row, index) => (
    `${index > 0 && !sameLine(rows[index - 1], row) ? '／' : ''}${row.character}`
  )).join('')
  const snippets = (text) => text.replace(/\s+/gu, '').slice(0, 72)
  const pushViolation = ({ card, role, element, kind, token, rendered, text }) => {
    const key = [card, role, element, kind, token, rendered].join('|')
    if (violations.some((row) => row.key === key)) return
    violations.push({ key, card, role, element, kind, token, rendered, text: snippets(text) })
  }
  const escapedUnits = quantityUnits
    .map((unit) => unit.trim())
    .filter(Boolean)
    .sort((left, right) => [...right].length - [...left].length)
    .map((unit) => unit.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
  const quantityPattern = escapedUnits.length
    ? new RegExp(`[0-9０-９〇零一二三四五六七八九十百千萬億兩幾]+(?:[.,，][0-9０-９]+)?(?:${escapedUnits.join('|')})`, 'gu')
    : null

  elements.forEach((element) => {
    const card = element.closest('.card')
    const cardIndex = card ? [...document.querySelectorAll('.card')].indexOf(card) + 1 : 0
    const role = card?.dataset.role || `card-${cardIndex || '?'}`
    const rows = characters(element)
    if (!rows.length) return
    const flat = rows.map((row) => row.character).join('')
    const inspectToken = (token, kind) => {
      let cursor = 0
      while (cursor <= flat.length - token.length) {
        const index = flat.indexOf(token, cursor)
        if (index === -1) break
        const start = [...flat.slice(0, index)].length
        const length = [...token].length
        const matchRows = rows.slice(start, start + length)
        const rendered = withBreakMarks(matchRows)
        if (rendered.includes('／')) {
          pushViolation({
            card: cardIndex,
            role,
            element: elementLabel(element),
            kind,
            token,
            rendered,
            text: flat,
          })
        }
        cursor = index + token.length
      }
    }
    for (const phrase of protectedPhrases) inspectToken(phrase.trim().replace(/\s+/gu, ''), 'protected_phrase')
    if (quantityPattern) {
      for (const match of flat.matchAll(quantityPattern)) inspectToken(match[0], 'quantity_unit')
    }
    if (checkSingleGlyphLines) {
      const lines = []
      for (const row of rows) {
        const current = lines.at(-1)
        if (!current || !sameLine(current.at(-1), row)) lines.push([row])
        else current.push(row)
      }
      if (lines.length > 1) {
        for (const line of lines) {
          const meaningful = line.filter((row) => /[\p{L}\p{N}]/u.test(row.character))
          if (meaningful.length !== 1) continue
          pushViolation({
            card: cardIndex,
            role,
            element: elementLabel(element),
            kind: 'single_glyph_line',
            token: meaningful[0].character,
            rendered: line.map((row) => row.character).join(''),
            text: flat,
          })
        }
      }
    }
  })

  return {
    inspected: elements.length,
    configErrors,
    violations: violations.map(({ key, ...row }) => row),
  }
}

export function evaluateColorRhythm(colors, cornerColors = []) {
  const errors = []
  const CREAM = 'rgb(244, 238, 225)'
  const INK = 'rgb(35, 32, 27)'
  if (!Array.isArray(colors) || colors.length < 2) return errors
  for (let index = 0; index < colors.length; index += 1) {
    const expected = index === colors.length - 1 ? INK : CREAM
    const role = index === colors.length - 1 ? '最後一張必須是 dark' : '前頁必須是 cream'
    if (colors[index] !== expected) {
      errors.push(`CARD-RHYTHM-01 card ${index + 1} 底色 ${colors[index]}，${role} ${expected}`)
    }
    const corners = Array.isArray(cornerColors[index]) ? cornerColors[index] : []
    if (corners.length) {
      const matching = corners.filter((color) => color === expected).length
      if (matching < 3) {
        errors.push(`CARD-RHYTHM-01 card ${index + 1} 可視角落只有 ${matching}/4 符合 ${expected}；可能被不透明覆蓋層改色`)
      }
    }
  }
  return errors
}

/** 判定：吃 GENERIC_QA_FN 的輸出，回傳 errors 陣列 */
export function evaluateGeneric(
  qa,
  { expectSize = null, checkBalance = false, checkColorRhythm = false } = {},
) {
  const errors = []
  if (checkColorRhythm && qa.cardCount > 1) {
    const colors = Array.isArray(qa.colors) ? qa.colors : []
    if (colors.length !== qa.cardCount) {
      errors.push(`CARD-RHYTHM-01 無法取得全部卡片底色：${colors.length}/${qa.cardCount}`)
    } else {
      errors.push(...evaluateColorRhythm(colors, qa.cornerColors))
    }
  }
  // §I 第 8 條：每張最低內容塊底緣落 ≈800px；別擠頂（距 folio <40px）。
  // 預設不開——舊卡（封面、對帳單長卡、非教學型）版面不吃這條，回溯判紅只會讓人忽略 gate。
  // 教學型輪播在 episode config 開 `check_balance: true`。
  if (checkBalance) {
    // 220px ≈ 卡高的兩成。比這更大的空檔，縮圖上就是一片空——正是「太靠上」的實體。
    const MAX_GAP = 220
    for (const b of qa.balance ?? []) {
      // 封面走 §G LOCK，版面本來就是 kicker→大標→週期行→副標＋右下 data-tab，
      // 中間留白是設計不是缺陷。§I 原文：「封面仍走 §G LOCK；本節只管教學型內頁（02 起）」。
      if (b.card === 1) continue
      if (b.maxGap > MAX_GAP) {
        errors.push(
          `card ${b.card} 中段空洞 ${b.maxGap}px（從 y≈${b.gapAt} 起，上限 ${MAX_GAP}）— ` +
          '§I 第 7 條：沒東西就補一句 pull-quote 或把塊下沉'
        )
      }
      if (b.firstTop < 40) {
        errors.push(`card ${b.card} 擠頂：最高內容塊距卡頂只有 ${b.firstTop}px（§I 要 ≥40）`)
      }
    }
  }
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
