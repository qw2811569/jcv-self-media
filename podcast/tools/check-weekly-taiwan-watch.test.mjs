import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test, { after } from 'node:test'

import { checkWeeklyTaiwanWatch, eventReviewLineageErrors } from './lib/weekly-taiwan-watch-gate.mjs'
import {
  buildWeeklyTaiwanWatch,
  generateWeeklyTaiwanWatchCalendar,
  hashText,
  loadWeeklyTaiwanWatch,
  serializeJson,
} from './lib/weekly-taiwan-watch.mjs'
import { renderWeeklyTaiwanWatchHtml } from './lib/weekly-taiwan-watch-render.mjs'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')
const scratch = mkdtempSync(path.join(tmpdir(), 'weekly-taiwan-watch-gate-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

function caseRoot(name, episode = 'ep46', { modernManifest = true } = {}) {
  const root = path.join(scratch, name)
  cpSync(path.join(podcastDir, episode), path.join(root, episode), { recursive: true })
  cpSync(path.join(podcastDir, 'tools', 'episode-types.json'), path.join(root, 'tools', 'episode-types.json'))
  const seriesDir = path.join(root, episode, '每週台股大小事')
  if (modernManifest) {
    mutateJson(path.join(root, episode, 'deliverables.json'), (manifest) => {
      manifest.artifacts.weekly_taiwan_watch = {
        feed: '每週台股大小事/calendar-feed.json',
        calendar: '每週台股大小事/calendar.json',
        editorial: '每週台股大小事/editorial.json',
        card_data: '每週台股大小事/card-data.json',
        html: '每週台股大小事/EP46-每週台股大小事.html',
        cards: {
          cover: '每週台股大小事/EP46-每週台股大小事-01-cover.png',
          'lead-event': '每週台股大小事/EP46-每週台股大小事-02-lead-event.png',
          'event-2': '每週台股大小事/EP46-每週台股大小事-03-event-2.png',
          'event-3': '每週台股大小事/EP46-每週台股大小事-04-event-3.png',
          'event-4-close': '每週台股大小事/EP46-每週台股大小事-05-event-4-close.png',
        },
      }
    })
  }
  mutateJson(path.join(seriesDir, 'editorial.json'), (editorial) => {
    const directCarouselCopy = (copy) => String(copy)
      .replaceAll('我會看', '重點看')
      .replaceAll('我先看', '先看')
      .replaceAll('我看的是', '重點是')
      .replaceAll('，我才改判斷', '，才改判斷')
    for (const slot of editorial.slots) {
      slot.watch = directCarouselCopy(slot.watch)
      if (slot.footer_note) slot.footer_note = directCarouselCopy(slot.footer_note)
      for (const detail of slot.details) {
        detail.label = directCarouselCopy(detail.label)
        detail.text = directCarouselCopy(detail.text)
      }
    }
    editorial.review = {
      status: 'approved',
      reviewers: ['Reviewer A', 'Reviewer B'],
      approved_at: '2026-08-18T13:00:00+08:00',
    }
  })
  const input = loadWeeklyTaiwanWatch(seriesDir)
  const data = buildWeeklyTaiwanWatch(input, { requireApproval: true })
  writeFileSync(path.join(seriesDir, 'card-data.json'), serializeJson(data))
  writeFileSync(
    path.join(seriesDir, 'EP46-每週台股大小事.html'),
    renderWeeklyTaiwanWatchHtml(data, { reviewStatus: 'approved' }),
  )
  return root
}

const okLint = () => ({ ok: true, message: 'PASS' })
const run = (root, episodeArg = 'ep46', slot = 'fri', lint = okLint, requireApproval = true) =>
  checkWeeklyTaiwanWatch({ podcastDir: root, episodeArg, slot, runCardLint: lint, requireApproval })

test('大小事後來呢只承接前一週五預告，不因未上架退回更早集', () => {
  const priorPreview = { slots: [{ event_id: 'a' }, { event_id: 'b' }, { event_id: 'c' }] }
  const priorReview = { window: { end: '2026-09-11' }, slots: [{ headline: '舊卡' }] }
  const currentReview = {
    window: { start: '2026-09-14' },
    slots: [{ event_id: 'a', headline: '新卡一' }, { event_id: 'b', headline: '新卡二' }, { event_id: 'c', headline: '新卡三' }],
  }
  assert.deepEqual(eventReviewLineageErrors({ priorPreview, priorReview, currentReview }), [])
  currentReview.slots[0] = { event_id: 'ep52-old-event-renamed', headline: '舊卡' }
  currentReview.window.start = '2026-09-10'
  assert.match(eventReviewLineageErrors({ priorPreview, priorReview, currentReview }).join('；'), /未在前一週五集.*預告.*重疊.*重複前集卡標題/u)
})

function mutateJson(file, fn) {
  const value = JSON.parse(readFileSync(file, 'utf8'))
  fn(value)
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function rebindFixtureEpisode(root, episode, headline) {
  const seriesDir = path.join(root, 'ep46', '每週台股大小事')
  const feedPath = path.join(seriesDir, 'calendar-feed.json')
  mutateJson(feedPath, (feed) => { feed.episode = episode })
  const feedRaw = readFileSync(feedPath, 'utf8')
  const feed = JSON.parse(feedRaw)
  const calendarPath = path.join(seriesDir, 'calendar.json')
  writeFileSync(calendarPath, serializeJson(generateWeeklyTaiwanWatchCalendar(feed, feedRaw)))
  const calendarRaw = readFileSync(calendarPath, 'utf8')
  mutateJson(path.join(seriesDir, 'editorial.json'), (editorial) => {
    editorial.episode = episode
    editorial.calendar_sha256 = hashText(calendarRaw)
    editorial.cover.headline = headline
  })
  return seriesDir
}

test('EP46 fri 合法一封面、四事件與四判讀 PASS', () => {
  const result = run(caseRoot('valid'))
  assert.deepEqual(result.errors, [], result.errors.join('\n'))
  assert.equal(result.lines.length, 5)
  assert.match(result.lines[0], /1\/5 封面.*2026-08-17\(Mon\) 至 2026-08-21\(Fri\)/)
  assert.match(result.lines[1], /2026-08-19\(Wed\)/)
  assert.match(result.lines[4], /2026-08-20\(Thu\).*精確時間未定/)
})

for (const episode of ['EP50', 'EP999']) {
  test(`${episode} 每週台股大小事整合流程保留固定 h1`, () => {
    const root = caseRoot(`fixed-cover-${episode.toLowerCase()}`)
    const seriesDir = rebindFixtureEpisode(root, episode, '每週台股大小事')
    const data = buildWeeklyTaiwanWatch(loadWeeklyTaiwanWatch(seriesDir), { requireApproval: true })
    const html = renderWeeklyTaiwanWatchHtml(data, { reviewStatus: 'approved' })
    assert.match(html, /<section class="card cover-card" data-role="cover">/u)
    assert.match(html, /<h1 class="cover-title">每週台股大小事<\/h1>/u)
    assert.doesNotMatch(html, /<section class="[^"]*\bdynamic-headline\b[^"]*" data-role="cover">/u)
  })

  test(`${episode} 每週台股大小事整合流程拒絕動態主標`, () => {
    const root = caseRoot(`dynamic-cover-${episode.toLowerCase()}`)
    const seriesDir = rebindFixtureEpisode(root, episode, '先拆尾盤量，再驗 AI 傳導')
    assert.throws(
      () => buildWeeklyTaiwanWatch(loadWeeklyTaiwanWatch(seriesDir), { requireApproval: true }),
      /cover\.headline 必須固定為「每週台股大小事」/u,
    )
  })
}

test('常見 CJK 財經詞在標題與正文都用 nowrap 保護，避免修稿後拆字', () => {
  const root = caseRoot('cjk-nowrap')
  const data = buildWeeklyTaiwanWatch(
    loadWeeklyTaiwanWatch(path.join(root, 'ep46', '每週台股大小事')),
    { requireApproval: true },
  )
  data.cover.question = '利率壓力沒有消失，先看市場廣度。'
  data.cards[0].headline = 'Broadcom 先驗需求與訂單，再驗台股傳導'
  data.cards[0].watch = '高估值電子股要靠獲利扛住。'
  const html = renderWeeklyTaiwanWatchHtml(data, { reviewStatus: 'approved' })
  assert.match(html, /先驗<span class="nowrap">需求<\/span>/u)
  assert.match(html, /<span class="nowrap">訂單<\/span>/u)
  assert.match(html, /<span class="nowrap">台股傳導<\/span>/u)
  assert.match(html, /沒有<span class="nowrap">消失<\/span>/u)
  assert.match(html, /<span class="nowrap">市場廣度<\/span>/u)
  assert.match(html, /<span class="nowrap">高估值<\/span>電子股/u)
})

test('review gate 可驗 pending／partial 技術產物，release gate 仍擋簽核與覆蓋率', () => {
  const root = caseRoot('review-stage')
  const seriesDir = path.join(root, 'ep46', '每週台股大小事')
  const feedPath = path.join(seriesDir, 'calendar-feed.json')
  mutateJson(feedPath, (feed) => { feed.export.coverage = 'partial' })
  const feedRaw = readFileSync(feedPath, 'utf8')
  const feed = JSON.parse(feedRaw)
  const calendarPath = path.join(seriesDir, 'calendar.json')
  writeFileSync(calendarPath, serializeJson(generateWeeklyTaiwanWatchCalendar(feed, feedRaw)))
  const calendarRaw = readFileSync(calendarPath, 'utf8')
  mutateJson(path.join(seriesDir, 'editorial.json'), (editorial) => {
    editorial.calendar_sha256 = hashText(calendarRaw)
    editorial.review = { status: 'pending', reviewers: [], approved_at: null }
  })
  const input = loadWeeklyTaiwanWatch(seriesDir)
  const data = buildWeeklyTaiwanWatch(input, { requireApproval: false })
  writeFileSync(path.join(seriesDir, 'card-data.json'), serializeJson(data))
  writeFileSync(
    path.join(seriesDir, 'EP46-每週台股大小事.html'),
    renderWeeklyTaiwanWatchHtml(data, { reviewStatus: 'pending' }),
  )

  assert.deepEqual(run(root, 'ep46', 'fri', okLint, false).errors, [])
  assert.match(run(root).errors.join('\n'), /coverage 必須 configured/)
})

test('EP46 舊版 flat manifest 仍向下相容', () => {
  const result = run(caseRoot('legacy-manifest', 'ep46', { modernManifest: false }))
  assert.deepEqual(result.errors, [], result.errors.join('\n'))
})

test('EP46 fri 刪 manifest role 也不能跳過', () => {
  const root = caseRoot('missing-role')
  mutateJson(path.join(root, 'ep46', 'deliverables.json'), (manifest) => {
    delete manifest.artifacts.weekly_taiwan_watch
  })
  assert.match(run(root).errors.join('\n'), /必須宣告 artifacts\.weekly_taiwan_watch/)
})

test('episode 內容不能整套搬進錯誤的 episode 目錄', () => {
  const root = caseRoot('wrong-episode-directory')
  const seriesDir = path.join(root, 'ep46', '每週台股大小事')
  for (const name of ['calendar-feed.json', 'calendar.json', 'editorial.json']) {
    mutateJson(path.join(seriesDir, name), (value) => { value.episode = 'EP47' })
  }
  assert.match(run(root).errors.join('\n'), /series 目錄 episode 必須 EP46/)
})

test('舊集或 wed 沒宣告 role 時明確 N/A', () => {
  const root = path.join(scratch, 'not-applicable')
  cpSync(path.join(podcastDir, 'tools', 'episode-types.json'), path.join(root, 'tools', 'episode-types.json'))
  const old = run(root, 'ep45', 'fri')
  const wed = run(root, 'ep47', 'wed')
  assert.equal(old.applicable, false)
  assert.equal(wed.applicable, false)
  assert.match(old.lines[0], /不適用/)
})

test('dynamic planned placeholder 錄前合法、final release 必須 BLOCK', () => {
  const root = caseRoot('planned-placeholder')
  mutateJson(path.join(root, 'ep46', 'deliverables.json'), (manifest) => {
    manifest.artifacts.weekly_taiwan_watch = {
      status: 'planned',
      scope_id: 'weekly_taiwan_watch',
      since_episode: 46,
    }
  })

  const recording = run(root, 'ep46', 'fri', okLint, false)
  assert.deepEqual(recording.errors, [])
  assert.match(recording.lines.join('\n'), /planned.*錄前合法/u)
  assert.match(run(root).errors.join('\n'), /planned.*final release/u)
})

test('wed 主動宣告壞 role 仍必須驗', () => {
  const root = caseRoot('declared-wed')
  mutateJson(path.join(root, 'ep46', 'deliverables.json'), (manifest) => {
    manifest.slot = 'wed'
    delete manifest.artifacts.weekly_taiwan_watch.cards['event-3']
    delete manifest.artifacts.weekly_taiwan_watch.cards['event-4-close']
  })
  assert.match(run(root, 'ep46', 'wed').errors.join('\n'), /總數介於 4 至 9/)
})

test('manifest 少 cover role 不能跳過封面', () => {
  const root = caseRoot('missing-cover-role')
  mutateJson(path.join(root, 'ep46', 'deliverables.json'), (manifest) => {
    delete manifest.artifacts.weekly_taiwan_watch.cards.cover
  })
  assert.match(run(root).errors.join('\n'), /cards role 必須以 cover 開頭/)
})

test('人工判讀缺一格或 calendar 漂移都 FAIL', () => {
  const missing = caseRoot('missing-watch')
  mutateJson(path.join(missing, 'ep46', '每週台股大小事', 'editorial.json'), (editorial) => {
    editorial.slots[1].watch = '            '
  })
  assert.match(run(missing).errors.join('\n'), /watch/)

  const stale = caseRoot('stale-calendar')
  mutateJson(path.join(stale, 'ep46', '每週台股大小事', 'calendar.json'), (calendar) => {
    calendar.events[0].fact = '事實已更新，但舊判讀仍綁舊版本。'
  })
  assert.match(run(stale).errors.join('\n'), /calendar-feed.*exact 產物/)
})

test('calendar 更新且判讀重綁後，舊 card-data 仍會被重算擋下', () => {
  const root = caseRoot('stale-card-data')
  const seriesDir = path.join(root, 'ep46', '每週台股大小事')
  const feedPath = path.join(seriesDir, 'calendar-feed.json')
  mutateJson(feedPath, (feed) => {
    feed.candidates[0].fact = '事實更新後必須重新 build 與 render。'
  })
  const feedRaw = readFileSync(feedPath, 'utf8')
  const feed = JSON.parse(feedRaw)
  const calendarPath = path.join(seriesDir, 'calendar.json')
  writeFileSync(calendarPath, serializeJson(generateWeeklyTaiwanWatchCalendar(feed, feedRaw)))
  const calendarRaw = readFileSync(calendarPath, 'utf8')
  mutateJson(path.join(seriesDir, 'editorial.json'), (editorial) => {
    editorial.calendar_sha256 = hashText(calendarRaw)
  })
  assert.match(run(root).errors.join('\n'), /card-data 與 feed \+ calendar \+ editorial 重算不一致/)
})

test('角色路徑漂移與重複 PNG 都 FAIL', () => {
  const wrongRole = caseRoot('wrong-role-path')
  mutateJson(path.join(wrongRole, 'ep46', 'deliverables.json'), (manifest) => {
    manifest.artifacts.weekly_taiwan_watch.cards['event-2'] = '每週台股大小事/任意.png'
  })
  assert.match(run(wrongRole).errors.join('\n'), /固定路徑/)

  const duplicate = caseRoot('duplicate-png')
  const dir = path.join(duplicate, 'ep46', '每週台股大小事')
  cpSync(
    path.join(dir, 'EP46-每週台股大小事-01-cover.png'),
    path.join(dir, 'EP46-每週台股大小事-02-lead-event.png'),
  )
  assert.match(run(duplicate).errors.join('\n'), /PNG bytes 不得重複/)
})

test('同系列殘留舊 PNG 也 FAIL，不能只驗 manifest 點名的五張', () => {
  const root = caseRoot('stale-png')
  const dir = path.join(root, 'ep46', '每週台股大小事')
  cpSync(
    path.join(dir, 'EP46-每週台股大小事-01-cover.png'),
    path.join(dir, 'EP46-每週台股大小事-99-stale.png'),
  )
  assert.match(run(root).errors.join('\n'), /同系列 PNG 必須 exact equality.*額外=.*99-stale/)

  for (const filename of ['old-cover.png', 'EP45-每週台股大小事-01-cover.png']) {
    const renamedRoot = caseRoot(`stale-png-${filename.replaceAll('.', '-')}`)
    const renamedDir = path.join(renamedRoot, 'ep46', '每週台股大小事')
    cpSync(
      path.join(renamedDir, 'EP46-每週台股大小事-01-cover.png'),
      path.join(renamedDir, filename),
    )
    assert.match(run(renamedRoot).errors.join('\n'), new RegExp(`同系列 PNG 必須 exact equality.*額外=.*${filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
  }
})

test('封面浮水印必須恰好一個，客觀存在性不可只靠人眼', () => {
  for (const [name, mutate, expected] of [
    ['missing-watermark', (html) => html.replace('<div class="cover-watermark" data-decor aria-hidden="true">韭菜之聲</div>', ''), /目前 0 個/],
    ['duplicate-watermark', (html) => html.replace('</section>', '<div class="cover-watermark" data-decor aria-hidden="true">韭菜之聲</div></section>'), /目前 2 個/],
  ]) {
    const root = caseRoot(name)
    const htmlPath = path.join(root, 'ep46', '每週台股大小事', 'EP46-每週台股大小事.html')
    writeFileSync(htmlPath, mutate(readFileSync(htmlPath, 'utf8')))
    assert.match(run(root).errors.join('\n'), expected)
  }
})

test('card profile lint 是 release gate，不是手動備忘', () => {
  const result = run(caseRoot('lint-fails'), 'ep46', 'fri', (html) => ({
    ok: false,
    message: `${path.basename(html)} 含破折號`,
  }))
  assert.match(result.errors.join('\n'), /card profile lint 失敗.*破折號/)
})
