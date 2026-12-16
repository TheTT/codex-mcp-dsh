import test from 'node:test'
import assert from 'node:assert/strict'
import {warmRunner} from './warm.mjs'
import {setTimeout as sleep} from 'node:timers/promises'
import {projectAccess} from './project.mjs'
import {route} from './context.mjs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'

test('prewarm is grant-free, single use, expires and closes',async t=>{
 const created=[],stopped=[]
 const runner=warmRunner('root',(args,emit)=>{
   created.push(args)
   if(args.warm)emit({phase:'warm'})
   return {bindTask:task=>task,stop:()=>stopped.push(args.id)}
 },15)
 t.after(runner.close)
 const {id,ready}=runner.warm()
 assert.ok(ready)
 assert.deepEqual(Object.keys(created[0]),['id','home','warm'])
 assert.equal(runner.session(),id)
 assert.equal(runner({id,brief:'a'}).brief,'a')
 assert.notEqual(runner.session(),id)
 const next=runner.warm()
 await sleep(30)
 assert.deepEqual(stopped,[next.id])
 runner.warm()
 runner.close()
 assert.equal(stopped.length,2)
 assert.throws(runner.warm)
})
test('prewarm failure is surfaced, never silently retried',()=>{
 let send
 const runner=warmRunner('root',(_,emit)=>{send=emit;return {}})
 runner.warm()
 send({exit:true,error:'broken'})
 assert.throws(runner.warm,/broken/)
 assert.throws(()=>runner({}),/broken/)
})
test('index, changed versions, batch read and denied dependency',t=>{
 const root=mkdtempSync(join(tmpdir(),'index-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const files=['a.mjs','b.mjs']
 writeFileSync(join(root,files[0]),"import './b.mjs'\nimport './hidden.mjs'\nexport class A {}")
 writeFileSync(join(root,files[1]),'export const b=2')
 const {prepare}=projectAccess({root,files})
 const index=JSON.parse(prepare({kind:'index'}))
 assert.deepEqual(index[0].dependencies,['b.mjs'])
 assert.deepEqual(index[0].symbols,[['A',3]])
 assert.equal(JSON.parse(prepare({kind:'read_many'})).length,2)
 assert.throws(()=>prepare({kind:'read_many',files:['a.mjs','hidden.mjs']}))
 assert.throws(()=>prepare({kind:'index',files:['a.mjs','a.mjs']}))
 assert.equal(prepare({kind:'changes',versions:index}),'[]')
 writeFileSync(join(root,files[1]),'export const b=3')
 assert.deepEqual(JSON.parse(prepare({kind:'changes',versions:index})).map(r=>r.file),['b.mjs'])
})
test('history median, disjointness, oracle and local restrictions',()=>{
 const task={authorized:true,oracle:true,independent:true,modules:2,localMs:6}
 const pick=overrides=>route({...task,...overrides},[7,3])
 assert.equal(pick({}),'multi')
 assert.equal(pick({codexFree:true}),'mixed')
 assert.equal(pick({conflict:true}),'serial')
 for(const o of [{localOnly:true},{sensitive:true},{oracle:false},{authorized:false},{localMs:5}])assert.equal(pick(o),'local')
 assert.equal(route(task,[]),'local')
})
test('incremental review returns current hunk only within the same grant',t=>{
 const root=mkdtempSync(join(tmpdir(),'hunks-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const file='lib.mjs',versions=new Map()
 const grant={root,files:[file]}
 const read=(kind,g=grant)=>JSON.parse(projectAccess(g,new Map(),versions).prepare({kind}))
 writeFileSync(join(root,file),'header\nold\ntail')
 read('index')
 assert.deepEqual(read('changes'),[])
 writeFileSync(join(root,file),'header\nnew\ntail')
 assert.deepEqual(read('changes')[0].patch,{line:2,removed:1,added:1,current:'new',truncated:false})
 assert.equal(read('changes',{...grant,editable:[file]})[0].patch,undefined)
 assert.equal(JSON.stringify([...versions]).includes('old'),false)
})
