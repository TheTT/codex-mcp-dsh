import {Jobs} from './jobs.mjs'
import {run} from './sdk.mjs'
import {randomUUID} from 'node:crypto'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const jobs=new Jobs(resolve('.trial/stall'),(params,emit)=>run({...params,stallTest:true},emit))
const id=randomUUID()
let state=jobs.dispatch({id,prompt:'Controlled SDK stall test'})
const start=Date.now()
const events=[]
while(!state.finished) {
  state=await jobs.wait({id,cursor:state.cursor})
  for(const e of state.events) {
    console.log(Date.now()-start,e.phase,e.guide,e.reason,e.error)
    events.push(e)
  }
}
assert(events.some(e=>e.guide==='queued'))
assert.equal(events.at(-1).reason,'reasoning limit')
