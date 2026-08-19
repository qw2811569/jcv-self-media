// scan-entity-first.mjs — ENTITY-FIRST report-only 候選掃描器（2026-08-18 新增）
// 掃卡面 HTML text nodes 的歧義詞形（行號、欄位保留原始 HTML 位置）：
//   一家…公司（中間 1–8 字，含明文例「一家某公司」）／這家公司／某家／
//   另一家…外資（中間 0–6 字）
// style、script、head、template、noscript、HTML 註解、tag 內（含屬性值）不報；
// inline tag 視為文字連續，block tag 才斷句。另排除 hidden／aria-hidden=true／inline
// style 明寫 display:none 或 visibility:hidden 的 subtree；不執行 stylesheet，class 導致的
// computed visibility 不在這支 lexical report 的能力內。
// 輸出 檔名:行號:欄位 [ENTITY-FIRST 候選·pattern] 命中詞，交給人工判斷它是
// 真未具名事件主體還是合法泛稱。research 若剛好有 ENTITY-FIRST-EXCEPTION-*
// anchor，只把它列成候選定位線索；anchor 存在不代表本次命中已配對，
// 仍需人工核對：命中詞與例外主體是否對應、例外原因、卡面揭露。
// 命中本身不 blocking、不改 exit code；IO／參數錯誤仍照常非 0。本 CLI 不接進 check-all；
// lint-deliverable --profile card 直接 import 本檔 scanHtml，把寬候選詞形印成
// ENTITY-FIRST-WARN（file:line，同樣不影響 exit）——scanner 不是孤兒 CLI。
// 用法：node tools/scan-entity-first.mjs [檔案或目錄...]（預設掃 podcast/ 下所有 *.html）
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export const PATTERNS = [
  { id: '一家…公司', re: /一家[^，。；、\s]{1,8}公司/g },
  { id: '這家公司', re: /這家公司/g },
  { id: '某家', re: /某家/g },
  { id: '另一家…外資', re: /另一家[^，。；、\s]{0,6}外資/g },
]

export const ANCHOR_RE = /ENTITY-FIRST-EXCEPTION-[A-Z0-9]+(?:-[A-Z0-9]+)*/g

// 純文字掃描：回傳 [{ line, col, pattern, match }]，line／col 皆 1-based；
// 重疊命中只留較早 pattern。
export const scanText = (text) => {
  const hits = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const taken = []
    for (const { id, re } of PATTERNS) {
      re.lastIndex = 0
      let m
      while ((m = re.exec(line)) !== null) {
        const start = m.index
        const end = start + m[0].length
        if (!taken.some(([s, e]) => start < e && s < end)) {
          taken.push([start, end])
          hits.push({ line: i + 1, col: start + 1, pattern: id, match: m[0] })
        }
        if (m.index === re.lastIndex) re.lastIndex++
      }
    }
  }
  return hits.sort((a, b) => a.line - b.line || a.col - b.col)
}

const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'br', 'dd', 'details', 'dialog', 'div', 'dl',
  'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5',
  'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul',
])
const SKIP_TAGS = new Set(['head', 'style', 'script', 'template', 'noscript', 'title'])
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])

const tagEndAt = (html, start) => {
  let quote = null
  for (let i = start + 1; i < html.length; i++) {
    const ch = html[i]
    if (quote) {
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '>') {
      return i
    }
  }
  return html.length - 1
}

const explicitlyHidden = (rawTag) => {
  if (/\shidden(?=\s|=|\/?>)/i.test(rawTag)) return true
  const aria = rawTag.match(/\saria-hidden\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
  if ((aria?.[1] ?? aria?.[2] ?? aria?.[3] ?? '').toLowerCase() === 'true') return true
  const style = rawTag.match(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
  const css = style?.[1] ?? style?.[2] ?? style?.[3] ?? ''
  return /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(css)
}

// 抽出可掃的 HTML text nodes：回傳 { text, pos }。text 的 block boundary 以 '\n'
// 分隔；pos[k] 為 text[k] 在原始 HTML 的 [line, col]（1-based）。這不是 browser
// computed-style engine，能力邊界見檔頭。
export const extractHtmlTextNodes = (html) => {
  const out = []
  const pos = []
  let line = 1
  let col = 1
  let i = 0
  const stack = []
  let hiddenDepth = 0

  const track = (ch) => {
    if (ch === '\n') {
      line += 1
      col = 1
    } else {
      col += 1
    }
  }
  const skipUntil = (end) => {
    while (i < end && i < html.length) {
      track(html[i])
      i += 1
    }
  }
  const boundary = () => {
    if (out.length && out[out.length - 1] !== '\n') {
      out.push('\n')
      pos.push([0, 0])
    }
  }

  while (i < html.length) {
    const ch = html[i]
    if (ch === '<') {
      if (html.startsWith('<!--', i)) {
        const close = html.indexOf('-->', i + 4)
        skipUntil(close === -1 ? html.length : close + 3)
        continue
      }
      const end = tagEndAt(html, i)
      const raw = html.slice(i, end + 1)
      const tagMatch = raw.match(/^<\/?\s*([A-Za-z][\w:-]*)/)
      if (!tagMatch || /^<!|^<\?/.test(raw)) {
        skipUntil(end + 1)
        continue
      }
      const name = tagMatch[1].toLowerCase()
      const closing = /^<\//.test(raw)
      const block = BLOCK_TAGS.has(name)

      if (closing) {
        let openAt = stack.length - 1
        while (openAt >= 0 && stack[openAt].name !== name) openAt -= 1
        if (openAt >= 0) {
          const removed = stack.splice(openAt)
          hiddenDepth -= removed.filter((entry) => entry.hidden).length
        }
        if (block && hiddenDepth === 0) boundary()
      } else {
        if (block && hiddenDepth === 0) boundary()
        const selfClosing = /\/\s*>$/.test(raw) || VOID_TAGS.has(name)
        if (!selfClosing) {
          const hidden = hiddenDepth > 0 || SKIP_TAGS.has(name) || explicitlyHidden(raw)
          stack.push({ name, hidden })
          if (hidden) hiddenDepth += 1
        }
      }
      skipUntil(end + 1)
      continue
    }
    if (hiddenDepth === 0) {
      out.push(ch)
      pos.push([line, col])
    }
    track(ch)
    i += 1
  }
  return { text: out.join(''), pos }
}

// HTML 掃描：只掃上述 HTML text nodes，行號／欄位回推原始 HTML 位置；
// 重疊命中只留較早 pattern。
export const scanHtml = (html) => {
  const { text, pos } = extractHtmlTextNodes(html)
  const hits = []
  const taken = []
  for (const { id, re } of PATTERNS) {
    re.lastIndex = 0
    let m
    while ((m = re.exec(text)) !== null) {
      const start = m.index
      const end = start + m[0].length
      if (!taken.some(([s, e]) => start < e && s < end)) {
        taken.push([start, end])
        const [line, col] = pos[start]
        hits.push({ line, col, pattern: id, match: m[0] })
      }
      if (m.index === re.lastIndex) re.lastIndex++
    }
  }
  return hits.sort((a, b) => a.line - b.line || a.col - b.col)
}

export const findAnchors = (researchText) => [...new Set(researchText.match(ANCHOR_RE) ?? [])]

const walkHtml = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git' || name === '__pycache__') continue
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) walkHtml(p, out)
    else if (name.endsWith('.html')) out.push(p)
  }
  return out
}

// 從輸入檔往上找最近的 episode root。不能從整條 absolute path 抓第一個 epNN：
// worktree／fixture 的祖先目錄也可能叫 epNN，拿錯 root 會讀錯 research，甚至 fail-open。
export const episodeRootFor = (file) => {
  let dir = dirname(resolve(file))
  while (true) {
    if (/^ep\d+$/i.test(basename(dir))) return dir
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

export const epResearchPath = (file) => {
  const episodeRoot = episodeRootFor(file)
  return episodeRoot ? join(episodeRoot, 'research.md') : null
}

const main = () => {
  const args = process.argv.slice(2)
  const targets = []
  if (args.length) {
    for (const a of args) {
      const p = resolve(a)
      const st = statSync(p)
      if (st.isDirectory()) walkHtml(p, targets)
      else targets.push(p)
    }
  } else {
    walkHtml(ROOT, targets)
  }

  let total = 0
  for (const file of targets.sort()) {
    const hits = scanHtml(readFileSync(file, 'utf8'))
    if (!hits.length) continue
    const rel = relative(ROOT, file)
    for (const h of hits) {
      total++
      console.log(`${rel}:${h.line}:${h.col} [ENTITY-FIRST 候選·${h.pattern}] ${h.match}`)
    }
    const rp = epResearchPath(file)
    if (rp) {
      let anchors = []
      try {
        anchors = findAnchors(readFileSync(rp, 'utf8'))
      } catch (error) {
        // research.md 尚未建立可視為 optional；既存路徑讀壞、權限或其他 IO 錯誤
        // 不能被 report-only 語意吞掉，否則會把壞證據假裝成「沒有 anchor」。
        if (error?.code !== 'ENOENT') throw error
      }
      if (anchors.length) {
        console.log(`  → 候選 anchor（存在不代表例外已配對）：${anchors.join('、')}`)
        console.log('  → 仍需人工核對：命中詞與例外主體是否對應、例外原因、卡面揭露')
      } else {
        console.log(`  → 人工判斷：若是真未具名事件主體，依 ENTITY-FIRST 在 ${relative(ROOT, rp)} 記原因，並在卡面揭露來源限制`)
      }
    } else {
      console.log('  → 人工判斷：檔名不在 ep<N>/ 下；若是真未具名事件主體，請定位其 research 並記下例外原因')
    }
  }
  console.log(`\nscan-entity-first：${total} 處 ENTITY-FIRST 候選詞形（report-only；命中不影響 exit code）`)
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) main()
