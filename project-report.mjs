import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
function stats(xs){
 const values=xs.filter(Number.isFinite).sort((a,b)=>a-b)
 if(!values.length)return 'N/A'
 const mid=values.length>>1
 const median=values.length%2?values[mid]:(values[mid-1]+values[mid])/2
 return [median,values[0],values.at(-1)].map(n=>Number(n.toFixed(2))).join('/')
}
function sum(rows,key){
 return rows.every(r=>Number.isFinite(r[key]))?rows.reduce((n,r)=>n+r[key],0):null
}
for(const group of process.argv.slice(2)){
 const rows=group.split(',').flatMap(label=>{
   assert.match(label,/^[a-z0-9-]+$/)
   return readFileSync(join('.trial',label,'rows.jsonl'),'utf8').trim().split('\n').map(JSON.parse)
 })
 console.log(group)
 for(const mode of ['A','B','C','D','all']){
   const sample=rows.filter(r=>mode==='all'||r.mode===mode)
   if(!sample.length)continue
   const workers=sample.flatMap(r=>r.ds)
   const codex=sample.map(r=>r.codex)
   console.log(mode,JSON.stringify({
     pass:sample.filter(r=>r.pass).length,n:sample.length,
     waitBytes:sum(sample,'bytes'),ms:stats(sample.map(r=>r.ms)),total:Math.round(sum(sample,'ms')),
     withPrep:stats(sample.map(r=>r.ms+(r.prep??0))),
     codex:['input_tokens','cached_input_tokens','output_tokens'].map(key=>sum(codex,key)),
     ds:['calls','inputTokens','cacheReadTokens','outputTokens','cacheWriteTokens'].map(key=>sum(workers,key)),
     first:stats(workers.map(w=>w.first.inputTokens+w.first.cacheReadTokens)),
     init:stats(workers.map(w=>w.init))
   }))
 }
}
