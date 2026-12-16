import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

const child=spawn(process.execPath,['server.mjs'],{stdio:['pipe','pipe','inherit']})
const lines=createInterface({input:child.stdout})
let seq=0
async function rpc(method,params) {
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++seq,method,params})+'\n')
  const [line]=await once(lines,'line')
  const {result,error}=JSON.parse(line)
  assert(!error && !result.isError)
  return result
}
const id=randomUUID()
async function call(name,args={}) {
  const res=await rpc('tools/call',{name,arguments:{id,...args}})
  return JSON.parse(res.content[0].text)
}
const timer=setTimeout(()=>child.kill(),90000)
try {
  await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'test',version:'1'}})
  assert.equal((await rpc('tools/list')).tools.length,5)
  const brief='const ORCHID = 42'
  let state=await call('dispatch',{brief,prompt:'Use read_brief, then call check_js once. Reply with only the variable name in the brief.'})
  let checked=false
  while(!state.finished) {
    state=await call('wait',{cursor:state.cursor})
    for(const e of state.events) {
      console.log(e.phase,e.usage??'')
      if(e.approval) {
        const a=e.approval
        assert.equal(a.stdin,brief)
        assert.equal(a.program,process.execPath)
        assert.deepEqual(a.args,['--check','--input-type=module','-'])
        const decision=await call('approve',{ticket:a.ticket,allow:true})
        assert.equal(decision.answer,'valid')
        checked=true
      }
    }
  }
  assert.equal(state.phase,'done')
  assert.match(state.result,/ORCHID/)
  assert(checked)
  console.log('MCP review passed')
} finally {
  child.stdin.end()
  clearTimeout(timer)
}
