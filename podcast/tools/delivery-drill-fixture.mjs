// 測試專用：隔離根目錄＋顯式模型／Notion 替身。不叫任何付費模型、不寫真 Notion、不碰任何真實集數。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { deliverySubject } from './run-podcast-delivery-job.mjs'

export const SCRIPT_V1 = '# 第一段\n大家好，市場觀察。\n外資本週賣超 1,234 億元，連三週站在賣方。\n這是本週的背景。\n# 第二段\n每週對帳單。\n# 第三段\n持倉。'
const SUPPORT = ['research-codex.md', 'editorial-debate.md', 'editorial-thesis.md', 'audience-brief.json', 'rundown.md', 'script-focus-contract.json']
const REASON = 'fixture only; does not assert any real editorial or financial quality. '.repeat(2)

export function drillFixture(t, { ep = 'ep56', slot = 'fri' } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'delivery-drill-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const date = slot === 'wed' ? '2026-09-16' : '2026-09-18'
  const write = (p, value) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), typeof value === 'string' ? value : JSON.stringify(value)) }
  const read = p => fs.readFileSync(path.join(root, p), 'utf8')
  write('tools/episode-types.json', fs.readFileSync(path.join(import.meta.dirname, 'episode-types.json'), 'utf8'))
  write('episode-registry.json', { schema_version: 1, active_episode: ep, episodes: { [ep]: { episode: Number(ep.slice(2)), air_date: date, weekday: slot, slot_type: slot, status: 'in_production', previous_published_episode: 'ep54', exception: null } } })
  for (const phase of ['research', 'writing']) write(`${ep}/cowork/brief.${phase}.json`, { required_inputs: [] })
  write(`${ep}/cowork/staged/research-pack.md`, '隔離研究包：外資本週賣超 1,243 億元（來源：隔離 fixture）。')
  write(`${ep}/cowork/staged/broadcast-script.md`, SCRIPT_V1)
  write(`${ep}/cowork/staged/title-and-description.md`, `## 推薦標題\nEP.${ep.slice(2)}｜隔離演練\n## 節目描述\n觀察市場。\n非投資建議。`)
  write(`${ep}/cowork/review.md`, 'self-review v1（inspector 由測試替身注入）')
  const job = `data/delivery-jobs/${ep}`
  const activity = { models: [], gates: 0, remoteWrites: 0, acquisitions: 0, releases: 0, failNotion: false,
    codex: 'ACCEPT', final: 'ACCEPT', issues: ['事實錯誤'], factsVerified: 'all', briefs: {} }
  const state = () => JSON.parse(read(`${job}/latest.json`))
  const runner = async (file, args) => {
    if (file !== '/bin/bash') { activity.gates++; return { code: 0 } } // 錄前 gate 替身；真 checker 另以負例驗
    const brief = path.basename(args.at(-1)), n = state().attempts
    activity.briefs[brief] = fs.readFileSync(args.at(-1), 'utf8')
    if (brief === `claude-${n}.md`) { activity.models.push(`claude-review-${n}`); write(`${job}/claude-review-${n}.md`, `第二讀原文 round ${n}\n`.repeat(30)) }
    if (brief === `codex-${n}.md`) {
      activity.models.push(`codex-review-${n}`)
      if (activity.codex === 'REJECT') { write(`${job}/codex-review-${n}.json`, { verdict: 'REJECT', issues: activity.issues }); return { code: 0 } }
      for (const name of SUPPORT) write(`${job}/proposal-${n}/${name}`, `isolated ${name}`)
      const review = { verdict: 'ACCEPT', subject_sha256: deliverySubject(root, ep, n), issues: [], reason: REASON }
      const facts = state().rounds.at(-1).scope.facts ?? []
      if (activity.factsVerified === 'all') review.changed_facts_verified = facts.map(token => ({ token, evidence: '研究包 staged/research-pack.md 第 1 行' }))
      write(`${job}/codex-review-${n}.json`, review)
    }
    if (brief === `confirm-${n}.md`) {
      activity.models.push(`claude-final-${n}`)
      const decision = { verdict: activity.final, subject_sha256: deliverySubject(root, ep, n), issues: activity.final === 'ACCEPT' ? [] : activity.issues, reason: REASON }
      write(`${job}/claude-final-${n}.json`, decision)
    }
    return { code: 0 }
  }
  let page, blocks = []
  const client = { close() {}, async call(name, a) {
    if (name === 'API_post_search') return { results: [], has_more: false }
    if (name === 'API_retrieve_a_database') return { properties: { 名稱: { type: 'title' } } }
    if (name === 'API_post_page') { activity.remoteWrites++; page = { id: 'drill-page', url: 'https://www.notion.so/drill-page', parent: a.parent, properties: { 名稱: { type: 'title', ...a.properties.名稱 } } }; return page }
    if (name === 'API_retrieve_a_page') return page
    if (name === 'API_get_block_children') return { results: structuredClone(blocks), has_more: false }
    if (name === 'API_patch_block_children') { activity.remoteWrites++; blocks.push(...a.children.map((b, i) => ({ ...b, id: `b${blocks.length + i}` }))); return { results: [] } }
    throw Error(`unexpected Notion call ${name}`)
  } }
  let handoff = { state: 'SELF_REVIEWED_DRAFT' }
  const options = { podcastDir: root, workspaceRoot: root, now: new Date(`${date}T17:00:00+08:00`), runner,
    inspect: () => handoff,
    acquire: () => { activity.acquisitions++; return { token: 'drill' } },
    release: () => { activity.releases++ },
    reconcile: () => {},
    notionClient: async () => { if (activity.failNotion) throw Error('NOTION_MCP_TIMEOUT（演練替身）'); return client },
  }
  return { root, ep, job, write, read, state, activity, options, setHandoff: value => { handoff = value } }
}
