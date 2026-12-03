// RS-71 re-signoff gate for the masked KGI H1 page. The 9/29 rebuild must call this before writing output.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CORPUS = path.resolve(HERE, '../../..');
const FILE = 'market-wide/raw-new/kgi-h1-results.html';
const MASK = '[MASKED-CSRF]';
const sha = buffer => crypto.createHash('sha256').update(buffer).digest('hex');

export function verifyKgiH1Resign({ corpus = DEFAULT_CORPUS, receiptDir = HERE } = {}) {
  const fail = reason => { throw new Error(`KGI H1 re-signoff failed: ${reason}`); };
  const receiptPath = path.join(receiptDir, 'receipt.json');
  if (!fs.existsSync(receiptPath)) fail('receipt missing');
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  const { source } = receipt;
  if (receipt.status !== 'APPROVED_MASKED_SOURCE_RS71' || !receipt.authority || source?.file !== FILE) fail('receipt status or file changed');
  for (const [name, key] of [['mask-kgi-csrf.py', 'mask_script_sha256'], ['review.md', 'review_sha256'], ['verify.mjs', 'verifier_sha256']]) {
    const file = path.join(receiptDir, name);
    if (!fs.existsSync(file) || sha(fs.readFileSync(file)) !== receipt[key]) fail(`${name} changed`);
  }
  if (![source.previous_sha256, source.masked_sha256].every(value => /^[a-f0-9]{64}$/.test(value)) ||
      source.previous_sha256 === source.masked_sha256) fail('invalid SHA pair');
  // The old SHA must still match the untouched historical manifests.
  const manifest = JSON.parse(fs.readFileSync(path.join(corpus, 'market-wide/raw-new/source-manifest.json'), 'utf8'));
  const listed = (manifest.files || []).filter(row => row.file === path.basename(FILE));
  if (listed.length !== 1 || listed[0].sha256 !== source.previous_sha256 || listed[0].bytes !== source.previous_bytes) fail('old SHA not bound to source manifest');
  const admission = JSON.parse(fs.readFileSync(path.join(corpus, 'admission/source-files.json'), 'utf8'));
  const admitted = admission.files.filter(row => row.path === `corpus/${FILE}`);
  if (admitted.length !== 1 || admitted[0].source_sha256 !== source.previous_sha256 || admitted[0].source_blob !== source.previous_blob) fail('old SHA not bound to admission manifest');
  const delivered = fs.readFileSync(path.join(corpus, FILE));
  if (delivered.length !== source.masked_bytes || sha(delivered) !== source.masked_sha256) fail('masked file changed');
  const text = delivered.toString('utf8');
  if (text.split(MASK).length !== 2 ||
      /__RequestVerificationToken["'][^<>\r\n]*\bvalue=["'][A-Za-z0-9_-]{12,}["']/i.test(text)) fail('mask marker missing or token-like value present');
  // Adopted research fields must be unchanged in both the page and the research input.
  const fields = receipt.research_fields_unchanged || {};
  const company = JSON.parse(fs.readFileSync(path.join(corpus, 'market-wide/new-sector-inputs.json'), 'utf8'))
    .companies?.find(row => row.code === '2883');
  if (!company || company.h1_eps !== fields.h1_eps || company.h1_common_bps_twd !== fields.h1_common_bps_twd ||
      company.h1_attributable_profit_twd_thousands !== fields.h1_attributable_profit_twd_thousands) fail('research input fields changed');
  for (const phrase of [`每股盈餘${fields.h1_eps}元`, `${fields.h1_common_bps_twd}元`, `${fields.h1_net_profit_twd_100m}億元`,
    `${Number(fields.life_csm_twd_100m).toLocaleString('en-US')}億元`]) {
    if (!text.includes(phrase)) fail('research page fields changed');
  }
  return { file: FILE, previous_sha256: source.previous_sha256, masked_sha256: source.masked_sha256 };
}
