import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Jobs} from './jobs.mjs'
import {projectAccess} from './project.mjs'

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'perf-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  writeFileSync(join(root,'a.md'),'a'.repeat(8000))
  return {root,files:['a.md']}
}
test('summary respects scope, hash, refresh and first full read',t=>{
  const grant=fixture(t),cache=new Map(),op={kind:'summary',file:'a.md'}
  const get=g=>projectAccess(g,cache).prepare(op)
  const v=get(grant)
  assert.equal(v,get(grant))
  assert.ok(v.length<300)
  get({...grant,editable:grant.files})
  get(fixture(t))
  assert.equal(cache.size,3)
  assert.throws(()=>get({...grant,files:[]}))
  assert.equal(projectAccess(grant,cache).prepare({...op,kind:'read',ifUnchanged:true}).length,8000)
  writeFileSync(join(grant.root,'a.md'),'b')
  assert.notEqual(v,get(grant))
  cache.clear()
  assert.equal(JSON.parse(projectAccess(grant,cache).prepare({...op,force:true})).preview,'b')
})
test('compact replay preserves approval, failure and details',async t=>{
  const {root}=fixture(t)
  let send
  const jobs=new Jobs(root,(_,emit)=>{send=emit;return {}})
  const id='one'
  jobs.dispatch({id,prompt:'test'})
  const approval={before:'x'.repeat(2048)}
  send({phase:'approval',approval})
  send({phase:'progress',answer:'e'.repeat(32000),failed:true})
  send({exit:true,result:'ok'})
  const other=new Jobs(root)
  const page=await other.wait({id,compact:true,cursor:1})
  assert.deepEqual(page.events[0].approval,approval)
  assert.equal(page.events[1].failed,true)
  assert.equal(page.events[1].answerBytes,32000)
  assert.equal(other.inspect({id,cursor:2}).events[0].answer.length,32000)
  assert.equal(other.inspect({id,cursor:page.cursor}).events.length,0)
  console.log('bytes',JSON.stringify(other.inspect({id,cursor:1})).length,JSON.stringify(page).length)
})
test('command consumes ticket synchronously, cancellation waits for close',async t=>{
  const project=fixture(t),id='one',ticket='ok'
  project.commands=[{program:process.execPath,args:['--version']}]
  let send
  const jobs=new Jobs(project.root,(_,emit)=>{send=emit;return {stop(){emit({exit:true})}}})
  jobs.dispatch({id,prompt:'test',project})
  send({request:ticket,operation:{kind:'command',index:0}})
  const args={id,ticket,allow:true}
  const result=jobs.approve(args)
  assert.throws(()=>jobs.approve(args))
  assert.equal(jobs.cancel({id}).finished,false)
  await result
  assert.equal(jobs.inspect({id}).phase,'cancelled')
  jobs.dispatch({id:'two',prompt:'next'})
  send({exit:true})
})

test('late messages cannot inherit a second grant or wake a different task',async t=>{
  const project=fixture(t),workers=[]
  const jobs=new Jobs(project.root,(args,emit)=>{
    workers.push({args,emit})
    return {stop(){emit({exit:true})},answer(){}}
  })
  jobs.dispatch({id:'wide',prompt:'first',brief:'first',project:{...project,editable:project.files}})
  jobs.active.stop('disconnected')
  const state=jobs.dispatch({id:'narrow',prompt:'second',project})
  const [wide,narrow]=workers
  assert.notEqual(wide.args.home,narrow.args.home)
  assert.equal(narrow.args.brief,'')
  assert.deepEqual(narrow.args.catalog.editable,[])
  wide.emit({phase:'output',text:'old'})
  wide.emit({exit:true,result:'old'})
  assert.equal(jobs.inspect({id:state.id}).cursor,state.cursor)
  const p=jobs.wait({...state,compact:true})
  narrow.emit({phase:'reasoning'})
  narrow.emit({exit:true,result:'new'})
  assert.equal((await p).result,'new')
  assert.equal(jobs.active,null)
})

test('summary cache bounded and isolated across workspaces',t=>{
  const grant=fixture(t),cache=new Map(),op={kind:'summary',file:'a.md'}
  for(let i=0;i<65;i++){
    writeFileSync(join(grant.root,'a.md'),String(i))
    projectAccess(grant,cache).prepare(op)
  }
  assert.equal(cache.size,64)
  const other=new Jobs(grant.root)
  assert.equal(other.summaries.size,0)
  assert.equal(JSON.parse(projectAccess(grant,other.summaries).prepare(op)).preview,'64')
})

test('compact wait surfaces a full ticket before exit',async t=>{
  const project=fixture(t)
  let send
  const jobs=new Jobs(project.root,(_,emit)=>{send=emit;return {answer(){}}})
  const state=jobs.dispatch({id:'one',prompt:'check',brief:'a'.repeat(3000)})
  const p=jobs.wait({...state,compact:true})
  send({request:'ticket'})
  assert.equal((await p).events[0].approval.stdin.length,3000)
  jobs.approve({id:state.id,ticket:'ticket',allow:false})
  send({exit:true})
})
