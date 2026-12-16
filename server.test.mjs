import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import pkg from './package.json' with {type:'json'}

test('stdio advertises current project delegation contract',()=>{
  const input=['initialize','tools/list'].map((method,id)=>JSON.stringify({jsonrpc:'2.0',id,method})).join('\n')+'\n'
  const r=spawnSync(process.execPath,['server.mjs'],{input,encoding:'utf8'})
  assert.equal(r.status,0,r.stderr)
  const [init,list]=r.stdout.trim().split('\n').map(line=>JSON.parse(line).result)
  assert.equal(init.serverInfo.version,pkg.version)
  const grant=list.tools.find(t=>t.name==='dispatch').inputSchema.properties.project
  assert.deepEqual(grant.required,['root','files'])
  assert.deepEqual(Object.keys(grant.properties),['root','files','editable','commands'])
})
