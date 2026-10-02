#!/usr/bin/env node
// run-negative-fixtures.mjs — 對每支 gate 餵已知錯輸入，驗它真的擋得住
//
// 為什麼要這支（R27 三方共識 · E-4）：
//   「gate 全綠」不是驗收標準，擋得住錯輸入才是。gate 全 PASS 有三種可能——
//   (1) 流程真的有效 (2) 這集恰好沒犯錯 (3) gate 本身有洞（錯輸入也 PASS）。
//   只有 negative fixture 能分辨這三種。EP40 的 audit-price-indicators.mjs 就是 (3)：
//   它 grep 原始碼變數名，對任何含該字串的程式都回 PASS，讓一個 178 檔的漏洞看起來已驗過。
//
// 每條 fixture：備份 → 注入已知錯輸入 → 跑 gate → 必須非零退出且點名 → 還原 → 確認回綠。
// 備份用 cp 不用 git checkout（git checkout 會洗掉未 commit 的修復，同一 session 踩過兩次）。
//
// 用法：
//   node tools/run-negative-fixtures.mjs           # 全跑
//   node tools/run-negative-fixtures.mjs --only 5  # 只跑第 5 條
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const onlyIdx = process.argv.indexOf('--only')
const only = onlyIdx !== -1 ? Number(process.argv[onlyIdx + 1]) : null
const tmp = path.join(podcastDir, '.tmp-fixtures')
fs.mkdirSync(tmp, { recursive: true })

const P = (...p) => path.join(podcastDir, ...p)
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const writeJson = (f, o) => fs.writeFileSync(f, `${JSON.stringify(o, null, 2)}\n`)
const ALIGNMENT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

// source-alignment fixtures 必須自帶乾淨 receipt。綁真實 EP40 會被當下尚未
// 重 render 的工作狀態污染，最後只是在測「baseline 本來就是紅的」。
const prepareAlignmentWitness = (name) => {
  const dir = path.join(tmp, name)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  const source = path.join(dir, 'sector-board.json')
  const image = path.join(dir, 'card.png')
  writeJson(source, { schema_version: 'fixture/v1', value: 1 })
  fs.writeFileSync(image, ALIGNMENT_PNG)
  const rel = path.relative(podcastDir, dir)
  execFileSync(
    process.execPath,
    [P('tools/check-card-source-alignment.mjs'), rel, '--record'],
    { cwd: podcastDir, stdio: 'ignore' },
  )
  return { dir, rel, source, image }
}

const prepareScopedCardWitness = (name, {
  baselineDate = '2026-07-31',
  sessionDates = ['2026-08-03', '2026-08-04', '2026-08-05'],
  title = '這三天還站著的是誰',
} = {}) => {
  const dir = path.join(tmp, name)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  const html = path.join(dir, 'sector-card.html')
  const sourceHtml = fs.readFileSync(P('ep41/EP41-本週個股強弱榜-2026-07-29.html'), 'utf8')
  fs.writeFileSync(html, sourceHtml.replace('這三天還站著的是誰', title))
  writeJson(path.join(dir, 'deliverables.json'), {
    schema_version: 1,
    episode: 99,
    slot: 'wed',
    artifacts: {
      weekly_scorecard: 'weekly-card.jpg',
      sector_board: 'sector-card.jpg',
    },
  })
  writeJson(path.join(dir, 'card-qa.config.json'), {
    schema_version: 2,
    scopes: {
      weekly_scorecard: {
        allowed_canvas: [[1080, 1654]],
        required_phrases: ['只屬於對帳單、不得誤套到族群榜的句子'],
      },
      sector_board: {
        allowed_canvas: [[1080, 1080]],
        required_phrases: ['非投資建議'],
        trading_day_title: { scan: 'sector-board.json' },
      },
    },
  })
  const writeWindow = (dates, baseline = baselineDate) => writeJson(path.join(dir, 'sector-board.json'), {
    schema_version: 'sector-board/v1',
    window: { baseline_date: baseline, session_dates: dates, as_of: dates.at(-1) },
  })
  writeWindow(sessionDates)
  return { dir, rel: path.relative(podcastDir, dir), html, writeWindow }
}

const prepareFontSizeWitness = (name) => {
  const dir = path.join(tmp, name)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  const html = path.join(dir, 'tiny-type-card.html')
  const render = (bodyPx) => fs.writeFileSync(html, `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0}.card{width:1080px;height:1080px;padding:64px;background:#F4EEE1;color:#23201B}
.body{font:700 ${bodyPx}px/1.4 sans-serif}.note{margin-top:24px;font:500 20px/1.4 sans-serif}
</style></head><body><section class="card" data-role="fixture"><p class="body">正文不能靠縮小混過 gate</p><p class="note">註記剛好二十像素</p></section></body></html>\n`)
  render(16)
  writeJson(path.join(dir, 'card-qa.config.json'), {
    allowed_canvas: [[1080, 1080]],
    font_size: {
      body_min_px: 24,
      annotation_min_px: 20,
      annotation_selectors: ['.note'],
    },
  })
  return { dir, rel: path.relative(podcastDir, dir), render }
}

// sector-board 的 accept witness 會隨 checker 的顯示集合契約演進。
// Fixture 本身只測各自聲明的錯誤，先依 checker/collector 的公開規則重建 7 強 3 弱，
// 避免「正常 witness 已過期」讓負向測試誤報為 gate 失效。
const refreshSectorDisplayWitness = (f) => {
  const d = readJson(f)
  const ranked = (d.rows ?? [])
    .filter((r) => Number.isFinite(r.measures?.published_return_pct) && r.measures?.eligible)
    .sort((a, b) => b.measures.published_return_pct - a.measures.published_return_pct)
  d.board ??= {}
  d.board.strong_row_ids = ranked.slice(0, 7).map((r) => r.security?.stock_id)
  d.board.weak_row_ids = ranked.slice(-3).map((r) => r.security?.stock_id)
  writeJson(f, d)
  return d
}

// 舊 market-pack fixtures 是在 content-addressed 契約補齊前做的：
// index primary/cross 共用 raw，flow raw 也沒有 date/market。它們若直接拿來當
// accept witness，會讓新 gate 看似「無條件紅」。這裡只在 tmp 內補成合法 witness，
// 不改歷史 fixture，也不綁 ep41 的真實檔案狀態。
const freezeFixtureRaw = (payload) => {
  const raw = JSON.stringify(payload)
  const sha = crypto.createHash('sha256').update(raw).digest('hex')
  const rawDir = P('.tmp-fixtures/raw')
  fs.mkdirSync(rawDir, { recursive: true })
  fs.writeFileSync(path.join(rawDir, `${sha}.json`), raw)
  return sha
}
const prepareMarketPackWitness = (source, name = 'pack-good-runtime.json') => {
  const pack = readJson(source)
  const rawDirs = [P('.tmp-fixtures/raw'), P('data/raw')]
  const readEvidenceRaw = (ev) => {
    const hit = rawDirs.map((dir) => path.join(dir, `${ev.raw_sha256}.json`)).find((f) => fs.existsSync(f))
    if (!hit) throw new Error(`fixture raw 不存在：${ev.raw_sha256}`)
    return readJson(hit)
  }
  for (const ev of pack.source_evidence ?? []) {
    if (ev.role === 'index_cross') {
      const primary = pack.source_evidence.find((item) =>
        item.role === 'index_primary' &&
        item.market === ev.market &&
        item.returned_date === ev.returned_date)
      if (primary?.raw_sha256 === ev.raw_sha256) {
        ev.raw_sha256 = freezeFixtureRaw({
          ...readEvidenceRaw(ev),
          _fixture_independent_source: ev.source_id,
        })
      }
    }
    if (ev.role === 'flow_primary' || ev.role === 'flow_cross') {
      ev.raw_sha256 = freezeFixtureRaw({
        ...readEvidenceRaw(ev),
        date: ev.returned_date,
        market: ev.market,
        _fixture_source_id: ev.source_id,
      })
    }
  }
  const out = path.join(tmp, name)
  writeJson(out, pack)
  return out
}

// 跑 gate，回 {code, out}。gate 本來就該非零退出，所以不能讓 throw 中斷流程。
const runGate = (script, args) => {
  try {
    const out = execFileSync(process.execPath, [P('tools', script), ...args], {
      cwd: podcastDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024,
    })
    return { code: 0, out }
  } catch (e) {
    return { code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

const FIXTURES = [
  {
    n: 46,
    name: '五頁 variant 的 evidence 不得偷加／換掉四象限計分個股',
    gate: 'freeze-published-calls.mjs',
    setup() {
      const epDir = path.join(tmp, 'freeze-evidence-parity')
      const cardDir = path.join(epDir, '卡')
      fs.rmSync(epDir, { recursive: true, force: true })
      fs.mkdirSync(cardDir, { recursive: true })
      const htmlPath = path.join(cardDir, '族群風向.html')
      const render = (evidenceCode) => fs.writeFileSync(htmlPath, `<!doctype html>
<html><body>
  <section data-role="evidence"><article class="evidence-stock" data-stock-code="${evidenceCode}">證據</article></section>
  <section data-role="quadrants">
    觀察週 <span data-date="2026-08-10"></span>–<span data-date="2026-08-14"></span>
    <article class="quad" data-quadrant="1"><h3>偷偷埋伏 · 最值錢</h3><div class="q-stock"><div><span class="q-name">長榮</span><span class="q-code">2603</span><span class="q-price">+1.7%</span></div></div></article>
  </section>
</body></html>`)
      render('9999')
      return {
        args: [path.relative(podcastDir, epDir)],
        restore: () => render('2603'),
        detail: 'ranking=2603，但 evidence 偷換成 9999',
      }
    },
    expect: /證據頁與四象限點名不同源同序/,
  },
  {
    n: 45,
    name: '1080 圖卡正文只有 16px，字級 floor 必須擋住',
    gate: 'check-card-qa.mjs',
    setup() {
      const witness = prepareFontSizeWitness('card-font-size-too-small')
      return {
        args: [witness.rel],
        restore: () => witness.render(24),
        detail: '正文 16px；門檻 24px（註記 20px 為合法對照）',
      }
    },
    expect: /字級過小：card 1 fixture <p\.body> 16px < 正文下限 24px/,
  },
  {
    n: 44,
    name: '五日窗卡面用「5 天」混排，中文天數 gate 必須擋住',
    gate: 'check-card-qa.mjs',
    setup() {
      const dates = ['2026-07-30', '2026-07-31', '2026-08-03', '2026-08-04', '2026-08-05']
      const witness = prepareScopedCardWitness('sector-five-day-mixed-title', {
        baselineDate: '2026-07-29',
        sessionDates: dates,
        title: '這5 天還站著的是誰',
      })
      return {
        args: [witness.rel],
        restore: () => {
          const html = fs.readFileSync(witness.html, 'utf8').replace('這5 天還站著的是誰', '這五天還站著的是誰')
          fs.writeFileSync(witness.html, html)
        },
        detail: 'window=五個 session，卡面寫「5 天」',
      }
    },
    expect: /交易日天數必須用中文.*不得用「3 天」混排/,
  },
  {
    n: 43,
    name: '兩日窗卡面仍寫三天，天數一致性 gate 必須擋住',
    gate: 'check-card-qa.mjs',
    setup() {
      const witness = prepareScopedCardWitness('sector-two-day-wrong-title', {
        baselineDate: '2026-08-03',
        sessionDates: ['2026-08-04', '2026-08-05'],
      })
      return {
        args: [witness.rel],
        restore: () => witness.writeWindow(['2026-08-03', '2026-08-04', '2026-08-05'], '2026-07-31'),
        detail: 'window=兩個 session，卡面仍寫「這三天」',
      }
    },
    expect: /卡面寫「這三天」，sector-board\.window 重算是「這兩天」/,
  },
  {
    n: 42,
    name: '新增 HTML 沒有任何 deliverables 角色 scope，必須 fail-closed',
    gate: 'check-card-qa.mjs',
    setup() {
      const witness = prepareScopedCardWitness('card-scope-orphan')
      const orphan = path.join(witness.dir, 'orphan.html')
      fs.copyFileSync(witness.html, orphan)
      return {
        args: [witness.rel],
        restore: () => fs.rmSync(orphan),
        detail: '多放一份 deliverables.json 沒有對應角色的 orphan.html',
      }
    },
    expect: /orphan\.html 未被任何 scope 涵蓋/,
  },
  {
    n: 41,
    name: '對帳單斷言不再誤套到 sector_board',
    gate: 'check-card-qa.mjs',
    inverted: true,
    setup() {
      const witness = prepareScopedCardWitness('card-scope-no-leak')
      return {
        args: [witness.rel],
        restore: () => fs.rmSync(witness.dir, { recursive: true, force: true }),
        detail: 'weekly_scorecard scope 放入族群榜不可能有的必含句；sector_board 本身合法',
      }
    },
    expect: /scope sector_board[\s\S]*PASS: 所有卡面通過視覺 QA/,
  },
  {
    n: 40,
    name: '對帳單更正抑制有決定人與日期，但理由是空字串',
    gate: 'verify-weekly-scorecard.mjs',
    setup() {
      const f = P('ep43/correction-display-decisions.json')
      const bak = path.join(tmp, 'ep43-correction-suppression-reason.json')
      fs.copyFileSync(f, bak)
      const record = readJson(f)
      record.suppressed_corrections[0].reason = ''
      writeJson(f, record)
      return {
        args: ['--episode', 'ep43'],
        restore: () => fs.copyFileSync(bak, f),
        detail: 'reason → 空字串',
      }
    },
    expect: /suppressed_corrections\[0\]\.reason 不得為空字串/,
  },
  {
    n: 39,
    name: '對帳單更正抑制缺決定人，不得用匿名例外放行',
    gate: 'verify-weekly-scorecard.mjs',
    setup() {
      const f = P('ep43/correction-display-decisions.json')
      const bak = path.join(tmp, 'ep43-correction-suppression-decider.json')
      fs.copyFileSync(f, bak)
      const record = readJson(f)
      record.suppressed_corrections[0].decided_by = ''
      writeJson(f, record)
      return {
        args: ['--episode', 'ep43'],
        restore: () => fs.copyFileSync(bak, f),
        detail: 'decided_by → 空字串',
      }
    },
    expect: /suppressed_corrections\[0\]\.decided_by 不得為空字串/,
  },
  {
    n: 38,
    name: '對帳單卡面少印更正，卻沒有任何抑制紀錄',
    gate: 'verify-weekly-scorecard.mjs',
    setup() {
      const f = P('ep43/correction-display-decisions.json')
      const bak = path.join(tmp, 'ep43-correction-suppression-missing.json')
      fs.copyFileSync(f, bak)
      fs.rmSync(f)
      return {
        args: ['--episode', 'ep43'],
        restore: () => fs.copyFileSync(bak, f),
        detail: '移除 correction-display-decisions.json，但 HTML 仍沒有更正行',
      }
    },
    expect: /揭露更正 JSON\/HTML 不一致/,
  },
  {
    n: 37,
    name: '對帳單有具名抑制紀錄時，卡面不印更正是合法呈現',
    gate: 'verify-weekly-scorecard.mjs',
    inverted: true,
    setup() {
      const html = fs.readFileSync(P('ep43/EP43-每週對帳單-2026-08-04.html'), 'utf8')
      if (html.includes('data-disclosure-correction=')) {
        throw new Error('EP43 accept witness 仍有可見更正行')
      }
      if (!fs.existsSync(P('ep43/correction-display-decisions.json'))) {
        throw new Error('EP43 accept witness 缺 correction-display-decisions.json')
      }
      return {
        args: ['--episode', 'ep43'],
        restore: () => {},
        detail: '具名決策檔存在＋HTML 無 data-disclosure-correction',
      }
    },
    expect: /本集有 1 筆更正被抑制：3231-exit-2026-07-24-correction — 奎叔/,
  },
  {
    n: 36,
    name: '對帳單空退出狀態被刪掉，不能用零列冒充有交代',
    gate: 'verify-weekly-scorecard.mjs',
    setup() {
      const f = P('ep43/EP43-每週對帳單-2026-08-04.html')
      const bak = path.join(tmp, 'ep43-empty-exit-state.html')
      fs.copyFileSync(f, bak)
      const html = fs.readFileSync(f, 'utf8')
      if (!html.includes('<div class="se">無</div>')) throw new Error('EP43 accept witness 缺 empty exit state')
      fs.writeFileSync(f, html.replace('<div class="se">無</div>', ''))
      return {
        args: ['--episode', 'ep43'],
        restore: () => fs.copyFileSync(bak, f),
        detail: '刪除 <div class="se">無</div>',
      }
    },
    expect: /empty exit state=0，應為 1/,
  },
  {
    n: 35,
    name: '對帳單雙來源 tag 的可見文字與資料不一致',
    gate: 'verify-weekly-scorecard.mjs',
    setup() {
      const f = P('ep43/EP43-每週對帳單-2026-08-04.html')
      const bak = path.join(tmp, 'ep43-source-tag.html')
      fs.copyFileSync(f, bak)
      const html = fs.readFileSync(f, 'utf8')
      const original = '<span class="source-tag">真重疊｜A級</span>'
      if (!html.includes(original)) throw new Error('EP43 accept witness 缺雙來源 tag')
      fs.writeFileSync(f, html.replace(original, '<span class="source-tag">A級</span>'))
      return {
        args: ['--episode', 'ep43'],
        restore: () => fs.copyFileSync(bak, f),
        detail: '真重疊｜A級 → A級',
      }
    },
    expect: /3231 來源 tag 的 data attribute 與可見文字不一致/,
  },
  {
    n: 27,
    name: '持倉段改過但沿用舊簽核（候選被講成已買的入口）',
    gate: 'check-holdings-signoff.mjs',
    setup() {
      const d = path.join(tmp, 'holdfix')
      fs.mkdirSync(d, { recursive: true })
      const H = '- 環球晶 6488：**研究候選，未持有**'
      const draft = (h) => `# EP99\n\n<!-- holdings:start -->\n## 持倉\n${h}\n<!-- holdings:end -->\n`
      fs.writeFileSync(path.join(d, 'draft.md'), draft(H))
      const probe = execFileSync(process.execPath, [P('tools/check-holdings-signoff.mjs'), '--dir', d, '--print-hash'], { encoding: 'utf8' })
      const sha = (probe.match(/section_sha256=([0-9a-f]{64})/) ?? [])[1]
      fs.writeFileSync(path.join(d, 'holdings-signoff.json'), JSON.stringify({
        reviewed_at: '2026-07-26 22:00:00', reviewed_by: '奎叔', section_sha256: sha,
        positions: [{ code: '6488', name: '環球晶', kind: 'research_candidate', state: 'not_held' }],
      }))
      // 簽完之後把「研究候選，未持有」改成「已買進」——最危險的那種改動
      fs.writeFileSync(path.join(d, 'draft.md'), draft('- 環球晶 6488：**已買進 2 張**'))
      return { args: ['--dir', d], restore: () => fs.rmSync(d, { recursive: true, force: true }), detail: '候選 → 已買進' }
    },
    expect: /持倉段在簽核後改過/,
    verifyArgs: ['--dir', 'HOLDINGS_GOOD'],
  },
  {
    n: 26,
    name: 'event_horizon 填一次性事件錨（檔內別處有未來日期，舊版 regex 會恆綠）',
    gate: 'check-tracking-universe.mjs',
    setup() {
      // 原本這條是「不注入，鎖住真實檔案的 stale 現況」。2026-07-29 那個現況被修掉了
      // （event_horizon 改成滾動檢查點），以真實檔案當 fixture 的寫法跟著失效——
      // 這正是「回歸鎖綁在會變的東西上」的下場，所以改成注入式，跟真實檔案狀態脫鉤。
      //
      // 注入的錯 = 舊 schema 的原病：event_horizon 填一次性事件（事件過了就永久過期）。
      // 關鍵在**檔內別處故意留一個未來日期**（變更紀錄那行）：舊版「全文所有日期都過期才報」
      // 的寫法對這種輸入會回綠 = 印出假的「我檢查過了」。新版逐檔讀，必須點名 3231。
      const f = path.join(tmp, 'stale-horizon-universe.md')
      fs.writeFileSync(f, [
        '---',
        'last_updated: 2026-07-25T10:00:00+08:00',
        'content_hash: deadbeef',
        'last_reviewed: 2026-07-25',
        'reviewed_roster_hash: deadbeef',
        'reviewed_by: 奎叔',
        '---',
        '',
        '| #   | 代碼 | 名稱   | 來源   | 主導 label | 估值法 | status | event_horizon             | 警戒 / 下車訊號 | 加入日     |',
        '| --- | ---- | ------ | ------ | ---------- | ------ | ------ | ------------------------- | --------------- | ---------- |',
        '| 1   | 2330 | 台積電 | 真重疊 | 龍頭       | PER    | 主攻   | 2026-08-10                | 外資連 5D 賣    | 2026-05-23 |',
        '| 2   | 3231 | 緯創   | 真重疊 | 便宜       | P/S    | 主攻   | 2026-06-01 NVIDIA keynote | 法人買盤中斷    | 2026-05-25 |',
        '',
        '## 變更紀錄',
        '',
        '- 2026-09-30 預計重新檢視（這個未來日期是誘餌：舊版全文掃描會因為它回綠）',
        '',
      ].join('\n'))
      return { args: ['--file', f, '--as-of', '2026-07-26'], restore: () => {}, detail: '3231 填一次性事件錨 + 檔內另有未來日期 2026-09-30' }
    },
    expect: /3231.*event_horizon.*不是檢查點日期/,
    verifyArgs: ['--file', 'FRESH_UNIVERSE', '--as-of', '2026-07-26'],
  },
  {
    n: 25,
    name: '卡上手打星期跟日期對不起來',
    gate: 'check-card-qa.mjs',
    setup() {
      const f = P('ep40/下週族群風向/EP40-下週族群風向.html')
      const bak = path.join(tmp, 'card-qa.html')
      fs.copyFileSync(f, bak)
      // 週三 canonical 是中文全形格式；直接塞一個算錯的日期戳，
      // 證明 checker 不再只認英文（2026-07-24 是星期五，不是星期一）。
      const html = fs.readFileSync(f, 'utf8')
        .replace('</body>', '<div class="card"><span>2026-07-24（星期一）</span></div></body>')
      fs.writeFileSync(f, html)
      return { args: ['ep40'], restore: () => fs.copyFileSync(bak, f), detail: '塞入 2026-07-24（星期一）' }
    },
    expect: /星期錯/,
  },
  {
    n: 23,
    name: '資料源改過但卡圖沒重做（Codex R25 點名的真 P0）',
    gate: 'check-card-source-alignment.mjs',
    setup() {
      const witness = prepareAlignmentWitness('alignment-source-drift')
      const bak = path.join(tmp, 'alignment-source.json')
      fs.copyFileSync(witness.source, bak)
      const d = readJson(witness.source)
      d._fixture_probe = 1
      writeJson(witness.source, d)
      return {
        args: [witness.rel],
        restore: () => fs.copyFileSync(bak, witness.source),
        detail: '改 hermetic witness 的 sector-board.json',
      }
    },
    expect: /資料源在出圖後變過/,
  },
  {
    n: 24,
    name: 'PNG 無損重編碼被誤報成畫面變了（誤擋也是失效）',
    gate: 'check-card-source-alignment.mjs',
    inverted: true,
    setup() {
      // 第一版用 sips 轉 TIFF 再 hash 檔案，會被 metadata 影響而誤報。
      // 改用 ffmpeg／PIL 取 RGBA 純像素才真的是 decoded output hash。
      const witness = prepareAlignmentWitness('alignment-lossless-reencode')
      const abs = witness.image
      const bak = path.join(tmp, 'rt.png')
      fs.copyFileSync(abs, bak)
      const t = path.join(tmp, 'rt.tiff')
      try {
        execFileSync('sips', ['-s', 'format', 'tiff', abs, '--out', t], { stdio: 'ignore' })
        execFileSync('sips', ['-s', 'format', 'png', t, '--out', abs], { stdio: 'ignore' })
      } catch { /* 沒 sips 就跳過重編碼，fixture 退化為 no-op */ }
      return {
        args: [witness.rel],
        restore: () => fs.copyFileSync(bak, abs),
        detail: 'hermetic png→tiff→png 無損來回',
      }
    },
    expect: /PASS/,
  },
  {
    n: 22,
    name: '卡圖重 render 後沿用舊的視覺簽核',
    gate: 'check-visual-signoff.mjs',
    setup() {
      const f = P('ep40/下週族群風向')
      const png = fs.readdirSync(f).find((x) => x.endsWith('.png'))
      const abs = path.join(f, png)
      const bak = path.join(tmp, 'card.png')
      fs.copyFileSync(abs, bak)
      const d = fs.readFileSync(abs)
      d[d.length - 1] ^= 1
      fs.writeFileSync(abs, d)
      return { args: ['ep40'], restore: () => fs.copyFileSync(bak, abs), detail: `改 ${png} 一個 byte` }
    },
    expect: /簽核後重 render 過/,
  },
  {
    n: 20,
    name: 'artifact 違反簽字 schema（root 多 _note、row 多 crosscheck）',
    gate: 'check-market-pack.mjs',
    setup() {
      // Codex R31 §E3：checker 從沒載過 market-pack.schema.json，只手動驗 required key
      // 是否存在，所以 fixture 一路飄離契約仍 PASS。契約沒被機械執行就只是一份文件。
      return { args: ['--pack', P('.tmp-fixtures/pack-schema-violation.json')], restore: () => {}, detail: 'root _note + row crosscheck' }
    },
    expect: /should NOT have additional properties/,
    verifyArgs: ['--pack', 'PACK_GOOD'],
  },
  {
    n: 21,
    name: '交叉驗來源沒宣告 → 靜默跳過（60 日校準完全沒被使用）',
    gate: 'check-market-pack.mjs',
    setup() {
      return { args: ['--pack', P('.tmp-fixtures/pack-no-evidence.json')], restore: () => {}, detail: 'source_evidence 清空' }
    },
    expect: /缺交叉驗來源/,
    verifyArgs: ['--pack', 'PACK_GOOD'],
  },
  {
    n: 29,
    name: 'flow_cross 只凍空 vwap_legs 卻冒充第二來源',
    gate: 'check-market-pack.mjs',
    setup() {
      const pack = readJson(P('.tmp-fixtures/pack-good.json'))
      const raw = JSON.stringify({ vwap_legs: {} })
      const sha = crypto.createHash('sha256').update(raw).digest('hex')
      const rawDir = P('.tmp-fixtures/raw')
      fs.mkdirSync(rawDir, { recursive: true })
      fs.writeFileSync(path.join(rawDir, `${sha}.json`), raw)
      const victim = pack.source_evidence.find((item) => item.role === 'flow_cross')
      victim.raw_sha256 = sha
      victim.endpoint = 'fixture: empty derived witness'
      const file = P('.tmp-fixtures/pack-empty-flow-cross.json')
      writeJson(file, pack)
      return { args: ['--pack', file], restore: () => {}, detail: 'vwap_legs={}' }
    },
    expect: /flow_cross 的 vwap_legs 是空的/,
    verifyArgs: ['--pack', 'PACK_GOOD'],
  },
  {
    n: 31,
    name: '某日 flow_primary 換成前一交易日 payload（hash 本身仍合法）',
    gate: 'check-market-pack.mjs',
    setup() {
      const pack = readJson(P('ep41/market-pack.json'))
      const victim = pack.source_evidence.find((item) =>
        item.role === 'flow_primary' && item.market === 'twse' && item.returned_date === '2026-07-29')
      const donor = pack.source_evidence.find((item) =>
        item.role === 'flow_primary' && item.market === 'twse' && item.returned_date === '2026-07-28')
      victim.raw_sha256 = donor.raw_sha256
      const file = P('.tmp-fixtures/pack-flow-wrong-day.json')
      writeJson(file, pack)
      return {
        args: ['--pack', file],
        restore: () => {},
        detail: '2026-07-29 TWSE flow_primary 指向 2026-07-28 raw',
      }
    },
    expect: /flow_primary raw 日期 2026-07-28 ≠ 該列日期 2026-07-29/,
    verifyArgs: ['--pack', P('ep41/market-pack.json')],
  },
  {
    n: 34,
    name: 'row 法人數字自洽但沒有綁到 flow_primary raw',
    gate: 'check-market-pack.mjs',
    setup() {
      const pack = readJson(P('ep41/market-pack.json'))
      const row = pack.rows.find((item) => item.date === '2026-07-29' && item.market === 'twse')
      const delta = 100_000_000
      row.institutional_flows.investment_trust.buy_ntd += delta
      row.institutional_flows.investment_trust.net_ntd += delta
      row.institutional_flows.three_major_total.buy_ntd += delta
      row.institutional_flows.three_major_total.net_ntd += delta
      const file = P('.tmp-fixtures/pack-flow-row-not-bound-to-raw.json')
      writeJson(file, pack)
      return {
        args: ['--pack', file],
        restore: () => {},
        detail: '投信 buy/net 與 total 同步 +1 億，所有 row identity 仍自洽',
      }
    },
    expect: /investment_trust\.buy_ntd=.*flow_primary raw 重算=.*row 沒有綁到凍結 payload/,
    verifyArgs: ['--pack', P('ep41/market-pack.json')],
  },
  {
    n: 32,
    name: 'index_cross 沿用 index_primary 同一份 raw 冒充交叉驗',
    gate: 'check-market-pack.mjs',
    setup() {
      const pack = readJson(P('ep41/market-pack.json'))
      const primary = pack.source_evidence.find((item) =>
        item.role === 'index_primary' && item.market === 'twse' && item.returned_date === '2026-07-29')
      const cross = pack.source_evidence.find((item) =>
        item.role === 'index_cross' && item.market === 'twse' && item.returned_date === '2026-07-29')
      cross.raw_sha256 = primary.raw_sha256
      const file = P('.tmp-fixtures/pack-index-self-cross.json')
      writeJson(file, pack)
      return { args: ['--pack', file], restore: () => {}, detail: 'TWSE index primary/cross hash 相同' }
    },
    expect: /index_primary 與 index_cross 共用 raw_sha256.*同一份資料比自己/,
    verifyArgs: ['--pack', P('ep41/market-pack.json')],
  },
  {
    n: 33,
    name: '四維仍 pending-checker，artifact 卻自報 overall PASS',
    gate: 'check-market-pack.mjs',
    setup() {
      const pack = readJson(P('ep41/market-pack.json'))
      pack.validation.overall = 'PASS'
      const file = P('.tmp-fixtures/pack-false-pass.json')
      writeJson(file, pack)
      return { args: ['--pack', file], restore: () => {}, detail: 'PENDING_CHECKER 改成 PASS，四維仍 pending' }
    },
    expect: /validation\.overall=PASS.*仍是 pending-checker/,
    verifyArgs: ['--pack', P('ep41/market-pack.json')],
  },
  {
    n: 17,
    name: '有第四個合格的頭卻沒宣告（漏講跟多講一樣錯）',
    gate: 'check-sector-board.mjs',
    setup() {
      return { args: ['--scan', P('.tmp-fixtures/sector-undeclared-leader.json')], restore: () => {}, detail: '機械族群 3 檔全在 TOP20 但沒進 leader_topic_ids' }
    },
    expect: /合格但沒被宣告為頭/,
    verifyArgs: ['--scan', 'SECTOR_GOOD'],
  },
  {
    n: 30,
    name: '有官方產業碼卻仍塞 catch-all，製造假的「領軍 0 個」',
    gate: 'check-sector-board.mjs',
    setup() {
      const d = readJson(P('.tmp-fixtures/sector-good.json'))
      d.scan_contract.grouping_precedence = [
        'curated_topic_taxonomy',
        'official_industry_fallback',
        'catch_all',
      ]
      d.scan_contract.official_industry_id_prefix = 'industry:'
      for (const row of d.rows) {
        const id = row.memberships.leader_topic_id
        row.memberships.leader_topic_label = id
        row.memberships.leader_topic_basis = id === '其他'
          ? 'catch_all'
          : 'curated_topic_taxonomy'
        if (id === '其他') {
          row.security.official_industry_code = ''
          row.security.official_industry_name = ''
        }
      }
      const victim = d.rows.find((row) => row.memberships.leader_topic_id === '其他')
      victim.security.official_industry_code = '26'
      victim.security.official_industry_name = '光電'
      const file = P('.tmp-fixtures/sector-industry-swallowed-by-catchall.json')
      writeJson(file, d)
      return { args: ['--scan', file], restore: () => {}, detail: `${victim.security.stock_id} 有產業 26 光電卻仍標「其他」` }
    },
    expect: /已有官方產業 26 光電\s+卻仍落 catch-all/,
    verifyArgs: ['--scan', 'SECTOR_GOOD'],
  },
  {
    n: 18,
    name: 'codes_sha256 亂填（附字串不等於證明）',
    gate: 'check-sector-board.mjs',
    setup() {
      return { args: ['--scan', P('.tmp-fixtures/sector-badhash.json')], restore: () => {}, detail: 'twse hash 填 64 個 0' }
    },
    expect: /codes_sha256 不符/,
    verifyArgs: ['--scan', 'SECTOR_GOOD'],
  },
  {
    n: 19,
    name: 'rows 用扁平欄位（實作偏離簽字的 nested 契約）',
    gate: 'check-sector-board.mjs',
    setup() {
      return { args: ['--scan', P('.tmp-fixtures/sector-flat.json')], restore: () => {}, detail: 'taxonomy_group_id / adjusted_return_pct' }
    },
    expect: /R30 簽字的契約是 nested/,
    verifyArgs: ['--scan', 'SECTOR_GOOD'],
  },
  {
    n: 14,
    name: 'actor 未公告卻沒標 data_status → 合計靜默少算（Qwen R31 §E1）',
    gate: 'check-market-pack.mjs',
    setup() {
      // 重現鏈：TPEx 沒公告自營避險 → collector 填 0/0/0 → three_major_total 的成員重算
      // identity 仍成立（0 加進去等於沒加）→ 只觸發「全為 0」CONFLICT → 操作者合理裁決
      // 「當日未公告」→ gate 放行，合計卻少了 −114.3 億賣超。
      return { args: ['--pack', P('.tmp-fixtures/pack-hedge-missing.json')], restore: () => {}, detail: '自營避險填 0 但標 published' }
    },
    expect: /data_status=published 但 buy\/sell\/net 全為 0/,
    verifyArgs: ['--pack', 'PACK_GOOD'],
  },
  {
    n: 15,
    name: '指數兩源衝突被 ADJUDICATED 放行（Codex R31 §E2）',
    gate: 'check-market-pack.mjs',
    setup() {
      // 原本 adjudicated 是單一布林，把指數衝突也一起放行，
      // 跟訊息裡寫的「指數不可 override」自相矛盾。
      return { args: ['--pack', P('.tmp-fixtures/pack-index-conflict.json')], restore: () => {}, detail: '指數差 0.5 點 + 已填裁決' }
    },
    expect: /不可 override/,
    verifyArgs: ['--pack', 'PACK_GOOD'],
  },
  {
    n: 16,
    name: 'foreign_dealer 合法全零被誤擋（gate 每兩天叫一次狼）',
    gate: 'check-market-pack.mjs',
    inverted: true,
    setup() {
      // 實測 60 日 BFI82U：外資自營商有 50% 的交易日 buy=sell=0，那是合法常態。
      // 對它報 CONFLICT 會讓操作者學會無腦裁決，gate 就變裝飾品。
      const file = prepareMarketPackWitness(
        P('.tmp-fixtures/pack-fdealer-zero.json'),
        'pack-fdealer-zero-runtime.json',
      )
      return { args: ['--pack', file], restore: () => {}, detail: '外資自營商 0/0/0' }
    },
    expect: /PASS/,
  },
  {
    n: 1,
    name: 'MI_INDEX「全證券」欄當股票廣度（EP36 事故）',
    gate: 'check-market-pack.mjs',
    setup() {
      // 2026-07-24(Fri) TWSE 官方數字：股票欄 333/645/87/15/0＝1,080；
      // 全證券欄（含權證、ETF、受益證券）是 3,061/7,805/508。
      return { args: ['--pack', P('.tmp-fixtures/pack-allsec.json')], restore: () => {}, detail: '漲跌平換成全證券欄' }
    },
    expect: /五桶加總.*≠ universe_count/,
    verifyArgs: ['--pack', 'PACK_GOOD'],
  },
  {
    n: 2,
    name: 'buy 2600 億 + sell 2400 億 = 5000 億冒充淨額',
    gate: 'check-market-pack.mjs',
    setup() {
      return { args: ['--pack', P('.tmp-fixtures/pack-buysell.json')], restore: () => {}, detail: 'foreign net 填成 buy+sell' }
    },
    expect: /net .* ≠ buy .* − sell|\|net\| .* > max\(buy, sell\)/,
    verifyArgs: ['--pack', 'PACK_GOOD'],
  },
  {
    n: 3,
    name: '池內 10 檔冒充「全市場領軍」（數字全對、scope 錯）',
    gate: 'check-sector-board.mjs',
    setup() {
      // 關鍵：這 10 檔的漲幅**完全正確**（跟 good scan 的同一批數字）。
      // 錯的只有 candidate_source 與母體範圍。EP39 就是這樣：數字對、scope 錯，
      // 聽眾聽到「全市場領軍」實際是「池內領軍」。
      const f = P('.tmp-fixtures/sector-pool10.json')
      refreshSectorDisplayWitness(f)
      return { args: ['--scan', f], restore: () => {}, detail: '只留 10 檔＋來源標 tracking_pool' }
    },
    expect: /candidate_source=tracking_pool|池內冒充全市場/,
    verifyArgs: ['--scan', 'SECTOR_GOOD'],
  },
  {
    n: 28,
    name: '單日全市場母體只差 1 檔也不得放行',
    gate: 'check-sector-board.mjs',
    setup() {
      // 這是 7689 事故的最小回歸：scan 本身完全合法，只讓 market-pack 的
      // TWSE 同日母體多 1 檔。若有人把 exact equality 放寬成 <= 或容忍差 1，
      // 這條就會直接轉紅。
      const source = P('.tmp-fixtures/sector-good.json')
      const scanFile = P('.tmp-fixtures/sector-delta-one.json')
      const packFile = P('.tmp-fixtures/sector-delta-one-pack.json')
      const scan = refreshSectorDisplayWitness(source)
      writeJson(scanFile, scan)
      writeJson(packFile, {
        rows: ['twse', 'tpex'].map((market) => ({
          date: scan.window.as_of,
          market,
          breadth: {
            universe_count: scan.universe[market].endpoint_count + (market === 'twse' ? 1 : 0),
          },
        })),
      })
      return {
        args: ['--scan', scanFile, '--market-pack', packFile],
        restore: () => {},
        detail: 'TWSE market-pack universe_count = scan endpoint_count + 1',
      }
    },
    expect: /單日窗下 endpoint_count .*必須 === market-pack universe_count/,
    verifyArgs: ['--scan', 'SECTOR_GOOD'],
  },
  {
    n: 13,
    name: '族群榜 rows 代號重複（排名會被靜默覆蓋）',
    gate: 'check-sector-board.mjs',
    setup() {
      return { args: ['--scan', P('.tmp-fixtures/sector-dup.json')], restore: () => {}, detail: '同一檔收兩次' }
    },
    expect: /代號 \d+ 重複/,
    verifyArgs: ['--scan', 'SECTOR_GOOD'],
  },
  {
    n: 4,
    name: '環球晶 6488 除息 5.7（2026-07-28(Tue)）落在 MA20 窗內卻沒還原',
    gate: 'check-ma20-coverage.mjs',
    setup() {
      // 自帶可重播的官方 success receipt；否則歷史 EP40 缺新 source manifest，
      // 只會先被來源 gate 擋住，沒有真的觀察到「漏還原」這個動態 claim。
      const dir = P('.tmp-fixtures/ma20-official-calendar')
      fs.rmSync(dir, { recursive: true, force: true })
      fs.mkdirSync(dir, { recursive: true })
      const twse = path.join(dir, 'twse.json')
      const tpex = path.join(dir, 'tpex.json')
      const ledger = path.join(dir, 'ledger.json')
      const badScan = path.join(dir, 'bad-scan.json')
      const goodScan = path.join(dir, 'good-scan.json')
      writeJson(twse, {
        stat: '很抱歉，沒有符合條件的資料!',
        strDate: '20260727',
        endDate: '20260728',
        data: [],
      })
      writeJson(tpex, [])
      writeJson(ledger, {
        covered_from: '2026-07-27',
        covered_to: '2026-07-28',
        gaps: [],
        windows: [{ from: '2026-07-27', to: '2026-07-28', source: 'negative-fixture-success-window' }],
        events: {
          6488: [{
            date: '2026-07-28', cash: 5.7, stock_ratio: 0,
            sub_ratio: 0, sub_price: 0, kind: '除息', source: 'negative-fixture',
          }],
        },
      })
      const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
      const node = (events) => ({
        stock_id: '6488', name: '環球晶', market: '上櫃',
        price: {
          ma20: 100, end_close: 101, ma20_adjust_verified: true,
          ma20_dates: ['2026-07-27(Mon)', '2026-07-28(Tue)'],
          ma20_dividends_in_window: events,
        },
      })
      const scan = (events) => ({
        metadata: {
          corporate_action_coverage: {
            requested_from: '2026-07-27', requested_to: '2026-07-28',
            tpex_live_from: null, tpex_live_to: null,
            tpex_ledger_from: '2026-07-27', tpex_ledger_to: '2026-07-28',
          },
        },
        sources: [{
          source: 'TWSE historical ex-right/ex-dividend',
          url: 'https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=20260727&endDate=20260728&response=json',
          cache: twse,
          sha256: sha256(twse),
        }, {
          source: 'TPEx ex-right/ex-dividend',
          url: 'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost',
          cache: tpex,
          sha256: sha256(tpex),
        }],
        rows: [node(events)],
      })
      writeJson(badScan, scan([]))
      writeJson(goodScan, scan([{
        date: '2026-07-28(Tue)', cash: 5.7, stock_ratio: 0, sub_ratio: 0, sub_price: 0,
      }]))
      return {
        args: ['ep99', '--scan', badScan, '--calendar', ledger],
        restore: () => {},
        detail: '官方 receipt 成功，但 scan 刪掉 6488 事件',
      }
    },
    expect: /漏還原.*6488|6488.*2026-07-28\(Tue\)/s,
    verifyArgs: [
      'ep99',
      '--scan', P('.tmp-fixtures/ma20-official-calendar/good-scan.json'),
      '--calendar', P('.tmp-fixtures/ma20-official-calendar/ledger.json'),
    ],
  },
  {
    n: 5,
    name: '從計分母體刪掉一檔已公開 call（並同步改 strip 讓它自洽）',
    gate: 'check-scoring-population.mjs',
    setup() {
      const f = P('ep40/scoring-population.json')
      const bak = path.join(tmp, 'pop.json')
      fs.copyFileSync(f, bak)
      const p = readJson(f)
      const victim = p.items[2]
      p.items = p.items.filter((_, i) => i !== 2)
      p.expected_strip[victim.verdict] -= 1
      writeJson(f, p)
      return { args: ['ep40/scoring-population.json'], restore: () => fs.copyFileSync(bak, f), detail: `刪 ${victim.stock}` }
    },
    expect: /母體缺漏/,
  },
  {
    n: 6,
    name: '塞一檔未公開的 call 進計分母體',
    gate: 'check-scoring-population.mjs',
    setup() {
      const f = P('ep40/scoring-population.json')
      const bak = path.join(tmp, 'pop6.json')
      fs.copyFileSync(f, bak)
      const p = readJson(f)
      p.items.push({ id: 'fixture-injected', stock: '台積電 2330', verdict: '中', card_evidence: p.items[0].card_evidence })
      p.expected_strip['中'] += 1
      writeJson(f, p)
      return { args: ['ep40/scoring-population.json'], restore: () => fs.copyFileSync(bak, f), detail: '塞入台積電 2330' }
    },
    expect: /母體灌水|未同時以名稱/,
  },
  {
    n: 7,
    name: 'freeze 後改卡 HTML（只加一個空白）',
    gate: 'verify-published-calls.mjs',
    setup() {
      const f = P('ep40/下週族群風向/EP40-下週族群風向.html')
      const bak = path.join(tmp, 'card.html')
      fs.copyFileSync(f, bak)
      fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('華南金', '華南金 '))
      return { args: ['ep40'], restore: () => fs.copyFileSync(bak, f), detail: '加一個空白' }
    },
    expect: /指紋不符|sha/i,
  },
  {
    n: 8,
    name: '觀察窗填成週二到週六',
    gate: 'check-roster-coverage.mjs',
    setup() {
      const f = P('data/forecast-roster.json')
      const bak = path.join(tmp, 'roster.json')
      fs.copyFileSync(f, bak)
      const r = readJson(f)
      for (const ep of r.episodes) if (ep.episode === 'EP40') ep.window = '2026-07-28~2026-08-01'
      writeJson(f, r)
      return { args: [], restore: () => fs.copyFileSync(bak, f), detail: 'EP40 → 週二~週六' }
    },
    expect: /不是週一到週五/,
  },
  {
    n: 12,
    name: '只有上市沒有上櫃的 pack 冒充「全市場」',
    gate: 'check-market-pack.mjs',
    setup() {
      return { args: ['--pack', P('.tmp-fixtures/pack-twse-only.json')], restore: () => {}, detail: '刪掉 tpex 那一列' }
    },
    // Codex R30 §2：breadth.universe_count 是 per-row per-market，不是天然的兩市錨。
    // 沒有這條，只有上市的 pack 也會通過，下游卻拿它當「全市場」，整個上櫃漏掉沒人知道。
    expect: /缺 tpex 那一列/,
    verifyArgs: ['--pack', 'PACK_GOOD'],
  },
  {
    n: 11,
    name: '外資 gross leg 差 100 億（全域 floor 會放行，per-actor floor 才擋得住）',
    gate: 'check-market-pack.mjs',
    setup() {
      return { args: ['--pack', P('.tmp-fixtures/pack-flowdiff.json')], restore: () => {}, detail: '外資 buy leg 兩源差 100 億' }
    },
    // 60 日校準：外資 buy floor 31.03 億、自營避險 sell floor 125.79 億。
    // 若 checker 用全域最大值當 floor，這條 100 億的差會被自營避險的容忍吃掉。
    expect: /foreign_ex_dealer\.buy.*容忍 31/,
    verifyArgs: ['--pack', 'PACK_GOOD'],
  },
  {
    n: 10,
    name: '錄音後偷改稿（聲音是 vN-1、稿變 vN）',
    gate: 'bind-recording.mjs',
    setup() {
      const f = P('ep39/draft.md')
      const bak = path.join(tmp, 'draft39.md')
      fs.copyFileSync(f, bak)
      fs.appendFileSync(f, '\n（fixture 注入的改動）\n')
      return { args: ['ep39', '--verify'], restore: () => fs.copyFileSync(bak, f), detail: '綁定後在稿尾加一行' }
    },
    expect: /漂走|內容改過/,
  },
  {
    n: 9,
    name: '只有 local seal 沒有公開 receipt',
    gate: 'verify-publication.mjs',
    setup() { return { args: ['ep40'], restore: () => {} } },
    expect: /沒有網址|local_seal/,
  },
]

let pass = 0
let fail = 0
let pending = 0
console.log('=== negative fixture 套件（gate 擋不擋得住已知錯輸入）===\n')

for (const fx of FIXTURES) {
  if (only && fx.n !== only) continue
  if (fx.pending) {
    console.log(`⏳ #${fx.n} ${fx.name}`)
    console.log(`   ${fx.gate}`)
    console.log(`   ${fx.why}\n`)
    pending += 1
    continue
  }
  const { args, restore, detail } = fx.setup()
  const r = runGate(fx.gate, args)
  const named = fx.expect.test(r.out)
  // inverted：這條驗的是「合法輸入不被誤擋」，期望 exit 0。
  // 誤擋跟漏擋一樣是 gate 失效——每兩天叫一次狼，操作者就學會無腦裁決。
  const blocked = fx.inverted ? r.code === 0 : r.code !== 0
  restore()

  // 還原後必須回綠，否則 fixture 本身把環境弄髒了。
  // #1/#2 用的是獨立的壞 pack 檔（沒有動到 repo 狀態），所以回綠要驗正常 pack。
  const verifyArgs = fx.verifyArgs
    ? fx.verifyArgs.map((a) => (a === 'HOLDINGS_GOOD' ? (() => {
        // accept witness：正確簽核的持倉段，證明 gate 不是無條件紅
        const d = path.join(tmp, 'holdgood')
        fs.mkdirSync(d, { recursive: true })
        const H = '- 環球晶 6488：**研究候選，未持有**'
        fs.writeFileSync(path.join(d, 'draft.md'), `# EP99\n\n<!-- holdings:start -->\n## 持倉\n${H}\n<!-- holdings:end -->\n`)
        const probe = execFileSync(process.execPath, [P('tools/check-holdings-signoff.mjs'), '--dir', d, '--print-hash'], { encoding: 'utf8' })
        fs.writeFileSync(path.join(d, 'holdings-signoff.json'), JSON.stringify({
          reviewed_at: '2026-07-26 22:00:00', reviewed_by: '奎叔',
          section_sha256: (probe.match(/section_sha256=([0-9a-f]{64})/) ?? [])[1],
          positions: [{ code: '6488', name: '環球晶', kind: 'research_candidate', state: 'not_held' }],
        }))
        return d
      })() : a === 'FRESH_UNIVERSE' ? (() => {
        // accept witness：合法的新鮮 universe，證明 gate 不是無條件紅
        const f = path.join(tmp, 'fresh-universe.md')
        // gate 改成看 last_reviewed 之後，accept witness 也要有檢視紀錄——
        // 否則「合法輸入」自己就不合法，回綠那步會假性失敗
        // gate 改成逐檔讀 event_horizon 之後，accept witness 也要有真的 roster 列，
        // 否則「合法輸入」會踩到「讀不到任何資料列」那條，回綠那步假性失敗。
        fs.writeFileSync(f, [
          '---',
          'last_updated: 2026-07-25T10:00:00+08:00',
          'content_hash: deadbeef',
          'last_reviewed: 2026-07-25',
          'reviewed_roster_hash: deadbeef',
          'reviewed_by: 奎叔',
          '---',
          '',
          '| #   | 代碼 | 名稱   | 來源   | 主導 label | 估值法 | status | event_horizon | 警戒 / 下車訊號 | 加入日     |',
          '| --- | ---- | ------ | ------ | ---------- | ------ | ------ | ------------- | --------------- | ---------- |',
          '| 1   | 2330 | 台積電 | 真重疊 | 龍頭       | PER    | 主攻   | 2026-08-10    | 外資連 5D 賣    | 2026-05-23 |',
          '',
        ].join('\n'))
        return f
      })() : a === 'PACK_GOOD'
        ? prepareMarketPackWitness(P('.tmp-fixtures/pack-good.json'))
        : a === 'SECTOR_GOOD' ? (() => {
            const f = P('.tmp-fixtures/sector-good.json')
            refreshSectorDisplayWitness(f)
            return f
          })() : a))
    : (fx.n === 4 ? ['ep40'] : args)
  const after = runGate(fx.gate, verifyArgs)
  const restored = fx.n === 9 || fx.inverted ? true : after.code === 0

  const ok = blocked && named && restored
  console.log(`${ok ? '✅' : '❌'} #${fx.n} ${fx.name}`)
  console.log(`   gate=${fx.gate}${detail ? `｜注入：${detail}` : ''}`)
  console.log(`   ${fx.inverted ? '不誤擋' : '擋住'}=${blocked ? `是 (exit ${r.code})` : '否 ⚠'}｜有點名=${named ? '是' : '否 ⚠'}｜還原後回綠=${restored ? '是' : '否 ⚠'}`)
  if (!ok) {
    console.log(`   gate 輸出前 3 行：`)
    for (const line of r.out.split('\n').slice(0, 3)) console.log(`     ${line}`)
  }
  console.log('')
  if (ok) pass += 1
  else fail += 1
}

console.log(`=== ${pass} 通過｜${fail} 失敗｜${pending} 待建 gate ===`)
if (fail) {
  console.error('\nFAIL: 有 gate 擋不住已知錯輸入 — 那支 gate 是裝飾品')
  process.exit(1)
}
if (pending) {
  console.log('\n待建的 gate 沒建起來之前，「流程已驗證」這句話不成立。')
}
process.exit(0)
