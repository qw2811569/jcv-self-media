import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  cardFamilyCoverCountError,
  coverRequirementForFamily,
  manifestFamilyForHtml,
  parseCardFamilyCoverContracts,
  resolveCardFamily,
} from './card-family-cover-contract.mjs'

const canonical = `
| canonical | 中文 | 用途 | 產出 | 對應 |
|---|---|---|---|---|
| \`weekly_taiwan_watch\` | 每週台股大小事 | 下週事件 | 1 封面 + 4 事件 | EP46 |
| \`quote_meme\` | 語錄 | 引流 | 純文字卡 | 新 |
`

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('從 canonical 家族表動態讀取封面數', () => {
  const contracts = parseCardFamilyCoverContracts(canonical)
  assert.equal(contracts.get('weekly_taiwan_watch').requiredCoverCount, 1)
  assert.equal(contracts.get('quote_meme').requiredCoverCount, 0)
  assert.equal(cardFamilyCoverCountError(canonical, 'weekly_taiwan_watch', 1), null)
  assert.match(cardFamilyCoverCountError(canonical, 'weekly_taiwan_watch', 0), /必須有 1 張封面/)
})

test('mutation：家族表改成兩張，期待值跟著變，不可硬編一張', () => {
  const mutated = canonical.replace('1 封面 + 4 事件', '2 封面 + 4 事件')
  assert.equal(coverRequirementForFamily(mutated, 'weekly_taiwan_watch').requiredCoverCount, 2)
  assert.match(cardFamilyCoverCountError(mutated, 'weekly_taiwan_watch', 1), /必須有 2 張封面/)
})

test('真實 card-format-system 目前宣告 weekly_taiwan_watch 一張封面', () => {
  const actual = readFileSync(path.join(podcastDir, 'card-format-system.md'), 'utf8')
  assert.equal(coverRequirementForFamily(actual, 'weekly_taiwan_watch').requiredCoverCount, 1)
})

test('HTML 宣告未知家族或 canonical 表格壞掉時 fail closed', () => {
  assert.throws(() => coverRequirementForFamily(canonical, 'missing_family'), /不在.*家族表/)
  assert.throws(() => coverRequirementForFamily(canonical, ''), /不得空白/)
  assert.throws(() => parseCardFamilyCoverContracts('沒有家族表'), /缺 canonical／產出欄/)
  assert.throws(
    () => parseCardFamilyCoverContracts(canonical.replace('1 封面', '一張封面')),
    /封面數無法解析/,
  )
})

test('trusted manifest 決定 family，HTML 刪 attribute 或冒充別家都不能關掉 gate', () => {
  const manifest = {
    artifacts: {
      weekly_taiwan_watch: { html: '每週台股大小事/EP46-每週台股大小事.html' },
    },
  }
  const trusted = manifestFamilyForHtml(canonical, manifest, '每週台股大小事/EP46-每週台股大小事.html')
  assert.equal(trusted, 'weekly_taiwan_watch')

  const missing = resolveCardFamily({
    markdown: canonical,
    manifestFamily: trusted,
    hasDeclaration: false,
    declaredFamily: null,
  })
  assert.equal(missing.family, 'weekly_taiwan_watch')
  assert.match(missing.errors.join('\n'), /缺 data-card-family/)
  assert.match(cardFamilyCoverCountError(canonical, missing.family, 0), /必須有 1 張封面/)

  const mismatch = resolveCardFamily({
    markdown: canonical,
    manifestFamily: trusted,
    hasDeclaration: true,
    declaredFamily: 'quote_meme',
  })
  assert.equal(mismatch.family, 'weekly_taiwan_watch')
  assert.match(mismatch.errors.join('\n'), /不一致/)
})
