import {createHash} from 'node:crypto'
import {posix} from 'node:path'
const digest=s=>createHash('sha256').update(s).digest('hex')
export function contextAction(op,files,read,history=new Map(),scope=""){
  const selected=op.files??files
  if(!Array.isArray(selected)||!selected.length||selected.length>30||
    new Set(selected).size!==selected.length||!selected.every(f=>files.includes(f)))throw Error('Invalid selection')
  let bytes=0
  const result=[],updates=[]
  for(const file of selected){
    const text=read(file)
    bytes+=Buffer.byteLength(text)
    if(bytes>300000)throw Error('Split selection')
    if(op.kind==='read_many')result.push({file,text})
    else{
      const sha256=digest(text)
      const key=digest(JSON.stringify([scope,file]))
      const lines=text.split('\n')
      const previous=history.get(key)
      const baseline=op.versions?.find(v=>v.file===file)?.sha256??previous?.sha256
      if(op.kind==='changes'&&baseline===sha256)continue
      // Store hashes only. Never reintroduce removed text from an earlier grant.
      const hashes=lines.length<=2048?lines.map(digest):null
      if(op.kind==='index')updates.push([key,{sha256,hashes}])
      let patch
      if(op.kind==='changes'&&hashes&&previous?.hashes&&baseline===previous.sha256){
        const old=previous.hashes
        let start=0,end=0
        while(start<old.length&&old[start]===hashes[start])start++
        const remaining=Math.min(old.length,hashes.length)-start
        while(end<remaining&&old.at(-1-end)===hashes.at(-1-end))end++
        const changed=lines.slice(start,lines.length-end).join('\n')
        patch={line:start+1,removed:old.length-start-end,added:lines.length-start-end,
          current:changed.slice(0,2048),truncated:changed.length>2048}
      }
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
      result.push({file,sha256,patch,symbols,dependencies:[...dependencies]})
    }
  }
  const output=JSON.stringify(result)
  if(Buffer.byteLength(output)>100000)throw Error('Split selection')
  for(const [key,value] of updates){
    history.delete(key)
    if(history.size>=64)history.delete(history.keys().next().value)
    history.set(key,value)
  }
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
