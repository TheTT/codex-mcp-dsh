import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {run} from './sdk.mjs'

test('SDK carries the exact queued guide into a subsequent request',async t=>{
  const home=mkdtempSync(join(tmpdir(),'guide-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const events=[]
  const exit=await new Promise(resolve=>{
    const worker=run({home,id:randomUUID(),prompt:'fixture',stallTest:'resume'},event=>{
      if(event.phase==='reasoning') worker.guide(42,1)
      if(event.guide) events.push(event)
      if(event.exit) {
        clearTimeout(timer)
        resolve(event)
      }
    })
    const timer=setTimeout(worker.stop,45000)
  })
  assert.deepEqual(events,[{guide:'queued',segment:42,attempt:1},{guide:'in-request',segment:42}])
  assert.equal(exit.error,undefined)
  assert.equal(exit.result,'fixture')
})
