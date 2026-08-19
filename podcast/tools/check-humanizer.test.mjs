#!/usr/bin/env node
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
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
  const f = path.join(workDir, `c${Math.random().toString(36).slice(2)}.html`)
  writeFileSync(f, `<div class="card">${body}</div>`)
  const r = spawnSync('node', [cli, f], { encoding: 'utf8' })
  return { status: r.status, out: `${r.stdout}${r.stderr}` }
}

// 用戶 2026-08-19 連續三次自己抓到的原句。這支的存在理由就是不要再讓他當偵測器。
test('用戶抓過的三句都要紅', () => {
  for (const s of [
    '願意給幾倍，不是看好不看好',
    '比較準的是長期追同一個產業的團隊，不是哪一塊招牌。',
    '值得注意的是，這格的底層邏輯要先講。',
  ]) {
    assert.notEqual(scan(s).status, 0, `應該紅：${s}`)
  }
})

test('humanizer 七外衣逐形都要紅', () => {
  for (const s of [
    '不是調降，而是修正。',
    '不是看空，是把數字往下修。',
    '與其說是降評，倒不如講是換算法。',
    '你以為是利空，其實是換手。',
    '看似降評，實則只是換尺。',
    '價位不重要，重要的是假設。',
    '目標價不等於成交價。',
  ]) {
    assert.notEqual(scan(s).status, 0, `應該紅：${s}`)
  }
})

test('黑話與抒情詞要紅', () => {
  assert.notEqual(scan('這一格的能力沉澱與全鏈路都到位。').status, 0)
  assert.notEqual(scan('把數字輕盈地安放在圖上。').status, 0)
})

test('正常財經文案不得誤報', () => {
  for (const s of [
    '麥格理喊 4,200，法巴喊 2,890。',
    '那天國巨收 696 元。',
    '一塊錢獲利，願意給 22 倍還是 30 倍',
    '同一個產業追久的團隊，估得比較貼。',
    '台積電同一天最高最低差 1,310 元',
    '四家都說買，價差 45%',
    '這禮拜帶頭的買盤是投信。',
  ]) {
    assert.equal(scan(s).status, 0, `不該紅：${s}\n${scan(s).out}`)
  }
})

test('class 名與 HTML 註解不算文案', () => {
  const r = scan('<!-- 不是A，而是B --><div class="not-really">收 696 元</div>')
  assert.equal(r.status, 0, r.out)
})

test('清單與 humanizer skill 同步（skill 不在就 skip，不假紅）', () => {
  const f = path.join(workDir, 'sync.html')
  writeFileSync(f, '<div>收 696 元</div>')
  const r = spawnSync('node', [cli, f, '--sync'], { encoding: 'utf8' })
  const out = `${r.stdout}${r.stderr}`
  assert.match(out, /SYNC (OK|SKIP)/, out)
  assert.equal(r.status, 0, out)
})

test('pattern 檔是 repo 內 canonical，不靠 home 目錄', () => {
  const p = JSON.parse(readFileSync(path.join(toolsDir, 'lib/humanizer-patterns.json'), 'utf8'))
  assert.ok(p.pivot_forms.length >= 7, '七外衣至少七形')
  assert.ok(p.insight_signposts.length >= 6)
  assert.ok(p.jargon_hard.length >= 20)
})

// 合規範圍限定 vs 修辭防衛：形狀一樣、功能相反。
// 這一關的價值不在「有豁免」，在「豁免沒有把牙拔掉」——
// 用戶親自抓過的三句，加了豁免以後必須一句都不能溜。
test('範圍限定句放行，修辭防衛照樣紅', () => {
  const green = [
    '看籌碼方向，不是買進排序',        // 下週族群風向 footer · EP32 起 8 集
    '下週看哪一格，不是哪一檔',        // 下週族群風向 4/4 · EP38 起 5 集
    '追蹤清單，不是持股單',            // EP45 封面
    '三組是研究排序，不是買賣建議',    // EP45
    '這張講操作復盤，不是帶單',        // EP33
  ]
  for (const line of green) {
    assert.equal(scan(`<div class="foot">${line}</div>`).status, 0, `範圍限定被誤判：${line}`)
  }

  const red = [
    '願意給幾倍，不是看好不看好',                        // 用戶 2026-08-19 抓
    '比較準的是長期追同一個產業的團隊，不是哪一塊招牌',  // 用戶 2026-08-19 抓
    '這是模型算出來的答案，不是籌碼暗號',
  ]
  for (const line of red) {
    assert.notEqual(scan(`<div class="punch">${line}</div>`).status, 0, `修辭防衛被漏放：${line}`)
  }
})
