import pkg from './package.json' with {type:'json'}
import {createInterface} from 'node:readline'
import {join} from 'node:path'
import {Jobs} from './jobs.mjs'
import {warmRunner} from './warm.mjs'
import {launchGroup,collect} from './lanes.mjs'

const root=join(process.env.LOCALAPPDATA,'codex-mcp-dsh')
const lanes=new Map()
function workspace(key='default') {
  if(typeof key!=='string'||!/^[a-z0-9_-]{1,48}$/.test(key)) throw Error('Invalid workspace')
  if(!lanes.has(key)){
    const dir=key==='default'?root:join(root,'ws-'+key)
    lanes.set(key,new Jobs(dir,warmRunner(dir)))
  }
  return lanes.get(key)
}
const id={type:'string',pattern:'^[a-z0-9_-]{1,64}$'}
const cursor={type:'integer',minimum:0}
const tools=[
  ['dispatch','Delegate a bounded task to DeepSeek. Optional project grants listed files and commands. Reuse the same id on retry. No secrets.',{prompt:{type:'string'},brief:{type:'string'},
    project:{type:'object',required:['root','files'],additionalProperties:false,properties:{
      root:{type:'string'},files:{type:'array',items:{type:'string'}},editable:{type:'array',items:{type:'string'}},
      commands:{type:'array',items:{type:'object',required:['program','args'],properties:{program:{type:'string'},args:{type:'array',items:{type:'string'}}}}}}},
    image:{type:'object',properties:{data:{type:'string',maxLength:4000000},mimeType:{enum:['image/png','image/jpeg','image/webp','image/gif']}},required:['data','mimeType'],additionalProperties:false}}],
  ['inspect','Read task state and new events.',{quiet:{type:"boolean"},compact:{type:"boolean"},cursor}],
  ['wait','Wait for new events. Timeout does not cancel.',{quiet:{type:"boolean"},compact:{type:"boolean"},cursor,timeoutMs:{type:'integer',minimum:0,maximum:30000}}],
  ['approve','Decide a pending edit or command after reviewing program, arguments, cwd, scope, stdin or exact edit.',{quiet:{type:'boolean'},ticket:{type:'string'},allow:{type:'boolean'}}],
  ['cancel','Request stop. Check finished for confirmation.',{}]
].map(([name,description,props])=>({name,description,inputSchema:{type:'object',properties:{id,workspace:{type:'string',pattern:'^[a-z0-9_-]{1,48}$'},...props},
  required:name==='approve'?['id','ticket','allow']:name==='dispatch'?['id','prompt']:['id'],additionalProperties:false}}))

const dispatchSchema=tools[0].inputSchema
dispatchSchema.properties.category={type:'string',pattern:'^[a-z0-9_-]{1,48}$'}
dispatchSchema.properties.workflow={enum:['repair','review']}
const group=(name,description,properties,required)=>tools.push({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false}})
const ws=dispatchSchema.properties.workspace
group('prewarm','Prepare one single-use Worker without task grants. Expires after 60s.',{workspace:ws},[])
group('dispatch_many','Launch independent tasks in distinct workspaces. Check every returned id. Stops on dispatch error.',{
  tasks:{type:'array',minItems:1,maxItems:8,items:dispatchSchema}},['tasks'])
group('collect','Wait for approvals or results across lanes. Decide each ticket individually.',{
  tasks:{type:'array',maxItems:8,items:{type:'object',properties:{id,workspace:ws,cursor},required:['id']}},
  quiet:{type:'boolean'},timeoutMs:{type:'integer',minimum:0,maximum:30000}},['tasks'])
group('route','Recommend local, serial, mixed or multi from comparable DS wall times. No grants.',{
  workspace:ws,task:{type:'object',properties:{category:{type:'string'},localOnly:{type:'boolean'},sensitive:{type:'boolean'},authorized:{type:'boolean'},oracle:{type:'boolean'},independent:{type:'boolean'},conflict:{type:'boolean'},codexFree:{type:'boolean'},modules:{type:'integer'},localMs:{type:'number'}}},
  history:{type:'array',items:{type:'number'}}},['task'])
dispatchSchema.properties.policy={type:'object',properties:{localOnly:{type:'boolean'},sensitive:{type:'boolean'},authorized:{type:'boolean'},oracle:{type:'boolean'},localMs:{type:'number'}}}
const send = body=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...body})+'\n')
async function handle(line) {
  let m
  try { m=JSON.parse(line) } catch { return send({id:null,error:{code:-32700,message:'Parse error'}}) }
  if(!m||m.jsonrpc!=='2.0'||typeof m.method!=='string') return send({id:null,error:{code:-32600,message:'Invalid request'}})
  if(m.id==null) return
  const reply=result=>send({id:m.id,result})
  if(m.method==='initialize') return reply({protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'codex-mcp-dsh',version:pkg.version}})
  if(m.method==='ping') return reply({})
  if(m.method==='tools/list') return reply({tools})
  if(m.method!=='tools/call') return send({id:m.id,error:{code:-32601,message:'Unknown method'}})
  const {name,arguments:args}=m.params??{}
  const tool=tools.find(t=>t.name===name)
  try {
    if(!tool || !args || Object.keys(args).some(k=>!Object.hasOwn(tool.inputSchema.properties,k))) throw Error('Invalid tool or arguments')
    let data
    if(name==='route')data=workspace(args.workspace).memory.recommend(args.task,args.history)
    else if(name==='collect')data=await collect(args.tasks,workspace,args.timeoutMs,args.quiet)
    else if(name==='dispatch_many')data=launchGroup(args.tasks,workspace,lanes)
    else if(name==='dispatch')data=launchGroup([args],workspace,lanes)[0]
    else if(name==='prewarm')data=workspace(args.workspace).run.warm()
    else {
      const jobs=workspace(args.workspace)
      jobs.file(args.id)
      data=await jobs[name](args)
    }
    reply({content:[{type:'text',text:JSON.stringify(data)}]})
  } catch(e) { reply({isError:true,content:[{type:'text',text:e.code||e.message}]}) }
}
createInterface({input:process.stdin}).on('line',handle).on('close',()=>{
  for(const jobs of lanes.values()){jobs.run.close();jobs.active?.stop('disconnected')}
})
