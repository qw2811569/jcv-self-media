#!/usr/bin/env node
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import test, { after } from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const cli = path.join(toolsDir, 'check-humanizer.mjs')
const workDir = mkdtempSync(path.join(tmpdir(), 'humanizer-'))
after(() => rmSync(workDir, { recursive: true, force: true }))

function scan(body) {
  const file = path.join(workDir, `card-${Math.random().toString(36).slice(2)}.html`)
  writeFileSync(file, `<div class="card">${body}</div>`)
  const result = spawnSync(process.execPath, [cli, file], { encoding: 'utf8' })
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

test('用戶抓過的三句都要紅', () => {
  for (const copy of [
    '願意給幾倍，不是看好不看好',
    '比較準的是長期追同一個產業的團隊，不是哪一塊招牌。',
    '值得注意的是，這格的底層邏輯要先講。',
  ]) assert.notEqual(scan(copy).status, 0, `應該紅：${copy}`)
})

test('七種翻案外衣都要紅', () => {
  for (const copy of [
    '不是調降，而是修正。',
    '不是看空，是把數字往下修。',
    '與其說是降評，倒不如講是換算法。',
    '你以為是利空，其實是換手。',
    '看似降評，實則只是換尺。',
    '價位不重要，重要的是假設。',
    '目標價不等於成交價。',
  ]) assert.notEqual(scan(copy).status, 0, `應該紅：${copy}`)
})

test('黑話與抒情詞要紅', () => {
  assert.notEqual(scan('這一格的能力沉澱與全鏈路都到位。').status, 0)
  assert.notEqual(scan('把數字輕盈地安放在圖上。').status, 0)
})

test('正常財經文案不得誤報', () => {
  for (const copy of [
    '麥格理喊 4,200，法巴喊 2,890。',
    '一塊錢獲利，願意給 22 倍還是 30 倍。',
    '同一個產業追久的團隊，估得比較貼。',
    '四家都說買，價差 45%。',
  ]) {
    const result = scan(copy)
    assert.equal(result.status, 0, `${copy}\n${result.output}`)
  }
})

test('HTML 製程文字不可見時不掃', () => {
  assert.equal(scan('<!-- 不是A，而是B --><style>.x{content:"值得注意的是"}</style><div>收 696 元</div>').status, 0)
})

test('必要合規範圍句放行，修辭防衛照樣紅', () => {
  for (const copy of [
    '看籌碼方向，不是買進排序',
    '追蹤清單，不是持股單',
    '這張講操作復盤，不是帶單',
    '未扣成本，過去績效不代表未來，非投資建議',
  ]) assert.equal(scan(copy).status, 0, `範圍限定不該紅：${copy}`)
  for (const copy of [
    '願意給幾倍，不是看好不看好',
    '比較準的是長期追同一個產業的團隊，不是哪一塊招牌',
  ]) assert.notEqual(scan(copy).status, 0, `修辭防衛不得漏：${copy}`)
})

test('sync 在 skill 存在或不存在時都要明講', () => {
  const result = spawnSync(process.execPath, [cli, '--sync'], { encoding: 'utf8' })
  const output = `${result.stdout}${result.stderr}`
  assert.match(output, /SYNC (OK|SKIP)/u, output)
  assert.equal(result.status, 0, output)
})
