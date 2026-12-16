import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Jobs} from './jobs.mjs'
import {Repair} from './memory.mjs'
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'economy-'))
 const file='source.mjs'
 writeFileSync(join(root,file),'const hiddenName=1')
 let send,reply
 const open=()=>new Jobs(root,(_,emit)=>{
   send=emit
   return {answer(ticket,answer){reply=answer},stop(){emit({exit:true})}}
 })
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 return {root,open,send:e=>send(e),read:kind=>{
   send({request:'r',operation:{kind}})
   return JSON.parse(reply)
 },project:{root,files:[file]}}
}
test('persistent changes reuse only same grant and store no names or text',t=>{
 const {open,root,read,project,send}=fixture(t)
 const first=open()
 first.dispatch({id:'a',prompt:'inspect',project})
 read('index')
 send({exit:true,result:'done'})
 const cache=readFileSync(first.memory.path,'utf8')
 for(const value of ['hiddenName','source.mjs',root,'inspect'])assert.ok(!cache.includes(value))
 writeFileSync(join(root,project.files[0]),'const updated=2')
 open().dispatch({id:'b',prompt:'inspect',project})
 const delta=read('changes')
 send({exit:true})
 open().dispatch({id:'c',prompt:'inspect',project:{...project,editable:project.files}})
 assert.equal(read('changes')[0].patch,undefined)
 send({exit:true})
 assert.equal(delta[0].patch.current,'const updated=2')
})
test('local decision creates no worker, measured history persists, failure blocks automatic delegation',t=>{
 const {open,send}=fixture(t)
 const args={prompt:'task',category:'review',policy:{authorized:true,oracle:true,localMs:50000}}
 const a=open()
 assert.equal(a.dispatch({...args,id:'a'}).dispatched,false)
 assert.equal(a.active,undefined)
 a.dispatch({...args,id:'a',policy:undefined})
 send({exit:true,result:'done'})
 const b=open()
 assert.equal(b.dispatch({...args,id:'b'}).phase,'starting')
 send({exit:true,error:'failure'})
 assert.equal(open().dispatch({...args,id:'c'}).route,'local')
 assert.equal(open().dispatch({...args,id:'b'}).phase,'failed')
})
test('quiet wait skips intermediates but preserves approval, result, usage and full replay',async t=>{
 const {open,send}=fixture(t),jobs=open(),id='q'
 const start=jobs.dispatch({id,prompt:'test',brief:'x'.repeat(1024)})
 const wait=jobs.wait({id,quiet:true,cursor:start.cursor})
 send({phase:'tool'})
 send({request:'nonce'})
 const ticket=await wait
 assert.equal(ticket.approval.stdin.length,1024)
 jobs.approve({id,ticket:'nonce',allow:false})
 const next=jobs.wait({id,cursor:ticket.cursor,quiet:true})
 for(let i=0;i<20;i++)send({phase:'progress',answer:'sample'.repeat(500)})
 send({usage:{inputTokens:12,outputTokens:3,cacheReadTokens:0,cacheWriteTokens:0}})
 send({exit:true,result:'finished'})
 const final=await next
 const size=v=>Buffer.byteLength(JSON.stringify(v))
 const compact=jobs.inspect({id,cursor:ticket.cursor,compact:true})
 console.log('compact bytes',size(compact),'quiet bytes',size(final))
 assert.ok(size(compact)>size(final)*10)
 assert.equal(final.result,'finished')
 assert.equal(final.usage.inputTokens,12)
 assert.equal(jobs.inspect({id}).events.find(e=>e.answer?.startsWith('sample')).answer.length,3000)
})
test('repair invalidates stale checks and blocks after denial',()=>{
 const repair=new Repair(2)
 const command={kind:'command'}
 repair.observe(command,'{"status":1}',0)
 repair.observe({file:'a'},'applied')
 assert.deepEqual(repair.observe(command,'{"status":0}',0).remaining,[1])
 assert.equal(repair.observe(command,'{"status":0}',1).checked,true)
 assert.equal(repair.observe({edits:[{file:'b'}]},'applied').checked,false)
 assert.equal(repair.observe(command,'denied',1).blocked,true)
})
test('quiet approval delivers command output only to worker and records host evidence',async t=>{
 const {open,project,send}=fixture(t),jobs=open(),id='repair'
 project.editable=project.files
 project.commands=[{program:process.execPath,args:['--version']}]
 jobs.dispatch({id,project,workflow:'repair',prompt:'test'})
 send({request:'edit',operation:{kind:'edit',file:project.files[0],before:'=1',after:'=2'}})
 jobs.approve({id,ticket:'edit',allow:true})
 send({request:'cmd',operation:{kind:'command',index:0}})
 const response=await jobs.approve({id,ticket:'cmd',allow:true,quiet:true})
 assert.deepEqual(response,{ticket:'cmd',status:0})
 send({exit:true,result:'ok'})
 assert.equal(jobs.inspect({id,quiet:true}).evidence.checked,true)
 assert.ok(jobs.records(id).some(e=>e.answer?.includes(process.version)))
})
