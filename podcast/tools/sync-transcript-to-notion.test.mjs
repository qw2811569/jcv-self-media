import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const toolsDir = import.meta.dirname
const pageId = '00000000-0000-0000-0000-000000000060'
const otherPageId = '00000000-0000-0000-0000-000000000059'
const heading = '逐字稿（正式上架音檔，非錄音母帶 · 含 0 支短影音標記 · ASR 初稿未聽校）'
const canonical = `# ${heading}\n\n[00:00] 本人原話\n[00:02] 第二句\n`
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex')
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value))
const block = (type, text, id) => ({ object: 'block', id, type, has_children: false,
  [type]: type === 'divider' ? {} : { rich_text: [{ type: 'text', text: { content: text, link: null },
    plain_text: text, annotations: { strikethrough: false } }], color: 'default' } })
const prefix = () => [block('paragraph', '原稿，保留本人手改', 'original'),
  block('heading_2', '持倉動作', 'original-heading'), block('paragraph', '原稿收尾', 'original-last')]

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'notion-append-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'tools/lib'), { recursive: true })
  const runner = path.join(root, 'tools/sync-transcript-to-notion.mjs')
  fs.copyFileSync(process.env.SYNC_RUNNER || path.join(toolsDir, 'sync-transcript-to-notion.mjs'), runner)
  fs.copyFileSync(path.join(toolsDir, 'lib/transcript-reading-heading.mjs'), path.join(root, 'tools/lib/transcript-reading-heading.mjs'))
  const live = path.join(root, 'live.json')
  const calls = path.join(root, 'calls.json')
  const source = path.join(root, 'canonical.md')
  const out = path.join(root, 'out')
  const snapshot = path.join(out, 'notion-append-prefix.json')
  write(live, { blocks: prefix(), childTrees: {}, controls: {} })
  write(calls, [])
  fs.writeFileSync(source, canonical)
  const preloader = path.join(root, 'fake-api.mjs')
  fs.writeFileSync(preloader, `import fs from 'node:fs';
const live=${JSON.stringify(live)}, calls=${JSON.stringify(calls)}, pageId=${JSON.stringify(pageId)};
let childReads=0;
globalThis.fetch=async (url, options) => {
  const u=new URL(url), method=options.method;
  const state=JSON.parse(fs.readFileSync(live));
  const log=JSON.parse(fs.readFileSync(calls));
  const body=options.body ? JSON.parse(options.body) : null;
  log.push({method,path:u.pathname,body}); fs.writeFileSync(calls,JSON.stringify(log));
  let payload;
  const parent=u.pathname.split('/')[3];
  if (method==='GET' && u.pathname.includes('/pages/')) {
    payload={id:parent,properties:{Name:{type:'title',title:[{plain_text:'EP.60｜fixture'}]}}};
  } else if (method==='GET' && u.pathname.endsWith('/children')) {
    if (parent===pageId) {
      childReads++;
      if (childReads===2 && state.controls.freshPrefixChange) {
        state.blocks[0].paragraph.rich_text[0].text.content+='改';
        state.blocks[0].paragraph.rich_text[0].plain_text+='改';
      }
      if (childReads===2 && state.controls.freshUnknownTail) state.blocks.push({id:'unknown',type:'divider',divider:{},has_children:false});
    }
    payload={results:parent===pageId ? state.blocks : (state.childTrees[parent] || []),has_more:false};
  } else if (method==='PATCH' && u.pathname.endsWith('/children')) {
    const created=body.children.map((b,i)=>({...b,id:'created-'+state.blocks.length+'-'+i,has_children:false}));
    state.blocks.push(...created);
    if (state.controls.corruptReadback) {
      const last=state.blocks.at(-1); last.paragraph.rich_text[0].text.content+='改';
    }
    if (state.controls.mutatePrefixAfterAppend) state.blocks[0].paragraph.rich_text[0].text.content+='改';
    payload={results:created};
  } else if (method==='PATCH' && body?.archived!==undefined) {
    state.blocks=state.blocks.filter(b=>b.id!==parent); payload={id:parent,archived:body.archived};
  } else { throw Error('UNEXPECTED_REQUEST '+method+' '+u.pathname); }
  fs.writeFileSync(live,JSON.stringify(state));
  return new Response(JSON.stringify(payload),{status:200});
};\n`)
  const run = (extra = []) => spawnSync(process.execPath, ['--import', preloader, runner,
    '--page-id', pageId, '--transcript', source, '--out-dir', out, '--expect-title-prefix', 'EP.60｜', ...extra], {
    encoding: 'utf8', env: { ...process.env, NOTION_TOKEN: 'SYNTHETIC_TEST_ONLY', OPENAPI_MCP_HEADERS: '' },
  })
  return { root, runner, source, live, calls, out, snapshot, run }
}

function check(f) {
  const result = f.run(['--append-only'])
  assert.equal(result.status, 0, result.stderr)
  return hash(fs.readFileSync(f.snapshot))
}
const apply = (f, snapshotHash) => f.run(['--append-only', '--apply', '--prefix-snapshot', f.snapshot,
  '--expect-prefix-snapshot-sha256', snapshotHash])
const mutateLive = (f, mutate) => { const state = read(f.live); mutate(state); write(f.live, state) }
const mutations = (f) => read(f.calls).filter((call) => call.method !== 'GET')
const resetCalls = (f) => write(f.calls, [])
function blocked(f, result, error) {
  assert.equal(mutations(f).length, 0, '被阻擋的 apply 不得送 mutation API')
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stderr, error)
}

test('append-only 真 CLI：無節目描述，check 零寫入、apply 保留原稿、收據 byte 一致', (t) => {
  const f = fixture(t), snapshotHash = check(f)
  assert.equal(mutations(f).length, 0)
  const plan = read(path.join(f.out, 'notion-append-only-check-summary.json'))
  assert.equal(plan.preserved_blocks, 3)
  assert.equal(plan.append_blocks, 2)
  assert.deepEqual(plan.append_type_counts, { heading_1: 1, paragraph: 1 })
  assert.equal(plan.delete_blocks, 0)
  const result = apply(f, snapshotHash)
  assert.equal(result.status, 0, result.stderr)
  const actual = read(f.live).blocks
  assert.deepEqual(actual.slice(0, 3), prefix())
  assert.equal(actual.length, 5)
  assert.equal(actual[3].type, 'heading_1')
  assert.equal(actual[3].heading_1.rich_text[0].text.content, heading)
  assert.equal(actual[4].paragraph.rich_text.map((r) => r.text.content).join(''), '[00:00] 本人原話\n[00:02] 第二句')
  assert.equal(fs.readFileSync(path.join(f.out, 'notion-append-after.txt'), 'utf8'), canonical)
  const receipt = read(path.join(f.out, 'notion-append-only-summary.json'))
  assert.equal(receipt.readback_sha256, hash(canonical))
  assert.ok(Number.isFinite(Date.parse(receipt.readback_at)))
  assert.deepEqual(receipt.created_block_ids, actual.slice(3).map((b) => b.id))
  assert.equal(hash(fs.readFileSync(f.snapshot)), snapshotHash)
  assert.equal(mutations(f).length, 1)
  assert.equal(fs.existsSync(path.join(f.root, 'data/notion-sync-state.json')), false)
})

test('相同逐字稿冪等：apply 重跑、新 check 都零寫入', (t) => {
  const f = fixture(t), snapshotHash = check(f)
  assert.equal(apply(f, snapshotHash).status, 0)
  resetCalls(f)
  assert.equal(apply(f, snapshotHash).status, 0)
  assert.equal(check(f), snapshotHash)
  assert.equal(mutations(f).length, 0)
  assert.equal(read(path.join(f.out, 'notion-append-only-summary.json')).append_blocks, 0)
})

for (const [name, mutate] of [
  ['前綴改一字', (state) => { state.blocks[0].paragraph.rich_text[0].text.content += '改' }],
  ['前綴少一塊', (state) => { state.blocks.splice(1, 1) }],
  ['前綴順序交換', (state) => { [state.blocks[0], state.blocks[1]] = [state.blocks[1], state.blocks[0]] }],
  ['前綴格式更動', (state) => { state.blocks[0].paragraph.color = 'red' }],
]) {
  test(`mutation：${name}即停，零 mutation`, (t) => {
    const f = fixture(t), snapshotHash = check(f)
    mutateLive(f, mutate)
    resetCalls(f)
    blocked(f, apply(f, snapshotHash), /APPEND_PREFIX_CHANGED/u)
    assert.equal(hash(fs.readFileSync(f.snapshot)), snapshotHash)
  })
}

test('mutation：前綴巢狀內容改一字也停', (t) => {
  const f = fixture(t)
  mutateLive(f, (state) => { state.blocks[0].has_children = true; state.childTrees.original = [block('paragraph', '子原稿', 'child')] })
  const snapshotHash = check(f)
  mutateLive(f, (state) => { state.childTrees.original[0].paragraph.rich_text[0].text.content += '改' })
  resetCalls(f)
  blocked(f, apply(f, snapshotHash), /APPEND_PREFIX_CHANGED/u)
})

test('mutation：頁尾已有不同逐字稿，check/apply 皆停', (t) => {
  const f = fixture(t), snapshotHash = check(f)
  mutateLive(f, (state) => { state.blocks.push(block('heading_1', heading, 'old-heading'), block('paragraph', '[00:00] 不同內容', 'old-body')) })
  resetCalls(f)
  blocked(f, f.run(['--append-only']), /APPEND_DIFFERENT_TRANSCRIPT/u)
  blocked(f, apply(f, snapshotHash), /APPEND_DIFFERENT_TRANSCRIPT/u)
})

test('mutation：未知頁尾停；不把新段落偷收為前綴', (t) => {
  const f = fixture(t), snapshotHash = check(f)
  mutateLive(f, (state) => state.blocks.push(block('paragraph', '未知頁尾', 'unknown')))
  resetCalls(f)
  blocked(f, apply(f, snapshotHash), /APPEND_UNKNOWN_TAIL/u)
})

test('mutation：快照 hash 不符，零寫入', (t) => {
  const f = fixture(t)
  check(f); resetCalls(f)
  blocked(f, apply(f, '0'.repeat(64)), /APPEND_SNAPSHOT_HASH_MISMATCH/u)
})

test('mutation：apply 沒 check／沒有 hash 不准寫', (t) => {
  const f = fixture(t)
  blocked(f, apply(f, '0'.repeat(64)), /APPEND_SNAPSHOT_MISSING/u)
  blocked(f, f.run(['--append-only', '--apply']), /必須帶 --expect-prefix-snapshot-sha256/u)
})

test('mutation：快照換 page／canonical，即使附新 hash 也停', (t) => {
  const f = fixture(t)
  check(f)
  const snapshot = read(f.snapshot)
  snapshot.page_id = otherPageId; write(f.snapshot, snapshot)
  blocked(f, apply(f, hash(fs.readFileSync(f.snapshot))), /APPEND_SNAPSHOT_INVALID/u)
  snapshot.page_id = pageId; write(f.snapshot, snapshot)
  fs.writeFileSync(f.source, canonical.replace('本人原話', '新稿'))
  blocked(f, apply(f, hash(fs.readFileSync(f.snapshot))), /APPEND_SNAPSHOT_INVALID/u)
})

for (const [control, error] of [['freshPrefixChange', /APPEND_PREFIX_CHANGED/u], ['freshUnknownTail', /APPEND_UNKNOWN_TAIL/u]]) {
  test(`mutation：寫前 fresh fetch 偵測 ${control}`, (t) => {
    const f = fixture(t), snapshotHash = check(f)
    mutateLive(f, (state) => { state.controls[control] = true })
    resetCalls(f)
    blocked(f, apply(f, snapshotHash), error)
  })
}

for (const control of ['corruptReadback', 'mutatePrefixAfterAppend']) {
  test(`mutation：${control} 寫後失敗保留現場，零 delete/archive`, (t) => {
    const f = fixture(t), snapshotHash = check(f)
    mutateLive(f, (state) => { state.controls[control] = true })
    resetCalls(f)
    const result = apply(f, snapshotHash)
    assert.notEqual(result.status, 0)
    assert.equal(mutations(f).length, 1)
    assert.ok(mutations(f).every((call) => call.path.endsWith('/children') && call.body.children))
    const failure = read(path.join(f.out, 'notion-append-only-failure.json'))
    assert.equal(failure.delete_blocks, 0)
    assert.equal(failure.archive_blocks, 0)
    assert.ok(failure.readback_at)
    assert.equal(fs.existsSync(path.join(f.out, 'notion-append-sync-state.json')), false)
  })
}

for (const [action, injected] of [
  ['archive', 'await patchArchived(auth.headers, fresh.blocks[0].id, true)'],
  ['DELETE', "await notionRequest(auth.headers, 'DELETE', `/blocks/${fresh.blocks[0].id}`)"],
]) test(`mutation：故意接上 ${action} 路徑，HTTP 邊界拒絕`, (t) => {
  const f = fixture(t), snapshotHash = check(f)
  const original = fs.readFileSync(f.runner, 'utf8')
  assert.ok(original.includes("    if (fresh.state === 'append') {"))
  fs.writeFileSync(f.runner, original.replace("    if (fresh.state === 'append') {",
    `    ${injected}\n    if (fresh.state === 'append') {`))
  resetCalls(f)
  blocked(f, apply(f, snapshotHash), /APPEND_ONLY_DELETE_FORBIDDEN/u)
  assert.deepEqual(read(f.live).blocks, prefix())
})

test('原取代模式保持無節目描述即拒絕，未 opt-in 不使用快照', (t) => {
  const f = fixture(t)
  blocked(f, f.run(), /找到 0 個「節目描述」/u)
  assert.equal(fs.existsSync(f.snapshot), false)
})
