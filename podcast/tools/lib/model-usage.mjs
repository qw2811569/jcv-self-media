import fs from 'node:fs'

// Model wrappers append to a shared step log. The final receipt is at the
// tail, but an earlier call's receipt must never be charged to this one.
export function readModelLogSlice(file, offset = 0, maxBytes = 4 * 1024 * 1024) {
  try {
    const end = fs.statSync(file).size
    if (end < offset) return { text: '', start: offset, end, truncated: false }
    const start = Math.max(offset, end - maxBytes)
    const bytes = Buffer.alloc(end - start)
    const fd = fs.openSync(file, 'r')
    let read = 0
    try {
      while (read < bytes.length) {
        const count = fs.readSync(fd, bytes, read, bytes.length - read, start + read)
        if (!count) break
        read += count
      }
    } finally { fs.closeSync(fd) }
    return { text: bytes.subarray(0, read).toString('utf8'), start, end, truncated: start > offset }
  } catch { return { text: '', start: offset, end: offset, truncated: false } }
}

export function parseModelUsage(text, provider) {
  if (provider === 'codex') {
    const matches = [...text.matchAll(/(?:^|\n)tokens used\r?\n\s*([\d,]+)/gu)]
    if (!matches.length) return null
    const total = Number(matches.at(-1)[1].replaceAll(',', ''))
    return Number.isSafeInteger(total) ? { source: 'codex-cli-trailer', total_tokens: total } : null
  }
  if (provider !== 'claude') return null
  for (const line of text.trim().split(/\r?\n/u).reverse()) {
    if (!line.trimStart().startsWith('{')) continue
    let result
    try { result = JSON.parse(line) } catch { continue }
    if (result?.type !== 'result' || !result.usage) continue
    const entries = result.modelUsage && typeof result.modelUsage === 'object'
      ? Object.entries(result.modelUsage) : []
    const sum = (name, fallback) => entries.length
      ? entries.reduce((total, [, item]) => total + (Number(item?.[name]) || 0), 0)
      : Number(result.usage[fallback]) || 0
    const input = sum('inputTokens', 'input_tokens')
    const cacheRead = sum('cacheReadInputTokens', 'cache_read_input_tokens')
    const cacheCreation = sum('cacheCreationInputTokens', 'cache_creation_input_tokens')
    return {
      source: 'claude-cli-result', input_tokens: input, cache_read_input_tokens: cacheRead,
      cache_creation_input_tokens: cacheCreation,
      prompt_tokens_including_cache: input + cacheRead + cacheCreation,
      output_tokens: sum('outputTokens', 'output_tokens'),
      thinking_tokens: sum('thinkingTokens', 'thinking_tokens'),
      models: entries.map(([name]) => name),
      ...(Number.isFinite(result.duration_ms) ? { duration_ms: result.duration_ms } : {}),
      ...(Number.isFinite(result.total_cost_usd) ? { total_cost_usd: result.total_cost_usd } : {}),
    }
  }
  return null
}
