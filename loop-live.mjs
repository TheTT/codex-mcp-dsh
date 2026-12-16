import {Jobs} from './jobs.mjs'
import {run} from './sdk.mjs'
import {randomUUID} from 'node:crypto'
import {resolve,join} from 'node:path'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'

const id=randomUUID()
const root=resolve('.trial',id)
mkdirSync(root,{recursive:true})
const files=['sum.mjs','sum.test.mjs']
const initial=['export const sum = (a,b) => a-b',"import assert from 'node:assert/strict'\nimport {sum} from './sum.mjs'\n// TODO"]
const expected=['a+b','assert.equal(sum(2,3),5)']
const before=['a-b','// TODO']
const read=i=>readFileSync(join(root,files[i]),'utf8')
files.forEach((file,i)=>writeFileSync(join(root,file),initial[i]))
const jobs=new Jobs(resolve('.trial/loop'),run)
const args=['--test',files[1]]
const project={root,files,editable:files,commands:[{program:process.execPath,args}]}
console.log(id)
let state=jobs.dispatch({id,project,workflow:'repair',prompt:"Use project_action sequentially. Read both files. Write a regression test for sum(2,3) using assert.equal with expected 5 by replacing only // TODO (no spaces or semicolon). Run command 0 and verify failure. Fix only the arithmetic expression without spaces. Run command 0 again. Report both statuses as strings in tests. All arrays must contain only strings."})
const quiet=process.argv.includes('--quiet')
let step=0
try {
  while(!state.finished) {
    state=await jobs.wait({id,cursor:state.cursor,quiet,timeoutMs:20000})
    for(const {approval:a,phase,error,reason} of state.events??[state]) {
      if(phase) console.log(phase,error??reason??'')
      if(!a) continue
      assert.equal(a.cwd.toLowerCase(),root.toLowerCase())
      assert(step<4)
      if(step%2===0) {
        const i=1-step/2
        assert.equal(a.kind,'edit')
        assert.deepEqual([a.file,a.before,a.after],[files[i],before[i],expected[i]])
      } else {
        assert.equal(a.kind,'command')
        assert.equal(a.program,process.execPath)
        assert.deepEqual(a.args,args)
        files.forEach((_,i)=>assert.equal(read(i),i===0&&step===1?initial[i]:initial[i].replace(before[i],expected[i])))
      }
      const {answer,status}=await jobs.approve({id,ticket:a.ticket,allow:true,quiet})
      if(quiet&&a.kind==='command')assert.equal(status,step===1?1:0)
      if(step%2===0) assert.equal(answer,'applied')
      else {
        const result=JSON.parse(answer??jobs.records(id).find(e=>e.ticket===a.ticket).answer)
        assert.equal(result.status,step===1?1:0)
        if(step===1) assert.match(result.stdout,/AssertionError|ERR_ASSERTION/)
        console.log('test status',result.status)
      }
      step++
    }
  }
  assert.equal(state.phase,'done')
  assert.equal(step,4)
  assert.equal(state.evidence.checked,true)
  assert.deepEqual(state.evidence.remaining,[])
  assert.ok(state.report?.summary)
  console.log('calls',state.usage.calls)
  assert.equal(spawnSync(process.execPath,args,{cwd:root}).status,0)
} finally { if(jobs.active) jobs.cancel({id}) }
