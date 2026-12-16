import test from 'node:test'
import assert from 'node:assert/strict'
import {counters,usage} from './codex-usage.mjs'
import {writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
test('only numeric counters leave a local rollout',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'usage-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const path=join(dir,'fixture')
 const u={input_tokens:10,output_tokens:5,extra:'hidden'}
 writeFileSync(path,JSON.stringify({type:'event_msg',payload:{type:'token_count',info:{total_token_usage:u}}})+'\n{"type":"token_count"')
 assert.deepEqual(await usage(path),{input_tokens:10,output_tokens:5,cached_input_tokens:null,total_tokens:null,reasoning_output_tokens:null})
 assert.equal(counters({}),null)
})
test('time window subtracts only matching numeric fields and never invents a zero baseline',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'counts-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const file=join(dir,'fixture')
 const rows=[10,25].map((n,i)=>JSON.stringify({timestamp:new Date(i*2000).toISOString(),type:'event_msg',
   payload:{type:'token_count',info:{total_token_usage:{input_tokens:n,output_tokens:4,cached_input_tokens:10-i}}}}))
 writeFileSync(file,rows.join('\n'))
 assert.equal(await usage(file,new Date(0).toISOString()),null)
 const result=await usage(file,new Date(1000).toISOString())
 assert.equal(result.input_tokens,15)
 assert.equal(result.cached_input_tokens,null)
 assert.equal(result.output_tokens,0)
 await assert.rejects(usage(file,'bad-date'))
})
