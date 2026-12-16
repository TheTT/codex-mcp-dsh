import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Worker} from 'node:worker_threads'

test('guard restricts the agent before an immutable SDK request',async t=>{
 const code=`
 import {parentPort} from 'node:worker_threads'
 import {apply} from '${new URL('./guard.mjs',import.meta.url).href}'
 const events={},defs=[]
 let guard,allow
 await apply({
   on(name,fn){events[name]=fn},
   tools:{register(spec){defs.push(spec.name)},guard(fn){guard=fn}}
 })
 events['agent/created']({agent:{ctx:{tools:{restrict(value){allow=value.allow}}}}})
 const request=Object.freeze({messages:Object.freeze([]),tools:Object.freeze([{name:'project_action'}])})
 for await(const _ of events['llm/stream'](request,async function*(){})){}
 parentPort.postMessage({defs,allow,denied:!!guard({name:'shell'}),ok:!guard({name:'project_action'})})
 `
 const worker=new Worker(new URL('data:text/javascript,'+encodeURIComponent(code)),{
   workerData:{catalog:{files:['a.md'],editable:[],commands:[]}}
 })
 t.after(()=>worker.terminate())
 const result=await new Promise((resolve,reject)=>{
   worker.on('error',reject)
   worker.on('message',m=>{if(m.defs)resolve(m)})
 })
 assert.deepEqual(result,{defs:['project_action'],allow:['project_action'],denied:true,ok:true})
})
