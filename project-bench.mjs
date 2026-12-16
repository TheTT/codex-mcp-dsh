import {Jobs} from './jobs.mjs'
import {run} from './sdk.mjs'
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
mkdirSync(base)
const keys=['watch','usage']
const hashes=['E2B5C4340781DA02820111EBE5A47A82712C7F1C724A1BD28CE50264B17314A1','2F2D4D2AE793D8CC22F7EF40048DEA0B47E88F0DF91ABDE895553B8385DD379B','F472CA95CDAD10A0076555C4277A6B44FAE50E067D0E43C51B0B778D9E43374C','DCAD3F82F4A6E5A9E8AD3DB9B161DCF8AD9F8F3C3AFA1DE68D4DCD6E4DF369D1']
const snapshot={}
for(const suffix of ['.mjs','.test.mjs'])for(const key of keys){
 const file=key+suffix,src=readFileSync(file,'utf8')
 assert.equal(createHash('sha256').update(src).digest('hex').toUpperCase(),hashes.shift())
 snapshot[file]=src
}
const faults={watch:['>=90000','>=97000'],usage:['/1e6','/1e5']}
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
for(const mode of modes){
 const root=join(base,randomUUID())
 mkdirSync(root)
 for(const [file,src] of Object.entries(snapshot)){
   const pair=faults[file.slice(0,-4)]
   writeFileSync(join(root,file),pair?src.replace(...pair):src)
 }
 const test=()=>spawnSync(process.execPath,['--test','watch.test.mjs','usage.test.mjs'],{cwd:root,windowsHide:true,env:{SystemRoot:process.env.SystemRoot}}).status
 assert.equal(test(),1)
 const start=performance.now(),row={mode,ds:[],bytes:0}
 const solve=ks=>codex(root,ask(ks)+'\n'+files(ks).map(f=>f+'\n'+readFileSync(join(root,f),'utf8')).join('\n'),row).then(parse)
 async function ds(ks){
   const id=randomUUID(),jobs=new Jobs(join(base,id),run)
   console.log(mode,id)
   let state=jobs.dispatch({id,prompt:'Read all granted files with project_action. '+ask(ks),project:{root,files:files(ks)}})
   while(!state.finished){
     state=await jobs.wait({id,cursor:state.cursor,compact:true,timeoutMs:20000})
     row.bytes+=Buffer.byteLength(JSON.stringify(state))
   }
   assert.equal(state.phase,'done',id+' '+state.error)
   row.ds.push({id,...state.usage,first:jobs.records(id).find(e=>e.usage)?.usage,ms:performance.now()-start})
   return parse(state.result)
 }
 const answer=mode==='A'?await solve(keys):mode==='B'?await ds(keys):Object.assign({},...await Promise.all([ds(['watch']),mode==='C'?solve(['usage']):ds(['usage'])]))
 if(!row.codex)await codex(root,'Verify proposed constants against guide at 90 seconds in milliseconds and per-million billing denominator. Respond OK or FAIL. '+JSON.stringify(Object.fromEntries(keys.map(k=>[k,Number(answer[k])]))),row).then(s=>row.verified=s.trim()==='OK')
 for(const [k,[good,bad]] of Object.entries(faults))if(Number(answer[k])===(k==='watch'?90000:1e6)){
   const path=join(root,k+'.mjs')
   writeFileSync(path,readFileSync(path,'utf8').replace(bad,good))
 }
 row.pass=test()===0&&row.verified!==false
 row.ms=performance.now()-start
 appendFileSync(join(base,'rows.jsonl'),JSON.stringify(row)+'\n')
 console.log(mode,row.pass,row.ms,row.codex)
}
