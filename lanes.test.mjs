import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Jobs} from './jobs.mjs'
import {launchGroup,collect} from './lanes.mjs'

function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'lanes-'))
 const lanes=new Map(),send={}
 const tasks=['a','b'].map(id=>{
   const file=id+'.md'
   writeFileSync(join(root,file),'old')
   lanes.set(id,new Jobs(join(root,id),(_,emit)=>{
     send[id]=emit
     return {answer(){},stop(){emit({exit:true})}}
   }))
   return {workspace:id,id,prompt:'edit',project:{root,files:[file],editable:[file]}}
 })
 t.after(()=>{
   for(const lane of lanes.values())lane.active?.stop('disconnected')
   rmSync(root,{recursive:true,force:true})
 })
 const workspace=k=>lanes.get(k)
 return {workspace,send,tasks,launch:rows=>launchGroup(rows,workspace,lanes)}
}
test('preflight conflicts and command serialization do not start either task',t=>{
 const {launch,tasks:[a,b],send}=fixture(t)
 assert.throws(()=>launch([a,{...b,project:{...a.project,editable:[]}}]),/conflict/)
 assert.throws(()=>launch([a,a]),/Duplicate/)
 b.project.commands=[{program:process.execPath,args:['--version']}]
 assert.throws(()=>launch([a,b]),/conflict/)
 assert.deepEqual(send,{})
 launch([a])
 assert.throws(()=>launch([b]),/conflict/)
})
test('collect shows two exact previews, grants never cross lanes or replay',async t=>{
 const {launch,tasks,send,workspace}=fixture(t)
 launch(tasks)
 for(const {id} of tasks)send[id]({request:id,operation:{kind:'edit',file:id+'.md',before:'old',after:'new'}})
 const rows=await collect(tasks,workspace)
 for(const {id,approval,cursor} of rows){
   assert.equal(approval.file,id+'.md')
   assert.equal(approval.before,'old')
   assert.equal(approval.after,'new')
   assert.deepEqual((await collect([{workspace:id,id,cursor}],workspace))[0].approval,approval)
   const args={id,ticket:id,allow:id==='a'}
   assert.throws(()=>workspace(id).approve({...args,ticket:id==='a'?'b':'a'}))
   assert.equal(workspace(id).approve(args).answer,id==='a'?'applied':'denied')
   assert.throws(()=>workspace(id).approve(args))
   send[id]({exit:true,result:'ok'})
 }
 assert.ok((await collect(tasks,workspace)).every(r=>r.finished&&!r.approval))
})
test('repair needs grants, read-only review returns structured report and raw replay',async t=>{
 const {launch,tasks:[a],workspace,send}=fixture(t)
 assert.throws(()=>launch([{...a,workflow:'repair'}]))
 assert.throws(()=>launch([{...a,workflow:'review'}]))
 a.project.editable=[]
 launch([{...a,workflow:'review'}])
 const report={summary:'ok',files:['a.md'],tests:[],risks:[]}
 send.a({exit:true,result:JSON.stringify(report)})
 const [row]=await collect([a],workspace)
 assert.deepEqual(row.report,report)
 assert.equal(row.result,undefined)
 assert.equal(workspace('a').inspect(a).result,JSON.stringify(report))
})
test('a single new ticket wakes grouped wait and clears all listeners',async t=>{
 const {tasks,launch,workspace,send}=fixture(t)
 launch(tasks)
 const waiting=collect(tasks,workspace,20000)
 assert.equal(workspace('a').active.waiters.size,1)
 send.b({request:'b',operation:{kind:'edit',file:'b.md',before:'old',after:'new'}})
 const rows=await waiting
 assert.equal(rows[1].approval.ticket,'b')
 for(const {id} of tasks)assert.equal(workspace(id).active.waiters.size,0)
})
