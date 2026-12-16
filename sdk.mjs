import { Worker } from 'node:worker_threads'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'

export function run({home, id, prompt, brief = '',image,catalog,warm=false,stallTest=false}, emit) {
  const base = join(process.env.APPDATA,'npm/node_modules/@deepseek-ai')
  const bin = join(base,'dsh/lib/bin.js')
  const pkg = JSON.parse(readFileSync(join(base,'dsh/package.json')))
  if (pkg.version !== '0.2.2-rc.5') throw Error('Unsupported DSH version')
  mkdirSync(home,{recursive:true})
  const patch = join(home,'review.yml')
  const credentials = join(process.env.USERPROFILE,'.dsh','.credentials.yaml')
  writeFileSync(patch,JSON.stringify([
    ...((prompt||warm) && stallTest!=='resume'?[{id:'credentials',config:{path:credentials,watch:false}}]:[]),
    {insert:[{id:'astra-readonly',name:new URL('./guard.mjs',import.meta.url).href}]}
  ]))
  const llm = pathToFileURL(join(base,'dsh/node_modules/@deepseek-ai/dsh-llm/lib/index.js')).href
  const w = new Worker(bin,{argv:['sdk','--patch',patch],stdin:true,stdout:true,stderr:true,
    env:{...process.env,DSH_HOME:home,...(catalog && process.env.DSH_COMPILE_CACHE==='1'?{NODE_COMPILE_CACHE:join(home,'..','compile-cache')}:{})},workerData:{warm,brief,llm,catalog,stallTest}})
  let guarded = false, result, failure, stopping = false
  const send = body => w.stdin.write(JSON.stringify({jsonrpc:'2.0',...body})+'\n')
  const rpc = (id,method,params={}) => send({id,method,params})
  const stop = () => {
    if (stopping) return
    stopping = true
    w.postMessage({cancel:id})
    setTimeout(()=>{ if(w.threadId!==-1) rpc(4,'shutdown') },150).unref()
    setTimeout(()=>{
      if(w.threadId!==-1) {
        emit({forced:true})
        w.terminate()
      }
    },3000).unref()
  }
  const fail = message => { failure = message; stop() }
  w.stderr.resume()
  w.stdin.on('error',()=>fail('stdin closed'))
  w.on('error',e=>{failure=e.code || 'worker error'})
  w.on('exit', code=>emit({exit:true,result,error:failure || (code || !guarded ? 'worker exited '+code : undefined)}))
  w.on('message', m=>{
    if (stopping) return
    emit(m)
    if (m.phase === 'guarded' && !guarded) {
      guarded = true
      rpc(1,'initialize',{cwd:home,provider:'deepseek-official',model:'deepseek-flash',approvalRequests:true})
    }
  })
  createInterface({input:w.stdout}).on('line',line=>{
    if (stopping) return
    let m
    try { m=JSON.parse(line) } catch { return fail('invalid SDK frame') }
    if (m.method && m.id != null) {
      emit({phase:'approval'})
      return send({id:m.id,result:m.method==='approval/request'?{outcome:'rejected'}:{cancelled:true}})
    }
    if (m.error) return fail('SDK request '+m.id+' failed ('+m.error.code+')')
    if (m.id===1) {
      emit({phase:'initialized'})
      if (!prompt) { result='ready'; return stop() }
      const contentBlocks=[{type:'text',text:prompt}]
      if(image) contentBlocks.push({type:'image',data:image.data,mimeType:image.mimeType})
      rpc(2,'session/prompt',{sessionId:id,contentBlocks})
    }
    if (m.id===2) rpc(3,'session/wait',{sessionId:id})
    if (m.id===3) return result ? stop() : fail('no assistant text')
    if (m.method!=='session.event' || m.params.sessionId!==id) return
    const {type,data}=m.params.event
    if (type==='assistant/message') {
      result=data.message.content.filter(b=>b.type==='text').map(b=>b.text).join('')
      if (result) emit({phase:'output',text:result})
    }
    if (type==='tool/result') emit({phase:'progress',callId:data.callId,failed:!!data.isError})
  })
  const control={stop,answer:(ticket,answer)=>w.postMessage({ticket,answer}),guide:(segment,attempt)=>w.postMessage({guide:id,segment,attempt})}
  if(warm)control.bindTask=(task,listener)=>{
    if(!warm||stopping||id!==task.id||home!==task.home)throw Error('Invalid binding')
    warm=false
    emit=listener
    prompt=task.prompt
    image=task.image
    w.postMessage({bind:true,brief:task.brief,catalog:task.catalog})
    return control
  }
  return control
}
