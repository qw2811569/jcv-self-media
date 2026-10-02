import fs from 'node:fs'
import { spawn } from 'node:child_process'

// A shell wrapper can exit while its Claude/Codex descendant still writes.
// Wait for the entire detached process group before handing off the job.
export function processGroupAlive(pgid) {
  if (!Number.isInteger(pgid) || pgid <= 0) return true
  try { process.kill(-pgid, 0); return true }
  catch (error) { return error.code !== 'ESRCH' }
}

async function waitGroupGone(pgid, graceMs) {
  const deadline = Date.now() + graceMs
  while (processGroupAlive(pgid)) {
    if (Date.now() >= deadline) return false
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  return true
}

export function runChild(file, args, { cwd, log, env = process.env, timeoutMs = 20 * 60_000,
  groupGraceMs = 15_000, onSpawn = () => {} } = {}) {
  return new Promise(resolve => {
    const fd = fs.openSync(log, 'a', 0o600)
    let child
    try { child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', fd, fd] }) }
    finally { fs.closeSync(fd) }
    const pgid = child.pid ?? null
    let spawnError = null
    try { if (pgid) onSpawn({ pid: pgid, pgid }) }
    catch (error) {
      spawnError = error
      try { process.kill(-pgid, 'SIGKILL') } catch {}
    }
    let expired = false
    let settled = false
    const timer = spawnError ? null : setTimeout(() => {
      expired = true
      if (!pgid) return
      try { process.kill(-pgid, 'SIGTERM') } catch {}
      setTimeout(() => { try { process.kill(-pgid, 'SIGKILL') } catch {} }, 3000).unref()
    }, timeoutMs)
    const settle = async (code, error = null) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      if (expired && pgid) try { process.kill(-pgid, 'SIGKILL') } catch {}
      const gone = pgid === null ? true : await waitGroupGone(pgid, groupGraceMs)
      resolve({ code: spawnError ? 127 : expired ? 124 : code ?? 1,
        ...(error || spawnError ? { error: String(error ?? spawnError.message) } : {}), pid: pgid, pgid, group_gone: gone })
    }
    child.once('error', error => { void settle(127, error.message) })
    child.once('close', code => { void settle(code) })
  })
}
