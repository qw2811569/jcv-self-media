import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { inspectCardOutputApplicability } from './lib/card-output-applicability.mjs'

test('raw editorial intake pages do not enter rendered card population', (t) => {
  const episodeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-output-applicability-'))
  t.after(() => fs.rmSync(episodeDir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(episodeDir, 'editorial-intake-sources', 'late-start'), { recursive: true })
  fs.mkdirSync(path.join(episodeDir, '每週台股大小事'), { recursive: true })
  fs.writeFileSync(path.join(episodeDir, 'editorial-intake-sources', 'late-start', 'mops.html'), '<html>raw</html>')
  fs.writeFileSync(path.join(episodeDir, '每週台股大小事', 'card.html'), '<html>card</html>')
  fs.writeFileSync(path.join(episodeDir, '每週台股大小事', 'card.png'), 'image fixture')

  const result = inspectCardOutputApplicability(episodeDir)
  assert.deepEqual(result.htmlFiles.map(({ rel }) => rel), ['每週台股大小事/card.html'])
  assert.deepEqual(result.imageFiles.map(({ rel }) => rel), ['每週台股大小事/card.png'])
  assert.equal(result.signals.includes('current HTML/HTM 1 份'), true)
})
