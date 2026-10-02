#!/usr/bin/env node
// 第三輪複驗：③ scope/history 分離修法。只讀 production export，唯讀不改實作。
// 案例來源：.tmp/curriculum-continuity-20260911/consensus.md ③ + Codex 第二輪回覆。
import assert from 'node:assert/strict'
import test from 'node:test'
import { industryWeekSections } from './build-cowork-brief.mjs'

function week(overrides) {
  return {
    week: 6,
    topic_label: 'CCL候補',
    subtitle: '測試用',
    purpose: 'cross_chain',
    revisit_of: 'W05',
    ...overrides,
  }
}

function valuation(overrides) {
  return {
    focus: null,
    scope: [],
    history_scope: [],
    history_companies: [],
    ready: [],
    readable_metrics: [],
    unavailable: [],
    metric_gaps: [],
    gap: '',
    ...overrides,
  }
}

test('W06 CCL 候補週：本週段只印 pcb-ccl，ABF／server 只能出現在歷來備查段', () => {
  const industry = {
    week: week({ week: 6, purpose: 'cross_chain', revisit_of: 'W05' }),
    valuationSummary: valuation({
      focus: '3037',
      scope: ['pcb-ccl'],
      history_scope: ['ai-server', 'hbm', 'abf-substrate'],
      history_companies: ['2317 鴻海：pe=ready、pb=ready、ps=missing', '3661 世芯-KY：pe=ready、pb=ready、ps=ready'],
      ready: ['2383', '6274', '6213'],
      readable_metrics: ['2383 台光電：PE／PB／PS'],
    }),
  }
  const sections = industryWeekSections(industry)
  const rulersLine = sections.find((line) => line.startsWith('估值三把尺'))
  const continuityLine = sections.find((line) => line.startsWith('接棒比較'))

  assert.ok(rulersLine.includes('範圍 pcb-ccl'), `本週固定範圍要只有 pcb-ccl：${rulersLine}`)
  assert.ok(!rulersLine.includes('ai-server'), `本週段不該混入歷來鏈：${rulersLine}`)
  assert.ok(!rulersLine.includes('abf-substrate'), `本週段不該混入歷來鏈：${rulersLine}`)
  assert.ok(!rulersLine.includes('本週固定段'), `cross_chain 週不得用「本週固定段」標籤：${rulersLine}`)
  assert.ok(rulersLine.includes('本週預排比較素材，不代表主角已採用'), `cross_chain 週要用比較素材標籤：${rulersLine}`)

  assert.ok(continuityLine.includes('歷來比較備查（不是本週固定範圍'), `歷來段要明標非本週範圍：${continuityLine}`)
  assert.ok(continuityLine.includes('ai-server'), `歷來鏈要出現在備查段：${continuityLine}`)
  assert.ok(continuityLine.includes('abf-substrate'), `歷來鏈要出現在備查段：${continuityLine}`)
  assert.ok(continuityLine.includes('2317 鴻海'), `歷來公司要出現在備查段：${continuityLine}`)
})

test('深化週（own scope 空）：不冒稱三尺全可讀，且不用「本週固定段」標籤', () => {
  const industry = {
    week: week({ week: 9, purpose: 'cross_chain', revisit_of: 'W08' }),
    valuationSummary: valuation({
      focus: null,
      scope: [],
      history_scope: ['optical-interconnect', 'pcb-ccl', 'ai-server', 'hbm', 'abf-substrate'],
      history_companies: ['2383 台光電：pe=ready、pb=ready、ps=ready'],
      ready: [],
      readable_metrics: [],
    }),
  }
  const sections = industryWeekSections(industry)
  const rulersLine = sections.find((line) => line.startsWith('估值三把尺'))
  const gapsLine = sections[sections.findIndex((line) => line.startsWith('估值三把尺')) + 0]

  assert.ok(!rulersLine.includes('本週固定段'), `深化週不得用「本週固定段」：${rulersLine}`)
  assert.ok(
    rulersLine.includes('本週延續既有判斷，不另預排新候補；以Code當週具名研究主張選用下列備查資料'),
    `空範圍要明寫沿用既有判斷，不是「全部可讀」：${rulersLine}`,
  )
  assert.ok(
    rulersLine.includes('本週未預排新比較格；歷來備查狀態另列，不能把空範圍說成全部可讀'),
    `gaps 段要明寫不能把空範圍當全可讀：${rulersLine}`,
  )
  assert.ok(!rulersLine.includes('沒有停用格'), `空範圍週不得印出「沒有停用格」這種暗示全可讀的句子：${rulersLine}`)
})

test('純首講週（purpose=first_pass）：非比較週仍用「本週固定段」，未被③修法影響', () => {
  const industry = {
    week: week({ week: 1, purpose: 'first_pass', revisit_of: null }),
    valuationSummary: valuation({
      focus: '2330',
      scope: ['advanced-packaging'],
      history_scope: [],
      history_companies: [],
      ready: ['2330'],
      readable_metrics: ['2330 台積電：PE／PB／PS'],
    }),
  }
  const sections = industryWeekSections(industry)
  const rulersLine = sections.find((line) => line.startsWith('估值三把尺'))
  const continuityLine = sections.find((line) => line.startsWith('接棒比較'))

  assert.ok(rulersLine.includes('估值三把尺（本週固定段）'), `first_pass 週應保留原「本週固定段」標籤：${rulersLine}`)
  assert.ok(rulersLine.includes('範圍 advanced-packaging'), `first_pass 週範圍要正常印：${rulersLine}`)
  assert.ok(!continuityLine.includes('歷來比較備查'), `history_scope 空時不該印出備查段落：${continuityLine}`)
})
