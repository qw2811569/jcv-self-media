import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')
const repoDir = path.resolve(podcastDir, '..')
const read = (rel) => fs.readFileSync(path.join(repoDir, rel), 'utf8')

function frontmatterDescription(markdown) {
  return markdown.match(/^---\n[\s\S]*?^description:\s*(.+)$/m)?.[1]?.trim() ?? null
}

test('Claude 與 Codex 都能 discovery podcast-episode，Codex adapter 只指 canonical skill', () => {
  const claudeRel = '.claude/skills/podcast-episode/SKILL.md'
  const agentsRel = '.agents/skills/podcast-episode/SKILL.md'
  assert.ok(fs.existsSync(path.join(repoDir, claudeRel)), `${claudeRel} 不存在`)
  assert.ok(fs.existsSync(path.join(repoDir, agentsRel)), `${agentsRel} 不存在`)

  const claude = read(claudeRel)
  const agents = read(agentsRel)
  assert.equal(frontmatterDescription(agents), frontmatterDescription(claude))
  assert.match(agents, /\.\.\/\.\.\/\.\.\/\.claude\/skills\/podcast-episode\/SKILL\.md/)
  assert.doesNotMatch(agents, /## 每次都先做|## Final exit/)
})

test('Podcast skill 分開錄前 READY 與錄後 audience/card handoff', () => {
  const skill = read('.claude/skills/podcast-episode/SKILL.md')
  for (const required of [
    'podcast/INDEX.md',
    'audience-and-tone.md',
    'voice-profile-奎叔.md',
    'card-format-system.md',
    'check-recording-ready.mjs ep<N>',
    'check-audience-tone.mjs ep<N> --phase handoff',
    'CARD-AUD-01',
    'CARD-COVER-02',
  ]) {
    assert.ok(skill.includes(required), `podcast skill 漏掉 ${required}`)
  }
})

test('INDEX、PLAYBOOK、handoff 與 aggregate 都接到同一支 audience/tone gate', () => {
  const index = read('podcast/INDEX.md')
  const playbook = read('podcast/EPISODE-PLAYBOOK.md')
  const handoff = read('podcast/handoff-gate.md')
  const aggregate = read('podcast/tools/ep-deliverables.check-all.mjs')
  const cardProcess = read('podcast/tools/check-card-process.mjs')

  assert.match(index, /先獨立研究、選主張，不用 audience form 預先限定答案/)
  assert.match(index, /主張選完後，公開內容才讀 \[`audience-and-tone\.md`]/)
  assert.match(index, /建 `ep<N>\/audience-brief\.json`/)
  assert.match(playbook, /--init-brief/)
  assert.match(playbook, /check-recording-ready\.mjs ep<N>/)
  assert.doesNotMatch(playbook, /check-audience-tone\.mjs ep<N> --phase brief/)
  assert.match(playbook, /--init-signoff/)
  assert.match(playbook, /--phase handoff/)
  assert.match(handoff, /Audience／Tone receipt `node tools\/check-audience-tone\.mjs ep<N> --phase handoff` PASS/)
  assert.match(aggregate, /const audiencePhase = audiencePhaseOverride \?\? 'handoff'/)
  assert.match(aggregate, /'check-audience-tone\.mjs', \[epArg, '--phase', audiencePhase\]/)
  assert.match(cardProcess, /CARD-AUD-01/)
  assert.match(cardProcess, /CARD-COVER-02/)
  assert.match(cardProcess, /audience-brief\.json/)
})

test('audience brief、handoff 與互審原文 template 都隨 repo 交付', () => {
  for (const rel of [
    'podcast/tools/audience-brief.template.json',
    'podcast/tools/audience-tone-signoff.template.json',
  ]) {
    assert.ok(fs.existsSync(path.join(repoDir, rel)), `${rel} 不存在`)
    assert.doesNotThrow(() => JSON.parse(read(rel)), `${rel} 不是合法 JSON`)
  }
  const review = read('podcast/tools/audience-tone-review.template.md')
  for (const required of ['REVIEWER:', '## Findings', '## Concede', '## Refute', 'SIGN-OFF:']) {
    assert.ok(review.includes(required), `互審原文 template 漏掉 ${required}`)
  }
})
