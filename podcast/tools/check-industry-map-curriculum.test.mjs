#!/usr/bin/env node

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { resolveCurriculumValuationScopes } from './check-industry-map-curriculum.mjs'

const TOOL = path.join(import.meta.dirname, 'check-industry-map-curriculum.mjs')

test('接棒研究沿前次問題保留舊原料，去重且不拿未來週的候補', () => {
  const weeks = [
    { week: 1, purpose: 'practicum', revisit_of: null, valuation_scope: ['abf-substrate'] },
    { week: 2, purpose: 'cross_chain', revisit_of: 'W01', valuation_scope: ['ai-server'] },
    { week: 3, purpose: 'cross_chain', revisit_of: 'W02', valuation_scope: ['pcb-ccl', 'ai-server'] },
    { week: 4, purpose: 'cross_chain', revisit_of: 'W03', valuation_scope: ['hbm'] },
  ]
  assert.deepEqual(resolveCurriculumValuationScopes({ weeks }, weeks[2]), ['pcb-ccl', 'ai-server', 'abf-substrate'])
  assert.deepEqual(resolveCurriculumValuationScopes({ weeks }, weeks[0]), ['abf-substrate'])
  for (const target of ['W03', 'W04', 'W99']) {
    assert.throws(() => resolveCurriculumValuationScopes({ weeks }, { ...weeks[2], revisit_of: target }), /較早週次/u)
  }
})

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

// 日期一律用 Date 推算，禁手算 epoch；fixture 也照同一條規則。
function wednesday(index) {
  const start = new Date('2026-09-09T00:00:00Z')
  return new Date(start.getTime() + index * 7 * 86_400_000).toISOString().slice(0, 10)
}

const CHAINS = ['ai-server', 'advanced-packaging', 'hbm', 'pcb-ccl', 'heavy-electrical', 'two-nanometer']

function makeWeeks() {
  // W01–W03 同一條鏈連續三週（舊的一鏈一週模型表達不出來），W04 支線（無 chain 檔），
  // W05 回訪已 published 的 ep51，其餘補滿 25 格。
  const weeks = []
  const push = (values) => weeks.push({
    week: weeks.length + 1,
    air_date: wednesday(weeks.length),
    episode: null,
    chain_id: null,
    topic_id: 'topic',
    topic_label: `題目 ${weeks.length + 1}`,
    subtitle: `子題 ${weeks.length + 1}`,
    purpose: 'practicum',
    revisit_of: null,
    material_status: '教學底稿完整',
    valuation_focus: null,
    valuation_scope: [],
    valuation_gap: '本週沒有可讀估值格。',
    ...values,
  })
  push({ episode: 'ep53', chain_id: 'advanced-packaging', topic_id: 'advanced-packaging', purpose: 'first_pass', valuation_focus: '3711', valuation_scope: ['advanced-packaging'], valuation_gap: 'Amkor AMKR 海外無值。' })
  push({ chain_id: 'advanced-packaging', topic_id: 'advanced-packaging', purpose: 'deepen', revisit_of: 'W01', valuation_focus: '3711', valuation_scope: ['advanced-packaging'], valuation_gap: 'Amkor AMKR 海外無值。' })
  push({ chain_id: 'advanced-packaging', topic_id: 'advanced-packaging', purpose: 'deepen', revisit_of: 'W02', valuation_focus: '3711', valuation_scope: ['advanced-packaging'], valuation_gap: 'Amkor AMKR 海外無值。' })
  push({ topic_id: 'optical-interconnect', purpose: 'practicum', valuation_focus: '3081', valuation_scope: ['optical-interconnect'], valuation_gap: '本支線沒有 chain 檔。' })
  push({ chain_id: 'ai-server', topic_id: 'ai-server', purpose: 'revisit', revisit_of: 'ep51', valuation_focus: '2317', valuation_scope: ['ai-server'], valuation_gap: '緯穎 6669 三尺全停。' })
  for (const chain of ['hbm', 'pcb-ccl', 'heavy-electrical', 'two-nanometer']) {
    push({ chain_id: chain, topic_id: chain, purpose: 'first_pass', valuation_scope: [], valuation_gap: '本週沒有可讀估值格。' })
  }
  while (weeks.length < 25) push({})
  return weeks
}

function roadmapText(weeks) {
  const label = (week) => `W${String(week.week).padStart(2, '0')}`
  const cell = (week) => `${week.air_date}(Wed)${week.episode ? ` · **${week.episode.toUpperCase()}**` : ''}`
  const rows = weeks.map((week) => `| ${label(week)} | ${cell(week)} | ${week.topic_label} | ${week.subtitle} | ${week.material_status} |`)
  const sections = weeks.map((week) => `### ${label(week)} · ${cell(week)} ｜ ${week.topic_label}：${week.subtitle}\n\n內文。\n`)
  return [
    '# 產業地圖 fixture',
    '',
    '## 25 週一覽',
    '',
    '| # | 日期 | 主鏈 | 子題 | 材料狀態 |',
    '| ---: | --- | --- | --- | --- |',
    ...rows,
    '',
    '## 節慶週與休市備案',
    '',
    '| 週 | 日期 | 情況 | 備案 |',
    '| --- | --- | --- | --- |',
    '| W16 | 2026-12-23(Wed) | 接近聖誕 | 排學員動手課 |',
    '',
    '## 每週詳解',
    '',
    ...sections,
  ].join('\n')
}

function makeFixture(mutate = () => {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'industry-map-curriculum-'))
  writeJson(path.join(root, '產業地圖/data/overview.json'), { chain_files: CHAINS.map((name) => `${name}.json`) })
  for (const name of CHAINS) {
    writeJson(path.join(root, `產業地圖/data/chains/${name}.json`), { id: name, status: 'reviewed', as_of: '2026-09-01' })
  }
  writeJson(path.join(root, '產業地圖/data/valuation.json'), {
    schema_version: 1,
    companies: [
      { ticker: '3711', name: '日月光投控', chains: ['advanced-packaging'], status: 'ready' },
      { ticker: 'AMKR', name: 'Amkor', chains: ['advanced-packaging'], status: 'overseas' },
      { ticker: '3081', name: '聯亞', chains: ['optical-interconnect'], status: 'ready' },
      { ticker: '2317', name: '鴻海', chains: ['ai-server'], status: 'ready' },
      { ticker: '6669', name: '緯穎', chains: ['ai-server'], status: 'corporate-action-basis-unverified' },
    ],
  })
  writeJson(path.join(root, 'episode-registry.json'), {
    schema_version: 1,
    active_episode: 'ep53',
    episodes: {
      ep51: { episode: 51, air_date: '2026-09-02', weekday: 'wed', slot_type: 'wed', status: 'published', exception: null },
      ep52: { episode: 52, air_date: '2026-09-04', weekday: 'fri', slot_type: 'fri', status: 'published', exception: null },
      ep53: { episode: 53, air_date: '2026-09-09', weekday: 'wed', slot_type: 'wed', status: 'in_production', exception: null },
    },
  })
  const weeks = makeWeeks()
  mutate(weeks)
  writeJson(path.join(root, 'data/industry-map-curriculum.json'), {
    schema_version: 'industry-map-curriculum/v1',
    series_id: 'industry-map-s1',
    season_label: 'fixture',
    roadmap_path: 'industry-map-roadmap.md',
    valuation_path: '產業地圖/data/valuation.json',
    weeks,
  })
  fs.writeFileSync(path.join(root, 'industry-map-roadmap.md'), `${roadmapText(makeWeeks())}\n`)
  return root
}

function run(root) {
  return spawnSync(process.execPath, [TOOL, '--podcast-dir', root], { cwd: root, encoding: 'utf8' })
}

function cleanup(t, root) {
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
}

test('baseline：25 週、同鏈連續三週、支線無 chain 檔、回訪指向已 published 的前導集，全部 PASS', (t) => {
  const root = makeFixture()
  cleanup(t, root)
  const child = run(root)
  assert.equal(child.status, 0, child.stdout + child.stderr)
  assert.match(child.stdout, /^PASS INDUSTRY-MAP-CURRICULUM weeks=25/u)
})

test('duplicate：兩列同一個 air_date 就紅', (t) => {
  const root = makeFixture((weeks) => { weeks[2].air_date = weeks[1].air_date })
  cleanup(t, root)
  const child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /air_date 重複|連續週三，不得跳週/u)
})

test('week-gap：跳掉一個週三就紅，且訊息印完整西元年與星期', (t) => {
  const root = makeFixture((weeks) => {
    for (let index = 3; index < weeks.length; index += 1) {
      weeks[index].air_date = new Date(`${weeks[index].air_date}T00:00:00Z`).toISOString().slice(0, 10)
    }
    weeks[3].air_date = '2026-10-07'
  })
  cleanup(t, root)
  const child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /連續週三，不得跳週/u)
  assert.match(child.stdout, /2026-09-30\(Wed\)/u)
})

test('非週三日期直接紅，不會被當成合法排課', (t) => {
  const root = makeFixture((weeks) => { weeks[4].air_date = '2026-10-09' })
  cleanup(t, root)
  const child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /不是週三；產業地圖只排週三/u)
})

test('未核准集數不得虛填：課表填一個 registry 沒有的 ep 就紅', (t) => {
  const root = makeFixture((weeks) => { weeks[1].episode = 'ep55' })
  cleanup(t, root)
  const child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /ep55 不在 episode-registry\.json；未核准集數不得虛填/u)
})

test('週五型集數不得排進產業地圖課表', (t) => {
  const root = makeFixture((weeks) => { weeks[1].episode = 'ep52' })
  cleanup(t, root)
  const child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /slot_type=fri，非週三型/u)
})

test('同一條鏈只能有一次 first_pass；續講必須改用 deepen', (t) => {
  const root = makeFixture((weeks) => { weeks[1].purpose = 'first_pass'; weeks[1].revisit_of = null })
  cleanup(t, root)
  const child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /重複開 first_pass advanced-packaging/u)
})

test('deepen 指向更晚或不同鏈的週次都紅', (t) => {
  const root = makeFixture((weeks) => { weeks[1].revisit_of = 'W03' })
  cleanup(t, root)
  let child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /必須指向更早的週次/u)

  const other = makeFixture((weeks) => { weeks[1].revisit_of = 'W05' })
  cleanup(t, other)
  child = run(other)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /必須指向更早的週次|不同鏈/u)
})

test('沒有 reviewed chain 檔的用途不得填 chain_id', (t) => {
  const root = makeFixture((weeks) => { weeks[3].chain_id = 'hbm' })
  cleanup(t, root)
  const child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /chain_id 必須是 null，不得借別條鏈的教材身分/u)
})

test('停用格必須逐家點名：漏掉 scope 內任何一家非 ready 公司就紅', (t) => {
  const root = makeFixture((weeks) => { weeks[0].valuation_gap = '本週資料齊全。' })
  cleanup(t, root)
  const child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /沒有點名 AMKR Amkor（status=overseas）/u)
})

test('scope 內一家可讀都沒有時，focus 必須是 null 且 gap 不得留白', (t) => {
  const root = makeFixture((weeks) => { weeks[5].valuation_scope = []; weeks[5].valuation_gap = '' })
  cleanup(t, root)
  const child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /valuation_gap 必須誠實寫出來/u)
})

test('valuation_scope 用了估值原件沒有的標籤就紅', (t) => {
  const root = makeFixture((weeks) => { weeks[3].valuation_scope = ['no-such-chain'] })
  cleanup(t, root)
  const child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /沒有的標籤：no-such-chain/u)
})

test('roadmap 一覽表改到與課表不一致就紅（不生成、不抽取，只比對）', (t) => {
  const root = makeFixture()
  cleanup(t, root)
  const file = path.join(root, 'industry-map-roadmap.md')
  const before = fs.readFileSync(file, 'utf8')
  fs.writeFileSync(file, before.replace('| 題目 2 | 子題 2 |', '| 題目 X | 子題 2 |'))
  const child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /一覽表 W02 與 data\/industry-map-curriculum\.json 不一致/u)
})

test('roadmap 週次標題改到與課表不一致也紅：一覽表對了不代表內文對了', (t) => {
  const root = makeFixture()
  cleanup(t, root)
  const file = path.join(root, 'industry-map-roadmap.md')
  const before = fs.readFileSync(file, 'utf8')
  fs.writeFileSync(file, before.replace('### W03 · 2026-09-23(Wed) ｜ 題目 3：子題 3', '### W03 · 2026-09-23(Wed) ｜ 題目 3：換掉的子題'))
  const child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /週次標題 W03 與 data\/industry-map-curriculum\.json 不一致/u)
})

test('roadmap 缺檔或缺 25 週一覽節都 fail closed，不是警告', (t) => {
  const root = makeFixture()
  cleanup(t, root)
  fs.rmSync(path.join(root, 'industry-map-roadmap.md'))
  let child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /industry-map-roadmap\.md 無法讀取/u)

  fs.writeFileSync(path.join(root, 'industry-map-roadmap.md'), '# 只有標題\n')
  child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /找不到 ## 25 週一覽 一節/u)
})

test('節慶週備案表也用 W<nn> 當首欄，不得被誤讀成一覽表重複列', (t) => {
  const root = makeFixture()
  cleanup(t, root)
  const child = run(root)
  assert.equal(child.status, 0, child.stdout + child.stderr)
  assert.doesNotMatch(child.stdout, /重複列/u)
})

test('週數不是 25 就紅，不能靜靜少一週', (t) => {
  const root = makeFixture((weeks) => { weeks.pop() })
  cleanup(t, root)
  const child = run(root)
  assert.equal(child.status, 1)
  assert.match(child.stdout, /weeks 必須是 25 週，收到 24/u)
})
