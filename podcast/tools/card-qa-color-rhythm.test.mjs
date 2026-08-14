import assert from 'node:assert/strict'
import test from 'node:test'

import { evaluateColorRhythm, evaluateGeneric } from './lib/card-qa-base.mjs'

function qa(colors) {
  return {
    cardCount: colors.length,
    colors,
    sizes: colors.map(() => ({ width: 1080, height: 1080 })),
    overflow: [],
    clipping: [],
    safeAreaErrors: [],
    weekdayErrors: [],
    unpairedDates: [],
    emDash: 0,
    fonts: {},
    dupFootnotes: [],
  }
}

const CREAM = 'rgb(244, 238, 225)'
const INK = 'rgb(35, 32, 27)'

test('CARD-RHYTHM-01：多圖前頁 cream、末頁 dark 才 PASS', () => {
  assert.deepEqual(
    evaluateGeneric(qa([CREAM, CREAM, INK]), { checkColorRhythm: true }),
    [],
  )
})

test('CARD-RHYTHM-01：末頁跟前頁同色會 BLOCK', () => {
  const errors = evaluateGeneric(qa([CREAM, CREAM, CREAM]), { checkColorRhythm: true })
  assert.match(errors.join('\n'), /最後一張必須是 dark/)
})

test('CARD-RHYTHM-01：深色提早出現會 BLOCK；單卡不套多圖節奏', () => {
  const errors = evaluateGeneric(qa([CREAM, INK, INK]), { checkColorRhythm: true })
  assert.match(errors.join('\n'), /card 2.*前頁必須是 cream/)
  assert.deepEqual(evaluateGeneric(qa([CREAM]), { checkColorRhythm: true }), [])
})

test('CARD-RHYTHM-01：一頁一 HTML 仍可聚合驗色序，覆蓋層改色也會 BLOCK', () => {
  assert.deepEqual(evaluateColorRhythm([CREAM, CREAM, INK]), [])
  const overlay = evaluateColorRhythm(
    [CREAM, INK],
    [[CREAM, CREAM, CREAM, CREAM], ['rgb(255, 255, 255)', 'rgb(255, 255, 255)', INK, INK]],
  )
  assert.match(overlay.join('\n'), /可視角落只有 2\/4/)
})
