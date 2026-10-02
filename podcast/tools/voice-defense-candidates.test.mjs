import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { voiceDefenseCandidates } from './lib/voice-defense-candidates.mjs'

test('已錄 EP56／EP58 真實漏網句會進候選帳，來源狀態只供審閱不自動判錯', () => {
  const root = path.resolve(import.meta.dirname, '..')
  const cases = [
    ['ep56/draft.md', ['在我準備稿子的時候還沒公布', '我不把新聞媒體報的估計數字', '這不代表那場論壇']],
    ['ep58/cowork/staged/broadcast-script.md', ['這是我套出來的假設，不是預估', '不拿它當明牌清單', '光看一天，我分不出來', '輝達跟公司都沒有出來講']],
  ]
  for (const [file, phrases] of cases) {
    const candidates = voiceDefenseCandidates(fs.readFileSync(path.join(root, file), 'utf8'))
    assert.deepEqual(candidates.map(row => row.id), candidates.map((_, index) => `c${String(index + 1).padStart(3, '0')}`))
    for (const phrase of phrases) assert.ok(candidates.some(row => row.text.includes(phrase)), `${file}: ${phrase}`)
  }
})

test('候選帳含公開標題與極短否定句、不含內部註解，且不自動當禁詞', () => {
  const script = '# 這不是口播標題\n<!-- 這不是公開文字 -->\n## 我不是叫大家買，只是提醒\n別誤會\n不要。\n這不是預測，是兩種條件推算。\n'
  assert.deepEqual(voiceDefenseCandidates(script).map(row => row.text), [
    '這不是口播標題', '我不是叫大家買，只是提醒', '別誤會', '不要。', '這不是預測，是兩種條件推算。',
  ])
})
