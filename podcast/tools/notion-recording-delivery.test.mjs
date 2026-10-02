import test from 'node:test'
import assert from 'node:assert/strict'
import { recordingProjection, syncRecordingNotion, readbackDigest } from './lib/notion-recording-delivery.mjs'

const projection = () => recordingProjection('# 第一段\n大家好。\n<!-- private -->\n## 第二段\n本週觀察。', '## 推薦標題\nEP.55｜測試標題\n\n## 節目描述\n描述\n非投資建議。')
function mock() {
  const state = { blocks: [], writes: 0, saved: null, existing: [], page: null, loseAppend: false }
  const client = { async call(name, a) {
    if (name === 'API_post_search') return { results: state.existing, has_more: false }
    if (name === 'API_retrieve_a_database') return { properties: { 名稱: { type: 'title' } } }
    if (name === 'API_post_page') {
      state.writes++; state.page = { id: 'page1', url: 'https://notion.so/page1', parent: a.parent, properties: { 名稱: { type: 'title', ...a.properties.名稱 } } }; return state.page
    }
    if (name === 'API_retrieve_a_page') return state.page
    if (name === 'API_get_block_children') return { results: structuredClone(state.blocks), has_more: false }
    if (name === 'API_patch_block_children') {
      state.writes++; state.blocks.push(...a.children.map((b, i) => ({ ...b, id: `b${state.blocks.length + i}`, has_children: false })))
      if (state.loseAppend) { state.loseAppend = false; throw Error('network response lost') }
      return { results: [] }
    }
    assert.fail(name)
  } }
  const run = () => syncRecordingNotion({ client, episode: 'ep55', projection: projection(), prior: state.saved, save: async value => { state.saved = structuredClone(value) } })
  return { state, client, run }
}
test('public projection keeps description/divider/full script, excludes hidden notes', () => {
  const p = projection()
  assert.equal(p.title, 'EP.55｜測試標題')
  assert.equal(p.layout_version, 1)
  assert.deepEqual(p.paragraphs, ['描述', '非投資建議。', null, '第一段', '大家好。', '第二段', '本週觀察。'])
  assert.throws(() => recordingProjection('稿', '## 推薦標題\n'), /INVALID/u)
  assert.throws(() => recordingProjection('稿', '## 推薦標題\n測試標題\n## 節目描述\n描述'), /TITLE_EP_INVALID/u)
})

test('public projection excludes title-file numeric backup between lint markers', () => {
  const script = '# 第一段\n大家好。'
  const title = `## 推薦標題\nEP.56｜測試標題\n\n## 節目描述\n公開鉤子\n<!-- lint-ignore-start -->\n（內部）逐條數字備查\n- 大盤：只供 gate\n<!-- lint-ignore-end -->\n本節目為個人研究分享。`
  const p = recordingProjection(script, title)
  assert.deepEqual(p.paragraphs, ['公開鉤子', '本節目為個人研究分享。', null, '第一段', '大家好。'])
})
test('public projection normalizes markdown bullet markers for Notion list blocks', () => {
  const p = recordingProjection('大家好，歡迎收聽韭菜之聲，我是奎叔。', '## 推薦標題\nEP.56｜測試\n\n## 節目描述\n開場\n- 第一個鉤子\n* 第二個鉤子')
  assert.deepEqual(p.paragraphs, ['開場', '第一個鉤子', '第二個鉤子', null, '大家好，歡迎收聽韭菜之聲，我是奎叔。'])
})
test('EP60 recording page makes fixed Wednesday units visible without changing spoken words', async () => {
  const script = '# EP.60｜測試\n## 第一段｜大盤週報＋本週族群榜\n大盤內容。\n接著是本週族群榜。\n晶心科與雷科。\n## 第二段｜每週對帳單與主題\n對帳內容。\n## 第三段｜持倉動作\n今天沒有交易。'
  const title = '## 推薦標題\nEP.60｜測試\n## 節目描述\n摘要'
  const p = recordingProjection(script, title)
  assert.equal(p.layout_version, 2)
  assert.deepEqual(p.blocks.filter(b => b.type.startsWith('heading')).map(b => [b.type, b.text]), [
    ['heading_1', 'EP.60｜測試'], ['heading_2', '第一段｜大盤週報＋本週族群榜'],
    ['heading_3', '接著是本週族群榜。'], ['heading_2', '第二段｜每週對帳單與主題'],
    ['heading_2', '第三段｜持倉動作'],
  ])
  const f = mock()
  const receipt = await syncRecordingNotion({ client: f.client, episode: 'ep60', projection: p,
    save: async value => { f.state.saved = structuredClone(value) } })
  assert.equal(receipt.layout_version, 2)
  assert.equal(f.state.blocks.find(b => b.heading_3?.rich_text?.[0]?.text?.content === '接著是本週族群榜。')?.type, 'heading_3')
  const before = f.state.writes
  // 真實 Notion「轉成文字」：payload 搬到新型別的鍵下，文字一字不改。只改 .type 會讓
  // 文字讀成空字串，擋下的理由變成「文字不同」，型別比對拿掉也照樣綠（F1）。
  const heading = f.state.blocks.find(b => b.type === 'heading_3')
  heading.paragraph = heading.heading_3; delete heading.heading_3; heading.type = 'paragraph'
  assert.equal(heading.paragraph.rich_text[0].text.content, '接著是本週族群榜。')
  await assert.rejects(syncRecordingNotion({ client: f.client, episode: 'ep60', projection: p,
    prior: receipt, save: async () => {} }), /OWNER_EDIT/u)
  assert.equal(f.state.writes, before)
})
test('EP60 本人把段落轉成標題（文字相同）也是本人手改：保留頁面、零寫入', async () => {
  const script = '# EP.60｜測試\n## 第一段｜大盤週報＋本週族群榜\n大盤內容。\n接著是本週族群榜。\n晶心科與雷科。\n## 第二段｜每週對帳單與主題\n對帳內容。\n## 第三段｜持倉動作\n今天沒有交易。'
  const p = recordingProjection(script, '## 推薦標題\nEP.60｜測試\n## 節目描述\n摘要')
  const f = mock()
  const receipt = await syncRecordingNotion({ client: f.client, episode: 'ep60', projection: p, save: async () => {} })
  const before = f.state.writes
  const paragraph = f.state.blocks.find(b => b.paragraph?.rich_text?.[0]?.text?.content === '大盤內容。')
  paragraph.heading_3 = paragraph.paragraph; delete paragraph.paragraph; paragraph.type = 'heading_3'
  await assert.rejects(syncRecordingNotion({ client: f.client, episode: 'ep60', projection: p,
    prior: receipt, save: async () => {} }), /OWNER_EDIT/u)
  assert.equal(f.state.writes, before)
})
test('型別讀回指紋與 v2 投影指紋都含 block 型別；EP59 舊版投影只看文字（F5）', () => {
  const title = n => `## 推薦標題\nEP.${n}｜測試\n## 節目描述\n摘要`
  const headingVersion = recordingProjection('開場。\n## 第二段｜對帳\n內容。', title(60))
  const paragraphVersion = recordingProjection('開場。\n第二段｜對帳\n內容。', title(60))
  assert.deepEqual(headingVersion.paragraphs, paragraphVersion.paragraphs, '文字完全相同')
  assert.notEqual(headingVersion.sha256, paragraphVersion.sha256, '只差型別，v2 投影指紋也要不同')
  assert.equal(recordingProjection('開場。\n## 第二段｜對帳\n內容。', title(59)).sha256,
    recordingProjection('開場。\n第二段｜對帳\n內容。', title(59)).sha256, 'EP59 以前 v1 只看文字，不回頭重解讀舊頁')
  const block = (type, text) => ({ type, [type]: { rich_text: [{ plain_text: text }] } })
  assert.notEqual(readbackDigest([block('heading_3', '接著是本週族群榜。')]), readbackDigest([block('paragraph', '接著是本週族群榜。')]))
})
test('Notion create+readback and unchanged retry does zero extra writes', async () => {
  const f = mock(); const r = await f.run()
  assert.equal(r.status, 'DELIVERED'); assert.equal(r.managed_ids.length, 7)
  assert.equal(f.state.blocks[2].type, 'divider')
  assert.equal(f.state.blocks[3].type, 'paragraph', 'legacy EP55 append stays paragraph-only')
  const writes = f.state.writes
  assert.equal((await f.run()).status, 'DELIVERED'); assert.equal(f.state.writes, writes)
})
test('title EP mismatch fails before Notion search or write', async () => {
  const f = mock()
  await assert.rejects(syncRecordingNotion({ client: f.client, episode: 'ep60', projection: projection(),
    save: async () => {} }), /EPISODE_MISMATCH/u)
  assert.equal(f.state.writes, 0)
})
test('lost append response resumes exact prefix without duplication', async () => {
  const f = mock(); f.state.loseAppend = true
  await assert.rejects(f.run(), /response lost/u)
  assert.equal(f.state.saved.status, 'APPENDING')
  const writes = f.state.writes
  assert.equal((await f.run()).status, 'DELIVERED'); assert.equal(f.state.writes, writes)
})
test('owner changed paragraph or removed block is preserved', async () => {
  for (const change of ['edit', 'delete']) {
    const f = mock(); await f.run()
    if (change === 'edit') f.state.blocks[0].paragraph.rich_text[0].text.content = '本人修改'
    else f.state.blocks.pop()
    const before = JSON.stringify(f.state.blocks), writes = f.state.writes
    await assert.rejects(f.run(), /OWNER_EDIT|MANAGED_BLOCKS_CHANGED/u)
    assert.equal(JSON.stringify(f.state.blocks), before); assert.equal(f.state.writes, writes)
  }
})
test('existing matching episode blocks duplicate creation', async () => {
  const f = mock(); f.state.existing = [{ properties: { 名稱: { type: 'title', title: [{ plain_text: 'EP.55｜先前頁面' }] } } }]
  await assert.rejects(f.run(), /EXISTING_PAGE/u); assert.equal(f.state.writes, 0)
})
test('changed source or wrong parent never overwrites remote content', async () => {
  const f = mock(); await f.run(); const writes = f.state.writes
  f.state.saved.projection_sha256 = 'changed'
  await assert.rejects(f.run(), /SOURCE_CHANGED/u)
  f.state.saved.projection_sha256 = projection().sha256
  f.state.page.parent = { database_id: 'someone-else' }
  await assert.rejects(f.run(), /PAGE_STATE/u); assert.equal(f.state.writes, writes)
})
test('lost create response never creates a duplicate even if search has not indexed the new page', async () => {
  const f = mock()
  const call = f.client.call
  f.client.call = async (name, args) => {
    const response = await call(name, args)
    if (name === 'API_post_page') throw Error('create response lost')
    return response
  }
  await assert.rejects(f.run(), /response lost/u)
  assert.equal(f.state.saved.status, 'CREATING'); assert.equal(f.state.writes, 1)
  await assert.rejects(f.run(), /CREATE_UNCERTAIN/u)
  assert.equal(f.state.writes, 1)
})
