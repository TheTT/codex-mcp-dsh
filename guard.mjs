import { parentPort, workerData } from 'node:worker_threads'
import {randomUUID} from 'node:crypto'
export const name = 'astra-readonly'
export const inject = ['tools', 'agents']
export function apply(ctx) {
  const report = phase => parentPort.postMessage({phase})
  ctx.tools.guard(exec => {
    report('tool')
    if (!(workerData.catalog && exec.name==='project_action') && !['read_brief','check_js'].includes(exec.name)) return 'Disabled in Astra review mode'
  })
  ctx.tools.register({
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
  if(workerData.catalog) ctx.tools.register({
    name:'project_action',
    description:'Read a file, propose one exact unique text replacement, or run a listed command by zero-based index. Catalog: '+JSON.stringify(workerData.catalog),
    parameters:{type:'object',properties:{kind:{type:'string',enum:['read','edit','command']},file:{type:'string'},before:{type:'string'},after:{type:'string'},index:{type:'integer'}},required:['kind'],additionalProperties:false},
    output:{schema:{type:'string'},render:(_,text)=>[{type:'text',text}]},
    execute:request
  })
  ctx.tools.register({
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
  ctx.on('llm/stream', async function* (_, next) {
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
  parentPort.on('message', async ({guide,cancel,segment}) => {
    if (!guide && !cancel) return
    const agent = ctx.agents.get(guide ?? cancel)
    if(cancel) return agent?.cancel({kind:'user'})
    if (!agent) return parentPort.postMessage({guide:'missing agent',segment})
    try {
    const {createUserMessage} = await import(workerData.llm)
    agent.steer(createUserMessage({source:{kind:'user'},content:[{type:'text',text:'请简洁总结现有证据并立即给出结论。'}]}))
    parentPort.postMessage({guide:'queued',segment})
    } catch { parentPort.postMessage({guide:'failed',segment}) }
  })
  report('guarded')
}
