const FORECAST_ROLE_SELECTOR = [
  '[data-role="cover"]',
  '[data-role="matrix"]',
  '[data-role="quadrants"]',
  '[data-role="ranking"]',
].join(',')

// Install before navigation. The card may create visible copy asynchronously;
// freezing while its own timers or animation frames are still pending would
// seal a different surface from the one readers receive.
export async function installForecastRoleAsyncTracker(page) {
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
}

export async function waitForForecastRoleReady(page, options = {}) {
  return page.evaluate(async (waitOptions) => {
    await document.fonts?.ready
    const audit = window.__forecastRoleFreezeAudit
    if (!audit?.waitForIdle) throw new Error('forecast-role async tracker 未在 navigation 前安裝')
    return audit.waitForIdle(waitOptions)
  }, options)
}

export async function readForecastRoleRenderedText(page) {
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
  }, FORECAST_ROLE_SELECTOR)

  // Chrome's layout snapshot resolves generated text that DOM APIs omit,
  // including ::marker and CSS counters. Read only generated nodes under the
  // four public forecast roots, and reject text hidden by any ancestor.
  const session = await page.context().newCDPSession(page)
  let snapshot
  try {
    snapshot = await session.send('DOMSnapshot.captureSnapshot', {
      computedStyles: ['display', 'visibility', 'opacity'],
      includeDOMRects: true,
      includePaintOrder: true,
    })
  } finally {
    await session.detach()
  }

  const roleNames = new Set(['cover', 'matrix', 'quadrants', 'ranking'])
  const pseudoNames = new Set(['::before', '::after', '::marker'])
  const generatedText = []
  for (const document of snapshot.documents ?? []) {
    const strings = snapshot.strings
    const nodes = document.nodes
    const layout = document.layout
    const rootIndices = new Set()
    for (let index = 0; index < nodes.nodeName.length; index += 1) {
      const attrs = nodes.attributes[index] ?? []
      for (let attrIndex = 0; attrIndex < attrs.length; attrIndex += 2) {
        if (strings[attrs[attrIndex]] === 'data-role' && roleNames.has(strings[attrs[attrIndex + 1]])) {
          rootIndices.add(index)
        }
      }
    }

    const layoutStyleByNode = new Map()
    for (let index = 0; index < layout.nodeIndex.length; index += 1) {
      const style = layout.styles[index] ?? []
      if (style.length && !layoutStyleByNode.has(layout.nodeIndex[index])) {
        layoutStyleByNode.set(layout.nodeIndex[index], style.map((value) => strings[value]))
      }
    }
    const insideForecastRoot = (nodeIndex) => {
      let current = nodeIndex
      while (current >= 0) {
        if (rootIndices.has(current)) return true
        current = nodes.parentIndex[current]
      }
      return false
    }
    const visiblyRendered = (nodeIndex) => {
      let current = nodeIndex
      while (current >= 0) {
        const [display = '', visibility = '', opacity = '1'] = layoutStyleByNode.get(current) ?? []
        if (display === 'none' || visibility === 'hidden' || visibility === 'collapse' || Number.parseFloat(opacity) === 0) {
          return false
        }
        if (rootIndices.has(current)) break
        current = nodes.parentIndex[current]
      }
      return true
    }

    for (let index = 0; index < layout.nodeIndex.length; index += 1) {
      const textIndex = layout.text[index]
      if (textIndex === undefined || textIndex < 0) continue
      const nodeIndex = layout.nodeIndex[index]
      if (!pseudoNames.has(strings[nodes.nodeName[nodeIndex]])) continue
      if (!insideForecastRoot(nodeIndex) || !visiblyRendered(nodeIndex)) continue
      generatedText.push(strings[textIndex])
    }
  }
  return [domText, ...generatedText].join('\n')
}
