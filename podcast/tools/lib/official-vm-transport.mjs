import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import crypto from 'node:crypto'

const execute = promisify(execFile)
// Transport only: the VM fetches the same public official URL. Date/schema/raw
// checks remain on the producer. Never relay credentials or arbitrary hosts.
export function supportsOfficialRelay(value) {
  try {
    const u = new URL(value)
    return u.protocol === 'https:' && u.hostname === 'www.tpex.org.tw'
      && !u.username && !u.password && !u.port && !u.hash
      && (/^\/openapi\/v1\/[A-Za-z0-9_]+$/.test(u.pathname)
        || /^\/www\/zh-tw\/(afterTrading|insti)\/[A-Za-z0-9]+$/.test(u.pathname))
  } catch { return false }
}

export async function fetchViaOfficialRelay(url, { run = execute } = {}) {
  if (!supportsOfficialRelay(url)) throw new Error('Official relay URL is outside the public TPEx allowlist')
  const encoded = Buffer.from(url).toString('base64')
  const code = `(async()=>{const url=Buffer.from('${encoded}','base64').toString();const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0 (podcast-market-collector; official-data)'},signal:AbortSignal.timeout(90000),redirect:'error'});if(!r.ok)throw Error('HTTP '+r.status);const body=await r.text();JSON.parse(body);process.stdout.write(JSON.stringify({url,body,fetched_at:new Date().toISOString()}))})().catch(e=>{process.stderr.write(e.message);process.exitCode=1})`
  // URL travels base64 inside a fixed remote command; no caller shell fragments.
  const command = `node -e '${code.replaceAll("'", "'\\''")}'`
  const { stdout } = await run('/usr/bin/ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', 'jcv-dev', command], {
    timeout: 105000, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8',
  })
  const envelope = JSON.parse(stdout)
  if (envelope.url !== url || typeof envelope.body !== 'string' || !Number.isFinite(Date.parse(envelope.fetched_at))) {
    throw new Error('Official relay response envelope mismatch')
  }
  const json = JSON.parse(envelope.body)
  if (!json || typeof json !== 'object') throw new Error('Official relay response must be JSON object/array')
  return { json, provenance: { transport: 'ssh:jcv-dev', official_url: url,
    fetched_at: envelope.fetched_at, bytes: Buffer.byteLength(envelope.body),
    response_sha256: crypto.createHash('sha256').update(envelope.body).digest('hex') } }
}
