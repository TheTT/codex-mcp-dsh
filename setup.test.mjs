import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,existsSync,rmSync,appendFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {manage,mergeAgents} from './setup.mjs'
const read=p=>readFileSync(p,'utf8')
function fixture(t){
  const home=mkdtempSync(join(tmpdir(),'安装 test-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const entry={enabled:true,transport:{type:'stdio',command:process.execPath,args:[resolve('server.mjs')]}}
  const client={entry:null,get(){return this.entry},add(){this.entry=structuredClone(entry)},remove(){this.entry=null}}
  return {home,entry,client,agents:join(home,'AGENTS.md'),skill:join(home,'skills/dsh-review/SKILL.md'),
    apply:action=>manage(action,{home,client,ensure(){}})}
}
test('install and upgrade are idempotent, uninstall leaves unrelated instructions and files',t=>{
  const {home,client,agents,skill,apply}=fixture(t)
  const before='\uFEFF# 中文\r\nlocal'
  writeFileSync(agents,before)
  apply('install')
  const installed=read(agents)
  assert.ok(installed.startsWith(before))
  assert.equal(read(skill),read('skills/dsh-review/SKILL.md'))
  apply('install')
  apply('upgrade')
  assert.equal(read(agents),installed)
  appendFileSync(agents,'\r\nmore')
  const other=join(home,'skills/dsh-review/custom.txt')
  writeFileSync(other,'keep')
  apply('uninstall')
  assert.equal(client.get(),null)
  assert.equal(read(agents),before+'\r\nmore')
  assert.equal(read(other),'keep')
  assert.ok(!existsSync(skill))
  assert.equal(apply('uninstall'),'Nothing managed')
})
test('legacy first paragraph, pre-existing MCP and Skill survive uninstall',t=>{
  const {home,entry,client,agents,skill,apply}=fixture(t)
  client.entry=entry
  const initial=read('delegation.md').replaceAll('\r','').split('\n\n').slice(0,2).join('\n\n')
  writeFileSync(agents,initial)
  mkdirSync(join(home,'skills/dsh-review'),{recursive:true})
  const legacy=read('skills/dsh-review/SKILL.md').split('## Routing and acceptance')[0]
  writeFileSync(skill,legacy)
  apply('upgrade')
  assert.equal(read(agents).split('## DSH automatic delegation').length,2)
  assert.match(read(skill),/Bridge 0.3.0/)
  apply('uninstall')
  assert.equal(client.entry,entry)
  assert.equal(read(agents),initial)
  assert.equal(read(skill),legacy)
})
test('conflicts never overwrite user changes',t=>{
  const {client,agents,skill,apply}=fixture(t)
  client.entry={enabled:false}
  assert.throws(()=>apply('install'),/differs/)
  assert.ok(!existsSync(skill))
  client.entry=null
  apply('install')
  client.entry.timeout=33
  assert.throws(()=>apply('uninstall'),/MCP changed/)
  delete client.entry.timeout
  appendFileSync(skill,'custom')
  assert.throws(()=>apply('upgrade'),/edited Skill/)
  writeFileSync(skill,read('skills/dsh-review/SKILL.md'))
  writeFileSync(agents,read(agents).replace('Keep','Change'))
  assert.throws(()=>apply('uninstall'),/block changed/)
  assert.ok(client.entry)
})
test('failed registration or removal does not lose prior files',t=>{
  const {client,agents,skill,apply}=fixture(t)
  const add=client.add
  client.add=()=>{throw Error('offline')}
  assert.throws(()=>apply('install'),/offline/)
  assert.ok(!existsSync(agents))
  client.add=add
  apply('install')
  const installed=read(agents)
  client.remove=()=>{throw Error('offline')}
  assert.throws(()=>apply('uninstall'),/offline/)
  assert.equal(read(agents),installed)
  assert.ok(existsSync(skill))
})
test('managed block updates preserve surrounding content and reject duplicate markers',()=>{
 const a=mergeAgents('original',null,'v1')
 const b=mergeAgents(a.text,a.block,'v2')
 assert.equal(b.text,mergeAgents('original',null,'v2').text)
 assert.throws(()=>mergeAgents(a.text+a.block,a.block,null))
})
