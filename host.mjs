import {spawn} from 'node:child_process'

export function executeHost({program,args,cwd,stdin='',kind},signal) {
  const syntax=kind!=='command'
  return new Promise(resolve=>{
    const child=spawn(program,args,{cwd,windowsHide:true,shell:false,signal,
      timeout:syntax?5000:10000,env:{SystemRoot:process.env.SystemRoot}})
    let error
    child.on('error',e=>{error=e.code})
    child.stdin.on('error',()=>{}).end(stdin)
    function collect(stream){
      let data=Buffer.alloc(0)
      stream.on('data',chunk=>{
        if(error)return
        if(data.length+chunk.length>32768){
          error='ENOBUFS'
          child.kill()
        }
        data=Buffer.concat([data,chunk]).subarray(0,32768)
      })
      return ()=>data.toString()
    }
    const out=collect(child.stdout),err=collect(child.stderr)
    child.on('close',(status,sig)=>{
      error??=sig||undefined
      resolve(syntax?(error?'check unavailable':status===0?'valid':'invalid'):
        JSON.stringify({status,error,stdout:out(),stderr:err()}))
    })
  })
}
