import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateCatalystEvidence } from './catalyst-evidence.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultResearchRoot = path.resolve(here, '../..');
const defaultPaths = root => ({
  draftPath: path.join(root, 'proof-extension/r91-q4-audit/evidence-rows-draft.json'),
  policyPath: path.join(root, 'proof-extension/r91-q4-audit/evidence-policy.json'),
  observerPath: path.join(root, 'proof-extension/r90-observer/observer-score-inputs.json'),
  outputObserverPath: path.join(root, 'proof-extension/r91-q4-audit/observer-score-inputs.json'),
  outputPreviewPath: path.join(root, 'proof-extension/r91-q4-audit/score-impact-preview.json')
});

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const sha256File = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function requireArray(value, label) {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  return value;
}

function indexByCode(rows, label) {
  const result = new Map();
  for (const row of rows) {
    const code = String(row?.representative?.code ?? row?.code ?? '');
    if (!code) throw new Error(`${label}: missing company code`);
    if (result.has(code)) throw new Error(`${label}: duplicate company code ${code}`);
    result.set(code, row);
  }
  return result;
}

function assertCompanySet(draftRows, directions) {
  const draft = indexByCode(draftRows, 'draft rows');
  const observer = indexByCode(directions, 'observer directions');
  const draftCodes = [...draft.keys()].sort();
  const observerCodes = [...observer.keys()].sort();
  if (!sameJson(draftCodes, observerCodes)) {
    throw new Error(`Company set mismatch: draft=${draftCodes.join(',')} observer=${observerCodes.join(',')}`);
  }
  for (const code of observerCodes) {
    const expected = observer.get(code).representative;
    const actual = draft.get(code);
    if (actual.name !== expected.name) throw new Error(`Company name mismatch ${code}`);
  }
  return { draft, observer };
}

function catalystFromFlags(flags) {
  return {
    event: Boolean(flags.event),
    dated: Boolean(flags.dated),
    profitLink: Boolean(flags.profitLink)
  };
}

function catalystPoints(flags) {
  return (flags.event ? 8 : 0) + (flags.dated ? 6 : 0) + (flags.profitLink ? 6 : 0);
}

function buildPreview(rows, oldDirections, reviewedDirections, sourceHashes) {
  const oldByCode = indexByCode(oldDirections, 'observer directions');
  const reviewedByCode = indexByCode(reviewedDirections, 'reviewed directions');
  const results = rows.map(row => {
    const code = String(row.code);
    const oldFlags = catalystFromFlags(oldByCode.get(code).catalyst);
    const proposedFlags = catalystFromFlags(reviewedByCode.get(code).catalyst);
    return {
      code,
      name: row.name,
      old_flags: oldFlags,
      proposed_flags: proposedFlags,
      old_catalyst_points: catalystPoints(oldFlags),
      proposed_catalyst_points: catalystPoints(proposedFlags),
      catalyst_point_delta: catalystPoints(proposedFlags) - catalystPoints(oldFlags),
      tier: row.catalyst_tier,
      reason: row.event_description
    };
  });
  return {
    status: 'PROVISIONAL_NOT_ADOPTED',
    scope: 'Catalyst-only proposal; all valuation and factor inputs unchanged',
    score_note: 'This artifact reports the 8/6/6 catalyst component delta only; it does not recalculate total score, rank, or tier.',
    weights: { event: 8, dated: 6, profitLink: 6 },
    source_hashes: sourceHashes,
    results
  };
}

/**
 * Pure builder. It validates every row against the externally supplied policy,
 * then returns results without writing files. The CLI below is the only writer.
 */
export function buildReviewedScores({
  researchRoot = defaultResearchRoot,
  draftPath,
  policyPath,
  observerPath,
  outputObserverPath,
  outputPreviewPath
} = {}) {
  const defaults = defaultPaths(researchRoot);
  const paths = {
    draftPath: draftPath ?? defaults.draftPath,
    policyPath: policyPath ?? defaults.policyPath,
    observerPath: observerPath ?? defaults.observerPath,
    outputObserverPath: outputObserverPath ?? defaults.outputObserverPath,
    outputPreviewPath: outputPreviewPath ?? defaults.outputPreviewPath
  };
  if (!fs.existsSync(paths.policyPath)) {
    throw new Error(`External evidence policy required; refusing to build: ${paths.policyPath}`);
  }
  const draft = readJson(paths.draftPath);
  const policy = readJson(paths.policyPath);
  const observer = readJson(paths.observerPath);
  const rows = requireArray(draft.rows, 'draft.rows');
  if (rows.length !== 20) throw new Error(`Expected exactly 20 draft rows, got ${rows.length}`);
  const directions = requireArray(observer.directions, 'observer.directions');
  if (directions.length !== 20) throw new Error(`Expected exactly 20 observer directions, got ${directions.length}`);
  const { draft: draftByCode, observer: observerByCode } = assertCompanySet(rows, directions);

  const reviewed = structuredClone(observer);
  const reviewedByCode = indexByCode(reviewed.directions, 'reviewed directions');
  const validated = [];
  for (const row of rows) {
    const flags = validateCatalystEvidence(row, researchRoot, policy);
    if (typeof row.event_description !== 'string' || !row.event_description.trim()) {
      throw new Error(`Missing event_description ${row.code}`);
    }
    const target = reviewedByCode.get(String(row.code));
    const sources = [...(Array.isArray(target.catalyst?.sources) ? target.catalyst.sources : [])];
    if (typeof row.event_source === 'string' && row.event_source.trim() && !sources.includes(row.event_source)) {
      sources.push(row.event_source);
    }
    target.catalyst = { ...target.catalyst, ...catalystFromFlags(flags), reason: row.event_description, sources };
    validated.push({ row, flags });
  }

  // Guard the requested narrow mutation: every direction except catalyst must
  // remain byte-for-byte equivalent in the in-memory JSON representation.
  for (const [code, original] of observerByCode) {
    const next = reviewedByCode.get(code);
    const { catalyst: _oldCatalyst, ...oldRest } = original;
    const { catalyst: _newCatalyst, ...newRest } = next;
    if (!sameJson(oldRest, newRest)) throw new Error(`Unexpected non-catalyst mutation ${code}`);
  }

  const sourceHashes = {
    draft: sha256File(paths.draftPath),
    policy: sha256File(paths.policyPath),
    observer: sha256File(paths.observerPath)
  };
  const preview = buildPreview(rows, directions, reviewed.directions, sourceHashes);
  return { observer: reviewed, preview, validated, paths };
}

function parseArgs(argv) {
  const args = [...argv];
  const options = {};
  while (args.length) {
    const key = args.shift();
    if (!key.startsWith('--')) throw new Error(`Unexpected argument ${key}`);
    const value = args.shift();
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${key}`);
    options[key.slice(2)] = value;
  }
  const researchRoot = options['research-root'] ? path.resolve(options['research-root']) : defaultResearchRoot;
  const defaults = defaultPaths(researchRoot);
  return {
    researchRoot,
    draftPath: options.draft ? path.resolve(options.draft) : defaults.draftPath,
    policyPath: options.policy ? path.resolve(options.policy) : defaults.policyPath,
    observerPath: options.observer ? path.resolve(options.observer) : defaults.observerPath,
    outputObserverPath: options['output-observer'] ? path.resolve(options['output-observer']) : defaults.outputObserverPath,
    outputPreviewPath: options['output-preview'] ? path.resolve(options['output-preview']) : defaults.outputPreviewPath
  };
}

function writeOutputs(result) {
  const writes = [
    [result.paths.outputObserverPath, result.observer],
    [result.paths.outputPreviewPath, result.preview]
  ];
  const tempPaths = writes.map(([file]) => `${file}.tmp-${process.pid}`);
  try {
    writes.forEach(([file, value], i) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(tempPaths[i], JSON.stringify(value, null, 2) + '\n', 'utf8');
    });
    tempPaths.forEach((temp, i) => fs.renameSync(temp, writes[i][0]));
  } finally {
    for (const temp of tempPaths) if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}

export function main(argv = process.argv.slice(2)) {
  const result = buildReviewedScores(parseArgs(argv));
  writeOutputs(result);
  console.log(`Wrote reviewed observer and catalyst impact preview for ${result.validated.length} companies.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main();
  } catch (error) {
    console.error(`build-reviewed-scores: ${error.message}`);
    process.exitCode = 1;
  }
}
