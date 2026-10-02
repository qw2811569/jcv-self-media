// Use the host's configured token-backed notion MCP; never print its env/config.
import { spawn, spawnSync } from 'node:child_process'
import readline from 'node:readline'

export async function openNotionClient({ readConfig = () => spawnSync('codex', ['mcp', 'get', 'notion', '--json'], { encoding: 'utf8', timeout: 15000 }), timeoutMs = 45000 } = {}) {
  const config = readConfig()
  if (config.status !== 0) throw Error('NOTION_MCP_CONFIG_UNAVAILABLE')
  const settings = JSON.parse(config.stdout)
  const transport = settings.transport
  if (settings.enabled === false || transport?.type !== 'stdio') throw Error('NOTION_MCP_EXPECTED_STDIO')
  const child = spawn(transport.command, transport.args ?? [], {
    env: { ...process.env, ...(transport.env ?? {}) }, stdio: ['pipe', 'pipe', 'ignore'],
  })
  let id = 0
  const pending = new Map()
  const close = () => { child.kill(); for (const p of pending.values()) { clearTimeout(p.timer); p.reject(Error('NOTION_MCP_CLOSED')) }; pending.clear() }
  child.on('error', close)
  child.stdin.on('error', close)
  child.on('exit', () => { for (const p of pending.values()) { clearTimeout(p.timer); p.reject(Error('NOTION_MCP_EXIT')) }; pending.clear() })
  const lines = readline.createInterface({ input: child.stdout })
  lines.on('line', line => {
    let message; try { message = JSON.parse(line) } catch { return }
    const item = pending.get(message.id)
    if (!item) return
    pending.delete(message.id); clearTimeout(item.timer)
    if (message.error) item.reject(Error(`NOTION_MCP_RPC_ERROR code=${message.error.code}`))
    else item.resolve(message.result)
  })
  const request = (method, params) => new Promise((resolve, reject) => {
    const key = ++id
    const timer = setTimeout(() => { pending.delete(key); reject(Error('NOTION_MCP_TIMEOUT')) }, timeoutMs)
    pending.set(key, { resolve, reject, timer })
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: key, method, params }) + '\n')
  })
  try {
    await request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'podcast-delivery', version: '1' } })
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
    const { tools } = await request('tools/list', {})
    return {
      close,
      async call(name, args) {
        const actual = tools.find(t => t.name.replaceAll('-', '_') === name)?.name
        if (!actual) throw Error(`NOTION_MCP_TOOL_MISSING ${name}`)
        const result = await request('tools/call', { name: actual, arguments: args })
        if (result.isError) throw Error(`NOTION_MCP_TOOL_FAILED ${name}`)
        const raw = result.content?.filter(c => c.type === 'text').map(c => c.text).join('\n')
        let value; try { value = JSON.parse(raw) } catch { throw Error(`NOTION_MCP_INVALID_RESULT ${name}`) }
        if (value.object === 'error' || value.status >= 400) throw Error(`NOTION_API_ERROR ${name} code=${value.code ?? value.status}`)
        return value
      },
    }
  } catch (error) { close(); throw error }
}
