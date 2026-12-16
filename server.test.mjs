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
test('stdio exposes scoped workflows and group tools and routes without a worker',()=>{
  const calls=[['tools/list'],['tools/call',{name:'route',arguments:{task:{authorized:true,oracle:true,localMs:500},history:[300,400]}}]]
  const input=calls.map(([method,params],id)=>JSON.stringify({jsonrpc:'2.0',id,method,params})).join('\n')+'\n'
  const r=spawnSync(process.execPath,['server.mjs'],{input,encoding:'utf8'})
  assert.equal(r.status,0,r.stderr)
  const [list,route]=r.stdout.trim().split('\n').map(line=>JSON.parse(line).result)
  for(const name of ['collect','prewarm','dispatch_many','route'])assert.ok(list.tools.some(t=>t.name===name))
  assert.deepEqual(list.tools.find(t=>t.name==='dispatch').inputSchema.properties.workflow.enum,['repair','review'])
  assert.equal(JSON.parse(route.content[0].text),'serial')
})
