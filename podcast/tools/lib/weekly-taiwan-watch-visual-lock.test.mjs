import assert from 'node:assert/strict'
import test from 'node:test'

import { renderWeeklyTaiwanWatchHtml } from './weekly-taiwan-watch-render.mjs'
import { weeklyTaiwanWatchVisualLockErrors } from './weekly-taiwan-watch-visual-lock.mjs'

const baseData = {
  episode: 'EP46',
  window: { start: '2026-08-17', end: '2026-08-21' },
  built_from: { feed_sha256: 'a', calendar_sha256: 'b', editorial_sha256: 'c' },
  cover: {
    role: 'cover', kicker: '結算', date_range: '2026-08-19(Wed) 至 2026-08-20(Thu)',
    headline: '每週台股大小事', question: '哪件會改變預期？',
    events: [
      { date_label: '2026-08-19(Wed)', market_label: '台灣', title: '事件一', lens_label: '觀察', lens_text: '判讀一' },
      { date_label: '2026-08-19(Wed)', market_label: '全球', title: '事件二', lens_label: '觀察', lens_text: '判讀二' },
      { date_label: '2026-08-20(Thu)', market_label: '全球', title: '事件三', lens_label: '觀察', lens_text: '判讀三' },
      { date_label: '2026-08-20(Thu)', market_label: '台灣', title: '事件四', lens_label: '觀察', lens_text: '判讀四' },
    ],
  },
  cards: ['lead-event', 'event-2', 'event-3', 'event-4-close'].map((role, index) => ({
    role,
    index: index + 2,
    event_id: `event-${index + 1}`,
    market: index % 2 === 0 ? 'taiwan' : 'global',
    date_label: index < 2 ? '2026-08-19(Wed)' : '2026-08-20(Thu)',
    time_label: index === 1 ? '台灣時間 19:00 財報' : null,
    title: index === 1 ? 'Analog Devices 財報' : `事件${index + 1}`,
    fact: `事件${index + 1}事實。`,
    watch: `事件${index + 1}判讀。`,
    details: [
      { label: '觀察一', text: '新增判讀一' },
      { label: '觀察二', text: '新增判讀二' },
      { label: '判讀邊界', text: '新增判讀邊界' },
    ],
    uncertainty: index === 3 ? '精確時間未定' : null,
    source_labels: ['官方：來源 A', '交叉：來源 B'],
  })),
}

const base = renderWeeklyTaiwanWatchHtml(baseData, { reviewStatus: 'approved' })
const eventReviewBase = renderWeeklyTaiwanWatchHtml({
  ...baseData,
  series: '大小事後來呢',
  cover: { ...baseData.cover, headline: '奇鋐除息日上漲，一週卻跌 10.79%' },
}, { reviewStatus: 'approved' })

test('目前 renderer 符合獨立 visual LOCK', () => {
  assert.deepEqual(weeklyTaiwanWatchVisualLockErrors(base), [])
  assert.doesNotMatch(base, /我(?:們)?/u)
  assert.match(base, /重點看什麼/u)
})

test('封面字級漂移會失敗', () => {
  assert.match(
    weeklyTaiwanWatchVisualLockErrors(base.replace('font-size:168px', 'font-size:167px')).join('\n'),
    /cover-card h1 font-size 必須 168px/,
  )
})

test('任一位置的高 specificity selector 都不得繞過封面字級 LOCK', () => {
  const changed = base.replace('.cover-card h1{', '.cover-card.custom h1{font-size:100px}.cover-card h1{')
  assert.match(
    weeklyTaiwanWatchVisualLockErrors(changed).join('\n'),
    /selector \.cover-card\.custom h1 不得覆寫 \.cover-card h1 font-size/u,
  )
})

test('用實際 cover-title class 改寫也不得繞過封面字級 LOCK', () => {
  const changed = base.replace('.cover-card h1{', '.cover-card .cover-title{font-size:100px}.cover-card h1{')
  assert.match(
    weeklyTaiwanWatchVisualLockErrors(changed).join('\n'),
    /selector \.cover-card \.cover-title 不得覆寫 \.cover-card h1 font-size/u,
  )
})

test('用 data-role=cover 改寫也不得繞過封面字級 LOCK', () => {
  for (const selector of ['[data-role="cover"] h1', '[data-role=cover] .cover-title']) {
    const changed = base.replace('.cover-card h1{', `${selector}{font-size:100px}.cover-card h1{`)
    assert.match(
      weeklyTaiwanWatchVisualLockErrors(changed).join('\n'),
      /不得覆寫 \.cover-card h1 font-size/u,
      selector,
    )
  }
})

test('weekly_event_review 只允許 exact dynamic headline override', () => {
  assert.deepEqual(weeklyTaiwanWatchVisualLockErrors(eventReviewBase), [])
  const changed = eventReviewBase.replace('font-size:100px', 'font-size:99px')
  assert.match(
    weeklyTaiwanWatchVisualLockErrors(changed).join('\n'),
    /dynamic-headline h1 font-size 必須 100px/u,
  )
  const missingDeclaration = eventReviewBase.replace(';overflow-wrap:normal}', '}')
  assert.match(
    weeklyTaiwanWatchVisualLockErrors(missingDeclaration).join('\n'),
    /dynamic-headline h1 declarations 必須 exact equality/u,
  )
  const dynamicRule = eventReviewBase.match(/\.cover-card\.dynamic-headline h1\{[^}]+\}/u)?.[0]
  assert.ok(dynamicRule)
  const duplicated = eventReviewBase.replace('</style>', `${dynamicRule}</style>`)
  assert.match(
    weeklyTaiwanWatchVisualLockErrors(duplicated).join('\n'),
    /dynamic-headline h1 必須恰好宣告一次/u,
  )
})

test('weekly_taiwan_watch 不得攜帶 event-review 專屬 dynamic override', () => {
  const dynamicRule = eventReviewBase.match(/\.cover-card\.dynamic-headline h1\{[^}]+\}/u)?.[0]
  assert.ok(dynamicRule)
  const changed = base.replace('</style>', `${dynamicRule}</style>`)
  assert.match(
    weeklyTaiwanWatchVisualLockErrors(changed).join('\n'),
    /weekly-taiwan-watch 不得帶 \.cover-card\.dynamic-headline h1/u,
  )
})

test('色票 mapping 對調即使色碼集合相同也會失敗', () => {
  const changed = base.replace('--cream:#F4EEE1;--ink:#23201B', '--cream:#23201B;--ink:#F4EEE1')
  assert.match(weeklyTaiwanWatchVisualLockErrors(changed).join('\n'), /--cream 必須 #F4EEE1/)
})

test('深底移到第 4 張會失敗', () => {
  const changed = base
    .replace('class="card event-card" data-role="event-3"', 'class="card event-card dark" data-role="event-3"')
    .replace('class="card event-card dark" data-role="event-4-close"', 'class="card event-card" data-role="event-4-close"')
  assert.match(weeklyTaiwanWatchVisualLockErrors(changed).join('\n'), /第 4 張深淺錯誤/)
})

test('尾端 override 與 named color 不能靠保留舊 token 繞過', () => {
  const changed = base.replace('</style>', '.cover-card h1{font-size:12px;color:red}</style>')
  const errors = weeklyTaiwanWatchVisualLockErrors(changed).join('\n')
  assert.match(errors, /顏色只能引用受控 CSS 變數/)
  assert.match(errors, /cover-card h1 的受控樣式必須只宣告一次/)
})
