import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { approvalRowSha256, validateCatalystEvidence } from './catalyst-evidence.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const file = 'optical-common-window.json';
const bytes = fs.readFileSync(`${root}/${file}`);
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
const model = JSON.parse(bytes);
const policyFor = row => ({
  models: { TEST: { inputs: [{ file, pointer: '/cases/base/revenue_bridges/0/passive_volume_factor' }], earnings: [{ file, pointer: '/cases/base/quarters/1/proforma_eps' }] } },
  approvals: { TEST: { reviewer: 'external-reviewer', decision: 'APPROVED', row_sha256: approvalRowSha256(row) } },
});
const sample = () => ({
  code: 'TEST', review_status: 'APPROVED', reviewer_decision: 'TEST FIXTURE ONLY; not adoption', catalyst_tier: 'linked_research_bridge',
  event_description: 'Test event in 2026Q4', event_source: 'test-source', event_evidence: { file, sha256, encoding: 'utf-8', quote: '2026Q4' },
  source_published_date: '2026-09-14', source_date_basis: 'Test fixture date', model_last_evidence_update: '2026-09-17', window: '2026Q4', magnitude_source: 'researcher',
  event_to_assumption: 'Test linkage', assumption_limit: 'Not guidance', counterfactual: null,
  inputs: [{ file, sha256, pointer: '/cases/base/revenue_bridges/0/passive_volume_factor', value: 1.1 }],
  earnings: { file, sha256, pointer: '/cases/base/quarters/1/proforma_eps', period_pointer: '/cases/base/quarters/1/quarter', value: model.cases.base.quarters[1].proforma_eps, quarter: '2026Q4' },
});
const approved = row => validateCatalystEvidence(row, root, policyFor(row));

test('resolves real model inputs and Q4 output with external approval', () => assert.deepEqual(approved(sample()), { event: true, dated: true, profitLink: true }));
test('self-declared approval and wrong external row hash are rejected', () => {
  const row = sample(); assert.throws(() => validateCatalystEvidence(row, root), /External approval/);
  const policy = policyFor(row); policy.approvals.TEST.row_sha256 = '0'.repeat(64); assert.throws(() => validateCatalystEvidence(row, root, policy), /row hash/);
});
test('approval hash covers nested input, source quote, and earnings pointer changes', () => {
  const baseline = approvalRowSha256(sample());
  const inputChanged = sample(); inputChanged.inputs[0].value = 1.2;
  const quoteChanged = sample(); quoteChanged.event_evidence.quote = 'different quote';
  const pointerChanged = sample(); pointerChanged.earnings.pointer = '/cases/base/quarters/0/proforma_eps';
  assert.notEqual(approvalRowSha256(inputChanged), baseline);
  assert.notEqual(approvalRowSha256(quoteChanged), baseline);
  assert.notEqual(approvalRowSha256(pointerChanged), baseline);
});
test('event quote must be present in the pinned source bytes', () => { const row = sample(); row.event_evidence.quote = 'not in model bytes'; assert.throws(() => approved(row), /Event quote/); });
test('external model policy rejects a company/model mismatch', () => {
  const row = sample(); row.code = 'OTHER'; const policy = policyFor(sample()); policy.approvals.OTHER = policy.approvals.TEST; delete policy.approvals.TEST;
  assert.throws(() => validateCatalystEvidence(row, root, policy), /model policy|row hash/);
});
test('true model quarter is checked from sibling data, not row label', () => {
  const row = sample(); row.earnings.pointer = '/cases/base/quarters/2/proforma_eps'; row.earnings.value = model.cases.base.quarters[2].proforma_eps;
  const policy = policyFor(sample()); policy.models.TEST.earnings[0].pointer = row.earnings.pointer; policy.approvals.TEST.row_sha256 = approvalRowSha256(row);
  assert.throws(() => validateCatalystEvidence(row, root, policy), /not Q4|Q4 earnings|sibling/);
});
test('input and earnings roles must match external policy', () => {
  const row = sample(); row.inputs[0].pointer = '/cases/base/quarters/1/proforma_eps'; const policy = policyFor(row); policy.approvals.TEST.row_sha256 = approvalRowSha256(row);
  assert.throws(() => validateCatalystEvidence(row, root, policy), /not allowed/);
  const row2 = sample(); row2.earnings.pointer = '/cases/base/quarters/0/proforma_eps'; row2.earnings.value = model.cases.base.quarters[0].proforma_eps; const policy2 = policyFor(row2); policy2.approvals.TEST.row_sha256 = approvalRowSha256(row2);
  assert.throws(() => validateCatalystEvidence(row2, root, policy2), /not allowed/);
});
test('company quantified requires a source quote containing literal quantity', () => {
  const row = sample(); row.catalyst_tier = 'company_quantified'; row.magnitude_source = 'company'; row.company_quantity = { value: 30, unit: '萬張', quote: '2026Q4' }; const policy = policyFor(row); policy.approvals.TEST.row_sha256 = approvalRowSha256(row);
  assert.throws(() => validateCatalystEvidence(row, root, policy), /literal value|not found/);
});
test('unadopted counterfactual and duplicate inputs are rejected', () => {
  const row = sample(); row.counterfactual = { file, sha256, pointer: '/cases/bear/quarters/1/proforma_eps', value: 1 }; const policy = policyFor(row); policy.approvals.TEST.row_sha256 = approvalRowSha256(row);
  assert.throws(() => validateCatalystEvidence(row, root, policy), /bear|Counterfactual/);
  const row2 = sample(); row2.inputs.push({ ...row2.inputs[0] }); const policy2 = policyFor(row2); policy2.approvals.TEST.row_sha256 = approvalRowSha256(row2); assert.throws(() => validateCatalystEvidence(row2, root, policy2), /Duplicate/);
});
