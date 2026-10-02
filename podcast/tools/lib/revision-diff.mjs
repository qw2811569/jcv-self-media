// 修訂差異重審用的逐行 diff：給人讀的上下文，不是正確性判斷。
// 行數只用來決定「要給審查者看哪裡」，永遠不拿來決定能不能放行。

// LCS 逐行比對；稿件幾百行，O(n·m) 足夠。
export function lineDiff(before, after) {
  const a = before.split('\n'), b = after.split('\n')
  const n = a.length, m = b.length
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const ops = []
  let i = 0, j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { ops.push({ op: ' ', text: a[i], oldLine: i + 1, newLine: j + 1 }); i++; j++ }
    else if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) { ops.push({ op: '+', text: b[j], newLine: j + 1 }); j++ }
    else { ops.push({ op: '-', text: a[i], oldLine: i + 1 }); i++ }
  }
  return ops
}

// 以 context 行上下文組成 hunk；新檔行號讓審查者直接回當版全文定位。
export function renderHunks(ops, context = 3) {
  const changed = ops.map((o, k) => (o.op === ' ' ? -1 : k)).filter(k => k >= 0)
  if (!changed.length) return ''
  const ranges = []
  for (const k of changed) {
    const start = Math.max(0, k - context), end = Math.min(ops.length - 1, k + context)
    if (ranges.length && start <= ranges.at(-1)[1] + 1) ranges.at(-1)[1] = Math.max(ranges.at(-1)[1], end)
    else ranges.push([start, end])
  }
  return ranges.map(([s, e]) => {
    const first = ops.slice(s, e + 1).find(o => o.newLine)?.newLine ?? '?'
    return [`@@ 當版約第 ${first} 行 @@`, ...ops.slice(s, e + 1).map(o => `${o.op} ${o.text}`)].join('\n')
  }).join('\n\n')
}

// 事實敏感字串：改動行裡的數字（含百分比、小數、千分位、股票代號、日期片段）。
// 這是「必須逐一交代出處」的清單，不是完整事實清單：改公司名、改因果而不含數字的句子抓不到，
// 所以 brief 仍要求審查者讀每一行改動與上下文。
export function factTokens(ops) {
  const tokens = new Set()
  for (const o of ops) if (o.op !== ' ') for (const m of o.text.matchAll(/[-+]?\d[\d,]*(?:\.\d+)?%?/gu)) tokens.add(m[0])
  return [...tokens]
}

export const headings = text => text.split('\n').filter(line => /^#{1,6}\s/u.test(line))
