import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const requireEvidence = (ok, message) => { if (!ok) throw new Error(`Native receipt evidence: ${message}`); };
const asBuffer = value => Buffer.isBuffer(value) ? value : Buffer.from(value);
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function selectCurrentVersion(receipt, versionId) {
  const versions = [
    ...(Array.isArray(receipt.appended_syncs) ? receipt.appended_syncs : []),
    ...(receipt.artifact?.version_id ? [{...receipt, version_id: receipt.artifact.version_id,
      version_label: receipt.artifact.version_label, source: receipt.source_frozen ?? receipt.source,
      readback: receipt.four_lane_readback ?? receipt.readback}] : []),
  ];
  const matches = versions.filter(row => row.version_id === versionId);
  requireEvidence(matches.length === 1, 'current version must match exactly one receipt row');
  return matches[0];
}

// Pure verifier: fixtures can supply independent bytes without touching the course.
// A recorded read and a retained raw body are deliberately separate claims.
export function verifyNativeReceiptEvidence({manifest, source, receipt, rawByLane = {}}) {
  const pa = manifest?.private_artifact;
  requireEvidence(pa?.version_id && pa?.long_url, 'manifest version_id/long_url missing');
  const expectedId = /\/code\/artifact\/([a-f0-9-]+)(?:[/?#]|$)/i.exec(pa.long_url)?.[1];
  requireEvidence(expectedId && receipt?.artifact?.id === expectedId, 'artifact ID mismatch');
  const current = selectCurrentVersion(receipt, pa.version_id);
  requireEvidence(current.version_label === pa.version, 'version label mismatch');
  if (pa.published_version_id != null) requireEvidence(pa.published_version_id === pa.version_id, 'published version ID mismatch');
  if (pa.published_version != null) requireEvidence(pa.published_version === pa.version, 'published version label mismatch');
  const body = asBuffer(source);
  requireEvidence(body.length > 0, 'empty current source');
  const sourceHash = hash(body);
  requireEvidence(validHash(current.source?.sha256) && current.source.sha256 === sourceHash, 'receipt source SHA mismatch');
  requireEvidence(current.source.bytes === body.length, 'receipt source bytes mismatch');
  for (const field of ['current_source_sha256', 'published_source_sha256', 'last_verified_source_sha256']) {
    if (pa[field] != null) requireEvidence(pa[field] === sourceHash, `manifest ${field} mismatch`);
  }
  for (const field of ['source_bytes', 'current_source_bytes', 'published_source_bytes', 'last_verified_source_bytes']) {
    if (pa[field] != null) requireEvidence(pa[field] === body.length, `manifest ${field} mismatch`);
  }
  // New native receipts retain the same evidence under byte_verification.
  // Normalize field names only; raw bytes, wrapper and source are still checked
  // independently below rather than trusting the receipt's PASS label.
  const modern = current.byte_verification;
  const eq = current.byte_equality ?? (modern ? {
    ...modern,
    core_equals_source: modern.core_equals_source ?? modern.core_equals_source_bytewise,
    wrapper_prefix_bytes: modern.wrapper_prefix_bytes ?? modern.measured_prefix_bytes,
    wrapper_suffix_bytes: modern.wrapper_suffix_bytes ?? modern.measured_suffix_bytes,
    source_bytes: modern.core_bytes,
    published_bytes: current.readback?.[0]?.bytes,
    delta: modern.delta_bytes,
  } : undefined);
  requireEvidence(eq?.core_equals_source === true && eq.core_sha256 === sourceHash, 'core equality receipt mismatch');
  requireEvidence(eq.source_bytes === body.length, 'core source length mismatch');
  // Current append format writes the fixed platform wrapper as a readable string.
  const wrapperText = /^prefix (\d+) \+ suffix (\d+) = (\d+)$/.exec(eq.wrapper ?? '');
  const prefix = eq.wrapper_prefix_bytes ?? (wrapperText ? Number(wrapperText[1]) : undefined);
  const suffix = eq.wrapper_suffix_bytes ?? (wrapperText ? Number(wrapperText[2]) : undefined);
  requireEvidence(Number.isInteger(prefix) && prefix >= 0 && Number.isInteger(suffix) && suffix >= 0, 'wrapper lengths missing');
  const publishedBytes = eq.published_bytes ?? current.readback?.find(row => row.executed !== false)?.bytes;
  const deltaBytes = eq.delta ?? (prefix + suffix);
  requireEvidence(deltaBytes === prefix + suffix && publishedBytes === body.length + prefix + suffix, 'wrapper/published length mismatch');
  if (wrapperText) requireEvidence(Number(wrapperText[3]) === prefix + suffix, 'wrapper sum mismatch');
  requireEvidence(Array.isArray(current.readback) && current.readback.length > 0, 'readback lanes missing');
  const names = current.readback.map(row => row.lane);
  requireEvidence(names.every(x => typeof x === 'string' && x) && new Set(names).size === names.length, 'lane names missing or duplicated');
  requireEvidence(Object.keys(rawByLane).every(key => names.includes(key)), 'unrecognized raw lane supplied');
  const lanes = current.readback.map(row => {
    const executed = row.executed !== false;
    const supplied = Object.hasOwn(rawByLane, row.lane);
    requireEvidence(!supplied || executed, `${row.lane}: raw supplied for unexecuted lane`);
    if (!executed) return {lane: row.lane, mode: row.mode, executed: false, retained: false, reverified: false, evidence: 'not executed'};
    requireEvidence(validHash(row.sha256) && Number.isInteger(row.bytes), `${row.lane}: executed body read lacks hash/bytes`);
    if (row.version != null) requireEvidence(row.version === pa.version_id, `${row.lane}: version mismatch`);
    if (row.served_version != null) requireEvidence(row.served_version === pa.version_id, `${row.lane}: served version mismatch`);
    requireEvidence(row.bytes === publishedBytes, `${row.lane}: published bytes mismatch`);
    const retainedClaim = row.file_kept === true || (row.file_kept === undefined && typeof row.saved_as === 'string' && row.saved_as.length > 0);
    if (retainedClaim) requireEvidence(supplied, `${row.lane}: claimed retained raw is missing`);
    if (!supplied) return {lane: row.lane, mode: row.mode, executed: true, retained: false, reverified: false,
      raw_sha256: row.sha256, evidence: 'recorded hash only; not independently reverified'};
    const raw = asBuffer(rawByLane[row.lane]);
    requireEvidence(raw.length === row.bytes && hash(raw) === row.sha256, `${row.lane}: raw SHA/bytes mismatch`);
    const first = raw.indexOf(body);
    requireEvidence(first >= 0 && raw.indexOf(body, first + 1) === -1, `${row.lane}: source must occur exactly once in raw`);
    requireEvidence(first === prefix && raw.length - first - body.length === suffix, `${row.lane}: wrapper offsets mismatch`);
    requireEvidence(raw.subarray(prefix, raw.length - suffix).equals(body), `${row.lane}: dewrapped source mismatch`);
    return {lane: row.lane, mode: row.mode, executed: true, retained: true, reverified: true,
      raw_sha256: hash(raw), raw_bytes: raw.length, core_sha256: sourceHash, source_occurrences: 1,
      prefix_bytes: prefix, suffix_bytes: suffix, prefix_sha256: hash(raw.subarray(0, prefix)),
      suffix_sha256: hash(raw.subarray(raw.length - suffix)), evidence: 'retained raw independently verified'};
  });
  requireEvidence(lanes.some(row => row.reverified), 'no retained raw independently verifies current source');
  return {content_equal: true, artifact_id: expectedId, version: pa.version, version_id: pa.version_id,
    source_sha256: sourceHash, source_bytes: body.length, model: receipt.model ?? receipt.session_model ?? receipt.operator_model,
    lanes, executed_body_reads: lanes.filter(x => x.executed).length,
    retained_raw_reverified: lanes.filter(x => x.reverified).length,
    all_recorded_body_reads_reverified: lanes.filter(x => x.executed).every(x => x.reverified),
    viewer_interactions_verified: false,
    scope: 'Current source equals retained native raw. Hash-only lanes and unexecuted routes remain separate; viewer interaction is not verified.'};
}

// The explicit current receipt wins over archive compatibility fields. No temp
// fallback may silently replace a missing explicitly declared current receipt.
export function readNativeReceiptEvidence({courseRoot, manifest, source}) {
  const pa = manifest?.private_artifact;
  const rel = pa?.native_receipt ?? (pa?.native_receipt_archive ? path.join(pa.native_receipt_archive, 'native-receipt.json') : null);
  requireEvidence(rel, 'current receipt path missing');
  const file = path.resolve(courseRoot, rel);
  const receipt = JSON.parse(fs.readFileSync(file, 'utf8'));
  const current = selectCurrentVersion(receipt, pa.version_id);
  const rawByLane = {};
  for (const row of current?.readback ?? []) {
    const retainedClaim = row.file_kept === true || (row.file_kept === undefined && typeof row.saved_as === 'string' && row.saved_as.length > 0);
    if (row.executed === false || !retainedClaim) continue;
    const rawName = row.file ?? row.path ?? row.saved_as ?? (row.lane === 'A' ? 'readback.html' : null);
    requireEvidence(rawName, `${row.lane}: retained raw path not recorded`);
    const candidates = [path.resolve(path.dirname(file), rawName), path.resolve(path.dirname(file), '..', rawName)];
    const actual = candidates.find(candidate => fs.existsSync(candidate));
    requireEvidence(actual, `${row.lane}: retained raw file missing`);
    rawByLane[row.lane] = fs.readFileSync(actual);
  }
  const sourceBytes = source ?? fs.readFileSync(path.join(courseRoot, '奎叔完整備課-2026-09-15.html'));
  return {...verifyNativeReceiptEvidence({manifest, source: sourceBytes, receipt, rawByLane}), receipt_path: rel};
}
