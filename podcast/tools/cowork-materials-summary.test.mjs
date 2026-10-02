#!/usr/bin/env node
import assert from 'node:assert/strict'
import test from 'node:test'

import { formatFinancialCoverageSummary } from './prepare-cowork-materials.mjs'

const exhausted = { field: 'mops_income_statement', reason: 'MOPS_TRANSPORT_EXHAUSTED', status: 307, attempts: 3 }

test('財務摘要按逐檔complete/gaps計數，MOPS耗盡列股號，不把一般缺口算成傳輸故障', () => {
  const manifest = {
    candidates: [
      { stock_id: '3026', complete: true, gaps: [] },
      { stock_id: '5386', complete: false, quarterly_income_mops: null, gaps: [exhausted] },
      { stock_id: '6223', complete: false, gaps: [{ field: 'mops_income_statement', reason: 'NO_INCOME_STATEMENT_TABLE' }] },
    ],
    cache: { hit: false },
    mops_transport_summary: { count: 999, stockIds: ['9999'] },
  }
  const before = JSON.stringify(manifest)
  const line = formatFinancialCoverageSummary(manifest)
  assert.match(line, /財務完整=1\/3 MOPS耗盡=1 股號=5386 cache=fresh/u)
  assert.match(line, /僅供研究交付，不代表所有候選財務已齊/u)
  assert.doesNotMatch(line, /9999|999|股號=6223/u)
  assert.equal(JSON.stringify(manifest), before, '摘要不得回寫manifest或來源')
})

test('同日cache沿用明列reused，既有缺口仍顯示、不冒充已補齊', () => {
  const manifest = Object.freeze({
    candidates: Object.freeze([
      Object.freeze({ stock_id: '5386', complete: false, gaps: Object.freeze([exhausted, exhausted]) }),
      Object.freeze({ stock_id: '3026', complete: false, gaps: Object.freeze([exhausted]) }),
    ]),
    cache: Object.freeze({ hit: true, reused_retrieved_at: '2026-09-11T18:10:00+08:00' }),
  })
  assert.match(formatFinancialCoverageSummary(manifest), /財務完整=0\/2 MOPS耗盡=2 股號=3026,5386 cache=reused/u)
})

test('complete宣稱與非空gaps衝突時不計完整，沒有MOPS耗盡則明列0與無股號', () => {
  const line = formatFinancialCoverageSummary({ candidates: [
    { stock_id: '5386', complete: true, gaps: [{ field: 'monthly_revenue', reason: 'MISSING' }] },
    { stock_id: '3026', complete: true, gaps: [] },
  ] })
  assert.match(line, /財務完整=1\/2 MOPS耗盡=0 股號=無/u)
})

test('manifest候選缺失或空集合只報unknown，不能印0/0造成全數完整錯覺', () => {
  for (const manifest of [undefined, {}, { candidates: [] }]) {
    const line = formatFinancialCoverageSummary(manifest)
    assert.match(line, /FINANCIAL_COVERAGE unknown/u)
    assert.match(line, /未宣稱財務完整/u)
    assert.doesNotMatch(line, /0\/0/u)
  }
})
