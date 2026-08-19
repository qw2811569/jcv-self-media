#!/usr/bin/env node
// lib/errata-corpus.mjs 的單元測試。
// fixture 全部照真實語料的**格式形狀**做（EP42「待更正」⚠ 在首欄、EP43/45「待確認」
// ⚠ 在說明／錄音原話欄、EP44 零 ⚠）——brief 明文：gate 要能吃現有格式，
// 不能要求先手改四份檔。四種形狀各有專案例，換格式漏抓要在這裡先爆。
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  SINCE_ERRATA_GATE,
  DISPOSITION_TYPES,
  parseCorrectionsText,
  evaluateEpisode,
  adjudicate,
} from './errata-corpus.mjs'

// ---- 真實語料形狀的 fixture ----
const EP42_STYLE = [
  '# EP42 錄音待更正清單',
  '',
  '## 0. 錄音實際講出來的數字（對照官方值）',
  '',
  '| 你講的 | 正確值 | 說明 |',
  '|---|---|---|',
  '| ⚠ 「緯創總共最後收在 165.5」 | 收 **176.0** | 165.5 是停損線，不是收盤價 |',
  '| ⚠ 「鴻海是收在 242.85」 | 收 **250.5** | 同上 |',
  '| ⚠ 「力成輸大盤三點九個百分點」 | **13.09** 個百分點 | 本集最大的數字落差 |',
  '| ⚠ 「金融保險漲了 5.44%」 | **+4.55%** | 數字順序講反了 |',
  '| ⚠ 「欣興每股賺五塊四五」 | **8.45 元** | 順序講反 |',
  '| 「三天內跌了 8.8%」 | 8.28% | EP41 三日跌幅 |',
  '| 「華碩這週漲了 5.6%」 | +5.06% | |',
  '',
  '> ⚠ 這張表的引文**必須是逐字原話**（含贅字），不能順稿。',
  '',
  '**其中前五條（標 ⚠）建議處理**，尤其緯創／鴻海把停損線講成收盤價。',
  '',
  '### ASR 未解專有名詞',
  '',
  '| 位置 | ASR 聽到 | 狀態 |',
  '|---|---|---|',
  '| `[18:38]` 「你看一下**銀幫**」 | 銀幫 | **未解**。⚠ 我第一版手改逐字稿時把它寫成「鴻準」——那是編的 |',
].join('\n')

const EP43_STYLE = [
  '# EP43 錄音待確認清單',
  '',
  '## 1. 錄音實際講出來的數字（對照官方值）',
  '',
  '| 時間碼 | 你／來賓講的 | 對照 | 說明 |',
  '|---|---|---|---|',
  '| `[00:17]` | 「上半年從 10 萬創造到 **5000 萬**」 | EP42 講的是 2000 萬 | ⚠ 兩集口徑差 2.5 倍，不是 ASR 錯 |',
  '| `[01:40]` | 「上漲 5 趴到 3 趴」 | — | 倒序講法，沒有偷偷改 |',
].join('\n')

const EP45_STYLE = [
  '# EP45 錄音待確認清單',
  '',
  '## 1. 主持人口誤與錄稿差異（不改逐字原話）',
  '',
  '| 時間碼 | 錄音原話 | 正確值或正稿 | 處理 |',
  '|---|---|---|---|',
  '| `[12:19]`–`[12:24]` | ⚠ 「那緯穎它在第二季每股賺了 8.43 元」 | 第二季每股盈餘為 **80.43 元** | 逐字照錄，Shorts 避開。 |',
  '| `[14:52]`–`[14:56]` | ⚠ 「最差是宏捷科 30.86%」 | **負** 30.86% | 錄音漏說負號。 |',
  '| `[16:23]`–`[16:28]` | 「TLVR 需要的輸出電容少了將近四成」 | 研究值為少了**超過**四成 | 保留「將近」。 |',
].join('\n')

const EP44_STYLE = [
  '# EP44 錄音待確認清單',
  '',
  '## 1. 已套用的 ASR 修正',
  '',
  '| 原 ASR | 修正 | 備註 |',
  '|---|---|---|',
  '| 我是虧書 | 我是奎叔 | 片尾署名 |',
  '| 萬宏 | 旺宏 | 2337 |',
].join('\n')

const item = (rows, line) => rows.find((r) => r.line === line)

test('EP42 形狀：⚠ 在首欄的 6 條＋ASR 狀態欄 1 條全抓到；blockquote／散文的 ⚠ 不算條目', () => {
  const rows = parseCorrectionsText(EP42_STYLE)
  assert.equal(rows.length, 6)
  assert.deepEqual(rows.map((r) => r.line), [7, 8, 9, 10, 11, 23])
  // 首欄 ⚠ 的 excerpt 取該欄、去掉 ⚠
  assert.match(item(rows, 7).excerpt, /^「緯創總共最後收在 165\.5」/)
  // ASR 那條 ⚠ 在第三欄，excerpt 取含 ⚠ 的欄
  assert.match(item(rows, 23).excerpt, /我第一版手改逐字稿/)
})

test('EP43 形狀：⚠ 在說明欄也抓得到', () => {
  const rows = parseCorrectionsText(EP43_STYLE)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].line, 7)
  assert.match(rows[0].excerpt, /兩集口徑差 2\.5 倍/)
})

test('EP45 形狀：⚠ 在錄音原話欄；無 ⚠ 的 row 不列管', () => {
  const rows = parseCorrectionsText(EP45_STYLE)
  assert.equal(rows.length, 2)
  assert.deepEqual(rows.map((r) => r.line), [7, 8])
})

test('EP44 形狀：零 ⚠ 回空陣，不崩', () => {
  assert.deepEqual(parseCorrectionsText(EP44_STYLE), [])
})

test('⚠️（U+26A0 U+FE0F 變體）與 ⚠ 都算', () => {
  const text = '| a | b |\n|---|---|\n| ⚠️ 有變體選擇符 | x |\n| ⚠ 無變體 | y |\n'
  assert.equal(parseCorrectionsText(text).length, 2)
})

test('表頭列即使含 ⚠ 也不算條目；分隔列 variations 不誤判', () => {
  const text = [
    '| ⚠ 狀態 | 說明 |',
    '|:---|:---:|',
    '| ⚠ 真條目 | x |',
  ].join('\n')
  const rows = parseCorrectionsText(text)
  assert.equal(rows.length, 1)
  assert.match(rows[0].excerpt, /真條目/)
})

// ---- evaluateEpisode ----
const twoItems = parseCorrectionsText(EP45_STYLE) // 2 條 ⚠
const sidecarOf = (...dispositions) => ({ dispositions })
const okReason = '該句所在的短影音候選段已整段不進字幕，錄音原話保留，無對外流通面'

test('無 sidecar：全部未裁處、零 error', () => {
  const r = evaluateEpisode(twoItems, null)
  assert.equal(r.undisposed.length, 2)
  assert.equal(r.disposed.length, 0)
  assert.deepEqual(r.errors, [])
})

test('四種 enum 各帶 anchor 都合格；非「判定不對外」不需 reason', () => {
  assert.deepEqual(DISPOSITION_TYPES, ['已對外更正', '已封鎖 Shorts', '判定不對外', '已重錄'])
  const types = ['已對外更正', '已封鎖 Shorts', '已重錄']
  types.forEach((type, i) => {
    const r = evaluateEpisode(
      [twoItems[i % 2]],
      sidecarOf({ key: twoItems[i % 2].row.slice(3, 12), type, anchor: `receipt-${i} 路徑或連結` }),
    )
    assert.equal(r.disposed.length, 1, type)
    assert.deepEqual(r.errors, [], type)
  })
})

test('「判定不對外」缺 reason／reason 太短 → 擋', () => {
  const key = twoItems[0].row.slice(3, 12)
  const noReason = evaluateEpisode([twoItems[0]], sidecarOf({ key, type: '判定不對外', anchor: 'anchor-長一點的字串' }))
  assert.equal(noReason.errors.length, 1)
  assert.match(noReason.errors[0], /reason/)
  const shortReason = evaluateEpisode([twoItems[0]], sidecarOf({ key, type: '判定不對外', anchor: 'anchor-長一點的字串', reason: '太短' }))
  assert.match(shortReason.errors[0], /reason/)
  const ok = evaluateEpisode([twoItems[0]], sidecarOf({ key, type: '判定不對外', anchor: 'anchor-長一點的字串', reason: okReason }))
  assert.deepEqual(ok.errors, [])
  assert.equal(ok.disposed.length, 1)
})

test('anchor 空或少於 8 字 → 擋（每種處置都要 receipt，不能只勾 enum）', () => {
  const key = twoItems[0].row.slice(3, 12)
  for (const anchor of ['', '短', '1234567']) {
    const r = evaluateEpisode([twoItems[0]], sidecarOf({ key, type: '已對外更正', anchor }))
    assert.equal(r.errors.length, 1, JSON.stringify(anchor))
    assert.match(r.errors[0], /anchor/)
  }
})

test('enum 外的 type → 擋', () => {
  const key = twoItems[0].row.slice(3, 12)
  const r = evaluateEpisode([twoItems[0]], sidecarOf({ key, type: '之後再說', anchor: 'anchor-長一點的字串' }))
  assert.match(r.errors[0], /不在處置 enum/)
})

test('孤兒 key（沒命中任何 row）→ 擋，條目仍算未裁處', () => {
  const r = evaluateEpisode(twoItems, sidecarOf({ key: '不存在的引文', type: '已對外更正', anchor: 'anchor-長一點的字串' }))
  assert.match(r.errors[0], /孤兒/)
  assert.equal(r.undisposed.length, 2)
})

test('寬 key 命中多條 → 擋（一 key 一標的，防一把掃）', () => {
  // 「|」開頭太寬？用兩 row 共有的片段——兩行都有「倍」不夠穩，直接造共用子串
  const wide = '⚠'
  const r = evaluateEpisode(twoItems, sidecarOf({ key: wide, type: '已封鎖 Shorts', anchor: 'anchor-長一點的字串' }))
  assert.match(r.errors[0], /命中 2 條/)
  assert.equal(r.undisposed.length, 2)
})

test('同一條 ⚠ 被兩筆處置重複裁處 → 擋', () => {
  const key = twoItems[0].row.slice(3, 12)
  const r = evaluateEpisode(twoItems, sidecarOf(
    { key, type: '已對外更正', anchor: 'anchor-第一筆收據' },
    { key, type: '已重錄', anchor: 'anchor-第二筆收據' },
  ))
  assert.match(r.errors.join('\n'), /重複裁處/)
})

test('sweep tripwire：兩筆「判定不對外」reason 或 anchor 相同 → 擋', () => {
  const [a, b] = twoItems
  const dupReason = evaluateEpisode(twoItems, sidecarOf(
    { key: a.row.slice(3, 12), type: '判定不對外', anchor: 'anchor-甲的收據', reason: okReason },
    { key: b.row.slice(3, 12), type: '判定不對外', anchor: 'anchor-乙的收據', reason: okReason },
  ))
  assert.match(dupReason.errors.join('\n'), /reason.*重複/)
  const dupAnchor = evaluateEpisode(twoItems, sidecarOf(
    { key: a.row.slice(3, 12), type: '判定不對外', anchor: 'anchor-同一個收據', reason: okReason },
    { key: b.row.slice(3, 12), type: '判定不對外', anchor: 'anchor-同一個收據', reason: '另一個獨立寫出來的理由，兩條脈絡不同所以各自表述才算數' },
  ))
  assert.match(dupAnchor.errors.join('\n'), /anchor.*重複/)
})

test('非「判定不對外」共用同一個 anchor 是合法的（兩句剪在同一支 Short）', () => {
  const [a, b] = twoItems
  const r = evaluateEpisode(twoItems, sidecarOf(
    { key: a.row.slice(3, 12), type: '已封鎖 Shorts', anchor: 'shorts.json 候選段 #2 整段刪除' },
    { key: b.row.slice(3, 12), type: '已封鎖 Shorts', anchor: 'shorts.json 候選段 #2 整段刪除' },
  ))
  assert.deepEqual(r.errors, [])
  assert.equal(r.disposed.length, 2)
})

test('dispositions 不是陣列 → 擋', () => {
  const r = evaluateEpisode(twoItems, { dispositions: 'nope' })
  assert.match(r.errors.join('\n'), /不是陣列/)
  assert.equal(r.undisposed.length, 2)
})

test('部分裁處：合格 entry 生效，其餘仍列未裁處', () => {
  const r = evaluateEpisode(twoItems, sidecarOf({ key: twoItems[0].row.slice(3, 12), type: '已對外更正', anchor: 'anchor-長一點的字串' }))
  assert.equal(r.disposed.length, 1)
  assert.equal(r.undisposed.length, 1)
  assert.deepEqual(r.errors, [])
})

// ---- adjudicate（兩層裁決）----
const E = (ep, text, sidecar = null) => ({ ep, items: parseCorrectionsText(text), sidecar })

test('pre-gate 未裁處 = debt，不擋出貨（ep < 47 的舊帳不能綁架新集）', () => {
  const { blockers, debt, blocks } = adjudicate({
    episodes: [E(42, EP42_STYLE), E(45, EP45_STYLE)],
    shipEp: 48,
  })
  assert.deepEqual(blockers, [])
  assert.equal(debt.filter((d) => d.kind === 'undisposed').length, 8)
  assert.equal(blocks, false)
})

test('governed 未裁處 = 擋下一集出貨', () => {
  const { blocks, blockers } = adjudicate({
    episodes: [E(47, EP45_STYLE)],
    shipEp: 48,
  })
  assert.equal(blocks, true)
  assert.equal(blockers.filter((b) => b.kind === 'undisposed').length, 2)
})

test('governed 全裁處 = 放行', () => {
  const items = parseCorrectionsText(EP45_STYLE)
  const sidecar = {
    dispositions: items.map((it, i) => ({ key: it.row.slice(3, 12), type: '已封鎖 Shorts', anchor: `shorts.json 候選段 #${i + 1} 已刪除` })),
  }
  const { blocks, blockers } = adjudicate({ episodes: [E(47, EP45_STYLE, sidecar)], shipEp: 48 })
  assert.equal(blocks, false)
  assert.deepEqual(blockers, [])
})

test('正在出的集數自己的 ⚠ 不在本次檢查範圍（brief：查 ep<N-1 與更早）', () => {
  const { blocks } = adjudicate({ episodes: [E(48, EP45_STYLE)], shipEp: 48 })
  assert.equal(blocks, false)
})

test('shipEp < sinceEp：不適用 blocking', () => {
  const { blocks, governs } = adjudicate({ episodes: [E(47, EP45_STYLE)], shipEp: 46 })
  assert.equal(governs, false)
  assert.equal(blocks, false)
})

test('backlog 模式（shipEp=null）：blockers 照樣列出，但 blocks=false', () => {
  const { blocks, governs, blockers } = adjudicate({ episodes: [E(47, EP45_STYLE)], shipEp: null })
  assert.equal(governs, false)
  assert.equal(blocks, false)
  assert.equal(blockers.length, 2)
})

test('governed sidecar 整體讀不了 → blocker；debt 層讀不了 → 只進 debt', () => {
  const broken = { __error: 'JSON parse error' }
  const governed = adjudicate({ episodes: [E(47, EP45_STYLE, broken)], shipEp: 48 })
  assert.equal(governed.blocks, true)
  assert.match(governed.blockers[0].message, /讀不了/)
  const debtLayer = adjudicate({ episodes: [E(42, EP42_STYLE, broken)], shipEp: 48 })
  assert.equal(debtLayer.blocks, false)
  assert.equal(debtLayer.debt.length >= 1, true)
})

test('sweepTally 統計已裁處分佈（可見性：整批掃進哪個出口一眼看穿）', () => {
  const items = parseCorrectionsText(EP45_STYLE)
  const sidecar = {
    dispositions: [
      { key: items[0].row.slice(3, 12), type: '判定不對外', anchor: 'anchor-甲的收據', reason: okReason },
      { key: items[1].row.slice(3, 12), type: '已封鎖 Shorts', anchor: 'shorts.json 候選段 #2 已刪除' },
    ],
  }
  const { sweepTally } = adjudicate({ episodes: [E(47, EP45_STYLE, sidecar)], shipEp: 48 })
  assert.deepEqual(sweepTally, { '判定不對外': 1, '已封鎖 Shorts': 1 })
})

test('SINCE_ERRATA_GATE = 47（與 FAN-STACK／human-writing 同一條生效線）', () => {
  assert.equal(SINCE_ERRATA_GATE, 47)
})
