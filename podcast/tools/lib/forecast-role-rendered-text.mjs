const FORECAST_ROLE_NAMES = Object.freeze(['cover', 'matrix', 'quadrants', 'ranking'])
const PUBLIC_CARD_ROLE_NAMES = Object.freeze(['cover', 'opening', 'matrix', 'quadrants', 'ranking'])
const roleSelector = (roles) => roles.map((role) => `[data-role="${role}"]`).join(',')
const paintFunctionPattern = /(?:^|[^\w-])(?:url|src|paint|element|image|image-set|-webkit-image-set|cross-fade|-webkit-cross-fade|-webkit-canvas|-moz-element)\(/u
const DIRECT_GLYPH_STYLES = Object.freeze([
  Object.freeze({ property: 'text-emphasis-style', safeValue: 'none' }),
  Object.freeze({ property: 'hyphenate-character', safeValue: 'auto' }),
])
const BIDI_CONTROL_NAMES = new Map([
  [0x061C, 'ALM'],
  [0x200E, 'LRM'],
  [0x200F, 'RLM'],
  [0x202A, 'LRE'],
  [0x202B, 'RLE'],
  [0x202C, 'PDF'],
  [0x202D, 'LRO'],
  [0x202E, 'RLO'],
  [0x2066, 'LRI'],
  [0x2067, 'RLI'],
  [0x2068, 'FSI'],
  [0x2069, 'PDI'],
])
const activeContextAuditByPage = new WeakMap()

const isPseudoNodeName = (value) => String(value ?? '').startsWith('::')

function hasCustomPseudoContent(value) {
  const normalized = String(value ?? '').trim().toLowerCase()
  return normalized !== ''
    && normalized !== 'normal'
    && normalized !== 'none'
    && normalized !== '""'
    && normalized !== "''"
}

function hasPositiveAreaQuad(quads) {
  return (quads ?? []).some((quad) => {
    if (!Array.isArray(quad) || quad.length < 8) return false
    const xs = []
    const ys = []
    for (let index = 0; index + 1 < quad.length; index += 2) {
      xs.push(Number(quad[index]))
      ys.push(Number(quad[index + 1]))
    }
    return xs.every(Number.isFinite)
      && ys.every(Number.isFinite)
      && Math.max(...xs) > Math.min(...xs)
      && Math.max(...ys) > Math.min(...ys)
  })
}

function hasExternalPaintFunction(value) {
  const source = String(value ?? '')
  let outsideStrings = ''
  let quote = null
  let escaped = false
  let inComment = false

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    const next = source[index + 1]
    if (inComment) {
      if (char === '*' && next === '/') {
        inComment = false
        outsideStrings += ' '
        index += 1
      }
      continue
    }
    if (quote) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === quote) {
        quote = null
        outsideStrings += ' '
      }
      continue
    }
    if (char === '/' && next === '*') {
      inComment = true
      outsideStrings += ' '
      index += 1
    } else if (char === '"' || char === "'") {
      quote = char
      outsideStrings += ' '
    } else {
      outsideStrings += char
    }
  }
  return paintFunctionPattern.test(outsideStrings)
}

function bidiControlSurfaces(value) {
  const surfaces = []
  for (const char of String(value ?? '')) {
    const codePoint = char.codePointAt(0)
    const name = BIDI_CONTROL_NAMES.get(codePoint)
    if (!name) continue
    surfaces.push(`bidi-control:U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}:${name}`)
  }
  return surfaces
}

function defaultIgnorableSurfaces(value) {
  const surfaces = []
  for (const char of String(value ?? '')) {
    const codePoint = char.codePointAt(0)
    if (BIDI_CONTROL_NAMES.has(codePoint) || !/\p{Default_Ignorable_Code_Point}/u.test(char)) continue
    surfaces.push(`default-ignorable:U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`)
  }
  return surfaces
}

function hasPositiveAreaRect(rect) {
  return Number.isFinite(rect?.left)
    && Number.isFinite(rect?.top)
    && Number.isFinite(rect?.right)
    && Number.isFinite(rect?.bottom)
    && rect.right > rect.left
    && rect.bottom > rect.top
}

function quadFacesForward(quad) {
  if (!Array.isArray(quad) || quad.length < 8 || quad.some((value) => !Number.isFinite(Number(value)))) {
    return false
  }
  const topX = Number(quad[2]) - Number(quad[0])
  const topY = Number(quad[3]) - Number(quad[1])
  const leftX = Number(quad[6]) - Number(quad[0])
  const leftY = Number(quad[7]) - Number(quad[1])
  const topLength = Math.hypot(topX, topY)
  const leftLength = Math.hypot(leftX, leftY)
  if (topLength <= 0 || leftLength <= 0) return false

  // DOM.getContentQuads preserves the local corner order after transforms.
  // A normal horizontal surface points right across its top edge and down its
  // left edge. Rotation, skew, and either mirror direction make at least one
  // of these measured axes disagree; translation and positive scale do not.
  const axisTolerance = 0.005
  const determinant = (topX * leftY) - (topY * leftX)
  return topX / topLength >= 1 - axisTolerance
    && Math.abs(topY / topLength) <= axisTolerance
    && leftY / leftLength >= 1 - axisTolerance
    && Math.abs(leftX / leftLength) <= axisTolerance
    && determinant > 0
}

function visualCodeGeometryFailures(candidates, quadsByCarrier) {
  const failures = []
  for (const candidate of candidates) {
    const rects = candidate.characterRects ?? []
    if (rects.length !== 4 || rects.some((rect) => !hasPositiveAreaRect(rect))) {
      failures.push(`four-digit-geometry:${candidate.code}:missing-character-rect`)
      continue
    }

    const centers = rects.map((rect) => ({
      x: (rect.left + rect.right) / 2,
      y: (rect.top + rect.bottom) / 2,
      width: rect.right - rect.left,
      height: rect.bottom - rect.top,
    }))
    const forward = centers.slice(1).every((center, index) => (
      center.x - centers[index].x > Math.max(0.25, Math.min(center.width, centers[index].width) * 0.02)
    ))
    const verticalSpread = Math.max(...centers.map(({ y }) => y)) - Math.min(...centers.map(({ y }) => y))
    const horizontal = verticalSpread <= Math.max(0.5, Math.min(...centers.map(({ height }) => height)) * 0.02)
    if (!forward || !horizontal) {
      failures.push(`four-digit-geometry:${candidate.code}:non-forward-character-rects`)
    }

    for (const issue of new Set((candidate.paintVisibilityIssues ?? []).flat())) {
      failures.push(`four-digit-geometry:${candidate.code}:non-painted-character:${issue}`)
    }

    const carrierIndices = candidate.characterCarrierIndices ?? []
    const everyCharacterFacesForward = carrierIndices.length === 4 && carrierIndices.every((carrierIndex) => {
      const quads = (quadsByCarrier.get(carrierIndex) ?? []).filter((quad) => hasPositiveAreaQuad([quad]))
      return quads.length > 0 && quads.some(quadFacesForward)
    })
    if (!everyCharacterFacesForward) {
      failures.push(`four-digit-geometry:${candidate.code}:non-front-facing-quad`)
    }
  }
  return failures
}

// Install before navigation. The card may create visible copy asynchronously;
// freezing while its own timers or animation frames are still pending would
// seal a different surface from the one readers receive.
export async function installForecastRoleAsyncTracker(page) {
  const context = page.context()
  const activeContextAudit = { unexpectedPages: 0, dispose: null }
  activeContextAuditByPage.set(page, activeContextAudit)
  const onPage = (candidate) => {
    if (candidate === page) return
    activeContextAudit.unexpectedPages += 1
    candidate.close().catch(() => {})
  }
  context.on('page', onPage)
  activeContextAudit.dispose = () => context.off('page', onPage)
  await page.addInitScript(() => {
    const native = {
      setTimeout: window.setTimeout.bind(window),
      clearTimeout: window.clearTimeout.bind(window),
      setInterval: window.setInterval.bind(window),
      clearInterval: window.clearInterval.bind(window),
      requestAnimationFrame: window.requestAnimationFrame.bind(window),
      cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
      requestIdleCallback: window.requestIdleCallback?.bind(window),
      cancelIdleCallback: window.cancelIdleCallback?.bind(window),
      schedulerPostTask: globalThis.scheduler?.postTask?.bind(globalThis.scheduler),
    }
    const pending = {
      timeouts: new Set(),
      intervals: new Set(),
      animationFrames: new Set(),
      idleCallbacks: new Set(),
      postTasks: new Set(),
    }
    let lastMutationAt = performance.now()
    let workerAttempts = 0

    const guardWorkerConstructor = (name) => {
      const NativeWorker = globalThis[name]
      if (typeof NativeWorker !== 'function') return
      const GuardedWorker = new Proxy(NativeWorker, {
        construct(target, args, newTarget) {
          workerAttempts += 1
          return Reflect.construct(target, args, newTarget === GuardedWorker ? target : newTarget)
        },
      })
      Object.defineProperty(globalThis, name, {
        configurable: false,
        enumerable: true,
        value: GuardedWorker,
        writable: false,
      })
      try {
        Object.defineProperty(NativeWorker.prototype, 'constructor', {
          configurable: false,
          value: GuardedWorker,
          writable: false,
        })
      } catch {}
    }
    guardWorkerConstructor('Worker')
    guardWorkerConstructor('SharedWorker')

    window.setTimeout = (handler, delay = 0, ...args) => {
      let id
      id = native.setTimeout(() => {
        pending.timeouts.delete(id)
        if (typeof handler === 'function') Reflect.apply(handler, window, args)
        else window.eval(String(handler))
      }, delay)
      pending.timeouts.add(id)
      return id
    }
    window.clearTimeout = (id) => {
      pending.timeouts.delete(id)
      pending.intervals.delete(id)
      return native.clearTimeout(id)
    }
    window.setInterval = (handler, delay = 0, ...args) => {
      const id = native.setInterval(() => {
        if (typeof handler === 'function') Reflect.apply(handler, window, args)
        else window.eval(String(handler))
      }, delay)
      pending.intervals.add(id)
      return id
    }
    window.clearInterval = (id) => {
      pending.timeouts.delete(id)
      pending.intervals.delete(id)
      return native.clearInterval(id)
    }
    window.requestAnimationFrame = (handler) => {
      let id
      id = native.requestAnimationFrame((timestamp) => {
        pending.animationFrames.delete(id)
        Reflect.apply(handler, window, [timestamp])
      })
      pending.animationFrames.add(id)
      return id
    }
    window.cancelAnimationFrame = (id) => {
      pending.animationFrames.delete(id)
      return native.cancelAnimationFrame(id)
    }
    if (native.requestIdleCallback && native.cancelIdleCallback) {
      window.requestIdleCallback = (handler, options) => {
        let id
        id = native.requestIdleCallback((deadline) => {
          pending.idleCallbacks.delete(id)
          Reflect.apply(handler, window, [deadline])
        }, options)
        pending.idleCallbacks.add(id)
        return id
      }
      window.cancelIdleCallback = (id) => {
        pending.idleCallbacks.delete(id)
        return native.cancelIdleCallback(id)
      }
    }
    if (native.schedulerPostTask) {
      globalThis.scheduler.postTask = (handler, options) => {
        const token = {}
        pending.postTasks.add(token)
        const task = native.schedulerPostTask(async (...args) => {
          try {
            return await Reflect.apply(handler, globalThis.scheduler, args)
          } finally {
            pending.postTasks.delete(token)
          }
        }, options)
        task.catch(() => { pending.postTasks.delete(token) })
        return task
      }
    }

    const observe = () => {
      if (!document.documentElement) return
      new MutationObserver(() => { lastMutationAt = performance.now() }).observe(document.documentElement, {
        attributes: true,
        characterData: true,
        childList: true,
        subtree: true,
      })
    }
    if (document.documentElement) observe()
    else document.addEventListener('DOMContentLoaded', observe, { once: true })

    const snapshot = () => ({
      timeouts: pending.timeouts.size,
      intervals: pending.intervals.size,
      animationFrames: pending.animationFrames.size,
      idleCallbacks: pending.idleCallbacks.size,
      postTasks: pending.postTasks.size,
      cssAnimations: document.getAnimations().filter((animation) => (
        animation.playState !== 'finished' && animation.playState !== 'idle'
      )).length,
      msSinceMutation: Math.max(0, performance.now() - lastMutationAt),
      workerAttempts,
    })
    const waitForIdle = ({ idleMs = 120, timeoutMs = 2_000 } = {}) => new Promise((resolve, reject) => {
      const startedAt = performance.now()
      const poll = () => {
        const state = snapshot()
        const asyncIdle = state.timeouts === 0
          && state.intervals === 0
          && state.animationFrames === 0
          && state.idleCallbacks === 0
          && state.postTasks === 0
          && state.cssAnimations === 0
        if (asyncIdle && state.msSinceMutation >= idleMs) {
          resolve(state)
          return
        }
        if (performance.now() - startedAt >= timeoutMs) {
          reject(new Error(`card async state 未在 ${timeoutMs}ms 內收斂：${JSON.stringify(state)}`))
          return
        }
        native.setTimeout(poll, 25)
      }
      poll()
    })

    Object.defineProperty(window, '__forecastRoleFreezeAudit', {
      configurable: false,
      enumerable: false,
      value: Object.freeze({ snapshot, waitForIdle }),
      writable: false,
    })
  })
  return activeContextAudit.dispose
}

export async function waitForForecastRoleReady(page, options = {}) {
  const idleMs = Number(options.idleMs ?? 120)
  const timeoutMs = Number(options.timeoutMs ?? 2_000)
  const startedAt = Date.now()
  const frameIds = new WeakMap()
  let nextFrameId = 1
  let priorFrameKey = ''
  let stablePolls = 0
  let lastStates = []
  try {
    while (Date.now() - startedAt < timeoutMs) {
    const activeContextAudit = activeContextAuditByPage.get(page)
    const extraPages = page.context().pages().filter((candidate) => candidate !== page)
    if (!activeContextAudit || activeContextAudit.unexpectedPages > 0 || extraPages.length > 0) {
      await Promise.all(extraPages.map((candidate) => candidate.close().catch(() => {})))
      throw new Error('card async state 禁止 popup／額外 Page context')
    }
    const frames = page.frames()
    const frameKey = frames.map((frame) => {
      if (!frameIds.has(frame)) frameIds.set(frame, nextFrameId++)
      return frameIds.get(frame)
    }).sort((a, b) => a - b).join(',')
    stablePolls = frameKey === priorFrameKey ? stablePolls + 1 : 0
    priorFrameKey = frameKey
    try {
      lastStates = await Promise.all(frames.map((frame) => frame.evaluate(async () => {
        await document.fonts?.ready
        const audit = window.__forecastRoleFreezeAudit
        if (!audit?.snapshot) throw new Error('forecast-role async tracker 未在 navigation 前安裝')
        return audit.snapshot()
      })))
    } catch (error) {
      if (/detached|Execution context was destroyed|Cannot find context/u.test(String(error?.message))) {
        await new Promise((resolve) => setTimeout(resolve, 25))
        continue
      }
      throw error
    }
    if (lastStates.some((state) => state.workerAttempts > 0)) {
      throw new Error(`card async state 禁止 Worker／SharedWorker：${JSON.stringify(lastStates)}`)
    }
    const idle = lastStates.every((state) => state.timeouts === 0
      && state.intervals === 0
      && state.animationFrames === 0
      && state.idleCallbacks === 0
      && state.postTasks === 0
      && state.cssAnimations === 0
      && state.msSinceMutation >= idleMs)
    if (idle && stablePolls >= 2) return lastStates
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    throw new Error(`card async state 未在 ${timeoutMs}ms 內收斂：${JSON.stringify(lastStates)}`)
  } finally {
    activeContextAuditByPage.get(page)?.dispose?.()
    activeContextAuditByPage.delete(page)
  }
}

export async function readCardRoleRenderedTextDetails(page, roles, {
  documentSurface = false,
  surfaceRoles = roles,
} = {}) {
  const normalizedRoles = [...new Set((roles ?? []).map(String))]
  const normalizedSurfaceRoles = [...new Set((surfaceRoles ?? []).map(String))]
  if (
    !normalizedRoles.length
    || !normalizedSurfaceRoles.length
    || [...normalizedRoles, ...normalizedSurfaceRoles].some((role) => !/^[a-z][a-z0-9_-]*$/u.test(role))
  ) {
    throw new Error('rendered role text 必須提供非空且合法的 data-role 名單')
  }
  const selector = roleSelector(normalizedRoles)
  const domText = await page.evaluate((selector) => {
    const roots = [...document.querySelectorAll(selector)]
    const elements = [...new Set(roots.flatMap((root) => [root, ...root.querySelectorAll('*')]))]

    // innerText correctly preserves inline adjacency and CSS layout, but it
    // includes opacity:0 text. Temporarily suppress fully transparent elements
    // so the scan matches the visible surface; restore every style before exit.
    const suppressed = []
    for (const element of elements) {
      const style = getComputedStyle(element)
      if (style.display !== 'none' && Number.parseFloat(style.opacity) === 0) {
        suppressed.push([element, element.getAttribute('style')])
        element.style.setProperty('display', 'none', 'important')
      }
    }

    try {
      return roots.map((root) => root.innerText ?? '').join('\n')
    } finally {
      for (const [element, priorStyle] of suppressed) {
        if (priorStyle === null) element.removeAttribute('style')
        else element.setAttribute('style', priorStyle)
      }
    }
  }, selector)

  // DOM text can still paint a different visual token from the one innerText
  // reports. Measure every visible four-digit token one character at a time:
  // bidi override reverses the Range rectangles, while a transformed carrier's
  // CDP quad proves whether the glyph surface still faces right-side up.
  const geometryCarrierKey = `__forecastRoleGeometryCarriers_${Date.now()}_${Math.random().toString(16).slice(2)}`
  const visualCodeCandidates = await page.evaluate(({
    selector,
    surfaceSelector,
    documentSurface,
    geometryCarrierKey,
  }) => {
    const targetRoots = [...document.querySelectorAll(selector)]
    const surfaceRoots = [...document.querySelectorAll(surfaceSelector)]
    const carriers = []
    const carrierIndices = new Map()
    const candidates = []
    const isDigit = (char) => /[0-9０-９]/u.test(char)
    const isIgnorable = (char) => /\p{Default_Ignorable_Code_Point}/u.test(char)
    const digitValue = (char) => {
      const codePoint = char.codePointAt(0)
      return codePoint >= 0xFF10 && codePoint <= 0xFF19
        ? String(codePoint - 0xFF10)
        : char
    }
    const insideAny = (node, roots) => roots.some((root) => root.contains(node))
    const eligible = (node) => insideAny(node, targetRoots)
      || (documentSurface && !insideAny(node, surfaceRoots))
    const hasArea = (rect) => rect.width > 0 && rect.height > 0
    const visiblyRendered = (node, tokenRange) => {
      const element = node.parentElement
      if (!element || !hasArea(tokenRange.getBoundingClientRect())) return false
      const own = getComputedStyle(element)
      if (
        own.display === 'none'
        || own.visibility === 'hidden'
        || own.visibility === 'collapse'
        || Number.parseFloat(own.opacity) === 0
      ) return false
      let current = element.parentElement
      while (current) {
        const style = getComputedStyle(current)
        if (style.display === 'none' || Number.parseFloat(style.opacity) === 0) return false
        current = current.parentElement
      }
      return true
    }
    const hasZeroColorAlpha = (value) => {
      const normalized = String(value ?? '').trim().toLowerCase()
      if (normalized === 'transparent') return true
      const alpha = normalized.includes('/')
        ? normalized.match(/\/\s*(0(?:\.0+)?%?)\s*\)$/u)?.[1]
        : normalized.startsWith('rgba(')
          ? normalized.match(/,\s*(0(?:\.0+)?%?)\s*\)$/u)?.[1]
          : undefined
      return alpha !== undefined
    }
    const paintedVisibilityFor = (carrier) => {
      const issues = []
      const textStyle = getComputedStyle(carrier)
      const transparentColor = hasZeroColorAlpha(textStyle.color)
      const transparentFill = hasZeroColorAlpha(textStyle.webkitTextFillColor)
      if (transparentColor) issues.push('color-alpha-zero')
      if (transparentFill) issues.push('webkit-text-fill-alpha-zero')

      let current = carrier
      while (current) {
        const style = getComputedStyle(current)
        if (style.clipPath && style.clipPath !== 'none') issues.push('clip-path')
        if (style.clip && style.clip !== 'auto') issues.push('clip')
        current = current.parentElement
      }
      return {
        // Chrome resolves currentColor into webkitTextFillColor. A zero fill
        // (or a zero color where no fill is exposed) proves the glyph itself
        // is absent even though Range still has a layout rectangle.
        hidden: transparentFill || (!textStyle.webkitTextFillColor && transparentColor),
        issues: [...new Set(issues)],
      }
    }
    const carrierFor = (node) => {
      let current = node.parentElement
      while (current && ![...current.getClientRects()].some(hasArea)) current = current.parentElement
      return current
    }
    const carrierIndexFor = (carrier) => {
      if (carrierIndices.has(carrier)) return carrierIndices.get(carrier)
      const index = carriers.length
      carriers.push(carrier)
      carrierIndices.set(carrier, index)
      return index
    }
    const inlineFlowDisplays = new Set(['contents', 'inline', 'inline-block', 'inline-flex', 'inline-grid', 'inline-table'])
    const flowContainerFor = (node) => {
      let current = node.parentElement
      while (current?.parentElement && inlineFlowDisplays.has(getComputedStyle(current).display)) {
        current = current.parentElement
      }
      return current
    }
    const logicalStreams = new Map()
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode
      if (!eligible(node)) continue
      const flowContainer = flowContainerFor(node)
      if (!flowContainer) continue
      if (!logicalStreams.has(flowContainer)) logicalStreams.set(flowContainer, [])
      const stream = logicalStreams.get(flowContainer)
      for (let offset = 0; offset < node.data.length; offset += 1) {
        stream.push({ char: node.data[offset], node, offset })
      }
    }

    for (const stream of logicalStreams.values()) {
      for (let start = 0; start < stream.length; start += 1) {
        if (!isDigit(stream[start].char)) continue

        let prior = start - 1
        while (prior >= 0 && isIgnorable(stream[prior].char)) prior -= 1
        if (prior >= 0 && isDigit(stream[prior].char)) continue

        const digitIndices = []
        let cursor = start
        while (cursor < stream.length) {
          while (cursor < stream.length && isIgnorable(stream[cursor].char)) cursor += 1
          if (cursor >= stream.length || !isDigit(stream[cursor].char)) break
          digitIndices.push(cursor)
          cursor += 1
          if (digitIndices.length === 5) break
        }
        let after = cursor
        while (after < stream.length && isIgnorable(stream[after].char)) after += 1
        if (digitIndices.length !== 4 || (after < stream.length && isDigit(stream[after].char))) continue

        const characterEvidence = digitIndices.map((streamIndex) => {
          const entry = stream[streamIndex]
          const range = document.createRange()
          range.setStart(entry.node, entry.offset)
          range.setEnd(entry.node, entry.offset + 1)
          if (!visiblyRendered(entry.node, range)) {
            return { hidden: true, carrierIndex: null, rect: null, paintVisibilityIssues: [] }
          }
          const carrier = carrierFor(entry.node)
          const rect = [...range.getClientRects()].find(hasArea)
          if (!carrier || !rect) {
            return { hidden: false, carrierIndex: null, rect: null, paintVisibilityIssues: [] }
          }
          const paintedVisibility = paintedVisibilityFor(carrier)
          return {
            hidden: paintedVisibility.hidden,
            carrierIndex: carrierIndexFor(carrier),
            rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
            paintVisibilityIssues: paintedVisibility.issues,
          }
        })
        // A wholly invisible token is a hidden control, not public copy. If
        // only one digit disappears, however, DOM still claims a four-digit
        // code while readers receive a different token; keep it as evidence
        // and fail on the missing character rectangle / painted visibility.
        const formalRosterToken = digitIndices.some((streamIndex) => (
          stream[streamIndex].node.parentElement?.closest('.q-code,[data-stock-code]')
        ))
        const whollyHidden = !formalRosterToken && characterEvidence.every(({ hidden }) => hidden)
          && characterEvidence.every(({ paintVisibilityIssues }) => (
            paintVisibilityIssues.every((issue) => issue !== 'clip' && issue !== 'clip-path')
          ))
        if (whollyHidden) {
          start = digitIndices[3]
          continue
        }
        candidates.push({
          code: digitIndices.map((streamIndex) => digitValue(stream[streamIndex].char)).join(''),
          characterCarrierIndices: characterEvidence.map(({ carrierIndex }) => carrierIndex),
          characterRects: characterEvidence.map(({ rect }) => rect),
          paintVisibilityIssues: characterEvidence.map(({ paintVisibilityIssues }) => paintVisibilityIssues),
        })
        start = digitIndices[3]
      }
    }
    Object.defineProperty(globalThis, geometryCarrierKey, {
      configurable: true,
      enumerable: false,
      value: carriers,
      writable: false,
    })
    return candidates
  }, {
    selector,
    surfaceSelector: roleSelector(normalizedSurfaceRoles),
    documentSurface,
    geometryCarrierKey,
  })

  // Chrome's layout snapshot resolves generated text that DOM APIs omit,
  // including ::marker and CSS counters. In document-surface mode the HTML is
  // itself the public artifact: any visible text outside the declared card
  // roles is forbidden, independent of the QA layout or screenshot transform.
  // Ask Chrome for every computed property it supports. A hand-written list of
  // paint properties fails open whenever another property can resolve a URL
  // (for example filter:url(#svg) or backdrop-filter:url(#svg)).
  const browserPropertyNames = await page.evaluate(() => {
    const root = document.body ?? document.documentElement
    if (!root) throw new Error('rendered role text 找不到 document root')
    return [...new Set([
      'display',
      'visibility',
      'opacity',
      ...Array.from(getComputedStyle(root)),
    ])].filter((name) => !name.startsWith('--'))
  })
  const propertyNames = [...new Set([
    ...browserPropertyNames,
    ...DIRECT_GLYPH_STYLES.map(({ property }) => property),
  ])]
  const styleIndexByName = new Map(propertyNames.map((name, index) => [name, index]))
  const session = await page.context().newCDPSession(page)
  let snapshot
  const pseudoPaintRecords = []
  const visualCodeQuadsByCarrier = new Map()
  try {
    await session.send('DOM.enable')
    await session.send('CSS.enable')
    snapshot = await session.send('DOMSnapshot.captureSnapshot', {
      computedStyles: propertyNames,
      includeDOMRects: true,
      includePaintOrder: true,
    })
    const flattened = await session.send('DOM.getFlattenedDocument', { depth: -1, pierce: true })
    const seenPseudoBackendIds = new Set()
    for (const host of flattened.nodes ?? []) {
      for (const pseudo of host.pseudoElements ?? []) {
        if (!pseudo.backendNodeId || seenPseudoBackendIds.has(pseudo.backendNodeId)) continue
        seenPseudoBackendIds.add(pseudo.backendNodeId)
        const { computedStyle = [] } = await session.send('CSS.getComputedStyleForNode', {
          nodeId: pseudo.nodeId,
        })
        let quads = []
        let quadInspectionFailed = false
        try {
          const quadResult = await session.send('DOM.getContentQuads', { nodeId: pseudo.nodeId })
          quads = quadResult.quads ?? []
        } catch {
          // No layout box is common for inactive pseudos, but the protocol does
          // not distinguish that from an inspection failure. Keep it unknown
          // and scan any visible custom paint below rather than failing open.
          quadInspectionFailed = true
        }
        pseudoPaintRecords.push({
          backendNodeId: pseudo.backendNodeId,
          hostBackendNodeId: host.backendNodeId,
          nodeName: String(pseudo.nodeName ?? pseudo.pseudoType ?? '::pseudo').toLowerCase(),
          quadInspectionFailed,
          quads,
          styleByName: new Map(computedStyle.map(({ name, value }) => [name, value])),
        })
      }
    }
    const visualCodeCarrierIndices = new Set(visualCodeCandidates.flatMap((candidate) => (
      candidate.characterCarrierIndices ?? []
    )).filter(Number.isInteger))
    for (const carrierIndex of visualCodeCarrierIndices) {
      let objectId
      try {
        const remote = await session.send('Runtime.evaluate', {
          expression: `globalThis[${JSON.stringify(geometryCarrierKey)}][${carrierIndex}]`,
          returnByValue: false,
          silent: true,
        })
        objectId = remote.result?.objectId
        if (!objectId || remote.exceptionDetails) {
          visualCodeQuadsByCarrier.set(carrierIndex, [])
          continue
        }
        const described = await session.send('DOM.describeNode', { objectId })
        const backendNodeId = described.node?.backendNodeId
        if (!backendNodeId) {
          visualCodeQuadsByCarrier.set(carrierIndex, [])
          continue
        }
        const quadResult = await session.send('DOM.getContentQuads', { backendNodeId })
        visualCodeQuadsByCarrier.set(carrierIndex, quadResult.quads ?? [])
      } catch {
        // A visible four-digit token without retrievable carrier geometry is
        // unauditable and is rejected by visualCodeGeometryFailures below.
        visualCodeQuadsByCarrier.set(carrierIndex, [])
      } finally {
        if (objectId) await session.send('Runtime.releaseObject', { objectId }).catch(() => {})
      }
    }
  } finally {
    await session.detach()
    await page.evaluate((key) => { delete globalThis[key] }, geometryCarrierKey).catch(() => {})
  }

  const targetRoleNames = new Set(normalizedRoles)
  const surfaceRoleNames = new Set(normalizedSurfaceRoles)
  const blockedTags = new Set([
    'audio', 'canvas', 'embed', 'iframe', 'img', 'input', 'object',
    'picture', 'select', 'svg', 'textarea', 'video',
  ])
  const generatedText = []
  const outOfRoleText = []
  const unsupportedPaintSurfaces = new Set(visualCodeGeometryFailures(
    visualCodeCandidates,
    visualCodeQuadsByCarrier,
  ))
  for (const document of snapshot.documents ?? []) {
    const strings = snapshot.strings
    const nodes = document.nodes
    const layout = document.layout
    const nodeIndexByBackendId = new Map()
    for (let index = 0; index < nodes.backendNodeId.length; index += 1) {
      nodeIndexByBackendId.set(nodes.backendNodeId[index], index)
    }
    const layoutTextByBackendId = new Map()
    for (let index = 0; index < layout.nodeIndex.length; index += 1) {
      const textIndex = layout.text[index]
      if (textIndex === undefined || textIndex < 0) continue
      const text = strings[textIndex]
      if (!String(text ?? '').trim()) continue
      const backendNodeId = nodes.backendNodeId[layout.nodeIndex[index]]
      if (!layoutTextByBackendId.has(backendNodeId)) layoutTextByBackendId.set(backendNodeId, [])
      layoutTextByBackendId.get(backendNodeId).push(text)
    }
    const targetRootIndices = new Set()
    const surfaceRootIndices = new Set()
    for (let index = 0; index < nodes.nodeName.length; index += 1) {
      const attrs = nodes.attributes[index] ?? []
      for (let attrIndex = 0; attrIndex < attrs.length; attrIndex += 2) {
        if (strings[attrs[attrIndex]] !== 'data-role') continue
        const role = strings[attrs[attrIndex + 1]]
        if (targetRoleNames.has(role)) targetRootIndices.add(index)
        if (surfaceRoleNames.has(role)) surfaceRootIndices.add(index)
      }
    }

    const layoutStyleByNode = new Map()
    for (let index = 0; index < layout.nodeIndex.length; index += 1) {
      const style = layout.styles[index] ?? []
      if (style.length && !layoutStyleByNode.has(layout.nodeIndex[index])) {
        layoutStyleByNode.set(layout.nodeIndex[index], style.map((value) => strings[value]))
      }
    }
    const shadowRootTypeByNode = new Map()
    const shadowRootType = nodes.shadowRootType
    for (let index = 0; index < (shadowRootType?.index?.length ?? 0); index += 1) {
      shadowRootTypeByNode.set(
        shadowRootType.index[index],
        strings[shadowRootType.value[index]],
      )
    }
    const insideRoots = (nodeIndex, roots) => {
      let current = nodeIndex
      while (current >= 0) {
        if (roots.has(current)) return true
        current = nodes.parentIndex[current]
      }
      return false
    }
    const visiblyRendered = (nodeIndex) => {
      // computed visibility already resolves inheritance, and a descendant may
      // set visibility:visible under a hidden ancestor and still paint. Judge
      // visibility on the node itself; only display:none and opacity:0 on an
      // ancestor can hide it unconditionally.
      const ownStyle = layoutStyleByNode.get(nodeIndex) ?? []
      const ownDisplay = ownStyle[styleIndexByName.get('display')] ?? ''
      const ownVisibility = ownStyle[styleIndexByName.get('visibility')] ?? ''
      const ownOpacity = ownStyle[styleIndexByName.get('opacity')] ?? '1'
      if (ownDisplay === 'none' || ownVisibility === 'hidden' || ownVisibility === 'collapse' || Number.parseFloat(ownOpacity) === 0) {
        return false
      }
      let current = nodes.parentIndex[nodeIndex]
      while (current >= 0) {
        const ancestorStyle = layoutStyleByNode.get(current) ?? []
        const display = ancestorStyle[styleIndexByName.get('display')] ?? ''
        const opacity = ancestorStyle[styleIndexByName.get('opacity')] ?? '1'
        if (display === 'none' || Number.parseFloat(opacity) === 0) return false
        current = nodes.parentIndex[current]
      }
      return true
    }
    const paintAncestryRendered = (nodeIndex) => {
      let current = nodeIndex
      while (current >= 0) {
        const style = layoutStyleByNode.get(current) ?? []
        const display = style[styleIndexByName.get('display')] ?? ''
        const opacity = style[styleIndexByName.get('opacity')] ?? '1'
        if (display === 'none' || Number.parseFloat(opacity) === 0) return false
        current = nodes.parentIndex[current]
      }
      return true
    }

    for (const pseudo of pseudoPaintRecords) {
      if (!pseudo.quadInspectionFailed && !hasPositiveAreaQuad(pseudo.quads)) continue
      const hostNodeIndex = nodeIndexByBackendId.get(pseudo.hostBackendNodeId)
      if (hostNodeIndex === undefined) {
        if (documentSurface) unsupportedPaintSurfaces.add(`${pseudo.nodeName}:unmapped-host`)
        continue
      }
      if (!documentSurface && !insideRoots(hostNodeIndex, targetRootIndices)) continue

      const display = pseudo.styleByName.get('display') ?? ''
      const visibility = pseudo.styleByName.get('visibility') ?? ''
      const opacity = pseudo.styleByName.get('opacity') ?? '1'
      if (
        display === 'none'
        || visibility === 'hidden'
        || visibility === 'collapse'
        || Number.parseFloat(opacity) === 0
        || !paintAncestryRendered(hostNodeIndex)
      ) {
        continue
      }
      for (const [property, value] of pseudo.styleByName) {
        if (hasExternalPaintFunction(value)) {
          unsupportedPaintSurfaces.add(`${pseudo.nodeName}:${property}`)
        }
      }
      if (
        hasCustomPseudoContent(pseudo.styleByName.get('content'))
        && !layoutTextByBackendId.has(pseudo.backendNodeId)
      ) {
        unsupportedPaintSurfaces.add(`${pseudo.nodeName}:content-without-layout-text`)
      }
    }

    const paintInspected = new Set()
    for (let index = 0; index < layout.nodeIndex.length; index += 1) {
      const nodeIndex = layout.nodeIndex[index]
      if (documentSurface && !paintInspected.has(nodeIndex) && visiblyRendered(nodeIndex)) {
        paintInspected.add(nodeIndex)
        const nodeName = String(strings[nodes.nodeName[nodeIndex]] ?? '').toLowerCase()
        const shadowType = shadowRootTypeByNode.get(nodeIndex)
        if (shadowType === 'open' || shadowType === 'closed') {
          unsupportedPaintSurfaces.add(`shadow-root:${shadowType}`)
        }
        const isPaintCarrier = nodes.nodeType[nodeIndex] === 1 || isPseudoNodeName(nodeName)
        if (isPaintCarrier) {
          const style = layoutStyleByNode.get(nodeIndex) ?? []
          if (blockedTags.has(nodeName)) unsupportedPaintSurfaces.add(nodeName)
          for (const { property, safeValue } of DIRECT_GLYPH_STYLES) {
            const value = style[styleIndexByName.get(property)]
            if (value !== undefined && value !== '' && value !== safeValue) {
              unsupportedPaintSurfaces.add(`${nodeName}:${property}`)
            }
          }
          for (let styleIndex = 0; styleIndex < propertyNames.length; styleIndex += 1) {
            if (hasExternalPaintFunction(style[styleIndex])) {
              unsupportedPaintSurfaces.add(`${nodeName}:${propertyNames[styleIndex]}`)
            }
          }
        }
      }

      const textIndex = layout.text[index]
      if (textIndex === undefined || textIndex < 0) continue
      if (!visiblyRendered(nodeIndex)) continue
      const text = strings[textIndex]
      if (!String(text ?? '').trim()) continue
      const insideTargetRoot = insideRoots(nodeIndex, targetRootIndices)
      const insideSurfaceRoot = insideRoots(nodeIndex, surfaceRootIndices)
      if (isPseudoNodeName(strings[nodes.nodeName[nodeIndex]])) {
        if (
          (documentSurface && (insideTargetRoot || !insideSurfaceRoot))
          || (!documentSurface && insideTargetRoot)
        ) {
          generatedText.push(text)
        }
      } else if (documentSurface && !insideSurfaceRoot) {
        outOfRoleText.push(text)
      }
    }
  }
  const generated = generatedText.join('\n')
  const outside = outOfRoleText.join('\n')
  for (const surface of bidiControlSurfaces([domText, generated, outside].filter(Boolean).join('\n'))) {
    unsupportedPaintSurfaces.add(surface)
  }
  for (const surface of defaultIgnorableSurfaces([domText, generated, outside].filter(Boolean).join('\n'))) {
    unsupportedPaintSurfaces.add(surface)
  }
  return {
    domText,
    generatedText: generated,
    outOfRoleText: outside,
    unsupportedPaintSurfaces: [...unsupportedPaintSurfaces],
    renderedText: [domText, generated, outside].filter(Boolean).join('\n'),
  }
}

export async function readCardRoleRenderedText(page, roles, options) {
  return (await readCardRoleRenderedTextDetails(page, roles, options)).renderedText
}

export async function readForecastRoleRenderedText(page) {
  const details = await readCardRoleRenderedTextDetails(page, FORECAST_ROLE_NAMES, {
    documentSurface: true,
    surfaceRoles: PUBLIC_CARD_ROLE_NAMES,
  })
  if (details.unsupportedPaintSurfaces.length) {
    throw new Error(`forecast public surface 含無法文字稽核的繪製元素：${details.unsupportedPaintSurfaces.join(',')}`)
  }
  return details.renderedText
}
