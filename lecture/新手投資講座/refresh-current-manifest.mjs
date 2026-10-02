// 把 current-materials-manifest.json 的「本機現況」欄位從磁碟重算，並把
// 「本機現況 vs 已發布」的差異寫成可讀的 publish_drift 區塊。
//
//   node docs/self-media/lecture/新手投資講座/refresh-current-manifest.mjs --write
//   node docs/self-media/lecture/新手投資講座/refresh-current-manifest.mjs            (只看差異)
//
// 為什麼要有這一支：R19→R31 那幾輪出現過三次「值沒跟上」——canonical speaker-notes
// 釘在上一輪的 SHA、收據指標指向會被清掉的 .tmp、文件裡的 model id 是舊的。共通原因
// 不是粗心，是**同一個事實被人手抄了第二份**。重算是輸入完全決定輸出的機械工作，
// 所以它屬於 runner，不屬於散文 SOP。
//
// 它只動這些欄位（其餘原樣保留）：
//   · canonical_sha256 / canonical_bytes：本機現行檔的真實雜湊
//   · publish_drift：哪些資產的本機 bytes 已經跟線上／Artifact 不同
//   · private_artifact.sync_status：來源是否已經走在已發布版本前面
//
// 它**不會**去發布任何東西，也不會把 drift 抹平。發布要靠有 VM／Artifact 權限的人執行。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const write = process.argv.includes('--write');
const manifestPath = path.join(root, 'current-materials-manifest.json');
const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const canonical = m.canonical_assets;
const local = {};
const localBytes = {};
for (const [key, rel] of Object.entries(canonical)) {
  const p = path.join(root, rel);
  local[key] = sha(p);
  localBytes[key] = fs.statSync(p).size;
}

// 已發布狀態：VM 七條公開路由用 vm_route_sha256（那是實際回讀到的線上 bytes），
// 私人講稿用 private_artifact.published_source_sha256。兩者都不由本檔重算——
// 它們是「外面現在長什麼樣」，只能由一次真的回讀來更新。
const publishedRoutes = m.vm_route_sha256 || {};
const publishedArtifact = m.private_artifact?.published_source_sha256
  || m.private_artifact?.last_verified_source_sha256;

const driftedRoutes = [];
for (const [key, liveHash] of Object.entries(publishedRoutes)) {
  if (local[key] && local[key] !== liveHash) {
    driftedRoutes.push({
      asset: canonical[key],
      key,
      local_sha256: local[key],
      local_bytes: localBytes[key],
      published_sha256: liveHash,
      route: `https://34-80-207-76.sslip.io/invest-class/materials/${key === 'game_projection' ? 'pen-market-game.html' : canonical[key].split('/').pop()}`,
    });
  }
}
const artifactDrift = publishedArtifact && local.speaker_notes !== publishedArtifact
  ? {
      asset: canonical.speaker_notes,
      local_sha256: local.speaker_notes,
      local_bytes: localBytes.speaker_notes,
      published_sha256: publishedArtifact,
      published_version: m.private_artifact.version,
    }
  : null;

const before = JSON.stringify(m);
m.canonical_sha256 = Object.fromEntries(Object.keys(canonical).map((k) => [k, local[k]]));
m.canonical_bytes = Object.fromEntries(Object.keys(canonical).map((k) => [k, localBytes[k]]));

if (driftedRoutes.length || artifactDrift) {
  const meaning = driftedRoutes.length && artifactDrift
    ? '本機生成物已更新，VM 公開路由與／或 Claude Artifact 上的版本還是上一輪的 bytes。這不是建置失敗，也不是已發布——它是必須在課前處理掉的待辦。'
    : driftedRoutes.length
      ? '本機生成物已更新，但 VM 公開路由上的版本還是上一輪的 bytes。這不是建置失敗，也不是已發布——它是必須在課前處理掉的待辦。'
      : 'VM 公開路由已與本機現行成品逐 byte 對上；只有 Claude 私人 Artifact 尚未承載本機最新講稿。公開學員入口可直接使用，私人講稿仍以本機為準。';
  const republishRequires = driftedRoutes.length && artifactDrift
    ? 'VM 需要 SSH 到 34.80.207.76 跑既有的原子發布腳本；Artifact 需要 Claude 原生 Artifact 工具。'
    : driftedRoutes.length
      ? 'VM 需要 SSH 到 34.80.207.76 跑既有的原子發布腳本。'
      : 'Artifact 需要 Claude 原生 Artifact 工具；VM 公開路由不需要重發。';
  m.publish_drift = {
    status: 'LOCAL_AHEAD_OF_PUBLISHED',
    meaning,
    detected_at: new Date().toISOString().slice(0, 10),
    public_routes: driftedRoutes,
    private_artifact: artifactDrift,
    republish_requires: republishRequires,
    degrade_plan: '完整備課網站驗收/2026-09-20-現場驗收記錄表.md',
  };
  if (m.private_artifact) {
    m.private_artifact.sync_status = artifactDrift ? 'SOURCE_AHEAD_OF_PUBLISHED' : m.private_artifact.sync_status;
    m.private_artifact.current_source_sha256 = local.speaker_notes;
    m.private_artifact.current_source_bytes = localBytes.speaker_notes;
  }
} else {
  delete m.publish_drift;
  if (m.private_artifact && m.private_artifact.sync_status === 'SOURCE_AHEAD_OF_PUBLISHED') {
    m.private_artifact.sync_status = 'PUBLISHED_AND_VERIFIED';
  }
}

const after = JSON.stringify(m, null, 2) + '\n';
if (write) {
  fs.writeFileSync(manifestPath, after);
}
console.log(JSON.stringify({
  result: write ? 'WRITTEN' : (before === JSON.stringify(JSON.parse(after)) ? 'UP_TO_DATE' : 'WOULD_CHANGE'),
  drifted_public_routes: driftedRoutes.map((d) => d.key),
  artifact_drifted: Boolean(artifactDrift),
  claim: 'recomputes local hashes and records local-vs-published drift; publishes nothing',
}, null, 1));
