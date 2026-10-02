#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const root = path.resolve(import.meta.dirname, '..')
const ep = path.join(root, 'ep56')
const copies = [
  ['cowork/staged/research-pack.md', 'research.md'],
  ['cowork/staged/broadcast-script.md', 'draft.md'],
  ['cowork/staged/title-and-description.md', 'title-and-description.md'],
  ['cowork/staged/event-review-verdicts.json', 'event-review-verdicts.json'],
  ['cowork/staged/event-forward-register.json', 'event-forward-register.json'],
]
for (const [source, target] of copies) {
  const from = path.join(ep, source)
  const to = path.join(ep, target)
  const temp = `${to}.${process.pid}.tmp`
  fs.copyFileSync(from, temp)
  fs.renameSync(temp, to)
}
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
console.log(JSON.stringify({
  episode: 'ep56',
  promoted: copies.map(([, target]) => ({ path: `ep56/${target}`, bytes: fs.statSync(path.join(ep, target)).size, sha256: sha(path.join(ep, target)) })),
}, null, 2))
