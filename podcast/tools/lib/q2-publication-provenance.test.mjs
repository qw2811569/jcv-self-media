// Q2 出處 v2 兩語言對帳的 JS 側（Codex R11 H6）。Python 側：podcast/tests/test_q2_provenance_parity.py。
// 同一張表、同一份 baseline bytes；結論由表宣告，兩邊各自對表，不互相取值。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { q2BaselineError } from './q2-publication-provenance.mjs'

const tablePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/fixtures/q2-provenance-parity.json')
const table = JSON.parse(fs.readFileSync(tablePath, 'utf8'))

test('Q2 出處對帳表：每一組 baseline 的 JS 結論與表上宣告相同', () => {
  assert.equal(table.schema, 'q2-provenance-parity/v1')
  assert.ok(table.cases.length >= 13)
  const verdicts = Object.fromEntries(table.cases.map((row) => [row.label, q2BaselineError(row.baseline_json ? JSON.parse(row.baseline_json) : row.baseline, table.selection_day) === null]))
  assert.deepEqual(verdicts, Object.fromEntries(table.cases.map((row) => [row.label, row.accept])))
})

test('CLI 用的就是這個函式（不是另一份複本）', () => {
  const cli = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../check-biaotai-scan-capability.mjs'), 'utf8')
  assert.match(cli, /import \{ q2BaselineError, q2ProofRefShapeError \} from '\.\/lib\/q2-publication-provenance\.mjs'/u)
  assert.doesNotMatch(cli, /function q2(PublicationProvenance|Baseline)Error|const Q2_V2_BASELINE_FIELDS|source_selection_week_end_label \?\? ''/u)
})
