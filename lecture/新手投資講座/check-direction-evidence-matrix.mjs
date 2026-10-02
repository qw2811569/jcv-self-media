#!/usr/bin/env node
/**
 * The 20-direction review is a coverage contract, not a promise that every
 * direction has a finished price target.  Every row must expose the same
 * questions; rows without a same-window model must say exactly what is still
 * pending.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(here, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r18-direction-evidence-matrix-20260918.json');
const required = ['direction', 'comparables', 'status', 'demand', 'taiwan_role', 'bottleneck', 'financial', 'q4_check', 'failure', 'valuation', 'sources'];
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const rows = data.directions;
const errors = [];
if (!Array.isArray(rows) || rows.length !== 20) errors.push(`expected 20 directions, got ${rows?.length ?? 'missing'}`);
const ids = new Set();
for (const row of rows || []) {
  if (ids.has(row.id)) errors.push(`duplicate id ${row.id}`);
  ids.add(row.id);
  for (const key of required) {
    const value = row[key];
    if ((Array.isArray(value) && value.length === 0) || (!Array.isArray(value) && !String(value || '').trim())) {
      errors.push(`${row.id}:${key} is empty`);
    }
  }
  if (!String(row.status).includes('已建') && !/待補|線索|原件比較|事件已確認/.test(`${row.status}${row.financial}${row.valuation}`)) {
    errors.push(`${row.id}:non-model row must expose pending status`);
  }
}
if (errors.length) {
  console.error(JSON.stringify({result: 'FAIL', file, errors}, null, 2));
  process.exit(1);
}
// 「已有營運模型」是 ASIC 的模型完成狀態；不能只比對「已建」，
// 否則 checker 會把 10 家模型的 ASIC 方向錯報成待補。
const modeled = rows.filter((r) => /已建|已有營運模型/.test(String(r.status))).length;
console.log(JSON.stringify({result: 'PASS', directions: rows.length, modeled, pending: rows.length - modeled, required_fields: required}, null, 2));
