import {realpathSync} from 'node:fs'
import {join} from 'node:path'
import {projectAccess} from './project.mjs'

export function footprint(project){
 if(!project)return new Map()
 projectAccess(project)
 const paths=new Map()
 paths.commands=!!project.commands?.length
 for(const file of project.files){
   const key=realpathSync.native(join(project.root,file)).toLowerCase()
   paths.set(key,!!(paths.get(key)||project.editable?.includes(file)))
 }
 return paths
}
export function compatible(a,b){
 if(a.commands||b.commands)return false
 for(const [file,write] of a)if(b.has(file)&&(write||b.get(file)))return false
 return true
}
export function launchGroup(tasks,workspace,lanes){
 if(!Array.isArray(tasks)||!tasks.length||tasks.length>8)throw Error('Expected 1-8 tasks')
 const batch=new Map()
 for(const task of tasks){
   if(!task||typeof task.prompt!=='string'||!task.prompt.trim())throw Error('Invalid task')
   const jobs=workspace(task.workspace)
   jobs.file(task.id)
   if(batch.has(jobs))throw Error('Duplicate workspace')
   if(jobs.active&&jobs.active.id!==task.id)throw Error('Busy')
   const paths=footprint(task.project)
   for(const lane of lanes.values())if(lane!==jobs&&lane.active&&!compatible(paths,lane.active.paths))throw Error('Serialize conflicting files')
   for(const item of batch.values())if(!compatible(paths,item.paths))throw Error('Serialize conflicting files')
   batch.set(jobs,{task,paths})
 }
 const results=[]
 for(const [jobs,{task,paths}] of batch){
   try{
     const state=jobs.dispatch(task)
     if(jobs.active?.id===task.id)jobs.active.paths??=paths
     results.push({...state,workspace:task.workspace})
     if(state.phase==="failed")break
   }catch(e){
     if(tasks.length===1)throw e
     results.push({id:task.id,workspace:task.workspace,error:e.code||e.message})
     break
   }
 }
 return results
}
export async function collect(tasks,workspace,timeoutMs=0,quiet=false){
 if(!Array.isArray(tasks)||!tasks.length||tasks.length>8||!Number.isInteger(timeoutMs)||timeoutMs<0||timeoutMs>30000)throw Error('Invalid collection')
 const end=performance.now()+timeoutMs
 for(;;){
   const rows=tasks.map(({workspace:key,id,cursor})=>{
     const jobs=workspace(key)
     const state=jobs.inspect({id,cursor,compact:true,quiet})
     if(quiet)return {workspace:key,...state}
     const approval=jobs.active?.id===id?jobs.active.pending?.approval:undefined
     return {workspace:key,id,cursor:state.cursor,phase:state.phase,finished:state.finished,
       approval,repair:state.evidence,report:state.report,usage:state.usage,result:state.result,error:state.error,
       evidence:state.events.filter(e=>!e.approval&&(e.failed||e.answer||e.reason||e.guide))}
   })
   if(rows.some((r,i)=>(r.finished&&r.cursor>(tasks[i].cursor??0))||r.approval||r.evidence?.length||r.phase==='unconfirmed')||performance.now()>=end)return rows
   const live=tasks.flatMap(t=>{
     const job=workspace(t.workspace).active
     return job?.id===t.id?[job]:[]
   })
   if(!live.length)return rows
   await new Promise(resolve=>{
     const wake=()=>{
       clearTimeout(timer)
       for(const job of live)job.waiters.delete(wake)
       resolve()
     }
     const timer=setTimeout(wake,Math.max(1,end-performance.now()))
     for(const job of live)job.waiters.add(wake)
   })
 }
}
