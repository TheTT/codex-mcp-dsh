import {summarize} from './usage.mjs'
import {appendFileSync, readFileSync, mkdirSync, writeFileSync, existsSync} from 'node:fs'
import {createHash, randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {Watch} from './watch.mjs'

import {projectAccess} from './project.mjs'
import {executeHost} from './host.mjs'

export class Jobs {
  constructor(root, run) {
    this.summaries=new Map()
    this.versions=new Map()
    this.root = root
    this.run = run
    mkdirSync(root,{recursive:true})
  }

  file(id) {
    if (typeof id !== 'string' || !/^[a-z0-9_-]{1,64}$/.test(id)) throw Error('Invalid task id')
    return join(this.root,'task-'+id+'.jsonl')
  }

  dispatch({id,prompt,brief='',image,project,workflow}) {
    const file = this.file(id)
    if(typeof prompt!=='string'||!prompt.trim()||typeof brief!=='string'||prompt.length+brief.length>100000)
      throw Error('Expected text, up to 100000 characters')
    if(workflow!==undefined){
      if(!['repair','review'].includes(workflow))throw Error('Unknown workflow')
      if(workflow==='repair'&&(!project?.editable?.length||!project.commands?.length))throw Error('Repair requires explicit edit and test grants')
      if(workflow==='review'&&(project?.editable?.length||project?.commands?.length))throw Error('Review is read only')
      prompt+='\n'+(workflow==='repair'
        ?'Use project_action read_many, reproduce with listed tests, request minimal edits, rerun tests and correct failures within scope. Stop on denial.'
        :'Use index or changes to focus the review, read_many for evidence. No edits.')+
        ' Use arrays of strings. Reply only JSON {"summary":"...","files":[],"tests":[],"risks":[]}.'
    }
    const input=[prompt,brief]
    if(image!==undefined) {
      if(!image || !['image/png','image/jpeg','image/webp','image/gif'].includes(image.mimeType) ||
        typeof image.data!=='string'||!image.data.length||image.data.length>4000000||
        Buffer.from(image.data,'base64').toString('base64')!==image.data) throw Error('Invalid image')
      input.push(image.mimeType,image.data)
    }
    if(project) input.push(project)
    const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex')
    if(existsSync(file)) {
      if(this.records(id)[0].hash!==hash) throw Error('Task id already used')
      return this.inspect({id})
    }
    if(this.active) throw Error('Worker busy')
    const access=projectAccess(project,this.summaries,this.versions)
    const session = this.run.session?.()??randomUUID()
    writeFileSync(file,JSON.stringify({hash,session,time:Date.now(),pid:process.pid,phase:'starting'})+'\n',{flag:'wx'})
    const watch = new Watch()
    const log = data=>{
      appendFileSync(file,JSON.stringify({...data,time:Date.now()})+'\n')
      for(const wake of job.waiters) wake()
    }
    const start = performance.now()
    const job = this.active = {id,watch,waiters:new Set()}
    const queued = new Set()
    const home=join(this.root,'sdk',session)
    const poll=()=>{
      if(job.reason || job!==this.active) return
      const action=watch.tick()
      if(action==='guide') {
        log({guide:'requested',segment:watch.start,attempt:watch.attempts})
        job.worker.guide(watch.start,watch.attempts)
      }
      if(action==='checkpoint-stop'||performance.now()-start>=600000)
        job.stop(action==='checkpoint-stop'?'reasoning limit':'task limit')
    }
    const emit = data=>{
      if(this.active!==job) return
      if(data.forced) job.forced=true
      if(!data.exit && !job.reason && watch.expired()) poll()
      if(data.request && job.reason) return
      if(data.request && !job.reason && this.active===job) {
        if(job.pending||job.command) return job.worker.answer(data.request,'busy')
        const ticket=data.request
        if(data.operation) {
          try {
            const action=access.prepare(data.operation)
            if(typeof action==='string') return job.worker.answer(ticket,action)
            data.action=action
          } catch { return job.worker.answer(ticket,'Out of scope or stale input') }
        }
        const approval=data.action?{...data.action.preview,ticket,expires:Date.now()+60000}:{ticket,program:process.execPath,args:['--check','--input-type=module','-'],
          cwd:home,scope:'syntax only',stdin:brief,expires:Date.now()+60000}
        const finish=answer=>{
          clearTimeout(job.timeout)
          job.pending=null
          job.worker.answer(ticket,answer)
          emit({phase:'progress',tool:approval.kind??'check_js',ticket,answer})
        }
        job.pending={approval,finish,action:data.action}
        job.timeout=setTimeout(()=>finish('expired'),60000)
        data={phase:'approval',approval}
      }
      if(this.active!==job) return
      if(data.exit && job.command) { job.exit=data; return }
      if(data.exit) {
        for(const segment of queued) log({guide:'unconfirmed',segment})
        clearTimeout(job.deadline)
        clearTimeout(job.guideTimer)
        clearTimeout(job.timeout)
        clearInterval(job.timer)
        this.active=null
        log({...data,forced:!!job.forced,phase:job.reason?'cancelled':data.error?'failed':'done',reason:job.reason})
      } else if(!job.reason) {
        if(data.guide) watch.receipt(data)
        if(data.guide==='queued') queued.add(data.segment)
        if(data.guide==='in-request') queued.delete(data.segment)
        if(data.phase && data.phase!==watch.phase) {
          clearTimeout(job.deadline)
          clearTimeout(job.guideTimer)
          watch.set(data.phase)
          if(data.phase==='reasoning') {
            job.guideTimer=setTimeout(poll,90001)
            job.deadline=setTimeout(poll,150001)
          }
        }
        log(data)
      }
    }
    job.emit=emit
    job.stop = reason=>{
      if(job.reason) return
      job.reason=reason
      job.command?.abort()
      job.pending?.finish("denied")
      log({phase:'stopping',reason,lastPhase:reason==='reasoning limit'?'reasoning':watch.phase,elapsedMs:performance.now()-start})
      job.worker.stop()
    }
    try {
      job.worker=this.run({id:session,home,prompt,brief,image,catalog:access.catalog},emit)
      if(this.active===job) job.timer=setInterval(poll,5000)
    } catch { emit({exit:true,error:'Worker startup failed'}) }
    return this.inspect({id})
  }

  records(id) {
    const lines=readFileSync(this.file(id),'utf8').split('\n')
    lines.pop()
    return lines.map(line=>JSON.parse(line))
  }

  inspect({id,cursor=0,compact=false}) {
    const events=this.records(id)
    if(!Number.isSafeInteger(cursor)||cursor<0||cursor>events.length) throw Error('Invalid cursor')
    const last=events.at(-1)
    const phase=events.findLast(e=>e.phase).phase
    const local=this.active?.id===id
    const usage=summarize(events)
    let report
    if(last.exit&&last.result){
      try{
        const {summary,files,tests,risks}=JSON.parse(last.result)
        if(typeof summary==='string'&&[files,tests,risks].every(a=>Array.isArray(a)&&a.every(v=>typeof v==='string')))
          report={summary,files,tests,risks}
      }catch{}
    }
    return {id,usage,phase:!last.exit&&!local?'unconfirmed':phase,cursor:events.length,
      events:events.slice(cursor).map(({hash,pid,session,result,text,...event})=>{
        if(!compact||event.approval)return event
        if(event.answer?.length>512) {
          event.answerBytes=Buffer.byteLength(event.answer)
          event.answer=event.answer.slice(0,256)+'…'+event.answer.slice(-256)
        }
        return event
      }).filter(e=>!compact||e.approval||e.error||e.failed||e.answer||e.exit||e.guide||e.reason),
      finished:!!last.exit,report,result:compact&&report?undefined:last.result,error:last.error}
  }

  async wait(args) {
    const {timeoutMs=5000,cursor=0}=args
    if(!Number.isInteger(timeoutMs)||timeoutMs<0||timeoutMs>30000) throw Error('Invalid timeout')
    const end=performance.now()+timeoutMs
    for(;;) {
      const state=this.inspect(args)
      if(state.finished||(state.cursor>cursor&&(!args.compact||state.events.length))||performance.now()>=end) return state
      const job=this.active
      const delay=Math.max(1,end-performance.now())
      if(job?.id!==args.id) await sleep(Math.min(100,delay))
      else await new Promise(resolve=>{
        const wake=()=>{
          clearTimeout(timer)
          job.waiters.delete(wake)
          resolve()
        }
        const timer=setTimeout(wake,delay)
        job.waiters.add(wake)
      })
    }
  }

  approve({id,ticket,allow}) {
    const job=this.active
    const pending=job?.pending
    if(!pending || job.id!==id || pending.approval.ticket!==ticket || typeof allow!=='boolean')
      throw Error('No matching approval')
    const {expires}=pending.approval
    let answer='denied'
    if(allow && Date.now()<expires && !job.reason) {
      job.pending=null
      clearTimeout(job.timeout)
      if(!pending.action||pending.approval.kind==='command') {
        const control=job.command=new AbortController()
        return executeHost(pending.approval,control.signal).catch(()=>'failed or stale').then(answer=>{
          job.command=null
          if(job.exit) job.emit(job.exit)
          else if(!job.reason) pending.finish(answer)
          return {ticket,answer}
        })
      }
      if(pending.action) {
        try { answer=pending.action.execute() } catch { answer='failed or stale' }
        pending.finish(answer)
        return {ticket,answer}
      }
    }
    pending.finish(answer)
    return {ticket,answer}
  }

  cancel(args) {
    if(this.active?.id===args.id) this.active.stop('requested')
    return this.inspect(args)
  }
}
