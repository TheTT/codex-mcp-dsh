import {run} from './sdk.mjs'
import {randomUUID} from 'node:crypto'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

const id=randomUUID()
const marker=randomUUID()
const events=[]
let sent=false
console.log(id)
const worker=run({id,home:resolve('.trial',id),brief:'fixture',
  prompt:'First call read_brief once, then reply only READY. If a new user message in Chinese asks you to summarize and conclude, reply only '+marker+' instead.'},event=>{
  if(!sent && event.phase==='reasoning') {
    sent=true
    worker.guide(1,1)
  }
  if(event.guide) events.push(event.guide)
  if(event.exit) {
    clearTimeout(timer)
    console.log(events,event.error,'marker returned',event.result?.trim()===marker)
    assert.deepEqual(events,['queued','in-request'])
    assert.equal(event.error,undefined)
    assert.equal(event.result.trim(),marker)
  }
})
const timer=setTimeout(worker.stop,90000)
