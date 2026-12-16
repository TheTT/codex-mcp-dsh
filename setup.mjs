import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync,unlinkSync,lstatSync,rmdirSync} from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {homedir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'

const root=dirname(fileURLToPath(import.meta.url))
const server=join(root,'server.mjs')
const begin='<!-- codex-mcp-dsh:begin -->',end='<!-- codex-mcp-dsh:end -->'
const skillFiles=['SKILL.md','agents/openai.yaml']
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const normalized=s=>s.replaceAll('\r\n','\n').replace(/^\uFEFF/,'').trim()
function check(ok,message){if(!ok)throw Error(message)}
function read(path){
  if(!existsSync(path))return null
  const stat=lstatSync(path)
  check(stat.isFile()&&stat.nlink===1,'Expected a regular file: '+path)
  const bytes=readFileSync(path),text=bytes.toString('utf8')
  check(bytes.equals(Buffer.from(text))&&!text.includes('\0'),'Expected UTF-8: '+path)
  return text
}
function replace(path,value){
  if(value===null){unlinkSync(path);return}
  mkdirSync(dirname(path),{recursive:true})
  const temp=path+'.'+randomUUID()+'.tmp'
  try{
    writeFileSync(temp,value,{flag:'wx',mode:0o600})
    renameSync(temp,path)
  }finally{if(existsSync(temp))unlinkSync(temp)}
}

export function mergeAgents(current,previous,source){
  let text=current??''
  const count=marker=>text.split(marker).length-1
  if(previous){
    check(count(begin)===1&&count(end)===1&&text.includes(previous),'Managed AGENTS.md block changed. Preserve your edits and reconcile it first.')
    text=text.replace(previous,'')
  }else check(!count(begin)&&!count(end),'Untracked AGENTS.md marker. Check the existing installation.')
  if(source===null)return {text,block:null}
  const nl=text.includes('\r\n')?'\r\n':'\n'
  const old=normalized(text)
  const paragraphs=normalized(source).split(/\n\s*\n/).filter(p=>!old.split(/\n\s*\n/).some(part=>part.trim()===p.trim()))
  if(!paragraphs.length)return {text,block:null}
  const separator=text.length&&!text.endsWith('\n')?nl+nl:''
  const block=separator+begin+nl+paragraphs.join('\n\n').replaceAll('\n',nl)+nl+end+nl
  return {text:text+block,block}
}

export function codexClient(home,cli=process.env.CODEX_CLI_JS||join(process.env.APPDATA,'npm/node_modules/@openai/codex/bin/codex.js')){
  function invoke(args){
    const result=spawnSync(process.execPath,[cli,'mcp',...args],{cwd:home,env:{...process.env,CODEX_HOME:home},
      windowsHide:true,encoding:'utf8',timeout:30000})
    if(result.status===0)return result.stdout
    if(args[0]==='get'&&/No MCP server named 'dsh' found/.test(result.stderr??''))return null
    throw Error('Codex MCP '+args[0]+' failed. Check Codex CLI and configuration.')
  }
  return {
    get(){return JSON.parse(invoke(['get','dsh','--json']))},
    add(){invoke(['add','dsh','--',process.execPath,server])},
    remove(){invoke(['remove','dsh'])}
  }
}
function matches(entry){
  const t=entry?.transport
  return entry?.enabled===true&&t?.type==='stdio'&&t.command&&resolve(t.command).toLowerCase()===resolve(process.execPath).toLowerCase()&&
    t.args?.length===1&&resolve(t.args[0]).toLowerCase()===server.toLowerCase()
}

function ensureDsh(){
  const version='0.2.2-rc.5'
  const pkg=join(process.env.APPDATA,'npm/node_modules/@deepseek-ai/dsh/package.json')
  if(!existsSync(pkg)){
    const npm=join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')
    const result=spawnSync(process.execPath,[npm,'install','--global','@deepseek-ai/dsh@'+version],
      {stdio:'inherit',windowsHide:true,cwd:root})
    check(result.status===0,'DSH installation failed')
  }
  check(JSON.parse(read(pkg))?.version===version,'Expected DSH '+version+' in the default user npm directory. Existing versions are not replaced.')
}

export function manage(action,options={}){
  const home=resolve(options.home||process.env.CODEX_HOME||join(homedir(),'.codex'))
  if(action==='uninstall'&&!existsSync(home))return 'Nothing managed'
  mkdirSync(home,{recursive:true})
  const lock=join(home,'codex-mcp-dsh-install.lock')
  writeFileSync(lock,String(process.pid),{flag:'wx'})
  try{return configure(action,{...options,home})}finally{unlinkSync(lock)}
}
function configure(action,{home,client,ensure=ensureDsh}){
  check(['install','upgrade','uninstall'].includes(action),'Usage: node setup.mjs install|upgrade|uninstall')
  const remove=action==='uninstall'
  const statePath=join(home,'codex-mcp-dsh-install.json')
  const stateText=read(statePath)
  if(remove&&!stateText)return 'Nothing managed'
  const state=JSON.parse(stateText)
  check(!state||state.schema===1,'Unknown installation state')
  const skill=join(home,'skills/dsh-review')
  for(const path of [join(home,'skills'),skill,join(skill,'agents')]){
    if(existsSync(path))check(lstatSync(path).isDirectory(),'Refusing linked Skill directory: '+path)
  }
  const next={schema:1,files:{},agentsCreated:state?.agentsCreated,owned:state?.owned??null,
    created:state?.created??[!existsSync(skill),!existsSync(join(skill,'agents'))]}
  const plan=[]
  for(const name of skillFiles){
    const path=join(skill,name),old=read(path),saved=state?.files[name]
    const source=remove?null:read(join(root,'skills/dsh-review',name))
    check(remove||source,'Missing Skill source')
    if(saved)check(hash(old)===saved.hash,'Locally edited Skill: '+name)
    else if(old!==null){
      const legacy=name==='SKILL.md'&&createHash('sha256').update(normalized(old)).digest('hex')===
        '851a4d7ea57459d76b0cab44042e8669b3c2c99cce1affa501c54e4dd4a4c3ac'
      check(legacy||normalized(source)===normalized(old),'Unrelated Skill: '+name)
    }
    const original=saved?saved.original:old
    plan.push([path,old,remove?original:source])
    next.files[name]={original,hash:hash(source)}
  }
  const agents=join(home,'AGENTS.md'),old=read(agents)
  next.agentsCreated??=old===null
  const rules=remove?null:read(join(root,'delegation.md'))
  check(remove||rules,'Missing delegation.md')
  const merged=mergeAgents(old,state?.block,rules)
  next.block=merged.block
  plan.push([agents,old,remove&&next.agentsCreated&&!merged.text?null:merged.text])
  mkdirSync(home,{recursive:true})
  client??=codexClient(home)
  const entry=client.get()
  if(!remove&&entry)check(matches(entry),'Existing dsh MCP differs or is disabled. No changes made.')
  if(state?.owned&&entry)check(hash(entry)===state.owned,'Managed MCP changed. No changes made.')
  if(!remove)ensure()
  const applied=[]
  let registered=false
  try{
    if(!remove&&!entry){
      check(!client.get(),'Concurrent MCP registration')
      client.add()
      registered=true
      const added=client.get()
      check(matches(added),'MCP registration verification failed')
      next.owned=hash(added)
    }
    plan.push([statePath,stateText,remove?null:JSON.stringify(next,null,2)+'\n'])
    for(const [path,before,after] of plan){
      if(before===after)continue
      check(read(path)===before,'Concurrent change: '+path)
      replace(path,after)
      applied.push([path,before,after])
    }
    if(remove&&state.owned&&entry){
      check(hash(client.get())===state.owned,'MCP changed during uninstall')
      client.remove()
    }
  }catch(error){
    const errors=[error]
    for(const [path,before,after] of applied.reverse()){
      try{check(read(path)===after,'Concurrent change: '+path);replace(path,before)}catch(e){errors.push(e)}
    }
    if(registered)try{if(next.owned&&hash(client.get())===next.owned)client.remove()
      else throw Error('Check new MCP registration')}catch(e){errors.push(e)}
    if(errors.length>1)throw new AggregateError(errors,'Rollback incomplete. Inspect installation state.')
    throw error
  }
  if(remove)for(const [i,path] of [[1,join(skill,'agents')],[0,skill]]){
    if(state.created[i])try{rmdirSync(path)}catch{/* keep non-empty directories */}
  }
  return remove?'Restored prior configuration':(entry?'Kept existing MCP':'Registered MCP')+'; installed Skill and delegation rules in '+home
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{console.log(manage(process.argv[2]))}catch(e){console.error(e.message);process.exitCode=1}
}
