import {Jobs} from './jobs.mjs'
import {run} from './sdk.mjs'
import {randomUUID} from 'node:crypto'
import {resolve,join} from 'node:path'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const id=randomUUID()
const root=resolve('.trial',id)
mkdirSync(root,{recursive:true})
const path=join(root,'sample.js')
writeFileSync(path,'const ORCHID = 1')
const jobs=new Jobs(resolve('.trial/project-test'),run)
const project={root,files:['sample.js'],editable:['sample.js'],commands:[{program:process.execPath,args:['--check','sample.js']}]}
let state=jobs.dispatch({id,project,prompt:'Use project_action sequentially: read sample.js, replace its entire contents with the same declaration changing 1 to 2 (no semicolon), run command index 0, then report the variable name and status.'})
let applied=false,checked=false
try {
  while(!state.finished) {
    state=await jobs.wait({id,cursor:state.cursor})
    for(const {approval:a} of state.events) if(a) {
      assert.equal(a.cwd.toLowerCase(),root.toLowerCase())
      if(a.kind==='edit') {
        assert.equal(a.file,'sample.js')
        assert.equal(a.before,'const ORCHID = 1')
        assert.equal(a.after,'const ORCHID = 2')
        applied=jobs.approve({id,ticket:a.ticket,allow:true}).answer==='applied'
      } else {
        assert.equal(a.program,process.execPath)
        assert.deepEqual(a.args,['--check','sample.js'])
        checked=JSON.parse((await jobs.approve({id,ticket:a.ticket,allow:true})).answer).status===0
      }
    }
  }
  console.log(state.phase,state.usage,applied,checked)
  assert.equal(readFileSync(path,'utf8'),'const ORCHID = 2')
  assert(applied && checked && state.result.includes('ORCHID'))
} finally { if(jobs.active) jobs.cancel({id}) }
