import {warmRunner} from './warm.mjs'
import {setTimeout as sleep} from 'node:timers/promises'
import {Jobs} from './jobs.mjs'

import {counters} from './codex-usage.mjs'
import {resolve,join} from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync,appendFileSync} from 'node:fs'
import {spawnSync,spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import assert from 'node:assert/strict'
const [label,modes='ABCD']=process.argv.slice(2)
assert.match(label||'',/^[a-z0-9-]+$/)
const base=resolve('.trial',label)
mkdirSync(resolve('.trial'),{recursive:true})
mkdirSync(base)
const keys=['watch','usage']
const hashes=["36E12C350532FA99E6A8D9C29A1FB74F78F4C6CBDE6002DFC1509EAAE5996EA0","0C5D4B4A7B1FAE92A79F2247F56F90ADF3FC50796614E436AEC49581E085B699","90622A76EE1FE8677520486EF8069BD05425B7D5F295398D5606E79C38882965","18788D2D3A2C726526B7255EB18CBD8300DEBFBED3830D9ED35D54335E28EEEC"]
const snapshot={}
for(const suffix of ['.mjs','.test.mjs'])for(const key of keys){
 const file=key+suffix,src=readFileSync(file,'utf8').replaceAll('\r\n','\n')
 assert.equal(createHash('sha256').update(src).digest('hex').toUpperCase(),hashes.shift())
 snapshot[file]=src
}
const faults={watch:['>= 90000','>= 97000'],usage:['/1e6','/1e5']}
const files=ks=>ks.flatMap(k=>[k+'.mjs',k+'.test.mjs'])
const ask=ks=>'Find one wrong numeric constant per module from its tests. Return only JSON object mapping module name without extension to corrected number. Keys: '+ks.join(',')
async function codex(root,prompt,row){
 const cli=join(process.env.APPDATA,'npm/node_modules/@openai/codex/bin/codex.js')
 const child=spawn(process.execPath,[cli,'exec','--json','--ignore-user-config','--ephemeral','--skip-git-repo-check','--sandbox','read-only','-'],{cwd:root,windowsHide:true,stdio:['pipe','pipe','ignore'],timeout:120000})
 const done=new Promise(resolve=>child.on('close',resolve))
 child.stdin.end('Local-only benchmark. No tools or file access. '+prompt)
 let result
 for await(const line of createInterface({input:child.stdout})){
   const e=JSON.parse(line)
   if(e.type==='turn.completed')row.codex=counters(e.usage)
   if(e.item?.type==='agent_message')result=e.item.text
 }
 assert.equal(await done,0,'Codex CLI unavailable')
 assert.ok(row.codex)
 return result
}
const parse=s=>{try{return JSON.parse(s.match(/\{[^{}]*\}/)[0])}catch{return {}}}
async function parallel(tasks){
 const results=await Promise.allSettled(tasks)
 const failure=results.find(r=>r.status==='rejected')
 if(failure)throw failure.reason
 return results.map(r=>r.value)
}
for(const mode of modes){
 const root=join(base,randomUUID())
 mkdirSync(root)
 for(const [file,src] of Object.entries(snapshot)){
   const pair=faults[file.slice(0,-4)]
   writeFileSync(join(root,file),pair?src.replace(...pair):src)
 }
 const test=(ks=keys)=>spawnSync(process.execPath,['--test',...ks.map(k=>k+'.test.mjs')],{cwd:root,windowsHide:true,env:{SystemRoot:process.env.SystemRoot}}).status
 for(const k of keys){
   assert.ok(readFileSync(join(root,k+'.mjs'),'utf8').includes(faults[k][1]))
   assert.equal(test([k]),1)
 }
 const prep=performance.now()
 const slots=Array.from({length:mode==='A'?0:mode==='D'?2:1},()=>{const dir=join(base,randomUUID());return {dir,runner:warmRunner(dir)}})
 if(process.argv.includes('--warm'))await Promise.all(slots.map(async slot=>{
   while(!slot.runner.warm().ready){
     if(performance.now()-prep>45000)throw Error('warm timeout')
     await sleep(25)
   }
 }))
 const start=performance.now(),row={mode,prep:start-prep,ds:[],bytes:0}
 const solve=ks=>codex(root,ask(ks)+'\n'+files(ks).map(f=>f+'\n'+readFileSync(join(root,f),'utf8')).join('\n'),row).then(parse)
 async function ds(ks){
   const id=randomUUID(),slot=slots.shift(),jobs=new Jobs(slot.dir,slot.runner)
   console.log(mode,id)
   let state=jobs.dispatch({id,prompt:'Use project_action read_many once for all granted files. '+ask(ks),project:{root,files:files(ks)}})
   while(!state.finished){
     state=await jobs.wait({id,cursor:state.cursor,compact:true,timeoutMs:20000})
     row.bytes+=Buffer.byteLength(JSON.stringify(state))
   }
   assert.equal(state.phase,'done',id+' '+state.error)
   row.ds.push({id,init:jobs.records(id).find(e=>e.phase==='initialized')?.time-jobs.records(id)[0].time,...state.usage,first:jobs.records(id).find(e=>e.usage)?.usage,ms:performance.now()-start})
   return parse(state.result)
 }
 const answer=mode==='A'?await solve(keys):mode==='B'?await ds(keys):Object.assign({},...await parallel([ds(['watch']),mode==='C'?solve(['usage']):ds(['usage'])]))
 if(!row.codex)await codex(root,'Verify proposed constants against guide at 90 seconds in milliseconds and per-million billing denominator. Respond OK or FAIL. '+JSON.stringify(Object.fromEntries(keys.map(k=>[k,Number(answer[k])]))),row).then(s=>row.verified=s.trim()==='OK')
 for(const [k,[good,bad]] of Object.entries(faults))if(Number(answer[k])===(k==='watch'?90000:1e6)){
   const path=join(root,k+'.mjs')
   writeFileSync(path,readFileSync(path,'utf8').replace(bad,good))
 }
 row.pass=keys.every(k=>readFileSync(join(root,k+'.mjs'),'utf8')===snapshot[k+'.mjs'])&&test()===0&&row.verified!==false
 row.ms=performance.now()-start
 appendFileSync(join(base,'rows.jsonl'),JSON.stringify(row)+'\n')
 console.log(mode,row.pass,row.ms,row.codex)
}
