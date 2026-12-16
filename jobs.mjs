import {appendFileSync, readFileSync, mkdirSync, writeFileSync, existsSync} from 'node:fs'
import {createHash, randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {Watch} from './watch.mjs'

export class Jobs {
  constructor(root, run) {
    this.root = root
    this.run = run
    mkdirSync(root,{recursive:true})
  }

  file(id) {
    if (typeof id !== 'string' || !/^[a-z0-9_-]{1,64}$/.test(id)) throw Error('Invalid task id')
    return join(this.root,'task-'+id+'.jsonl')
  }

  dispatch({id,prompt,brief=''}) {
    const file = this.file(id)
    if(typeof prompt!=='string'||!prompt.trim()||typeof brief!=='string'||prompt.length+brief.length>100000)
      throw Error('Expected text, up to 100000 characters')
    const hash = createHash('sha256').update(JSON.stringify([prompt,brief])).digest('hex')
    if(existsSync(file)) {
      if(this.records(id)[0].hash!==hash) throw Error('Task id already used')
      return this.inspect({id})
    }
    if(this.active) throw Error('Worker busy')
    const session = randomUUID()
    writeFileSync(file,JSON.stringify({hash,session,pid:process.pid,phase:'starting'})+'\n',{flag:'wx'})
    const watch = new Watch()
    const log = data=>appendFileSync(file,JSON.stringify({...data,time:Date.now()})+'\n')
    const start = performance.now()
    const job = this.active = {id,watch}
    const emit = data=>{
      if(this.active!==job) return
      if(data.exit) {
        clearInterval(job.timer)
        this.active=null
        log({...data,phase:job.reason?'cancelled':data.error?'failed':'done',reason:job.reason})
      } else if(!job.reason) {
        if(data.phase) watch.set(data.phase)
        log(data)
      }
    }
    job.stop = reason=>{
      if(job.reason) return
      job.reason=reason
      log({phase:'stopping',reason})
      job.worker.stop()
    }
    try {
      job.worker=this.run({id:session,home:join(this.root,'sdk'),prompt,brief},emit)
      if(this.active===job) job.timer=setInterval(()=>{
        if(job.reason) return
        const action=watch.tick()
        if(action==='guide') job.worker.guide()
        if(action==='checkpoint-stop'||performance.now()-start>=600000)
          job.stop(action==='checkpoint-stop'?'reasoning limit':'task limit')
      },5000)
    } catch { emit({exit:true,error:'Worker startup failed'}) }
    return this.inspect({id})
  }

  records(id) {
    const lines=readFileSync(this.file(id),'utf8').split('\n')
    lines.pop()
    return lines.map(line=>JSON.parse(line))
  }

  inspect({id,cursor=0}) {
    const events=this.records(id)
    if(!Number.isSafeInteger(cursor)||cursor<0||cursor>events.length) throw Error('Invalid cursor')
    const last=events.at(-1)
    const phase=events.findLast(e=>e.phase).phase
    const local=this.active?.id===id
    return {id,phase:!last.exit&&!local?'unconfirmed':phase,cursor:events.length,
      events:events.slice(cursor).map(({hash,pid,session,...event})=>event),
      finished:!!last.exit,result:last.result,error:last.error}
  }

  async wait(args) {
    const {timeoutMs=5000,cursor=0}=args
    if(!Number.isInteger(timeoutMs)||timeoutMs<0||timeoutMs>30000) throw Error('Invalid timeout')
    const end=performance.now()+timeoutMs
    for(;;) {
      const state=this.inspect(args)
      if(state.finished||state.cursor>cursor||performance.now()>=end) return state
      await sleep(100)
    }
  }

  cancel(args) {
    if(this.active?.id===args.id) this.active.stop('requested')
    return this.inspect(args)
  }
}
