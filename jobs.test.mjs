import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Jobs} from './jobs.mjs'

function setup(t) {
  const root=mkdtempSync(join(tmpdir(),'astra-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  let send, runs=0, stops=0
  const jobs=new Jobs(root,(_,emit)=>{
    runs++
    send=emit
    return {answer(){},stop(){stops++}}
  })
  const args={id:'sample',prompt:'review'}
  const state=jobs.dispatch(args)
  t.after(()=>clearInterval(jobs.active?.timer))
  return {jobs,args,state,send,counts:()=>[runs,stops]}
}
test('incremental wait and return',async t=>{
  const {jobs,args,state,send}=setup(t)
  const waiting=jobs.wait(state)
  send({phase:'tool'})
  assert.equal((await waiting).events.length,1)
  send({exit:true,result:'ok'})
  assert.equal(jobs.inspect(args).result,'ok')
})
test('timeout and cancel need exit',async t=>{
  const {jobs,args,state,send,counts}=setup(t)
  assert.equal((await jobs.wait({...state,timeoutMs:0})).finished,false)
  assert.deepEqual(counts(),[1,0])
  jobs.cancel(args)
  assert.equal(jobs.cancel(args).phase,'stopping')
  assert.deepEqual(counts(),[1,1])
  send({exit:true})
  assert.equal(jobs.inspect(args).phase,'cancelled')
})
test('reconnect never replays',t=>{
  const {jobs,args,send,counts}=setup(t)
  const other=new Jobs(jobs.root,jobs.run)
  assert.equal(other.dispatch(args).phase,'unconfirmed')
  assert.throws(()=>jobs.dispatch({...args,prompt:'changed'}))
  assert.throws(()=>jobs.dispatch({...args,id:'next'}))
  send({exit:true,result:'ok'})
  assert.equal(other.dispatch(args).result,'ok')
  assert.deepEqual(counts(),[1,0])
})
test('reject path traversal',t=>{
  const {jobs}=setup(t)
  assert.throws(()=>jobs.inspect({id:'../test'}))
})
test('approval binds one ticket to one task',t=>{
  const {jobs,args,send}=setup(t)
  send({request:'nonce'})
  const request={id:args.id,ticket:'nonce',allow:false}
  assert.throws(()=>jobs.approve({...request,id:'other'}))
  assert.throws(()=>jobs.approve({...request,allow:undefined}))
  assert.equal(jobs.approve(request).answer,'denied')
  assert.throws(()=>jobs.approve(request))
  send({exit:true})
})
test('disconnect invalidates approvals',t=>{
  const {jobs,args,send}=setup(t)
  send({request:'nonce'})
  jobs.active.stop('disconnected')
  assert.throws(()=>jobs.approve({...args,ticket:'nonce',allow:true}))
  send({exit:true})
})
test('sum reported usage without assuming prices',t=>{
  const {jobs,args,send}=setup(t)
  send({usage:{inputTokens:100,outputTokens:5}})
  send({usage:{inputTokens:50,outputTokens:7}})
  send({exit:true,result:'ok'})
  const {usage}=jobs.inspect(args)
  assert.equal(usage.calls,2)
  assert.equal(usage.inputTokens,150)
  assert.equal(usage.outputTokens,12)
})
test('image validation and replay identity',t=>{
  const {jobs,args,send}=setup(t)
  assert.throws(()=>jobs.dispatch({...args,image:{mimeType:'image/png',data:'@@@'}}),/Invalid image/)
  assert.throws(()=>jobs.dispatch({...args,image:{mimeType:'image/png',data:'AAAA'}}),/already used/)
  send({exit:true})
})
test('expired approval cannot run',t=>{
  const {jobs,args,send}=setup(t)
  send({request:'nonce'})
  jobs.active.pending.approval.expires=0
  assert.equal(jobs.approve({id:args.id,ticket:'nonce',allow:true}).answer,'denied')
  send({exit:true})
})
test('late phase change cannot erase elapsed reasoning',t=>{
  const {jobs,send,counts}=setup(t)
  send({phase:'reasoning'})
  jobs.active.watch.start-=150900
  send({phase:'waiting'})
  assert.deepEqual(counts(),[1,1])
  send({exit:true})
})
test('cancel preserves unresolved guide status across phase changes',t=>{
  const {jobs,args,send}=setup(t)
  send({guide:'queued',segment:1})
  send({phase:'output'})
  send({guide:'in-request',segment:1})
  send({guide:'queued',segment:2})
  jobs.cancel(args)
  send({exit:true})
  const {events}=jobs.inspect(args)
  assert.deepEqual(events.filter(e=>e.guide==='unconfirmed').map(e=>e.segment),[2])
})

test('one batch ticket shows all edits and cannot be replayed',async t=>{
  const {writeFileSync,readFileSync}=await import('node:fs')
  const root=mkdtempSync(join(tmpdir(),'approval-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const files=['one.md','two.md']
  const edits=files.map(file=>({file,before:'old',after:'new'}))
  for(const file of files) writeFileSync(join(root,file),'old')
  let send
  const jobs=new Jobs(root,(_,emit)=>{
    send=emit
    return {answer(){}}
  })
  const id='batch'
  jobs.dispatch({id,prompt:'fixture',project:{root,files,editable:files}})
  try {
    for(const allow of [false,true]) {
      const ticket=String(allow)
      send({request:ticket,operation:{kind:'batch',edits}})
      const preview=jobs.inspect({id}).events.at(-1).approval
      assert.deepEqual(preview.edits.map(({file,before,after})=>({file,before,after})),edits)
      assert.equal(jobs.approve({id,ticket,allow}).answer,allow?'applied':'denied')
      assert.throws(()=>jobs.approve({id,ticket,allow:true}),/No matching approval/)
      for(const file of files) assert.equal(readFileSync(join(root,file),'utf8'),allow?'new':'old')
    }
  } finally {send({exit:true})}
})
