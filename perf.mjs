import {Jobs} from './jobs.mjs'
import {run} from './sdk.mjs'
import {randomUUID} from 'node:crypto'
import {resolve,join} from 'node:path'
import {mkdirSync,readFileSync,writeFileSync,appendFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
const now=()=>performance.now()
const label=process.argv[2]||''
assert.match(label,/^[a-z0-9_-]+$/)
const base=resolve('.trial',label)
mkdirSync(resolve('.trial'),{recursive:true})
mkdirSync(base)
let marks
const jobs=new Jobs(base,(args,emit)=>run(args,e=>{marks(e);emit(e)}))
const tasks=[
 [['a.md','red','blue']],
 [['test.mjs','// test',"import assert from 'node:assert/strict';import {add} from './add.mjs';assert.equal(add(2,3),5)"],['add.mjs','export const add=(a,b)=>a-b','export const add=(a,b)=>a+b']],
 [['a.md','left','LEFT'],['b.md','right','RIGHT']]
]
for(let i=0;i<Number(process.argv[3]||3);i++) for(const [k,task] of tasks.entries())
for(const mode of ['ABC','BCA','CAB'][(i+k)%3]){
 const id=randomUUID(),root=join(base,id)
 mkdirSync(root)
 const read=f=>readFileSync(join(root,f),'utf8')
 for(const [f,s] of task) writeFileSync(join(root,f),s)
 const start=now(),row={i,k,mode,id,bytes:0,approval:0,rework:0}
 let cursor=0,step=0,overlap=0
 const check=()=>spawnSync(process.execPath,['test.mjs'],{cwd:root,windowsHide:true,env:{SystemRoot:process.env.SystemRoot},encoding:'utf8'})
 function verify(n){
   const [f,,v]=task[n]
   assert.equal(read(f),v)
   if(k===1&&n===0){assert.equal(read('add.mjs'),task[1][1]);assert.match(check().stderr,/AssertionError/)}
 }
 function local(n){
   const t=now()
   writeFileSync(join(root,task[n][0]),task[n][2])
   verify(n)
   row.local=(row.local||0)+now()-t
 }
 const split=k===2&&mode==='C'
 if(mode==='A')task.forEach((_,n)=>local(n))
 else{
   const edits=split?task.slice(0,1):task
   const files=edits.map(e=>e[0])
   const prompt='Use project_action edit once per file in order. Exact [file,before,after] triples: '+JSON.stringify(edits)+'. Host tests automatically. No batch. Reply OK.'
   let state=jobs.dispatch({id,project:{root,files,editable:files},prompt})
   const times=[]
   marks=e=>times.push([e.phase,now()-start])
   if(split){local(1);overlap=row.local}
   for(;;){
     row.bytes+=Buffer.byteLength(JSON.stringify(state))
     cursor=state.cursor
     for(const e of state.events){

       if(!e.approval)continue
       const t=now(),a=e.approval,[f,b,v]=edits[step]||[]
       const allow=!!f&&a.kind==='edit'&&a.cwd===root&&a.file===f&&a.before===b&&a.after===v&&read(f)===b
       const r=await jobs.approve({id,ticket:a.ticket,allow})
       row.approval+=now()-t
       if(allow&&r.answer==='applied') verify(step++)
       else row.rework++
     }
     if(state.finished)break
     state=await jobs.wait({id,cursor,timeoutMs:20000,compact:true})
   }
   const at=p=>times.find(([x])=>x===p)?.[1]
   Object.assign(row,{init:at('initialized'),first:times.find(([p])=>['reasoning','tool','output'].includes(p))?.[1],tool:at('tool'),exit:now()-start-(times.findLast(([x])=>x==='output')?.[1]||0),usage:state.usage,firstUsage:jobs.records(id).find(e=>e.usage)?.usage,error:state.error,overlap})
 }
 const t=now()
 row.pass=task.every(([f,,v])=>read(f)===v)&&(k!==1||check().status===0)&&!row.error
 row.accept=now()-t
 row.ms=now()-start
 appendFileSync(join(base,'samples.jsonl'),JSON.stringify(row)+'\n')
 console.log(k,mode,row.pass,row.ms,row.error||'')
 if(row.error)throw Error(id)
}
