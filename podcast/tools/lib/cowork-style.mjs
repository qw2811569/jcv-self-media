// 可量測的口播風格檢查；只攔明文禁用項，密度提供定位而非冒充敘事評分。
import { hasForbiddenDash, publicStyleText } from './public-style-rules.mjs'
export const COWORK_STYLE_FIRST_EPISODE = 55

const PHRASES = [
  '此外', '然而', '值得注意的是', '一句話版本', '先講清楚',
  '醜話講在前面', '我先不看', '我要看到',
  '說實話', '講在前面',
]
const FRAMEWORK_OPENERS = /(?:^|[。！？!?；;：:])\s*(?:醜話講在前面|先講清楚|講在前面|一句話版本|說實話)/u
// voice-profile §13B 逐字點名的作者自保旁白；只攔明文型態，不把公司尚未公告、
// 樣本限制或真實失效條件一概當成「防衛」。語意變體仍交整稿互審。
const SELF_PROTECTIVE_NARRATION = /我(?:不知道|查不到|只能按查得到的內容)|公開資料沒有答案|沒有公開資料可以核對|怕被誤解|不是叫你買|不拿來抄/u
// 與 voice-edit-verify.py 同口徑；跨語言測試守住計數，不把密度當自然度門檻。
const VOICE = ['我覺得', '其實', '基本上', '說真的', '老實說', '有趣', '開心', '嚇到', '漂亮', '齁', '真的']

export function analyzeCoworkStyle(source, { label = 'broadcast-script.md', profile = 'script', forbidSpokenDisclaimer = false } = {}) {
  if (!['script', 'metadata'].includes(profile)) throw new Error(`未知口吻 profile：${profile}`)
  const findings = []
  let characters = 0
  let boldCharacters = 0
  let boldSpans = 0
  let dashCount = 0
  let phraseCount = 0
  const original = String(source)
  const visible = publicStyleText(original)
  const lines = visible.text.split(/\r?\n/u)
  const originalLines = original.split(/\r?\n/u)
  const add = (rule, severity, index, text, detail) => findings.push({
    rule, severity, file: label, line: index + 1, excerpt: originalLines[index].trim().slice(0, 160), detail,
  })
  if (visible.malformed) add('internal-boundary', 'error', 0, original, '內部註解或 lint-ignore 邊界未成對，請補齊後再驗公開文字。')
  lines.forEach((line, index) => {
    if (profile === 'script' && forbidSpokenDisclaimer && /非投資建議|不是投資建議|不構成投資建議/u.test(line)) {
      add('spoken-disclaimer', 'error', index, line, '口播不放免責聲明；保留於 Podcast 節目描述（2026-09-12 本人裁示）。')
    }
    characters += [...line.replace(/\s/gu, '')].length
    const dashes = [...line.matchAll(/—+/gu)]
    dashCount += dashes.length
    if (hasForbiddenDash(line)) add('em-dash', 'error', index, line, '公開稿禁用「——」；請依語意改用逗號、句號或冒號。')
    else if (dashes.length) add('em-dash', 'review', index, line, '單個 em dash 列入用量檢視；沿用既有 linter 的雙破折號硬門檻，不改寫引述原文。')
    if (line.includes('那我就要問了')) {
      add('stage-announcement', 'error', index, line, '刪去上台報告式宣告，直接接問題。')
    }
    if (SELF_PROTECTIVE_NARRATION.test(line)) {
      add('self-protective-narration', 'error', index, line,
        '依 voice-profile §13B：刪作者查證／自保旁白；只有資訊狀態確實改變判斷時，才保留已知狀態、影響及查核點。')
    }
    for (const phrase of ['各位好', '我手上']) {
      if (line.includes(phrase)) add('owner-rejected-phrase', 'error', index, line, `2026-09-12 本人裁示禁用「${phrase}」；依根目錄詞庫與當句語意修訂。`)
    }
    const sentence = line.replace(/^\s*(?:#{1,6}\s+|>\s*|[-*]\s+)/u, '').replace(/\*\*|__/gu, '')
    if (FRAMEWORK_OPENERS.test(sentence)) {
      add('framework-opener', 'error', index, line, '依口吻規範 §13.5B，刪去「我要講了」式框架開場，直接講內容。')
    }
    for (const phrase of PHRASES) {
      const count = line.split(phrase).length - 1
      if (count) {
        phraseCount += count
        add('phrase-density', 'review', index, line, `${phrase} × ${count}；按語境檢查報告腔或重複宣告，不一律禁詞。`)
      }
    }
    if (/(?:這|那)?[一二三四五六七八九十百\d]+家.{0,5}固定追蹤(?:的)?名單/u.test(line)) {
      phraseCount += 1
      add('tracking-list-announcement', 'review', index, line, '檢查是否重複宣告固定名單；檔數不在口吻規則寫死，也不由本檢查推定追蹤池。')
    }
    if (/不是.{1,45}而是/u.test(line)) {
      add('contrast-pattern', 'review', index, line, '確認對比有新資訊；保留有判斷力的否定句，不機械刪除。')
    }
  })
  // 跨行粗體也屬公開稿排版，不能藉換行漏過；metadata 的排版與口播分開處理。
  for (const match of visible.text.matchAll(/\*\*(?=\S)([\s\S]*?\S)\*\*|__(?=\S)([\s\S]*?\S)__|<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)\s*>/giu)) {
    const index = visible.text.slice(0, match.index).split('\n').length - 1
    boldSpans += 1
    boldCharacters += [...(match[1] ?? match[2] ?? match[3]).replace(/\s/gu, '')].length
    add('bold-span', profile === 'script' ? 'error' : 'review', index, match[0],
      profile === 'script' ? '公開口播稿不使用粗體；依 2026-09-12 裁示移除排版標記，保留原句與事實。' : '標題敘述的粗體僅列排版檢視，不套用口播稿禁粗體規則。')
  }
  const hanCharacters = (visible.text.match(/[一-鿿]/gu) ?? []).length
  const voiceOccurrences = VOICE.reduce((count, phrase) => count + visible.text.split(phrase).length - 1, 0)
  const voicePerTenThousand = Number((voiceOccurrences * 10000 / Math.max(hanCharacters, 1)).toFixed(1))
  const perThousand = count => characters ? Number((count * 1000 / characters).toFixed(2)) : 0
  return {
    schema_version: 'cowork-style-audit/v1',
    file: label,
    profile,
    scope: 'mechanical-style-only',
    ok: findings.every(item => item.severity !== 'error'),
    metrics: {
      characters, em_dash_groups: dashCount, bold_spans: boldSpans,
      bold_characters: boldCharacters, bold_spans_per_1000_chars: perThousand(boldSpans),
      phrase_occurrences: phraseCount, phrases_per_1000_chars: perThousand(phraseCount),
      han_characters: hanCharacters, voice_occurrences: voiceOccurrences,
      voice_per_10000_han_chars: voicePerTenThousand, voice_density_severity: 'review',
    },
    findings,
  }
}

export function checkWritingStyle({ episodeNumber, script, title = '', scriptPath, titlePath }) {
  if (Number(episodeNumber) < COWORK_STYLE_FIRST_EPISODE) return { audits: [], errors: [] }
  const audits = [
    analyzeCoworkStyle(script, { label: scriptPath ?? 'broadcast-script.md', forbidSpokenDisclaimer: true }),
    analyzeCoworkStyle(title ?? '', { label: titlePath ?? 'title-and-description.md', profile: 'metadata' }),
  ]
  return {
    audits,
    errors: audits.flatMap(audit => audit.findings
      .filter(item => item.severity === 'error')
      .map(item => `style ${item.file}:${item.line} [${item.rule}] ${item.detail}`)),
  }
}
