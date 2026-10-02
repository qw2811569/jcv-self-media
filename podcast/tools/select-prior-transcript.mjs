#!/usr/bin/env node
// 明文選定某集的實錄逐字稿，給下一集當「前集實錄」回看（D-v2 第 4 項 metadata 第二步）。
//
// 為什麼要人選：同一集常同時有 mlx-turbo .txt、build-transcript 的 md、別的 ASR sidecar，
// bytes 不同時，用檔名排序挑就是猜（EP60 曾把 ASR 初稿 md 說成「已校對」）。
//
// 用法：
//   node tools/select-prior-transcript.mjs ep60 --list
//   node tools/select-prior-transcript.mjs ep60 --path ep60/ep60.mlx-turbo.txt --sha256 <sha> \
//     --reason "整集最完整的一份" --by Claude [--review-evidence ep60/transcript-review.md]
//
// --sha256 必填：要寫你看過的那份 bytes，選之前檔案被換掉就拒絕。
// review_status 照實記：有 build-transcript 收據涵蓋就是 asr_draft，否則 unknown；
// 只有附上含 `TRANSCRIPT_SHA256=<同一 sha>` 一行的審閱證據才記 human_reviewed。
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { listTranscriptCandidates, readTranscriptAuthority, selectTranscript } from './lib/transcript-authority.mjs'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const episode = argv.find((value) => /^ep[1-9][0-9]*$/u.test(value))
const arg = (flag) => { const index = argv.indexOf(flag); return index >= 0 ? argv[index + 1] : null }

if (!episode) {
  console.error('用法：node tools/select-prior-transcript.mjs ep<N> (--list | --path <p> --sha256 <sha> --reason <理由> --by <誰>)')
  process.exit(2)
}

try {
  if (argv.includes('--list')) {
    console.log(JSON.stringify({
      episode,
      authority: readTranscriptAuthority(podcastDir, episode),
      candidates: listTranscriptCandidates(podcastDir, episode),
    }, null, 2))
    process.exit(0)
  }
  for (const flag of ['--path', '--sha256', '--reason', '--by']) {
    if (!arg(flag)) { console.error(`缺 ${flag}`); process.exit(2) }
  }
  const authority = selectTranscript({
    podcastDir, episode, path: arg('--path'), sha256: arg('--sha256'),
    reason: arg('--reason'), selectedBy: arg('--by'), reviewEvidence: arg('--review-evidence'),
  })
  console.log(`已選定 ${authority.path}（generation ${authority.generation}，review_status=${authority.review_status}）`)
} catch (error) {
  console.error(`❌ ${error.message}`)
  process.exit(1)
}
