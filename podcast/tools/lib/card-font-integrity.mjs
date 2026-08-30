import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')
const canonicalHash = (value) => sha256(JSON.stringify(value))

const platformFontProvenance = (platformFonts) => platformFonts.map((font) => ({
  familyName: font.familyName,
  postScriptName: font.postScriptName,
  isCustomFont: font.isCustomFont,
}))

const normalizeResources = (resources) => [...resources]
  .map(({ type, url, status, sha256: hash, bytes, contentType }) => ({
    type: String(type),
    url: String(url),
    status: Number(status),
    sha256: String(hash),
    bytes: Number(bytes),
    contentType: String(contentType ?? ''),
  }))
  .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))

// Must be installed before navigation: response bodies are the font inputs
// Chrome actually received. Hashing only the CSS URL does not detect a server
// returning different glyph bytes at the same address.
export async function installCardFontResourceTracker(page) {
  const resources = []
  const pending = new Set()
  const dynamicFontFaces = []
  const bindingName = '__cardFontIntegrityReportDynamicFontFace'
  await page.exposeBinding(bindingName, (source, event) => {
    dynamicFontFaces.push({
      operation: String(event?.operation ?? ''),
      family: String(event?.family ?? ''),
      source: String(event?.source ?? ''),
      frameUrl: source.frame.url(),
    })
  })
  await page.addInitScript(({ bindingName }) => {
    // Capture the Playwright binding in a closure before page code runs. The
    // evidence lives in Node, so clearing/replacing any page-side property
    // cannot erase already observed events.
    const report = globalThis[bindingName]
    const summarizeSource = (source) => (
      typeof source === 'string'
        ? source.slice(0, 256)
        : Object.prototype.toString.call(source)
    )
    const record = (operation, family, source = '') => {
      void report({ operation, family: String(family ?? ''), source })
    }
    const NativeFontFace = globalThis.FontFace
    if (typeof NativeFontFace === 'function') {
      const WrappedFontFace = new Proxy(NativeFontFace, {
        construct(target, args, newTarget) {
          record('new FontFace', args[0], summarizeSource(args[1]))
          return Reflect.construct(target, args, newTarget)
        },
      })
      Object.defineProperty(globalThis, 'FontFace', {
        value: WrappedFontFace,
        configurable: false,
        enumerable: false,
        writable: false,
      })
      Object.defineProperty(NativeFontFace.prototype, 'constructor', {
        value: WrappedFontFace,
        configurable: false,
        enumerable: false,
        writable: false,
      })
    }
    const fontSet = document.fonts
    if (fontSet && typeof fontSet.add === 'function') {
      const fontSetPrototype = Object.getPrototypeOf(fontSet)
      const nativeAdd = fontSetPrototype.add
      Object.defineProperty(fontSetPrototype, 'add', {
        value(fontFace) {
          record('document.fonts.add', fontFace?.family)
          return nativeAdd.call(this, fontFace)
        },
        configurable: false,
        enumerable: false,
        writable: false,
      })
    }
  }, { bindingName })
  const onResponse = (response) => {
    const type = response.request().resourceType()
    if (type !== 'font' && type !== 'stylesheet') return
    let task
    task = (async () => {
      try {
        const body = await response.body()
        resources.push({
          type,
          url: response.url(),
          status: response.status(),
          sha256: sha256(body),
          bytes: body.length,
          contentType: response.headers()['content-type'] ?? '',
        })
      } catch (error) {
        resources.push({
          type,
          url: response.url(),
          status: response.status(),
          sha256: `UNREADABLE:${error.message}`,
          bytes: -1,
          contentType: response.headers()['content-type'] ?? '',
        })
      } finally {
        pending.delete(task)
      }
    })()
    pending.add(task)
  }
  page.on('response', onResponse)
  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    page.off('response', onResponse)
  }
  return {
    async finish() {
      await Promise.all([...pending])
      dispose()
      return normalizeResources(resources)
    },
    async dynamicFontFaces() {
      await Promise.all(page.frames().map((frame) => frame.evaluate(() => Promise.resolve())))
      return [...dynamicFontFaces]
    },
    dispose,
  }
}

async function readCssFontDeclarations(page) {
  const perFrame = await Promise.all(page.frames().map((frame) => frame.evaluate(() => {
    const imports = []
    const fontFaces = []
    const inaccessibleStylesheets = []
    const seen = new Set()
    const walk = (sheet) => {
      if (!sheet || seen.has(sheet)) return
      seen.add(sheet)
      let rules
      try {
        rules = sheet.cssRules
      } catch {
        inaccessibleStylesheets.push(sheet.href ?? '(inline)')
        return
      }
      for (const rule of rules) {
        if (rule.type === CSSRule.IMPORT_RULE) {
          imports.push(rule.href)
          walk(rule.styleSheet)
        } else if (rule.type === CSSRule.FONT_FACE_RULE) {
          fontFaces.push(rule.cssText)
        }
      }
    }
    for (const sheet of document.styleSheets) walk(sheet)
    return {
      imports: [...new Set(imports)].sort(),
      fontFaces: [...new Set(fontFaces)].sort(),
      inaccessibleStylesheets: [...new Set(inaccessibleStylesheets)].sort(),
    }
  })))
  return {
    imports: [...new Set(perFrame.flatMap((entry) => entry.imports))].sort(),
    fontFaces: [...new Set(perFrame.flatMap((entry) => entry.fontFaces))].sort(),
    inaccessibleStylesheets: [...new Set(perFrame.flatMap((entry) => entry.inaccessibleStylesheets))].sort(),
  }
}

async function readPlatformFonts(page, roleNames) {
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('DOM.enable')
    await session.send('CSS.enable')
    const { nodes } = await session.send('DOM.getFlattenedDocument', { depth: -1, pierce: true })
    const parentById = new Map(nodes.map((node) => [node.nodeId, node.parentId]))
    const roots = new Set()
    const wanted = roleNames === null ? null : new Set(roleNames)
    for (const node of nodes) {
      const attrs = node.attributes ?? []
      for (let index = 0; index < attrs.length; index += 2) {
        if (
          attrs[index] === 'data-role'
          && (wanted === null || wanted.has(attrs[index + 1]))
        ) roots.add(node.nodeId)
      }
    }
    const insideRoot = (nodeId) => {
      let current = nodeId
      while (current) {
        if (roots.has(current)) return true
        current = parentById.get(current)
      }
      return false
    }
    const aggregated = new Map()
    for (const node of nodes) {
      if (node.nodeType !== 1 || !insideRoot(node.nodeId)) continue
      let fonts
      try {
        ;({ fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId: node.nodeId }))
      } catch {
        continue
      }
      for (const font of fonts) {
        const key = JSON.stringify([
          font.familyName,
          font.postScriptName,
          Boolean(font.isCustomFont),
        ])
        aggregated.set(key, (aggregated.get(key) ?? 0) + Number(font.glyphCount ?? 0))
      }
    }
    return [...aggregated.entries()].map(([key, glyphCount]) => {
      const [familyName, postScriptName, isCustomFont] = JSON.parse(key)
      return { familyName, postScriptName, isCustomFont, glyphCount }
    }).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  } finally {
    await session.detach()
  }
}

const fontFaceFileUrls = (fontFaces) => fontFaces.flatMap((cssText) => (
  [...cssText.matchAll(/url\(\s*"(file:[^"]+)"\s*\)/gu)].map((match) => match[1])
)).sort()

const hashDeclaredLocalFonts = (fontFaces) => fontFaceFileUrls(fontFaces).map((url) => {
  try {
    const file = fileURLToPath(url)
    const body = fs.readFileSync(file)
    return { url, sha256: sha256(body), bytes: body.length }
  } catch (error) {
    return { url, sha256: `UNREADABLE:${error.message}`, bytes: -1 }
  }
})

const readFontPostScriptNames = (fontPath) => {
  const output = execFileSync('fc-scan', [
    '--format', '%{postscriptname}\n', fontPath,
  ], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  return [...new Set(output.split(/\r?\n/u).map((value) => value.trim()).filter(Boolean))].sort()
}

export async function readCardFontIntegrity(page, tracker, {
  // Every data-role root in a card HTML is a public painted surface. Keeping
  // this open-ended avoids silently inspecting only the Friday vocabulary
  // while preview/review cards use different role names.
  roleNames = null,
} = {}) {
  const declarations = await readCssFontDeclarations(page)
  const resources = tracker ? await tracker.finish() : []
  const dynamicFontFaces = tracker ? await tracker.dynamicFontFaces() : []
  const localFonts = hashDeclaredLocalFonts(declarations.fontFaces)
  const platformFonts = await readPlatformFonts(page, roleNames)
  const remoteResources = resources.filter(({ url }) => /^https?:/u.test(url))
  return {
    declarations,
    localFonts,
    platformFonts,
    remoteResources,
    dynamicFontFaces,
    hashes: {
      declarations: canonicalHash(declarations),
      localFonts: canonicalHash(localFonts),
      // glyphCount describes the current copy volume, not the font source.
      // Keeping it in diagnostics is useful, but hashing it would force a
      // font rebaseline for every editorial text change.
      platformFonts: canonicalHash(platformFontProvenance(platformFonts)),
      remoteResources: canonicalHash(remoteResources),
    },
  }
}

export function validateCardFontIntegrity(actual, expected, {
  requireRemoteResources = true,
  requirePlatformFonts = true,
} = {}) {
  const errors = []
  if (!expected || typeof expected !== 'object' || Array.isArray(expected)) {
    return ['font_integrity 缺少 object 設定']
  }
  const requiredLocalKeys = requirePlatformFonts
    ? ['declarations', 'localFonts', 'platformFonts']
    : ['declarations', 'localFonts']
  for (const key of requiredLocalKeys) {
    if (!/^[a-f0-9]{64}$/u.test(String(expected[key] ?? ''))) {
      errors.push(`font_integrity.${key} 必須是完整 SHA-256`)
    } else if (actual.hashes[key] !== expected[key]) {
      errors.push(`字型完整性不符：${key} expected ${expected[key]} actual ${actual.hashes[key]}`)
    }
  }
  if (requireRemoteResources) {
    if (!/^[a-f0-9]{64}$/u.test(String(expected.remoteResources ?? ''))) {
      errors.push('font_integrity.remoteResources 必須是完整 SHA-256')
    } else if (actual.hashes.remoteResources !== expected.remoteResources) {
      errors.push(`字型完整性不符：remoteResources expected ${expected.remoteResources} actual ${actual.hashes.remoteResources}`)
    }
  }
  for (const entry of actual.localFonts) {
    if (entry.bytes < 0 || String(entry.sha256).startsWith('UNREADABLE:')) {
      errors.push(`字型檔無法讀取：${entry.url}`)
    }
  }
  for (const entry of actual.remoteResources) {
    if (entry.status !== 200 || entry.bytes < 0 || String(entry.sha256).startsWith('UNREADABLE:')) {
      errors.push(`遠端字型資源不可驗：${entry.url} status=${entry.status}`)
    }
  }
  if (actual.dynamicFontFaces?.length) {
    errors.push(
      `動態 FontFace API 不允許：${actual.dynamicFontFaces
        .map((entry) => `${entry.operation}:${entry.family || '(unnamed)'}`)
        .join(',')}`,
    )
  }
  if (requirePlatformFonts) {
    if (!Array.isArray(expected.systemFontFiles)) {
      errors.push('font_integrity.systemFontFiles 必須明列實際 fallback PostScriptName 與字型檔')
    } else {
      const expectedPostScriptNames = []
      const seenPostScriptNames = new Set()
      const checkedFiles = new Map()
      for (const [index, entry] of expected.systemFontFiles.entries()) {
        if (
          !entry
          || typeof entry.path !== 'string'
          || !/^[a-f0-9]{64}$/u.test(String(entry.sha256 ?? ''))
          || !Array.isArray(entry.postScriptNames)
          || entry.postScriptNames.length === 0
          || entry.postScriptNames.some((name) => typeof name !== 'string' || !name.trim())
        ) {
          errors.push(`font_integrity.systemFontFiles[${index}] 必須含非空 postScriptNames、path 與完整 SHA-256`)
          continue
        }
        for (const name of entry.postScriptNames) {
          const normalized = name.trim()
          if (seenPostScriptNames.has(normalized)) {
            errors.push(`font_integrity.systemFontFiles 重複 PostScriptName：${normalized}`)
          } else {
            seenPostScriptNames.add(normalized)
            expectedPostScriptNames.push(normalized)
          }
        }
        const fileKey = `${entry.path}\0${entry.sha256}`
        if (!checkedFiles.has(fileKey)) {
          try {
            const realPath = fs.realpathSync(entry.path)
            if (realPath !== entry.path) {
              errors.push(`系統字型路徑必須是 canonical realpath，不得使用 symlink：${entry.path} -> ${realPath}`)
            }
            const current = sha256(fs.readFileSync(entry.path))
            if (current !== entry.sha256) {
              errors.push(`系統字型 binary 不符：${entry.path} expected ${entry.sha256} actual ${current}`)
            }
            const names = readFontPostScriptNames(entry.path)
            checkedFiles.set(fileKey, names)
            if (!names.length) {
              errors.push(`系統字型 binary metadata 沒有 PostScriptName：${entry.path}`)
            }
          } catch (error) {
            checkedFiles.set(fileKey, null)
            errors.push(`系統字型 binary／metadata 無法驗證：${entry.path}（${error.message}）`)
          }
        }
        const binaryPostScriptNames = checkedFiles.get(fileKey)
        for (const claimedName of entry.postScriptNames) {
          if (binaryPostScriptNames && !binaryPostScriptNames.includes(claimedName.trim())) {
            errors.push(`系統字型 binary 不含宣告的 PostScriptName：${entry.path} 缺 ${claimedName.trim()}`)
          }
        }
      }
      const actualPostScriptNames = [...new Set(actual.platformFonts
        .filter((font) => font.isCustomFont === false)
        .map((font) => String(font.postScriptName).trim())
        .filter(Boolean))].sort()
      expectedPostScriptNames.sort()
      if (JSON.stringify(expectedPostScriptNames) !== JSON.stringify(actualPostScriptNames)) {
        errors.push(
          '系統字型 PostScriptName 對帳不符：' +
          `expected ${expectedPostScriptNames.join(',') || '(empty)'} ` +
          `actual ${actualPostScriptNames.join(',') || '(empty)'}`,
        )
      }
    }
  }
  return errors
}
