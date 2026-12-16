import {Jobs} from './jobs.mjs'
import {codex} from './bench-cli.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'

// Only generated data. Compare two serializations of one completed task.
const root=resolve('.trial','feedback-'+randomUUID())
mkdirSync(root,{recursive:true})
let emit
const jobs=new Jobs(root,(_,send)=>{emit=send;return {}})
const id='fixture'
const {cursor}=jobs.dispatch({id,prompt:'Synthetic status check'})
for(let i=0;i<20;i++){
 const stdout=Array.from({length:80},(_,j)=>'ok '+(j+1)+' - component '+i+' case '+j+' passed').join('\n')
 emit({phase:'progress',tool:'command',answer:JSON.stringify({status:0,stdout,stderr:''})})
}
emit({usage:{inputTokens:12,outputTokens:3,cacheReadTokens:0,cacheWriteTokens:0}})
emit({exit:true,result:'All checks passed'})
const rows=[]
for(const quiet of [false,true]){
 const payload=JSON.stringify(jobs.inspect({id,cursor,compact:true,quiet}))
 const row={quiet,bytes:Buffer.byteLength(payload)}
 const result=await codex(root,'Read the task state and return its top-level phase as one word. '+payload,row)
 assert.equal(result.trim(),'done')
 rows.push(row)
 console.log(row)
}
writeFileSync(join(root,'usage.json'),JSON.stringify(rows))
