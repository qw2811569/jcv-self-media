import test from 'node:test'
import assert from 'node:assert/strict'
import { openNotionClient } from './lib/notion-stdio-client.mjs'

// Real child process and JSON-RPC transport, fake server; no credentials or network.
function config(mode = 'ok') {
  const script = `
    const readline=require('node:readline');
    readline.createInterface({input:process.stdin}).on('line',line=>{
      const m=JSON.parse(line);if(!m.id)return;
      let result={};
      if(m.method==='tools/list')result={tools:[{name:'API-get-block-children'}]};
      if(m.method==='tools/call'){
        if(${JSON.stringify(mode)}==='hang')return;
        if(${JSON.stringify(mode)}==='exit'){process.exit(1);return;}
        const value=${JSON.stringify(mode)}==='api-error'?{object:'error',status:400,code:'invalid_request',message:'sensitive fake payload'}:{results:[],has_more:false};
        result={content:[{type:'text',text:JSON.stringify(value)}]};
      }
      process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\\n');
    });`
  return () => ({ status: 0, stdout: JSON.stringify({ enabled: true, transport: { type: 'stdio', command: process.execPath, args: ['-e',script] } }) })
}
test('stdio initialize/tools/list/call roundtrip normalizes configured tool names', async () => {
  const client = await openNotionClient({ readConfig: config() })
  try { assert.deepEqual(await client.call('API_get_block_children',{block_id:'fake'}),{results:[],has_more:false}) }
  finally { client.close() }
})
test('API errors are sanitized, not echoed with raw response contents', async () => {
  const client = await openNotionClient({ readConfig: config('api-error') })
  try { await assert.rejects(client.call('API_get_block_children',{}), error => error.message.includes('NOTION_API_ERROR') && !error.message.includes('sensitive')) }
  finally { client.close() }
})
test('server exit and timeout reject pending calls without hanging a worker', async () => {
  for (const mode of ['exit','hang']) {
    const client = await openNotionClient({ readConfig: config(mode), timeoutMs: 300 })
    try { await assert.rejects(client.call('API_get_block_children',{}), /NOTION_MCP_(EXIT|CLOSED|TIMEOUT)/u) }
    finally { client.close() }
  }
})
test('missing or non-stdio configured MCP is rejected before any server starts', async () => {
  await assert.rejects(openNotionClient({readConfig:()=>({status:1,stdout:''})}), /CONFIG_UNAVAILABLE/u)
  await assert.rejects(openNotionClient({readConfig:()=>({status:0,stdout:'{"transport":{"type":"http"}}'})}), /EXPECTED_STDIO/u)
})
