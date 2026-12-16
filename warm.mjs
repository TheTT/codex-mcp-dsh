import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {run} from './sdk.mjs'

// One single-use worker per lane. No task data before bind.
export function warmRunner(root,launch=run,ttl=60000){
 let slot,closed=false,failure
 function release(current){
   clearTimeout(current.timer)
   if(slot===current)slot=null
 }
 function dispose(){
   if(!slot)return
   const current=slot
   release(current)
   current.worker.stop()
 }
 function warm(){
   if(failure)throw Error(failure)
   if(closed)throw Error('Closed')
   if(!slot){
     const id=randomUUID()
     const current=slot={id,ready:false}
     try{
       current.worker=launch({id,home:join(root,'sdk',id),warm:true},event=>{
         if(slot!==current)return
         if(event.phase==='warm')current.ready=true
         if(event.exit){
           failure=event.error||'Unexpected warm worker exit'
           release(current)
         }
       })
       current.timer=setTimeout(dispose,ttl)
     }catch(e){release(current);throw e}
   }
   return {ready:slot.ready,id:slot.id}
 }
 function runner(args,emit){
   if(failure||closed)throw Error(failure||'Closed')
   if(!slot)return launch(args,emit)
   const current=slot
   if(current.id!==args.id)throw Error('Wrong reservation')
   release(current)
   try{return current.worker.bindTask(args,emit)}
   catch(e){current.worker.stop();throw e}
 }
 runner.session=()=>slot?.id??randomUUID()
 runner.warm=warm
 runner.close=()=>{closed=true;dispose()}
 return runner
}
