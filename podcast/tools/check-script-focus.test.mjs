import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { currentDraftSha256 } from './lib/script-focus.mjs'

const CHECKER = path.join(import.meta.dirname, 'check-script-focus.mjs')

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function validDraft() {
  return `# EP51 口播稿

## 第一段 · 主張

<!-- script-focus:topic=broadcom role=main-thesis -->
Broadcom 的客製 ASIC 需求，真正要驗的是台股供應鏈有沒有一起接棒。

伺服器三檔是英業達、廣達、緯創，名字先講清楚再比較訂單與股價。

## 第二段 · 事件

<!-- script-focus:topic=broadcom role=event-checkpoint -->
Broadcom 下一次不必重講故事，直接看 9月4日財測能不能把需求落到供應鏈。
`
}

function validContract(episodeDir) {
  return {
    schema_version: 'script-focus/v1',
    episode: 'ep51',
    draft_sha256: currentDraftSha256(episodeDir),
    counted_sets: [
      {
        id: 'server-assemblers',
        triggers: ['伺服器三檔', '這三檔'],
        expected_count: 3,
        members: ['英業達', '廣達', '緯創'],
      },
    ],
    counted_set_exemptions: [],
    topics: [
      {
        id: 'broadcom',
        labels: ['Broadcom', '博通'],
        roles: [
          {
            id: 'main-thesis',
            required: true,
            new_information_any_of: ['客製 ASIC', '交換器'],
          },
          {
            id: 'event-checkpoint',
            required: true,
            new_information_any_of: ['財測', '9月4日'],
          },
        ],
      },
    ],
  }
}

function makeFixture(t, episodeArg = 'ep51') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'script-focus-'))
  const episodeDir = path.join(root, episodeArg)
  fs.mkdirSync(episodeDir, { recursive: true })
  fs.writeFileSync(path.join(episodeDir, 'draft.md'), validDraft())
  if (episodeArg === 'ep51') writeJson(path.join(episodeDir, 'script-focus-contract.json'), validContract(episodeDir))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return { root, episodeArg, episodeDir }
}

function reseal(fixture) {
  const file = path.join(fixture.episodeDir, 'script-focus-contract.json')
  const contract = JSON.parse(fs.readFileSync(file, 'utf8'))
  contract.draft_sha256 = currentDraftSha256(fixture.episodeDir)
  writeJson(file, contract)
}

function mutateDraft(fixture, mutation, { seal = true } = {}) {
  const file = path.join(fixture.episodeDir, 'draft.md')
  fs.writeFileSync(file, mutation(fs.readFileSync(file, 'utf8')))
  if (seal) reseal(fixture)
}

function run(fixture) {
  return spawnSync(process.execPath, [
    CHECKER,
    fixture.episodeArg,
    '--podcast-dir',
    fixture.root,
  ], { encoding: 'utf8' })
}

test('正例：集合第一次出現同段具名，Broadcom 各角色一次且都有新資訊', (t) => {
  const fixture = makeFixture(t)
  const child = run(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^PASS EP51 script focus/mu)
})

test('集合名稱可分兩句，但必須留在第一次出現的同一口播段', (t) => {
  const fixture = makeFixture(t)
  mutateDraft(fixture, (draft) => draft.replace(
    '伺服器三檔是英業達、廣達、緯創，名字先講清楚再比較訂單與股價。',
    '伺服器三檔先把名字講清楚。英業達、廣達、緯創，再比較訂單與股價。',
  ))
  const child = run(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
})

test('hostile mutation：伺服器三檔少講一檔必須 fail closed', (t) => {
  const fixture = makeFixture(t)
  mutateDraft(fixture, (draft) => draft.replace('英業達、廣達、緯創', '英業達、廣達'))
  const child = run(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /第一次出現時，請在同一口播段直接講完英業達、廣達、緯創/u)
  assert.match(child.stdout, /目前缺：緯創/u)
})

test('hostile mutation：名稱拖到下一段才補，不算第一次提及已具名', (t) => {
  const fixture = makeFixture(t)
  mutateDraft(fixture, (draft) => draft.replace(
    '伺服器三檔是英業達、廣達、緯創，名字先講清楚再比較訂單與股價。',
    '伺服器三檔先看方向。\n\n名單是英業達、廣達、緯創，再比較訂單與股價。',
  ))
  const child = run(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /目前缺：英業達、廣達、緯創/u)
})

test('hostile mutation：稿內新增未登錄的「兩檔」集合必須 BLOCKED', (t) => {
  const fixture = makeFixture(t)
  mutateDraft(fixture, (draft) => `${draft}\n另外還有網通兩檔，之後再說。\n`)
  const child = run(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /未登錄的數字集合「兩檔」/u)
  assert.match(child.stdout, /counted_sets 具名成分/u)
})

test('非股票集合只能逐詞豁免，且必須留下具體理由', (t) => {
  const fixture = makeFixture(t)
  mutateDraft(fixture, (draft) => `${draft}\n這個月有三檔節目，排程不代表股票名單。\n`)
  const contractFile = path.join(fixture.episodeDir, 'script-focus-contract.json')
  const contract = JSON.parse(fs.readFileSync(contractFile, 'utf8'))
  contract.counted_set_exemptions.push({
    trigger: '三檔節目',
    reason: '這裡是在說節目排程，不是三檔股票集合。',
  })
  writeJson(contractFile, contract)
  const child = run(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
})

test('hostile mutation：Broadcom 同一角色跨段再講一次必須 BLOCKED', (t) => {
  const fixture = makeFixture(t)
  mutateDraft(fixture, (draft) => draft.replace(
    'topic=broadcom role=event-checkpoint',
    'topic=broadcom role=main-thesis',
  ))
  const child = run(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /角色 main-thesis 出現 2 段/u)
  assert.match(child.stdout, /同一角色最多一次/u)
})

test('hostile mutation：Broadcom 後段沒有 role marker，不能靠模型自稱有新意', (t) => {
  const fixture = makeFixture(t)
  mutateDraft(fixture, (draft) => draft.replace(
    '<!-- script-focus:topic=broadcom role=event-checkpoint -->\n',
    '',
  ))
  const child = run(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /第 2 個口播段沒有角色標記/u)
})

test('hostile mutation：換了角色名稱但沒有該角色的新資訊仍然 BLOCKED', (t) => {
  const fixture = makeFixture(t)
  mutateDraft(fixture, (draft) => draft
    .replace('9月4日', '下週')
    .replace('財測', '結果'))
  const child = run(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /event-checkpoint 段沒有新增該角色資訊/u)
  assert.match(child.stdout, /財測／9月4日/u)
})

test('hidden code fence 與 HTML comment 不算口播提及或數字集合', (t) => {
  const fixture = makeFixture(t)
  mutateDraft(fixture, (draft) => `${draft}

<!-- Broadcom 再講一次，還有冷門五檔。 -->

\`\`\`text
Broadcom 再講一次，還有冷門五檔。
\`\`\`
`)
  const child = run(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
})

test('contract 必須綁 current draft SHA，避免改稿後沿用舊審核', (t) => {
  const fixture = makeFixture(t)
  mutateDraft(fixture, (draft) => `${draft}\n普通補充，不改語意。\n`, { seal: false })
  const child = run(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /沒有綁到 current draft\.md/u)
  assert.match(child.stdout, /目前 SHA256=[a-f0-9]{64}/u)
})

test('EP51 起缺 contract 必須 fail closed；EP50 明確不倒打', (t) => {
  const ep51 = makeFixture(t)
  fs.unlinkSync(path.join(ep51.episodeDir, 'script-focus-contract.json'))
  let child = run(ep51)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /EP51 起錄音前必填/u)

  const ep50 = makeFixture(t, 'ep50')
  child = run(ep50)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /自 EP51 起生效/u)
})

test('不同角色不可共用同一新資訊錨點，否則 schema 自己就在放水', (t) => {
  const fixture = makeFixture(t)
  const file = path.join(fixture.episodeDir, 'script-focus-contract.json')
  const contract = JSON.parse(fs.readFileSync(file, 'utf8'))
  contract.topics[0].roles[1].new_information_any_of = ['客製 ASIC']
  writeJson(file, contract)
  const child = run(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /不同角色必須有不同的新資訊錨點/u)
})

test('新資訊錨點不能只填 Broadcom 自己，避免形式上有 role、內容仍原地打轉', (t) => {
  const fixture = makeFixture(t)
  const file = path.join(fixture.episodeDir, 'script-focus-contract.json')
  const contract = JSON.parse(fs.readFileSync(file, 'utf8'))
  contract.topics[0].roles[0].new_information_any_of = ['Broadcom']
  writeJson(file, contract)
  const child = run(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /不能只重複主題名稱「Broadcom」/u)
})
