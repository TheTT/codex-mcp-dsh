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
    return {stop(){stops++}}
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
