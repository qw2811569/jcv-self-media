#!/usr/bin/env node
// current-materials-manifest.json 的自我一致性與出處閘門。
//
// 為什麼要有這支：manifest 裡有好幾組欄位在描述同一件事（VM 現在是哪個
// release、要回滾到哪一個、某條路由的雜湊是多少、私人 Artifact 是第幾版）。
// 2026-09-21 的複審在同一份檔案裡抓到三組互相矛盾的宣稱，而且沒有任何既有
// gate 讀那些 key —— 它們宣告了但沒接電，所以可以靜靜腐爛好幾輪：
//
//   public_rollback_id              = R120 的 release（正確是 R121）
//   release_note                    = 「Version 94」（private_artifact.version 是 95）
//   public_service_routes.course    = R46–R56 的舊雜湊（service_routes_sha256 是現行值）
//
// 三條 invariant：
//   A. 宣告的 asset 雜湊／bytes 必須等於磁碟上那個檔（expected 從磁碟取，
//      不從 manifest 另一個欄位取，否則兩邊一起錯就一起綠）。
//   B. release／rollback 鏈必須等於 manifest 自己釘住的那一輪 publish 收據。
//   C. 同一個概念的多個欄位必須彼此相等。
//
// 缺欄位一律 fail closed：少一個 operand 就跳過比較，等於這支 gate 自己
// 被受驗方關掉。

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.join(root, 'current-materials-manifest.json');
const failures = [];
const checks = [];

const fail = (id, msg) => failures.push(`${id}: ${msg}`);
const pass = (id) => checks.push(id);

const need = (obj, dotted, id) => {
  let cur = obj;
  for (const part of dotted.split('.')) {
    if (cur === null || typeof cur !== 'object' || !(part in cur)) {
      fail(id, `manifest 缺 \`${dotted}\`；缺欄位不得當成「這條不用檢查」`);
      return undefined;
    }
    cur = cur[part];
  }
  return cur;
};

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const pa = manifest.private_artifact ?? {};

// ── A. 宣告的 asset 雜湊與 bytes 必須等於磁碟上的實體檔 ────────────────
const assets = need(manifest, 'canonical_assets', 'A');
const declaredSha = need(manifest, 'canonical_sha256', 'A');
const declaredBytes = need(manifest, 'canonical_bytes', 'A');

if (assets && declaredSha && declaredBytes) {
  for (const [key, rel] of Object.entries(assets)) {
    const id = `A/${key}`;
    if (!(key in declaredSha) || !(key in declaredBytes)) {
      fail(id, `canonical_assets 有 \`${key}\`，但 canonical_sha256／canonical_bytes 沒有對應項`);
      continue;
    }
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) {
      fail(id, `canonical_assets.${key} 指向 \`${rel}\`，磁碟上沒有這個檔`);
      continue;
    }
    const buf = fs.readFileSync(abs);
    const actualSha = sha256(buf);
    if (actualSha !== declaredSha[key]) {
      fail(id, `canonical_sha256.${key} 宣告 ${declaredSha[key].slice(0, 16)}…，`
        + `\`${rel}\` 實際是 ${actualSha.slice(0, 16)}…`);
      continue;
    }
    if (buf.length !== declaredBytes[key]) {
      fail(id, `canonical_bytes.${key} 宣告 ${declaredBytes[key]}，\`${rel}\` 實際是 ${buf.length}`);
      continue;
    }
    pass(id);
  }
  // 反向：宣告表裡有、但 canonical_assets 沒登記的孤兒 key
  for (const key of Object.keys(declaredSha)) {
    if (!(key in assets)) fail('A/orphan', `canonical_sha256 有 \`${key}\`，canonical_assets 沒有登記它`);
  }
}

// ── B. release／rollback 必須等於 manifest 自己釘住的那輪 publish 收據 ──
// expected 從收據取，不從 manifest 的另一個欄位取。
const archiveRel = need(manifest, 'public_release_receipt_archive', 'B');
if (archiveRel) {
  const publishPath = path.join(root, path.dirname(archiveRel), 'vm-publish.json');
  if (!fs.existsSync(publishPath)) {
    fail('B', `manifest 釘住的發布輪次 \`${archiveRel}\` 旁邊沒有 vm-publish.json，`
      + 'release／rollback 宣稱因此無法對照收據');
  } else {
    // vm-publish.json 前面有 rsync 的逐檔 OK 行，JSON 在最後一行。
    const jsonLine = fs.readFileSync(publishPath, 'utf8')
      .split('\n').filter((l) => l.trim().startsWith('{')).pop();
    if (!jsonLine) {
      fail('B', `${publishPath} 裡找不到 JSON 行`);
    } else {
      const receipt = JSON.parse(jsonLine);
      const pairs = [
        ['public_release_id', manifest.public_release_id, receipt.release_id],
        ['public_rollback_id', manifest.public_rollback_id, receipt.baseline_release],
      ];
      for (const [field, declared, expected] of pairs) {
        const id = `B/${field}`;
        if (typeof declared !== 'string') {
          fail(id, `manifest 缺 \`${field}\``);
        } else if (declared !== expected) {
          fail(id, `\`${field}\` 是 ${declared.slice(0, 16)}…，`
            + `但 ${path.basename(path.dirname(publishPath))} 的收據說應該是 ${String(expected).slice(0, 16)}…`
            + (field === 'public_rollback_id'
              ? '（照錯的值回滾會多退一輪）' : ''));
        } else {
          pass(id);
        }
      }
    }
  }
}

// ── C. 同一個概念的多個欄位必須彼此相等 ──────────────────────────────
const sameThing = [
  {
    id: 'C/rollback',
    what: '要回滾到哪一個 release',
    a: ['public_rollback_id', manifest.public_rollback_id],
    b: ['private_artifact.vm_status.baseline_release', pa.vm_status?.baseline_release],
  },
  {
    id: 'C/release',
    what: 'VM 現在是哪一個 release',
    a: ['public_release_id', manifest.public_release_id],
    b: ['private_artifact.vm_status.release_id', pa.vm_status?.release_id],
  },
  {
    id: 'C/course-route',
    what: 'course 這條服務路由的雜湊',
    a: ['public_service_routes.course.sha256', manifest.public_service_routes?.course?.sha256],
    b: ['service_routes_sha256.course', manifest.service_routes_sha256?.course],
  },
];

for (const { id, what, a, b } of sameThing) {
  const [an, av] = a;
  const [bn, bv] = b;
  if (av === undefined || bv === undefined) {
    fail(id, `${what}：\`${av === undefined ? an : bn}\` 不存在；`
      + '兩個 operand 少一個就無法比對，這條不得靜默跳過');
  } else if (av !== bv) {
    fail(id, `${what}：\`${an}\`＝${String(av).slice(0, 16)}…，`
      + `\`${bn}\`＝${String(bv).slice(0, 16)}…，同一份 manifest 自相矛盾`);
  } else {
    pass(id);
  }
}

// release_note 若寫了版本標籤，必須跟 private_artifact.version 相同
{
  const id = 'C/version-label';
  const note = manifest.release_note;
  const version = pa.version;
  if (typeof note !== 'string' || typeof version !== 'string') {
    fail(id, '缺 `release_note` 或 `private_artifact.version`');
  } else {
    const labels = [...note.matchAll(/Version\s+(\d+)/g)].map((m) => m[0]);
    if (labels.length === 0) {
      pass(id); // release_note 沒提版本就沒有可矛盾的宣稱
    } else {
      const wrong = labels.filter((l) => l.replace(/\s+/g, ' ') !== version.replace(/\s+/g, ' '));
      if (wrong.length) {
        fail(id, `release_note 寫「${wrong.join('」「')}」，`
          + `但 private_artifact.version 是「${version}」`);
      } else {
        pass(id);
      }
    }
  }
}

const result = {
  result: failures.length ? 'FAIL' : 'PASS',
  checks_passed: checks.length,
  failures,
  claim: 'manifest 宣告的 asset 雜湊等於磁碟實體檔，release／rollback 等於它自己釘住的 publish 收據，'
    + '且同一概念的多個欄位彼此相等；不證明 VM 現在真的在服務這些 bytes（那要 HTTP 回讀收據），'
    + '也不證明內容正確。',
};
console.log(JSON.stringify(result, null, 2));
process.exit(failures.length ? 1 : 0);
