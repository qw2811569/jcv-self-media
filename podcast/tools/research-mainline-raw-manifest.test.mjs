import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { RAW_MANIFEST_PATH, checkResearchMainlineRawManifest, deriveResearchMainlineRawManifest } from './lib/research-mainline-raw-manifest.mjs'
import { main as strategyMain } from './check-research-mainline-strategy.mjs'
import { main as rawMain } from './check-research-mainline-raw-manifest.mjs'

const source = path.resolve(import.meta.dirname, '..')
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mainline-raw-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const manifest = checkResearchMainlineRawManifest(source)
  for (const rel of [RAW_MANIFEST_PATH, manifest.index_path, ...manifest.artifacts.map(row => row.path), ...manifest.raw.map(row => row.path)]) {
    const dest = path.join(root, rel)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(path.join(source, rel), dest)
  }
  return { root, manifest, file: path.join(root, RAW_MANIFEST_PATH) }
}

test('tracked raw manifest derives exact closure and replays official prices without cache/network', t => {
  const { root, manifest } = fixture(t)
  assert.deepEqual(deriveResearchMainlineRawManifest(root), manifest)
  assert.equal(rawMain(['--replay'], root), 0)
})

test('manifest absent, omitted row, extra row, bytes mismatch and corrupt JSON all fail closed', t => {
  const { root, manifest, file } = fixture(t)
  fs.unlinkSync(file)
  assert.throws(() => checkResearchMainlineRawManifest(root))
  for (const changed of [
    { ...manifest, raw: manifest.raw.slice(1) },
    { ...manifest, raw: [...manifest.raw, manifest.raw[0]] },
    { ...manifest, raw: [{ ...manifest.raw[0], bytes: 1 }, ...manifest.raw.slice(1)] },
  ]) {
    fs.writeFileSync(file, JSON.stringify(changed))
    assert.throws(() => checkResearchMainlineRawManifest(root), /閉包不一致/u)
  }
  fs.writeFileSync(file, '{bad json')
  assert.throws(() => checkResearchMainlineRawManifest(root), /不是 JSON/u)
  fs.writeFileSync(file, JSON.stringify(manifest))
  const indexFile = path.join(root, manifest.index_path)
  const index = JSON.parse(fs.readFileSync(indexFile))
  index.entries[0].settlement_ref = null
  fs.writeFileSync(indexFile, JSON.stringify(index))
  assert.throws(() => checkResearchMainlineRawManifest(root), /閉包不一致/u)
})

test('missing/tampered/symlink official raw and changed artifact cannot pass', t => {
  const { root, manifest } = fixture(t)
  const rel = manifest.raw[0].path
  const file = path.join(root, rel)
  const bytes = fs.readFileSync(file)
  fs.unlinkSync(file)
  assert.throws(() => checkResearchMainlineRawManifest(root))
  fs.writeFileSync(file, Buffer.concat([bytes, Buffer.from('\n')]))
  assert.throws(() => checkResearchMainlineRawManifest(root), /SHA 漂移/u)
  fs.unlinkSync(file)
  fs.symlinkSync(path.join(source, rel), file)
  assert.throws(() => checkResearchMainlineRawManifest(root), /非 root/u)
  fs.unlinkSync(file)
  fs.writeFileSync(file, bytes)
  const artifact = path.join(root, manifest.settlement_refs[0].path)
  fs.appendFileSync(artifact, '\n')
  assert.throws(() => checkResearchMainlineRawManifest(root), /SHA 漂移/u)
})

test('--all entry enforces manifest before registry/state: absent manifest is a real CLI failure', t => {
  const { root, file } = fixture(t)
  fs.unlinkSync(file)
  let error = ''
  const rc = strategyMain(['--all'], { podcastDir: root, stdout: { write() {} }, stderr: { write(text) { error += text } } })
  assert.equal(rc, 1)
  assert.match(error, /research-mainline-raw-manifest\.json/u)
})
