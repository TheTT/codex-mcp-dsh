import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {randomUUID} from 'node:crypto'
import {resolve,join} from 'node:path'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {projectAccess} from './project.mjs'
const root=resolve('.trial',randomUUID())
mkdirSync(root)
const files=Array.from({length:12},(_,i)=>'module'+i+'.mjs')
const source=i=>"export function fee"+i+"(units){return units * "+(i+1)+"}\n"
files.forEach((file,i)=>writeFileSync(join(root,file),source(i)))
const access=projectAccess({root,files})
const size=kind=>Buffer.byteLength(access.prepare({kind}))
console.log('full',size('read_many'),'index',size('index'))
const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,LOCALAPPDATA:root},windowsHide:true})
const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
let seq=0
async function rpc(name,args) {
 child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++seq,method:'tools/call',params:{name,arguments:args}})+'\n')
 const {value}=await lines.next()
 const response=JSON.parse(value)
 assert.equal(response.id,seq)
 assert.ok(!response.result.isError)
 return JSON.parse(response.result.content[0].text)
}
const tasks=['east','west'].map((workspace,i)=>{
 const file=files[i]
 return {id:randomUUID(),workspace,category:'fees',project:{root,files:files.slice(i,i+1),editable:[file]},
   prompt:'Use project_action edit on '+file+' exactly replace "units * '+(i+1)+'" with "units * '+(i+11)+'". Reply OK.'}
})
const start=performance.now()
try{
 for(const {workspace,id} of tasks){console.log(workspace,id);await rpc('prewarm',{workspace})}
 const rows=await rpc('dispatch_many',{tasks})
 assert.equal(rows.length,2)
 let pending=tasks.map(({id,workspace})=>({id,workspace}))
 let decisions=0
 while(pending.length){
   const states=await rpc('collect',{tasks:pending,quiet:true,timeoutMs:20000})
   pending=[]
   for(const {workspace,id,cursor,approval:a,finished,phase,error,usage} of states){
     const i=tasks.findIndex(t=>t.id===id&&t.workspace===workspace)
     assert.ok(i>=0)
     if(finished){
       console.log(id,phase,error,usage.calls)
       assert.equal(phase,'done')
       continue
     }
     pending.push({id,workspace,cursor})
     if(!a)continue
     assert.equal(a.cwd,root)
     assert.deepEqual([a.kind,a.file,a.before,a.after],['edit',files[i],'units * '+(i+1),'units * '+(i+11)])
     assert.equal(readFileSync(join(root,a.file),'utf8'),source(i))
     const r=await rpc('approve',{workspace,id,ticket:a.ticket,allow:true})
     assert.equal(r.answer,'applied')
     decisions++
   }
 }
 assert.equal(decisions,2)
 for(const {workspace,category} of tasks){
   const task={category,authorized:true,oracle:true,localMs:600001}
   assert.equal(await rpc('route',{task,workspace}),'serial')
   assert.equal(await rpc('route',{task:{...task,localMs:0},workspace}),'local')
   assert.equal(await rpc('route',{task:{...task,category:'unseen'},workspace}),'local')
 }
 console.log('history routing verified')
 for(const [i,file] of files.entries())assert.equal(readFileSync(join(root,file),'utf8'),
   i<2?source(i).replace('units * '+(i+1),'units * '+(i+11)):source(i))
 const delta=access.prepare({kind:'changes'})
 assert.equal(JSON.parse(delta).length,2)
 console.log('changes',Buffer.byteLength(delta),'elapsed',performance.now()-start)
}finally{child.stdin.end()}
