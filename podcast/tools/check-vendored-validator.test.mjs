import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { checkVendoredValidator, generateValidator, vendorPath } from './check-vendored-validator.mjs'

test('vendor 與schema重生 bytes相同，check不覆寫漂移', (t) => {
  assert.equal(checkVendoredValidator(), true)
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-validator-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const target = path.join(root, 'validator.mjs')
  fs.copyFileSync(vendorPath, target)
  fs.appendFileSync(target, '// mutated')
  assert.throws(() => checkVendoredValidator({ target }), /DRIFT/)
  assert.ok(fs.readFileSync(target, 'utf8').endsWith('// mutated'))
})

test('改schema但沒更新validator必紅', () => {
  const schema = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'cowork-brief.schema.json')))
  schema.required.push('new_required_field')
  assert.throws(() => checkVendoredValidator({ schemaBytes: Buffer.from(JSON.stringify(schema)) }), /DRIFT/)
})

test('離開node_modules的乾淨環境真驗合法與非法brief', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-validator-isolated-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.copyFileSync(vendorPath, path.join(root, 'validator.mjs'))
  const schema = fs.readFileSync(path.join(import.meta.dirname, 'cowork-brief.schema.json'))
  assert.doesNotMatch(generateValidator(schema), /\brequire\s*\(/u)
  const realBrief = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../ep52/cowork/brief.research.json')))
  fs.writeFileSync(path.join(root, 'brief.json'), JSON.stringify(realBrief))
  const code = 'import fs from "node:fs";import valid from "./validator.mjs";const b=JSON.parse(fs.readFileSync("brief.json"));if(!valid(b))throw Error(JSON.stringify(valid.errors));delete b.required_inputs;if(valid(b))throw Error("MUTANT_SURVIVED");console.log("PORTABLE_POSITIVE_NEGATIVE_PASS");'
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: root, env: { PATH: '/usr/bin:/bin' }, encoding: 'utf8' })
  assert.equal(child.status, 0, child.stderr)
  assert.match(child.stdout, /POSITIVE_NEGATIVE_PASS/)
})
