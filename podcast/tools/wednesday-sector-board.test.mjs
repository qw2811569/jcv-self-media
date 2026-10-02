import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { inspectWednesdayFixedUnits, isSectorBoardCue } from './lib/wednesday-sector-board.mjs'
import { recordingProjection } from './lib/notion-recording-delivery.mjs'
import { checkWritingOutput } from './check-cowork-staged.mjs'
import { checkRecordingReady } from './check-recording-ready.mjs'

const TYPES = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'episode-types.json'), 'utf8')).types
const contract = (episode = 61, slotType = 'wed') => ({ slotType, episode, episodeArg: `ep${episode}`, type: TYPES[slotType] })
// EP59 當期正式榜（ep59/sector-board.json 的 board.strong_row_ids／weak_row_ids 名稱，逐字）。
const EP59_BOARD = {
  strong: ['柏騰', '巨有科技', '裕慶-KY', '安可', '晶心科', '美亞', '雷科'],
  weak: ['雙鴻', '倉和', '統新'],
  path: 'fixture:ep59/sector-board.json',
}
// EP59 staged 口播稿第 3–44 行逐字節錄（sha256 575bc8c9…，錄前最後 staged 版 c2d6ac2e…）。
// 用真稿當「正常可過」的證據；只換測試集號，內容一字不改。
const EP59_SEGMENT_ONE = `## 第一段｜大盤週報＋本週族群榜

大家好，歡迎收聽韭菜之聲，我是奎叔。

緯創今天收一百八十四塊半，跟上禮拜四收盤一模一樣，兩天繞一圈回到原點。聯茂同一段時間又漲了快百分之五，從九月中算起，已經漲了兩成六。同一筆AI伺服器的錢，我研究的第一順位，這禮拜從聯茂換成了緯創。可是研究換人，這四檔現股的新資金還不動。為什麼？今天就算這一題。

先來看大盤週報。

這禮拜只有兩個交易日。上禮拜五跟這禮拜一休市，所以我比的是上禮拜四收盤，到今天禮拜三收盤。

加權兩天幾乎沒動，小跌零點二趴。櫃買反而小漲一趴。全市場的股票，漲的一千一百多檔，跌的六百多檔，六成在漲。

指數不動，六成股票在漲，那賣的人到底在賣什麼？

上市外資兩天加起來，賣超大約三百三十億。聽起來很大。可是拆開看，光是聯發科一檔，照外資賣的張數跟當天股價去換算，就差不多兩百八十億。聯發科兩天跌了快百分之七。

反過來，記憶體五檔，旺宏、華邦電、南亞科、力積電、鈺創，同樣照張數換算，外資兩天買超兩百二十億上下。投信在上市這邊，兩天也是站在買方。

記憶體今天收盤後還有一個新消息。經濟日報引述研究機構集邦，第四季一般型DRAM的合約價，預估比第三季再漲一成到一成五，但漲勢在放緩。這是收盤後才出來的機構預估，還不是實際成交價；明天開盤外資怎麼接，才是記憶體的下一關。

所以外資這兩天的賣，大半壓在一檔權值上，另一邊在電子股裡面換手。外資總額是負的，我不拿這個負號，替整個電子業降級。

這也回到上禮拜五留下的條件。十年期美債殖利率如果還收在百分之五點一以上，外資又在九月二十九、三十號連兩天賣超，那些已經提前在買未來故事的股票，適度減碼會比較舒服。結果利率那一半成立，十年期還在五點二上面；外資那一半沒有，禮拜二賣，今天就轉成買超。條件沒有觸發，禮拜五再正式對帳。

接著是本週族群榜。

先講股票。兩天漲兩成的股票有十幾檔，量最大的是這兩檔：上市這邊，做處理器設計授權的晶心科；上櫃這邊，雷科，兩檔各成交三十億上下。弱的那一邊，上市就是聯發科；上櫃是做散熱的雙鴻，兩天跌了一成。

再收斂成族群。這禮拜有兩個不同方向的數字，站在同一件事上。

第一個是資金：外資的錢，從聯發科出來，進了記憶體。第二個是廣度：記憶體五檔全部上漲，中間那一檔漲了四趴半，全市場的中間值只有半趴；整個市場，也是六成股票在漲。

所以這禮拜族群榜，我給一個字：換。外資在電子股裡面換手，權值被賣，記憶體被買，中小型股的價格往外擴散。

揭露一下，華邦電是我九月二十一號買進的股票。

能講多滿？記憶體是資金講得滿，價格要保守。五檔漲幅都在五趴以內，這兩天漲幅最強的前四十名裡，一檔記憶體都沒有。光電跟鋼鐵是漲的家數多，光電八成股票上漲，可是投信在光電反而賣了十幾億，法人沒跟，我只講到保守。半導體跟電子零組件，也都是漲的家數多、外資在賣：半導體主要是聯發科被重賣；電子零組件那邊，外資另外賣了兩百多億。兩邊都是價格跟法人分裂，我都不升格。

到禮拜五，我看兩件事。第一，記憶體五檔的外資買超能不能延續；轉成賣超，換這個字就退回來，只剩價格擴散。第二，聯發科的外資賣壓有沒有停；如果擴散到台積電以外的其他權值股，那就是外資在收縮風險，我會改判。

那權值被賣的這兩天，AI伺服器這條鏈上，研究的順位怎麼變？

`
const REST = '\n## 第二段｜每週對帳單與追蹤清單：聯茂讓位給緯創了？\n\n先對每週對帳單，這一份算到昨天禮拜二收盤。\n\n## 第三段｜持倉動作\n\n最後講一下我這週的動作。\n'
const script = (segmentOne = EP59_SEGMENT_ONE, rest = REST) => `# EP.61｜測試\n\n${segmentOne}${rest}`
const withoutSectorBoard = () => {
  const lines = EP59_SEGMENT_ONE.split('\n')
  const start = lines.findIndex(line => line.trim() === '接著是本週族群榜。')
  assert.ok(start > 0, 'fixture 必須真的含族群榜起點句，mutant 才有意義')
  return lines.slice(0, start).join('\n') + '\n'
}
const run = (text, options = {}) => inspectWednesdayFixedUnits({ script: text, contract: options.contract ?? contract(), board: options.board ?? EP59_BOARD })

test('EP59 真稿節錄：族群榜獨立段、強弱代表與當期數據都在正文，毫秒級通過', () => {
  const started = performance.now()
  const result = run(script())
  const elapsed = performance.now() - started
  assert.deepEqual(result.issues, [])
  assert.equal(result.section.cue, '接著是本週族群榜。')
  assert.deepEqual(result.section.strong_named, ['晶心科', '雷科'])
  assert.deepEqual(result.section.weak_named, ['雙鴻'])
  assert.ok(result.section.data_expressions.length >= 2)
  assert.ok(elapsed < 50, `gate 應為毫秒級，實測 ${elapsed.toFixed(2)}ms`)
})

test('只有 H2 標題寫「本週族群榜」、正文沒有榜：必紅（EP59 漏洞）', () => {
  const titleOnly = script(withoutSectorBoard())
  assert.match(titleOnly, /## 第一段｜大盤週報＋本週族群榜/u, '標題仍在，才證明標題不再被當內容')
  const result = run(titleOnly)
  assert.equal(result.issues.length, 1)
  assert.match(result.issues[0], /第一段正文缺「本週族群榜」獨立段落：段落標題不算內容/u)
})

test('有起點句但正文缺正式榜強／弱代表或當期數據：逐項紅；明說沒有主軸可免數據門檻', () => {
  const head = withoutSectorBoard()
  const noNames = run(script(`${head}接著是本週族群榜。\n\n這禮拜漲的股票有兩成，成交三十億上下，大家都在換手。\n`))
  assert.ok(noNames.issues.some(issue => /沒點到正式榜強勢代表/u.test(issue)))
  assert.ok(noNames.issues.some(issue => /沒點到正式榜弱勢代表/u.test(issue)))
  const noData = run(script(`${head}接著是本週族群榜。\n\n強的是晶心科，弱的是雙鴻，資金在換手。\n`))
  assert.deepEqual(noData.issues, ['本週族群榜正文只有 0 個當期數據；至少兩個，或明說這週沒有主軸'])
  const noAxis = run(script(`${head}接著是本週族群榜。\n\n個股強的是晶心科，弱的是雙鴻；兩個數據維度對不起來，這週沒有主軸。\n`))
  assert.deepEqual(noAxis.issues, [])
  assert.equal(noAxis.section.no_axis_statement, true)
})

test('起點寫在 HTML 註解或只有起點沒有正文都不算；缺正式榜 fail closed', () => {
  const head = withoutSectorBoard()
  const hidden = run(script(`${head}<!-- 接著是本週族群榜。 -->\n晶心科漲兩成，雙鴻跌一成。\n`))
  assert.match(hidden.issues.join('\n'), /第一段正文缺「本週族群榜」獨立段落/u)
  const empty = run(script(`${head}接著是本週族群榜。\n`))
  assert.ok(empty.issues.includes('本週族群榜只有起點沒有口播正文'))
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sector-board-missing-'))
  try {
    const missing = inspectWednesdayFixedUnits({ script: script(), contract: contract(), podcastDir: root })
    assert.match(missing.issues.join('\n'), /ep61\/sector-board\.json 無法讀取/u)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('第二段每週對帳單只在段落標題、正文沒講：必紅', () => {
  const rest = '\n## 第二段｜每週對帳單與追蹤清單\n\n這週主題是組裝廠。\n\n## 第三段｜持倉動作\n\n沒有交易。\n'
  const result = run(script(EP59_SEGMENT_ONE, rest))
  assert.deepEqual(result.issues, ['第二段正文缺週三固定單元「每週對帳單」；段落標題不算內容'])
})

test('gate 認可的起點在 EP60+ 錄音頁一定是 heading；下一層 Markdown 標題也可當起點', () => {
  const title = '## 推薦標題\nEP.61｜測試\n\n## 節目描述\n摘要'
  const projection = recordingProjection(script(), title)
  assert.equal(projection.layout_version, 2)
  assert.deepEqual(projection.blocks.find(block => block.text === '接著是本週族群榜。'), { text: '接著是本週族群榜。', type: 'heading_3' })
  const headingCue = script(`${withoutSectorBoard()}### 本週族群榜\n\n量最大的強勢股是晶心科，兩天漲兩成；弱的是雙鴻，跌一成。\n`)
  assert.deepEqual(run(headingCue).issues, [])
  assert.equal(recordingProjection(headingCue, title).blocks.find(block => block.text === '本週族群榜')?.type, 'heading_3')
  // 起點判準是同一支函式：長句不會被 gate 當起點，也不會在 Notion 變成 heading。
  assert.equal(isSectorBoardCue('接著看本週族群榜。'), true)
  assert.equal(isSectorBoardCue('本週族群榜我們先看股票，窗口是上週四收盤到今天。'), false)
})

test('EP59 以前與週五不套這條正文 gate，已錄集不追溯改判', () => {
  const titleOnly = script(withoutSectorBoard())
  assert.equal(run(titleOnly, { contract: contract(59) }).applicable, false)
  assert.equal(run(titleOnly, { contract: contract(60, 'fri') }).applicable, false)
})

function writeEpisodeRoot(root, draft) {
  const write = (relative, value) => {
    fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true })
    fs.writeFileSync(path.join(root, relative), typeof value === 'string' ? value : JSON.stringify(value))
  }
  write('tools/episode-types.json', fs.readFileSync(path.join(import.meta.dirname, 'episode-types.json'), 'utf8'))
  write('episode-registry.json', { schema_version: 1, active_episode: 'ep61', episodes: {
    ep61: { episode: 61, air_date: '2026-10-07', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep60', status: 'in_production', exception: null },
  } })
  const rows = [...EP59_BOARD.strong, ...EP59_BOARD.weak].map((name, index) => ({ security: { stock_id: String(9000 + index), name } }))
  write('ep61/sector-board.json', { schema_version: 'sector-board/v1', board: {
    strong_row_ids: rows.slice(0, EP59_BOARD.strong.length).map(row => row.security.stock_id),
    weak_row_ids: rows.slice(EP59_BOARD.strong.length).map(row => row.security.stock_id),
  }, rows })
  write('ep61/draft.md', draft)
}

test('寫稿驗收與錄前 gate 都呼叫同一支正文檢查：真稿不報族群榜，只有標題必紅', t => {
  for (const [label, draft, bad] of [['real', script(), false], ['title-only', script(withoutSectorBoard()), true]]) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `sector-board-${label}-`))
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    writeEpisodeRoot(root, draft)
    const writing = checkWritingOutput(root, { episode: 'ep61' }, draft).join('\n')
    const recording = checkRecordingReady({ episodeArg: 'ep61', podcastDir: root }).issues.join('\n')
    for (const [surface, text] of [['writing', writing], ['recording', recording]]) {
      if (bad) assert.match(text, /第一段正文缺「本週族群榜」獨立段落/u, `${surface} 必須擋只有標題的稿`)
      else assert.doesNotMatch(text, /本週族群榜|每週對帳單/u, `${surface} 不得誤擋真稿：${text}`)
    }
  }
})

test('週三正式族群榜讀不到是輸入問題：正文沒有族群榜段落時也要列出，並留在 issues 給舊呼叫端', () => {
  const missing = { error: '本週族群榜正式榜讀不到（ep61/sector-board.json）' }
  const noSection = '## 第一段｜大盤週報\n大盤這週漲。\n## 第二段｜每週對帳單\n每週對帳單。\n## 第三段｜持倉\n沒有交易。\n'
  const result = inspectWednesdayFixedUnits({ script: noSection, contract: contract(), podcastDir: '/nonexistent', board: missing })
  assert.deepEqual(result.inputIssues, [missing.error])
  assert.ok(result.issues.includes(missing.error))
  const early = inspectWednesdayFixedUnits({ script: '', contract: contract(), podcastDir: '/nonexistent', board: missing })
  assert.deepEqual(early.inputIssues, [missing.error], '標題找不到而提早回傳時也要帶出輸入問題')
  const ok = inspectWednesdayFixedUnits({ script: noSection, contract: contract(), podcastDir: '/nonexistent', board: { strong: ['台積電'], weak: ['鴻海'] } })
  assert.deepEqual(ok.inputIssues, [])
})
