import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { observeDeliveryReconciliation } from './lib/cowork-handoff-receipt.mjs'

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-receipt-freshness-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const write = (relative, text) => {
    const file = path.join(root, relative)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
  }
  const sha = text => crypto.createHash('sha256').update(text).digest('hex')
  const originals = { script: '當版口播', research: '當版研究', title: '當版標題敘述' }
  for (const [key, name] of Object.entries({ script: 'broadcast-script.md', research: 'research-pack.md', title: 'title-and-description.md' })) {
    write(`ep55/cowork/staged/${name}`, originals[key])
  }
  write('ep55/cowork/review.md', '本測試注入通過的自審，只測收據新鮮度，不冒充真自審。')
  const receipt = {
    episode: 'ep55', status: 'recording_ready',
    script_sha256: sha(originals.script), research_sha256: sha(originals.research), title_sha256: sha(originals.title),
    notion: { page_id: 'fixture', status: '待錄音' }, checks: { notion_full_script_equal: true },
  }
  const saveReceipt = () => write('ep55/cowork/delivery-receipt.json', JSON.stringify(receipt))
  saveReceipt()
  const observe = () => observeDeliveryReconciliation({
    podcastDir: root, episode: 'ep55', stagedChecker: () => ({ ok: true, errors: [] }),
    selfReviewValidator: () => ({ ok: true, errors: [] }),
  })
  return { write, receipt, saveReceipt, observe }
}

test('Notion 本地宣稱必須同時對上稿與標題；不能僅 script SHA 相同就說 current', t => {
  const f = fixture(t)
  assert.equal(f.observe().notion.local_claim_fresh, true)
  f.write('ep55/cowork/staged/title-and-description.md', '已修改的標題敘述')
  const changed = f.observe()
  assert.equal(changed.notion.local_claim_fresh, false)
  assert.equal(changed.notion.remote_verified, false)
})

test('另一集的交付回執即使三份文字同 SHA 也不是本集回執', t => {
  const f = fixture(t)
  f.receipt.episode = 'ep56'
  f.saveReceipt()
  const changed = f.observe()
  assert.equal(changed.delivery_receipt.fresh, false)
  assert.equal(changed.notion.local_claim_fresh, false)
  assert.equal(changed.revalidation_required, true)
})
