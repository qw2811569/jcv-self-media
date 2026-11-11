// Observer-only validator. Does not alter the frozen teaching score engine.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const requireText = (value, label) => { if (typeof value !== 'string' || !value.trim()) throw new Error(`${label}: missing text`); };
const date = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) throw new Error('Exact ISO publication/update date required');
  if (new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) !== value) throw new Error('Invalid date');
  return value;
};
const canonicalize = value => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  return value;
};
const canonical = value => JSON.stringify(canonicalize(value));
const approvalFreeRow = row => { const copy = structuredClone(row); for (const key of ['review_status', 'approved_by', 'row_sha256', 'approval']) delete copy[key]; return copy; };
export const approvalRowSha256 = row => sha(canonical(approvalFreeRow(row)));

function pinnedPath(root, file) {
  requireText(file, 'file');
  const base = fs.realpathSync(root);
  const target = fs.realpathSync(path.resolve(base, file));
  if (!target.startsWith(base + path.sep)) throw new Error('Reference outside research root');
  return target;
}
function bytesFor(root, ref) { const bytes = fs.readFileSync(pinnedPath(root, ref?.file)); if (sha(bytes) !== ref.sha256) throw new Error(`Source changed: ${ref.file}`); return bytes; }
export function resolvePinnedValue(root, ref, numeric = true) {
  const bytes = bytesFor(root, ref);
  if (typeof ref.pointer !== 'string' || !ref.pointer.startsWith('/')) throw new Error('JSON pointer required');
  let value = JSON.parse(bytes);
  for (const part of ref.pointer.slice(1).split('/').map(s => s.replace(/~1/g, '/').replace(/~0/g, '~'))) {
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, part)) throw new Error(`Missing pointer: ${ref.pointer}`);
    value = value[part];
  }
  if (numeric && (typeof value !== 'number' || !Number.isFinite(value))) throw new Error('Finite model value required');
  if (value !== ref.value) throw new Error(`Model value mismatch: ${ref.pointer}`);
  return value;
}
const sameRef = (a, b) => a?.file === b?.file && a?.pointer === b?.pointer;
function policyRefs(policy, code, role) { const refs = policy?.models?.[code]?.[role]; if (!Array.isArray(refs) || !refs.length) throw new Error(`External model policy missing ${code}.${role}`); return refs; }
function validateExternalApproval(row, policy) {
  requireText(row?.code, 'code');
  const approval = policy?.approvals?.[row.code];
  if (!approval || approval.decision !== 'APPROVED') throw new Error('External approval not adopted');
  requireText(approval.reviewer, 'external reviewer'); requireText(approval.row_sha256, 'external row hash');
  if (approval.row_sha256 !== approvalRowSha256(row)) throw new Error('External approval row hash mismatch');
}
function validateEventEvidence(root, row) {
  if (row.catalyst_tier === 'no_event') return;
  const ref = row.event_evidence;
  if (!ref || !['utf-8', 'utf8'].includes(ref.encoding)) throw new Error('Pinned event evidence required');
  requireText(ref.quote, 'event source quote');
  const text = new TextDecoder('utf-8').decode(bytesFor(root, ref));
  if (!text.includes(ref.quote)) throw new Error('Event quote not found in pinned source');
}
function validateCounterfactual(root, row) {
  if (row.counterfactual === null || row.counterfactual === undefined) return;
  const ref = row.counterfactual;
  requireText(ref?.file, 'counterfactual file'); requireText(ref?.pointer, 'counterfactual pointer');
  if (/\/(bear|bull)(\/|$)/i.test(ref.pointer)) throw new Error('Counterfactual cannot be bear/bull scenario');
  resolvePinnedValue(root, ref);
  if (!row.inputs.some(input => input.file === ref.file)) throw new Error('Counterfactual must share model file with inputs');
}

export function validateCatalystEvidence(row, root, policy) {
  validateExternalApproval(row, policy);
  const allowed = ['no_event', 'qualitative_only', 'linked_research_bridge', 'company_quantified'];
  if (!allowed.includes(row.catalyst_tier)) throw new Error('Unknown catalyst tier');
  validateEventEvidence(root, row);
  if (row.catalyst_tier === 'no_event') return { event: false, dated: false, profitLink: false };
  requireText(row.event_description, 'event'); requireText(row.source_date_basis, 'publication date provenance'); date(row.source_published_date);
  if (row.window !== '2026Q4') throw new Error('Q4 window required');
  const profitLink = ['linked_research_bridge', 'company_quantified'].includes(row.catalyst_tier);
  if (!profitLink) return { event: true, dated: true, profitLink: false };
  validateCounterfactual(root, row);
  if (date(row.source_published_date) > date(row.model_last_evidence_update)) throw new Error('Source postdates model evidence');
  if (!['company', 'analyst', 'researcher'].includes(row.magnitude_source)) throw new Error('Magnitude attribution required');
  if (row.catalyst_tier === 'company_quantified' && row.magnitude_source !== 'company') throw new Error('Company guidance cannot be a researcher magnitude');
  requireText(row.event_to_assumption, 'event-to-assumption justification'); requireText(row.assumption_limit, 'assumption limit');
  if (!Array.isArray(row.inputs) || !row.inputs.length) throw new Error('Pinned model inputs required');
  if (new Set(row.inputs.map(ref => `${ref.file}#${ref.pointer}`)).size !== row.inputs.length) throw new Error('Duplicate model inputs');
  const allowedInputs = policyRefs(policy, row.code, 'inputs');
  for (const ref of row.inputs) { if (!allowedInputs.some(allowedRef => sameRef(ref, allowedRef))) throw new Error('Input is not allowed by external model policy'); resolvePinnedValue(root, ref); }
  const allowedEarnings = policyRefs(policy, row.code, 'earnings');
  if (!row.earnings || !allowedEarnings.some(allowedRef => sameRef(row.earnings, allowedRef))) throw new Error('Earnings output is not allowed by external model policy');
  if (row.earnings.quarter !== '2026Q4') throw new Error('Q4 earnings output required');
  const sibling = row.earnings.pointer.slice(0, row.earnings.pointer.lastIndexOf('/') + 1);
  const periodPointer = row.earnings.period_pointer || sibling + 'quarter';
  if (periodPointer !== sibling + 'quarter' && periodPointer !== sibling + 'period') throw new Error('Period must be sibling of earnings output');
  const period = resolvePinnedValue(root, { ...row.earnings, pointer: periodPointer, value: '2026Q4' }, false);
  if (period !== '2026Q4') throw new Error('Model output is not Q4');
  resolvePinnedValue(root, row.earnings);
  if (row.catalyst_tier === 'company_quantified') {
    const quantity = row.company_quantity;
    if (!quantity || !Number.isFinite(quantity.value) || !String(quantity.unit || '').trim()) throw new Error('Company quantity required');
    requireText(quantity.quote, 'company quantity quote');
    if (!quantity.quote.includes(String(quantity.value))) throw new Error('Company quantity quote lacks literal value');
    const sourceText = new TextDecoder('utf-8').decode(bytesFor(root, row.event_evidence));
    if (!sourceText.includes(quantity.quote)) throw new Error('Company quantity quote not found in pinned source');
  }
  return { event: true, dated: true, profitLink: true };
}
