import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {randomUUID} from 'node:crypto'
import {resolve,join} from 'node:path'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const id=randomUUID()
const root=resolve('.trial',id)
mkdirSync(root,{recursive:true})
const files=['one.md','two.md']
const edits=files.map(file=>({file,before:randomUUID(),after:'verified'}))
for(const {file,before} of edits) writeFileSync(join(root,file),before)
const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,LOCALAPPDATA:root},windowsHide:true})
const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
let seq=0
async function rpc(method,params) {
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++seq,method,params})+'\n')
  const response=JSON.parse((await lines.next()).value)
  assert.equal(response.id,seq)
  assert(!response.error)
  return response.result
}
async function call(name,args) {
  const r=await rpc('tools/call',{name,arguments:{id,workspace:'batch',...args}})
  if(r.isError) throw Error(r.content[0].text)
  return JSON.parse(r.content[0].text)
}
try {
  console.log(id,(await rpc('initialize',{})).serverInfo)
  let state=await call('dispatch',{project:{root,files,editable:files},
    prompt:'Use project_action sequentially. Read one.md then read it again with ifUnchanged true. Read two.md. Use kind batch once to replace the complete unique contents of each file with the literal string "verified". Both edits must have "after":"verified". Never transform or preserve any UUID in after. Read one.md again with ifUnchanged true. Report the exact second and final read results.'})
  let approvals=0
  while(!state.finished) {
    state=await call('wait',{cursor:state.cursor,timeoutMs:20000})
    for(const {approval:a} of state.events) if(a) {
      try {
        assert.equal(++approvals,1)
        assert.equal(a.kind,'batch')
        assert.equal(a.cwd.toLowerCase(),root.toLowerCase())
        assert.deepEqual(a.edits.map(({file,before,after})=>({file,before,after})),edits)
      } catch(error) {
        await call('approve',{ticket:a.ticket,allow:false})
        let stopped=await call('cancel',{})
        while(!stopped.finished)stopped=await call('wait',{cursor:stopped.cursor,timeoutMs:20000})
        for(const edit of edits)assert.equal(readFileSync(join(root,edit.file),'utf8'),edit.before)
        throw error
      }
      const args={ticket:a.ticket,allow:true}
      assert.equal((await call('approve',args)).answer,'applied')
      await assert.rejects(call('approve',args),/No matching approval/)
    }
  }
  console.log(state.phase,state.error,approvals)
  assert.equal(state.phase,'done')
  assert.equal(approvals,1)
  for(const file of files) assert.equal(readFileSync(join(root,file),'utf8'),'verified')
  assert.match(state.result,/unchanged since last read/i)
  assert.match(state.result,/verified/)
} finally {child.stdin.end()}
