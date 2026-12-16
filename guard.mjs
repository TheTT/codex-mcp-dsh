import { parentPort, workerData } from 'node:worker_threads'
import {randomUUID} from 'node:crypto'
export const name = 'astra-readonly'
export const inject = ['tools', 'agents']
export async function apply(ctx) {
  if(workerData.warm){
    parentPort.postMessage({phase:'warm'})
    const task=await new Promise(resolve=>parentPort.once('message',resolve))
    if(!task.bind)return
    workerData.brief=task.brief
    workerData.catalog=task.catalog
  }
  const report = phase => parentPort.postMessage({phase})
  ctx.tools.guard(exec => {
    report('tool')
    if (!(workerData.catalog && exec.name==='project_action') && !(workerData.brief && ['read_brief','check_js'].includes(exec.name))) return 'Disabled in Astra review mode'
  })
  if(workerData.brief) ctx.tools.register({
    name: 'read_brief',
    description: 'Read the immutable review material supplied by Astra.',
    parameters: {type:'object', properties:{}, additionalProperties:false},
    output: {schema:{type:'string'}, render: (_,text) => [{type:'text',text}]},
    async execute() {
      parentPort.postMessage({phase:'progress',tool:'read_brief',result:workerData.brief})
      return workerData.brief
    }
  })
  const pending = new Map()
  parentPort.on('message', ({ticket,answer})=>pending.get(ticket)?.(answer))
  if(workerData.catalog) {
    const {editable,commands}=workerData.catalog
    const kinds=['read','summary','read_many','index','changes']
    if(editable.length) kinds.push('edit')
    if(editable.length>1) kinds.push('batch')
    if(commands.length) kinds.push('command')
    const spec={
      name:'project_action',
      description:'read_many(files), index symbols/imports, changes vs versions or last index, read(ifUnchanged), summary(force), edit unique text, batch distinct files, command index from 0. '+JSON.stringify(workerData.catalog),
      parameters:{type:'object',properties:{
        files:{type:'array',items:{type:'string'},maxItems:30},
        versions:{type:'array',items:{type:'object',properties:{file:{type:'string'},sha256:{type:'string'}},required:['file','sha256']}},
        kind:{type:'string',enum:kinds},
        file:{type:'string'},before:{type:'string'},after:{type:'string'},index:{type:'integer'},
        force:{type:'boolean'},ifUnchanged:{type:'boolean'},
        edits:{type:'array',minItems:2,maxItems:8,items:{type:'object',required:['file','before','after'],
          properties:{file:{type:'string'},before:{type:'string'},after:{type:'string'}},additionalProperties:false}}
      },required:['kind'],additionalProperties:false},
      output:{schema:{type:'string'},render:(_,text)=>[{type:'text',text}]},
      execute:request
    }
    const props=spec.parameters.properties
    if(!commands.length) delete props.index
    if(editable.length<2) delete props.edits
    if(!editable.length){delete props.before;delete props.after}
    ctx.tools.register(spec)
  }
  if(workerData.brief) ctx.tools.register({
    name:'check_js', description:'Ask Astra to syntax-check the supplied brief as JavaScript without execution.',
    parameters:{type:'object',properties:{},additionalProperties:false},
    output:{schema:{type:'string'},render:(_,text)=>[{type:'text',text}]},
    execute:()=>request()
  })
  function request(operation) {
      const ticket=randomUUID()
      return new Promise(resolve=>{
        const timer=setTimeout(()=>pending.get(ticket)?.('expired'),61000)
        pending.set(ticket,answer=>{
          clearTimeout(timer)
          pending.delete(ticket)
          resolve(answer)
        })
        parentPort.postMessage({request:ticket,operation})
      })
    }
  // Request snapshots are immutable. Restrict admission before prompt assembly.
  const allow=[...(workerData.catalog?['project_action']:[]),...(workerData.brief?['read_brief','check_js']:[])]
  ctx.on('agent/created',({agent})=>{
    agent.ctx.tools.restrict({allow})
  })
  ctx.on('agent/error',()=>parentPort.postMessage({diagnostic:'agent error'}))
  const guides = new Map()
  let resume, cancelled=false
  ctx.on('llm/stream', async function* (options, next) {
    const {messages}=options
    for (const message of messages) {
      const segment=guides.get(message.id)
      if (guides.delete(message.id)) parentPort.postMessage({guide:'in-request',segment})
    }
    if(workerData.stallTest==='resume') {
      if(!resume) {
        report('reasoning')
        await new Promise(resolve=>{resume=resolve})
      }
      const text='fixture'
      yield {type:'text-delta',index:0,text}
      yield {type:'block-end',index:0,block:{type:'text',text}}
      yield {type:'finish',reason:'stop'}
      return
    }
    if(workerData.stallTest) {
      report('reasoning')
      await new Promise(resolve=>setTimeout(resolve,170000))
      return
    }
    let phase
    for await (const chunk of next()) {
      const nextPhase = {'reasoning-delta':'reasoning','text-delta':'output','tool-call-delta':'tool'}[chunk.type]
      if (nextPhase && phase !== nextPhase) report(phase = nextPhase)
      if (chunk.type==='usage') {
        const {inputTokens,outputTokens,cacheReadTokens=0,cacheWriteTokens=0}=chunk.usage
        parentPort.postMessage({usage:{inputTokens,outputTokens,cacheReadTokens,cacheWriteTokens}})
      }
      yield chunk
    }
    report('waiting')
  })
  parentPort.on('message', async ({guide,cancel,segment,attempt}) => {
    if (!guide && !cancel) return
    const agent = ctx.agents.get(guide ?? cancel)
    if(cancel) {
      cancelled=true
      return agent?.cancel({kind:'user'})
    }
    if (!agent) return parentPort.postMessage({guide:'missing agent',segment,attempt})
    let message
    try {
      const {createUserMessage} = await import(workerData.llm)
      if(cancelled) return
      message=createUserMessage({source:{kind:'user'},content:[{type:'text',text:'请简洁总结现有证据并立即给出结论。'}]})
      guides.set(message.id,segment)
      agent.steer(message)
      parentPort.postMessage({guide:'queued',segment,attempt})
      resume?.()
    } catch {
      parentPort.postMessage({guide:message?'uncertain':'failed',segment,attempt})
    }
  })
  report('guarded')
}
