import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

// Read-only checks of the archived historical 90-minute coach, not current 9/20 prep.
// Passing does not certify speaking duration,
// financial conclusions, or hosted Artifact privacy / publication.
const target = path.resolve(process.argv[2] || path.join(import.meta.dirname, 'archive/舊教案/台股下半年實戰-奎叔私人備課教練.html'))
const source = fs.readFileSync(target, 'utf8')
const course = fs.readFileSync(path.resolve(import.meta.dirname, '../../podcast/產業地圖/course-plan.md'), 'utf8')
const schedule = [...(course.split('## 90 分鐘主時程')[1]?.split('\n## ')[0] || '').matchAll(/^\| (\d+)–(\d+) \|/gm)].map(m => [Number(m[1]), Number(m[2])])
const url = pathToFileURL(target).href
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH
const browser = await chromium.launch({ headless: true, ...(executablePath ? {executablePath} : {}) })
const report = { target, spoken: [], viewports: [], errors: [] }
try {
  for (const width of [1440, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.on('pageerror', error => report.errors.push(error.message))
    await page.goto(pathToFileURL(target).href, { waitUntil: 'load' })
    for (const selector of ['article.seg[id^="teach-"] .seg-meta', '.plan-block > summary .plan-meta']) {
      const labels = await page.locator(selector).allTextContents()
      assert.deepEqual(labels.map(label => {
        const m=label.match(/(\d+)–(\d+) 分/u)
        assert.ok(m, `missing time: ${selector}`)
        return [Number(m[1]),Number(m[2])]
      }), schedule, `lesson and subsection clocks: ${selector}`)
    }
    const lessons = await page.locator('article.seg[id^="teach-"]').evaluateAll(nodes => nodes.map(node => {
      const scripts = [...node.querySelectorAll('.say')].map(part => {
        const clone = part.cloneNode(true)
        clone.querySelectorAll('.cue').forEach(cue => cue.remove())
        return clone
      })
      return {
        lesson: node.id.replace('teach-', ''),
        characters: (scripts.map(part => part.textContent).join('').match(/[\p{Script=Han}]/gu) || []).length,
        paragraphs: scripts.reduce((sum, part) => sum + part.querySelectorAll('p').length, 0),
        knowledge: node.querySelectorAll('.know').length,
        transition: node.querySelectorAll('.bridge, .say[data-label*="收場"]').length,
        shortened: node.querySelectorAll('.cut').length,
      }
    }))
    const openingRules = await page.locator('#teach-1 .say[data-label*="01–03"]').evaluateAll(nodes => nodes.map(node => {
      const copy=node.cloneNode(true);copy.querySelectorAll('.cue').forEach(cue=>cue.remove());return copy.textContent;
    }).join(''))
    assert.ok(openingRules.length>0,'game rules must be embedded in the private script')
    assert.ok(!/A\s*隊\s*[＝=]?\s*6\s*張/u.test(openingRules),'do not announce private initial holdings before the reveal')
    assert.ok(await page.locator('#pen-game-ops').count()===1,'complete staff appendix must be embedded once')
    assert.deepEqual(lessons.map(item => item.lesson), ['1','2','3','4','5','6','7','8','9'], 'nine independently identifiable full lesson scripts')
    assert.ok(lessons.reduce((sum, item) => sum + item.characters, 0) >= 9000, 'script-depth warning: fewer than 9000 Chinese characters; inspect whether still an outline')
    for (const item of lessons) {
      assert.ok(item.characters >= 300 && item.paragraphs >= 3, `lesson ${item.lesson}: substantive paragraphs required`)
      assert.ok(item.knowledge && item.transition && item.shortened, `lesson ${item.lesson}: knowledge, transition, and shortened version required`)
    }
    const structural = await page.evaluate(() => {
      const ids = [...document.querySelectorAll('[id]')].map(node => node.id)
      const links = [...document.querySelectorAll('a[href]')].map(node => node.getAttribute('href'))
      return {
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        duplicates: ids.filter((id, index) => ids.indexOf(id) !== index),
        brokenAnchors: links.filter(href => href.startsWith('#') && href.length > 1 && !document.getElementById(decodeURIComponent(href.slice(1)))),
        localLinks: links.filter(href => !/^(#|https?:\/\/|mailto:|tel:)/u.test(href)),
        text: document.body.textContent,
      }
    })
    assert.equal(structural.overflow, false, `${width}px page horizontal overflow`)
    assert.deepEqual(structural.duplicates, [], 'unique anchors')
    assert.deepEqual(structural.brokenAnchors, [], 'all internal lesson/source references resolve')
    const archiveEntryLinks = ['../../奎叔完整備課-2026-09-15.html', '../../9月20日-奎叔備課新版入口.md', '../../../../stock-reports/2026-09-15-wave-candidates/exports/valuation-lab.html']
    assert.deepEqual(structural.localLinks, archiveEntryLinks, 'only the archive banner may link to current preparation and valuation')
    for (const href of archiveEntryLinks) assert.ok(fs.existsSync(path.resolve(path.dirname(target), href)), `archive entry resolves: ${href}`)
    assert.ok(/90\s*分鐘/u.test(structural.text))
    assert.ok(/全場\s*14:00–16:30，共\s*150\s*分鐘/u.test(structural.text), 'full event is 150 minutes from 14:00')
    assert.ok(/本頁只涵蓋奎叔\s*14:00–15:30\s*的上半場講座/u.test(structural.text), 'private manual covers the 90-minute first half')
    assert.ok(/15:30–16:30\s*由理財好望角的分桌老師接手/u.test(structural.text), 'second-half handoff is explicit')
    for (const term of ['銅箔基板', '半固化片', 'ABF', '台光電', '台燿', '聯茂', '華城', '中興電', '士電', '本益比', '股價淨值比', '股價營收比', '甲材', '乙板', '教學假設', '矽光子', '被動元件']) {
      assert.ok(structural.text.includes(term), `knowledge coverage: ${term}`)
    }
    assert.ok(await page.locator('#entry-teach').isVisible(), 'complete manual is default entry')
    const cardField = page.locator('textarea[data-card="c1"]')
    await cardField.fill('驗收用：付款者是雲端服務商')
    await page.reload({ waitUntil: 'load' })
    assert.equal(await cardField.inputValue(), '驗收用：付款者是雲端服務商', 'research card persists after reload')
    await cardField.fill('')
    await page.locator('#tab-timeline').click()
    await page.locator('#entry-timeline a[href="#teach-3"]').click()
    await page.locator('#entry-teach').waitFor({ state: 'visible' })
    assert.ok(await page.locator('#entry-teach').isVisible(), 'cross-tab chapter link activates the full manual')
    for (const anchor of ['teach-3-valuation', 'teach-5-risk']) {
      if (anchor === 'teach-3-valuation') {
        await page.locator('#tab-timeline').click()
        await page.locator(`#entry-timeline a[href="#${anchor}"]`).first().click()
      } else {
        await page.goto(`${url}#${anchor}`, { waitUntil: 'load' })
      }
      await page.waitForFunction(id => {
        const node = document.getElementById(id)
        const r = node.getBoundingClientRect()
        return node.checkVisibility() && r.top >= 0 && r.top < innerHeight - 50
      }, anchor, { timeout: 5000 })
    }
    const checkpoint = page.locator('.checklist-item input[type="checkbox"]').first()
    await checkpoint.check()
    await page.reload({ waitUntil: 'load' })
    assert.ok(await checkpoint.isChecked(), 'checklist persists after reload')
    await checkpoint.uncheck()
    const answerButton = page.locator('.answer-toggle').first()
    // Existing quiz may be in another tab; activate that tab before interacting.
    const tabId = await answerButton.evaluate(node => node.closest('[role="tabpanel"]')?.getAttribute('aria-labelledby'))
    if (tabId) await page.locator(`[id="${tabId}"]`).click()
    const hiddenBefore = await page.locator('.quiz-answer').first().isVisible()
    assert.equal(hiddenBefore, false, 'answer starts hidden')
    await answerButton.click()
    assert.ok(await page.locator('.quiz-answer').first().isVisible(), 'answer revealed on demand')
    assert.deepEqual(report.errors, [], 'browser JavaScript errors')
    report.spoken = lessons
    report.viewports.push({ width, noOverflow: true, anchorsResolved: true, checklistPersisted: true, researchCardPersisted: true, crossTabNavigation: true, quizReveal: true })
    await page.close()
  }
  assert.ok(!/<(?:script|link)[^>]+(?:src|href)=["'](?:https?:|\.\.?\/)/iu.test(source), 'no external runtime code/style needed')
  console.log(JSON.stringify({ ok: true, scope: 'historical 90-minute coach only; not current 9/20 preparation', ...report }, null, 2))
} finally {
  await browser.close()
}
