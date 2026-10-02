// 真正錄後入口與人工已完成逐字稿的補跑共用；不重轉錄、不改作品。
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'

export function runPostTranscriptVoice({ podcastDir, episode }) {
  if (!/^ep[1-9]\d*$/.test(episode)) throw new Error('錄後詞庫候選集號不合法')
  const result = spawnSync('python3', [path.join(podcastDir, 'tools/voice-lexicon-candidates.py'), episode,
    '--podcast-dir', podcastDir], { encoding: 'utf8', timeout: 120_000, maxBuffer: 4 * 1024 * 1024 })
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  if (result.status !== 0 || result.error) {
    console.error(`VOICE_CANDIDATES_GAP ${episode} exit=${result.status} ${result.error?.message ?? ''}；逐字稿保留，候選未完成，請補跑 tools/voice-lexicon-candidates.py`)
    // 不能留下上次 READY 讓新 session 誤用；只有衍生候選檔被替換，原件不動。
    const dir = path.join(podcastDir, 'data/voice-lexicon-candidates')
    const temp = path.join(dir, `.${episode}-${randomUUID()}.tmp`)
    try {
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(temp, `${JSON.stringify({ schema: 'voice-lexicon-candidates/1', episode,
        status: 'GAP', auto_promote: false, gate_changes: false, candidates: [],
        error: result.error?.message ?? result.stderr?.trim() ?? `exit=${result.status}`,
        retry: `python3 tools/voice-lexicon-candidates.py ${episode}` }, null, 2)}\n`)
      fs.renameSync(temp, path.join(dir, `${episode}.json`))
    } catch (error) {
      console.error(`VOICE_CANDIDATES_RECEIPT_GAP ${episode}: ${error.message}`)
    } finally {
      try { fs.rmSync(temp, { force: true }) }
      catch (error) { console.error(`VOICE_CANDIDATES_CLEANUP_GAP ${episode}: ${error.message}`) }
    }
    return { ok: false, exit: result.status }
  }
  return { ok: true, exit: 0 }
}
