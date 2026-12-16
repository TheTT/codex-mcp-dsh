import {createHash} from 'node:crypto'
import {posix} from 'node:path'
const digest=s=>createHash('sha256').update(s).digest('hex')
export function contextAction(op,files,read){
  const selected=op.files??files
  if(!Array.isArray(selected)||!selected.length||selected.length>30||
    new Set(selected).size!==selected.length||!selected.every(f=>files.includes(f)))throw Error('Invalid selection')
  let bytes=0
  const result=[]
  for(const file of selected){
    const text=read(file)
    bytes+=Buffer.byteLength(text)
    if(bytes>300000)throw Error('Split selection')
    if(op.kind==='read_many')result.push({file,text})
    else{
      const sha256=digest(text)
      if(op.kind==='changes'&&op.versions?.some(v=>v.file===file&&v.sha256===sha256))continue
      const symbols=[],dependencies=new Set()
      for(const [i,line] of text.split('\n').entries()){
        const name=line.match(/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:class|function|const|let|var|interface|type)\s+([\w$]+)/)?.[1]
        if(name&&symbols.length<64)symbols.push([name,i+1])
        const spec=line.match(/^\s*(?:import|export)\b[^'"]*['"](\.[^'"]+)['"]/)?.[1]
        if(spec){
          const dep=posix.join(posix.dirname(file),spec)
          if(files.includes(dep))dependencies.add(dep)
        }
      }
      result.push({file,sha256,symbols,dependencies:[...dependencies]})
    }
  }
  const output=JSON.stringify(result)
  if(Buffer.byteLength(output)>100000)throw Error('Split selection')
  return output
}

export function route(task,history=[]){
  if(task.localOnly||task.sensitive||task.authorized!==true||task.oracle!==true)return 'local'
  const samples=history.filter(n=>Number.isFinite(n)&&n>0).sort((a,b)=>a-b)
  const m=samples.length>>1
  const median=samples.length%2?samples[m]:(samples[m-1]+samples[m])/2
  if(!Number.isFinite(task.localMs)||!(task.localMs>median))return 'local'
  if(task.conflict||!task.independent||!(task.modules>1))return 'serial'
  return task.codexFree?'mixed':'multi'
}
