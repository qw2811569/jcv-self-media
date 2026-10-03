import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { fridayInputReadiness, inspectFridayFixedUnits } from './friday-fixed-units.mjs'

const contract = {
  slotType: 'fri',
  episode: 61,
  episodeArg: 'ep61',
  registry: { air_date: '2026-10-09' },
  type: {
    segment_roles: [
      { n: 1, heading_lint_any_of: ['大盤週報'] },
      { n: 2, heading_lint_any_of: ['開獎'] },
      { n: 3, heading_lint_any_of: ['持倉'] },
    ],
  },
}

const inputs = {
  priorFriday: 'ep60',
  calls: [{ name: '光頡' }, { name: '臻鼎-KY' }],
  events: [{ event_id: 'sep-revenue-20261010', stance: '九月營收守線' }],
  previews: [{ section: 'preview', event_id: 'us-jobs-20261002', headline: '就業報告' }, { section: 'review', event_id: 'old' }],
  biaotai: {
    episode_contract: { episode: 'ep61' },
    market_calendar: { selection_slot_date: '2026-10-09' },
    main_ranking: [{ stock_id: '2379', name: '瑞昱' }], expressed_ranking: [], flow_out_ranking: [{ stock_id: '8016', name: '矽創' }], divergence_ranking: [],
  },
}

const good = `# EP.61
## 第一段｜大盤週報：錢往零組件跑
這週加權漲 1.2%，上櫃漲 2%。
下週要盯什麼？10 月 13 日台積電法說；9 月營收 10 月 12 日前公布完；除權息沒有大型權值股；美國 CPI 週三公布。
## 第二段｜開獎與下週預判
光頡上週模型叫你避開，結果漲了 5%。臻鼎這週跌 2%。
<!-- event-review:sep-revenue-20261010 -->
九月營收出來了，欣興守住一百七十億，南電掉到線下面。
<!-- weekly-preview:us-jobs-20261002 -->
就業報告比預期熱，十年期公債殖利率又往上走了一點。
換下週的預判：誰先表態。第一格瑞昱。
## 第三段｜持倉動作
這週沒有新交易。
`

test('完整週五稿 PASS', () => {
  const result = inspectFridayFixedUnits({ script: good, contract, podcastDir: '/nonexistent', inputs })
  assert.deepEqual(result.issues, [])
})

test('EP60 以前與週三不套用', () => {
  assert.equal(inspectFridayFixedUnits({ script: '', contract: { ...contract, episode: 60 }, podcastDir: '/x', inputs }).applicable, false)
  assert.equal(inspectFridayFixedUnits({ script: '', contract: { ...contract, slotType: 'wed' }, podcastDir: '/x', inputs }).applicable, false)
})

const cases = [
  ['逐日流水帳', (s) => s.replace('這週加權漲 1.2%，上櫃漲 2%。', '- 週二跌 300 點\n- 週三漲 200 點\n- 週四漲 400 點'), /逐日流水帳/u],
  ['禮拜開頭也算', (s) => s.replace('這週加權漲 1.2%，上櫃漲 2%。', '禮拜一大跌。\n禮拜二反彈。\n禮拜三再漲。'), /逐日流水帳/u],
  ['缺行事曆', (s) => s.replace('下週要盯什麼？10 月 13 日台積電法說；9 月營收 10 月 12 日前公布完；除權息沒有大型權值股；美國 CPI 週三公布。', '就這樣。'), /下週行事曆/u],
  ['行事曆漏一類（除權息沒交代）', (s) => s.replace('除權息沒有大型權值股；', ''), /沒交代：除權息/u],
  ['同一段逐日流水帳', (s) => s.replace('這週加權漲 1.2%，上櫃漲 2%。', '週二跌了 300 點，週三反彈 200 點，週四再漲 400 點。'), /逐日流水帳/u],
  ['行事曆日期不算流水帳', (s) => s.replace('美國 CPI 週三公布。', '美國 CPI 週三公布；10 月 6 日週二下午兩點半法說，10 月 8 日週四凌晨會議紀錄，週一到週四都開盤。'), null],
  ['marker 在第一段', (s) => s.replace('<!-- event-review:sep-revenue-20261010 -->\n九月營收出來了，欣興守住一百七十億，南電掉到線下面。\n', '').replace('這週加權漲 1.2%', '<!-- event-review:sep-revenue-20261010 -->\n九月營收出來了，欣興守住一百七十億，南電掉到線下面。\n這週加權漲 1.2%'), /不在第二段/u],
  // 連續 marker 共用後面同一塊口播（同一段講兩件事）；marker 後直接接下一段標題才算沒講。
  ['marker 後面直接接下一段', (s) => s.replace('就業報告比預期熱，十年期公債殖利率又往上走了一點。\n換下週的預判：誰先表態。第一格瑞昱。\n', ''), /weekly-preview:us-jobs-20261002 --> 後面沒有實際口播/u],
  ['漏開一檔', (s) => s.replace('臻鼎這週跌 2%。', ''), /漏開獎：臻鼎-KY/u],
  ['缺事件 marker', (s) => s.replace('<!-- event-review:sep-revenue-20261010 -->\n', ''), /event-review:sep-revenue-20261010/u],
  ['缺大小事 marker', (s) => s.replace('<!-- weekly-preview:us-jobs-20261002 -->\n', ''), /weekly-preview:us-jobs-20261002/u],
  ['缺誰先表態（有點名但沒有單元）', (s) => s.replace('換下週的預判：誰先表態。第一格瑞昱。', '下週瑞昱可以看。'), /缺週五固定單元「誰先表態」/u],
  ['誰先表態沒點名', (s) => s.replace('第一格瑞昱。', '名單看圖卡。'), /正文沒點到榜上任何一檔/u],
  ['段落標題不算開獎', (s) => s.replace('光頡上週模型叫你避開，結果漲了 5%。', '上週五檔開獎。').replace('## 第二段｜開獎與下週預判', '## 第二段｜開獎：光頡'), /漏開獎：光頡/u],
]

for (const [label, mutate, pattern] of cases) {
  test(`${pattern === null ? 'PASS' : 'BLOCK'}：${label}`, () => {
    const result = inspectFridayFixedUnits({ script: mutate(good), contract, podcastDir: '/nonexistent', inputs })
    if (pattern === null) {
      assert.deepEqual(result.issues, [])
      return
    }
    assert.match(result.issues.join('\n'), pattern)
  })
}

test('「review」格不要求 marker，只有 preview 格要', () => {
  const result = inspectFridayFixedUnits({ script: good, contract, podcastDir: '/nonexistent', inputs })
  assert.ok(!result.issues.some((issue) => issue.includes('weekly-preview:old')))
})

// Codex R2 反例：這幾種之前都會 PASS。
test('BLOCK：marker 放第三段，後面接持倉文字', () => {
  const script = good.replace('<!-- weekly-preview:us-jobs-20261002 -->\n就業報告比預期熱，十年期公債殖利率又往上走了一點。\n', '')
    .replace('這週沒有新交易。', '<!-- weekly-preview:us-jobs-20261002 -->\n這週沒有新交易，持倉維持不動，下週再看看情況怎麼走。')
  const result = inspectFridayFixedUnits({ script, contract, podcastDir: '/nonexistent', inputs })
  assert.match(result.issues.join('\n'), /weekly-preview:us-jobs-20261002 --> 不在第二段/u)
})

test('BLOCK：行事曆四類詞擠在一句回顧裡，沒有日期或「沒有」', () => {
  const script = good.replace('下週要盯什麼？10 月 13 日台積電法說；9 月營收 10 月 12 日前公布完；除權息沒有大型權值股；美國 CPI 週三公布。',
    '本週美國財報有消息，法說、營收、除息都講過了。下週看行情。')
  const result = inspectFridayFixedUnits({ script, contract, podcastDir: '/nonexistent', inputs })
  assert.match(result.issues.join('\n'), /下週行事曆沒交代/u)
})

test('BLOCK：上一個週五的開獎母體讀不到，不能當成沒有要開的獎', () => {
  const { calls: _calls, events: _events, ...rest } = inputs
  const result = inspectFridayFixedUnits({ script: good, contract, podcastDir: '/nonexistent', inputs: rest })
  assert.match(result.issues.join('\n'), /讀不到上一個週五（ep60）的 published-calls\.json/u)
  assert.match(result.issues.join('\n'), /讀不到上一個週五（ep60）的 event-forward-register\.json/u)
})

test('BLOCK：沒有可核對的誰先表態掃描檔', () => {
  const { biaotai: _scan, ...rest } = inputs
  const result = inspectFridayFixedUnits({ script: good, contract, podcastDir: '/nonexistent', inputs: { ...rest, biaotai: null } })
  assert.match(result.issues.join('\n'), /沒有可核對的掃描檔/u)
})

// Codex R3 反例
test('BLOCK：全形分號把四類詞擠進「下週看行情」同一句', () => {
  const script = good.replace('下週要盯什麼？10 月 13 日台積電法說；9 月營收 10 月 12 日前公布完；除權息沒有大型權值股；美國 CPI 週三公布。',
    '下週看行情；本週美國財報有消息，法說、營收、除息都講過了。')
  const result = inspectFridayFixedUnits({ script, contract, podcastDir: '/nonexistent', inputs })
  assert.match(result.issues.join('\n'), /下週行事曆沒交代/u)
})

test('BLOCK：空的 {} 或別集的掃描檔不能當榜單', () => {
  for (const biaotai of [{}, { ...inputs.biaotai, episode_contract: { episode: 'ep59' } }, { ...inputs.biaotai, market_calendar: { selection_slot_date: '2026-10-02' } }]) {
    const result = inspectFridayFixedUnits({ script: good, contract, podcastDir: '/nonexistent', inputs: { ...inputs, biaotai } })
    assert.match(result.issues.join('\n'), /掃描檔無效/u)
  }
})

test('合法空榜：正文要明說沒有股票入榜', () => {
  const empty = { ...inputs.biaotai, main_ranking: [], flow_out_ranking: [] }
  const silent = inspectFridayFixedUnits({ script: good.replace('第一格瑞昱。', '名單看圖卡。'), contract, podcastDir: '/nonexistent', inputs: { ...inputs, biaotai: empty } })
  assert.match(silent.issues.join('\n'), /空榜/u)
  const said = inspectFridayFixedUnits({ script: good.replace('第一格瑞昱。', '這週沒有股票入榜。'), contract, podcastDir: '/nonexistent', inputs: { ...inputs, biaotai: empty } })
  assert.deepEqual(said.issues, [])
})

test('BLOCK：前集大小事檔存在但壞掉，不能當成沒做', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'friday-companion-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dir, 'ep60', '每週台股大小事'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'ep60', '每週台股大小事', 'editorial.json'), '{bad json')
  const { previews: _p, ...rest } = inputs
  const result = inspectFridayFixedUnits({ script: good, contract, podcastDir: dir, inputs: rest })
  assert.match(result.issues.join('\n'), /存在但讀不到 slots/u)
})

// Codex R4 F2
test('BLOCK：非空榜單裡有壞列（[{}]）不能被當成空榜', () => {
  const result = inspectFridayFixedUnits({ script: good, contract, podcastDir: '/nonexistent',
    inputs: { ...inputs, biaotai: { ...inputs.biaotai, main_ranking: [{}] } } })
  assert.match(result.issues.join('\n'), /main_ranking 第 1 列缺有效 stock_id／name/u)
})

test('BLOCK：空榜時用第二段別處的「沒有新的交易」充數', () => {
  const empty = { ...inputs.biaotai, main_ranking: [], flow_out_ranking: [] }
  const script = good.replace('第一格瑞昱。', '名單看圖卡。').replace('九月營收出來了，欣興守住一百七十億，南電掉到線下面。', '九月營收出來了，這週我沒有新的交易，欣興守住一百七十億。')
  const result = inspectFridayFixedUnits({ script, contract, podcastDir: '/nonexistent', inputs: { ...inputs, biaotai: empty } })
  assert.match(result.issues.join('\n'), /單元裡要明說這週沒有股票入榜/u)
})

// Codex R5 F2：底線、字母、首碼 0 都不是普通股代號。
test('BLOCK：無效代號（____、ABCD、0050）不能當有效榜單列', () => {
  for (const stockId of ['____', 'ABCD', '0050', '23305']) {
    const result = inspectFridayFixedUnits({ script: good, contract, podcastDir: '/nonexistent',
      inputs: { ...inputs, biaotai: { ...inputs.biaotai, main_ranking: [{ stock_id: stockId, name: '不存在的股票' }] } } })
    assert.match(result.issues.join('\n'), /main_ranking 第 1 列缺有效 stock_id／name/u, stockId)
  }
})

test('BLOCK：開獎母體裡的壞列（[{}]、缺 event_id 的預告格）不能被濾成「沒有義務」', () => {
  // Codex R6 新 F2：`calls:[{}]`／`events:[{}]` 原本 filter(Boolean)／continue 後等於空母體，真 CLI PASS。
  const run = (patch) => inspectFridayFixedUnits({ script: good, contract, podcastDir: '/nonexistent', inputs: { ...inputs, ...patch } }).issues
  const callIssues = run({ calls: [...inputs.calls, {}] })
  assert.ok(callIssues.some((issue) => /published-calls\.json 第 3 列缺身分欄位/u.test(issue)), callIssues.join('\n'))
  const eventIssues = run({ events: [...inputs.events, { stance: '沒有 id' }] })
  assert.ok(eventIssues.some((issue) => /event-forward-register\.json 第 2 列缺身分欄位/u.test(issue)), eventIssues.join('\n'))
  const previewIssues = run({ previews: [...inputs.previews, { section: 'preview', headline: '缺 id' }] })
  assert.ok(previewIssues.some((issue) => /每週台股大小事 slots 第 3 列缺身分欄位/u.test(issue)), previewIssues.join('\n'))
  const sectionIssues = run({ previews: [...inputs.previews, { event_id: 'no-section' }] })
  assert.ok(sectionIssues.some((issue) => /每週台股大小事 slots 第 3 列缺身分欄位/u.test(issue)), sectionIssues.join('\n'))
  const blankName = run({ calls: [{ name: '  ' }] })
  assert.ok(blankName.some((issue) => /published-calls\.json 第 1 列缺身分欄位/u.test(issue)), blankName.join('\n'))
})

test('合法空母體（[]）仍然 PASS：沒有上週主張就沒有開獎義務', () => {
  const script = good
    .replace('光頡上週模型叫你避開，結果漲了 5%。臻鼎這週跌 2%。\n', '')
    .replace(/<!-- event-review:[^\n]+\n[^\n]+\n<!-- weekly-preview:[^\n]+\n[^\n]+\n/u, '')
  const result = inspectFridayFixedUnits({ script, contract, podcastDir: '/nonexistent', inputs: { ...inputs, calls: [], events: [], previews: [] } })
  assert.deepEqual(result.issues, [])
})

test('輸入問題與正文問題分開：缺榜是輸入，沒講誰先表態是正文；inputIssues 也留在 issues 給舊呼叫端', () => {
  const noScan = { ...inputs, biaotai: undefined }
  const script = good.replace('換下週的預判：誰先表態。第一格瑞昱。', '換下週的預判。')
  const result = inspectFridayFixedUnits({ script, contract, podcastDir: '/nonexistent', inputs: noScan })
  assert.ok(result.inputIssues.some((issue) => issue.includes('沒有可核對的掃描檔')), result.inputIssues.join('\n'))
  assert.ok(!result.inputIssues.some((issue) => issue.includes('缺週五固定單元')), '正文缺段不是輸入問題')
  assert.ok(result.issues.some((issue) => issue.includes('缺週五固定單元')))
  for (const issue of result.inputIssues) assert.ok(result.issues.includes(issue), issue)
  // 標題亂掉、提早回傳時，輸入問題也要帶出來（--inputs-only 靠這個）。
  const early = inspectFridayFixedUnits({ script: '', contract, podcastDir: '/nonexistent', inputs: noScan })
  assert.ok(early.inputIssues.length > 0 && early.issues.length > early.inputIssues.length)
  assert.deepEqual(fridayInputReadiness({ contract, podcastDir: '/nonexistent', inputs }).inputIssues, [])
})
