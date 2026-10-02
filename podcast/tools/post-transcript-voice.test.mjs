import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

test('候選與 receipt 失敗後，清理 EACCES 也不得逃出錄後 hook', () => {
  const script = `
    import fs from 'node:fs';
    import { runPostTranscriptVoice } from ${JSON.stringify(new URL('./lib/post-transcript-voice.mjs', import.meta.url).href)};
    fs.mkdirSync = () => { throw new Error('EACCES receipt dir') };
    fs.rmSync = () => { throw new Error('EACCES cleanup') };
    const result = runPostTranscriptVoice({ podcastDir: '/private/tmp/voice-missing-fixture', episode: 'ep54' });
    if (result.ok !== false) throw new Error('false success');
    console.log('HOOK_FAILURE_CONTAINED');
  `
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /HOOK_FAILURE_CONTAINED/)
  assert.match(r.stderr, /VOICE_CANDIDATES_RECEIPT_GAP/)
  assert.match(r.stderr, /VOICE_CANDIDATES_CLEANUP_GAP/)
})
