// Pass and reject cases for the KGI re-signoff gate. Uses synthetic data only; no real token values.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyKgiH1Resign } from './verify.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CORPUS = path.resolve(HERE, '../../..');
const FILE = 'market-wide/raw-new/kgi-h1-results.html';

function fixture(mutate = () => {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kgi-resign-'));
  const corpus = path.join(root, 'corpus');
  const receiptDir = path.join(root, 'resign');
  for (const rel of [FILE, 'market-wide/raw-new/source-manifest.json', 'market-wide/new-sector-inputs.json', 'admission/source-files.json']) {
    fs.mkdirSync(path.dirname(path.join(corpus, rel)), { recursive: true });
    fs.copyFileSync(path.join(CORPUS, rel), path.join(corpus, rel));
  }
  fs.mkdirSync(receiptDir);
  for (const name of ['receipt.json', 'mask-kgi-csrf.py', 'review.md', 'verify.mjs']) fs.copyFileSync(path.join(HERE, name), path.join(receiptDir, name));
  mutate({ corpus, receiptDir });
  return { corpus, receiptDir };
}
const editJson = (file, edit) => { const data = JSON.parse(fs.readFileSync(file, 'utf8')); edit(data); fs.writeFileSync(file, JSON.stringify(data)); };

test('accepts the committed masked file and receipt', () => {
  const result = verifyKgiH1Resign(fixture());
  assert.equal(result.file, FILE);
  assert.notEqual(result.masked_sha256, result.previous_sha256);
  assert.equal(verifyKgiH1Resign().masked_sha256, result.masked_sha256);
});

test('rejects a missing receipt', () => {
  assert.throws(() => verifyKgiH1Resign(fixture(({ receiptDir }) => fs.rmSync(path.join(receiptDir, 'receipt.json')))), /receipt missing/);
});

test('rejects a tampered masked file', () => {
  assert.throws(() => verifyKgiH1Resign(fixture(({ corpus }) => fs.appendFileSync(path.join(corpus, FILE), ' '))), /masked file changed/);
});

test('rejects a reinserted token-like value even when hashes are re-signed', () => {
  const { corpus, receiptDir } = fixture(({ corpus }) => {
    const file = path.join(corpus, FILE);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('[MASKED-CSRF]', 'SYNTHETICtestVALUE0000000000000000000000'));
  });
  editJson(path.join(receiptDir, 'receipt.json'), data => {
    const bytes = fs.readFileSync(path.join(corpus, FILE));
    data.source.masked_bytes = bytes.length;
    data.source.masked_sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  });
  assert.throws(() => verifyKgiH1Resign({ corpus, receiptDir }), /token-like value/);
});

test('rejects a wrong old-SHA binding', () => {
  assert.throws(() => verifyKgiH1Resign(fixture(({ receiptDir }) => editJson(path.join(receiptDir, 'receipt.json'), data => { data.source.previous_sha256 = '0'.repeat(64); }))), /old SHA not bound/);
});

test('rejects a changed review record', () => {
  assert.throws(() => verifyKgiH1Resign(fixture(({ receiptDir }) => fs.appendFileSync(path.join(receiptDir, 'review.md'), '\n'))), /review\.md changed/);
});

test('rejects a changed research field on the page', () => {
  const { corpus, receiptDir } = fixture(({ corpus }) => {
    const file = path.join(corpus, FILE);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('每股盈餘1.64元', '每股盈餘1.65元'));
  });
  editJson(path.join(receiptDir, 'receipt.json'), data => {
    const bytes = fs.readFileSync(path.join(corpus, FILE));
    data.source.masked_bytes = bytes.length;
    data.source.masked_sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  });
  assert.throws(() => verifyKgiH1Resign({ corpus, receiptDir }), /research page fields changed/);
});

test('rejects a changed research input', () => {
  assert.throws(() => verifyKgiH1Resign(fixture(({ corpus }) => editJson(path.join(corpus, 'market-wide/new-sector-inputs.json'), data => {
    data.companies.find(row => row.code === '2883').h1_eps = 1.65;
  }))), /research input fields changed/);
});
