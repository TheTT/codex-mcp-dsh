import { parentPort, workerData } from 'node:worker_threads'
export const name = 'astra-readonly'
export const inject = ['tools', 'agents']
export function apply(ctx) {
  const report = phase => parentPort.postMessage({phase})
  ctx.tools.guard(exec => {
    report('tool')
    if (exec.name !== 'read_brief') return 'Disabled in Astra review mode'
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
  ctx.on('llm/stream', async function* (_, next) {
    let phase
    for await (const chunk of next()) {
      const nextPhase = {'reasoning-delta':'reasoning','text-delta':'output','tool-call-delta':'tool'}[chunk.type]
      if (nextPhase && phase !== nextPhase) report(phase = nextPhase)
      if (chunk.type==='usage') {
        const {inputTokens,outputTokens}=chunk.usage
        parentPort.postMessage({usage:{inputTokens,outputTokens}})
      }
      yield chunk
    }
    report('waiting')
  })
  parentPort.on('message', async ({guide,cancel}) => {
    const agent = ctx.agents.get(guide ?? cancel)
    if(cancel) return agent?.cancel({kind:'user'})
    if (!agent) return
    const {createUserMessage} = await import(workerData.llm)
    agent.steer(createUserMessage({source:{kind:'user'},content:[{type:'text',text:'请简洁总结现有证据并立即给出结论。'}]}))
    parentPort.postMessage({guided:true})
  })
  report('guarded')
}
