import {createInterface} from 'node:readline'
import {join} from 'node:path'
import {Jobs} from './jobs.mjs'
import {run} from './sdk.mjs'

const jobs=new Jobs(join(process.env.LOCALAPPDATA,'codex-mcp-dsh'),run)
const id={type:'string',pattern:'^[a-z0-9_-]{1,64}$'}
const cursor={type:'integer',minimum:0}
const tools=[
  ['dispatch','Start one read-only DeepSeek review. Reuse the same id on retry. No secrets.',{prompt:{type:'string'},brief:{type:'string'}}],
  ['inspect','Read task state and new events.',{cursor}],
  ['wait','Wait for new events. Timeout does not cancel.',{cursor,timeoutMs:{type:'integer',minimum:0,maximum:30000}}],
  ['approve','Decide a pending syntax check after reviewing program, arguments, cwd, scope and stdin.',{ticket:{type:'string'},allow:{type:'boolean'}}],
  ['cancel','Request stop. Check finished for confirmation.',{}]
].map(([name,description,props])=>({name,description,inputSchema:{type:'object',properties:{id,...props},
  required:name==='approve'?['id','ticket','allow']:name==='dispatch'?['id','prompt']:['id'],additionalProperties:false}}))

const send = body=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...body})+'\n')
async function handle(line) {
  let m
  try { m=JSON.parse(line) } catch { return send({id:null,error:{code:-32700,message:'Parse error'}}) }
  if(!m||m.jsonrpc!=='2.0'||typeof m.method!=='string') return send({id:null,error:{code:-32600,message:'Invalid request'}})
  if(m.id==null) return
  const reply=result=>send({id:m.id,result})
  if(m.method==='initialize') return reply({protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'codex-mcp-dsh',version:'0.1.0'}})
  if(m.method==='ping') return reply({})
  if(m.method==='tools/list') return reply({tools})
  if(m.method!=='tools/call') return send({id:m.id,error:{code:-32601,message:'Unknown method'}})
  const {name,arguments:args}=m.params??{}
  const tool=tools.find(t=>t.name===name)
  try {
    if(!tool || !args || Object.keys(args).some(k=>!Object.hasOwn(tool.inputSchema.properties,k))) throw Error('Invalid tool or arguments')
    jobs.file(args.id)
    const data=await jobs[name](args)
    reply({content:[{type:'text',text:JSON.stringify(data)}]})
  } catch(e) { reply({isError:true,content:[{type:'text',text:e.code||e.message}]}) }
}
createInterface({input:process.stdin}).on('line',handle).on('close',()=>jobs.active?.stop('disconnected'))
