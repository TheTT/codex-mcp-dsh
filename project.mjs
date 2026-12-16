import {contextAction} from './context.mjs'
import {realpathSync,lstatSync,readFileSync,writeFileSync} from 'node:fs'
import {join,isAbsolute} from 'node:path'
import {createHash} from 'node:crypto'

function requireValid(ok) { if(!ok) throw Error('Invalid project grant') }
export function projectAccess(project,summaries=new Map(),versions=new Map()) {
  if(!project) return {}
  const {root,files,editable=[],commands=[]}=structuredClone(project)
  requireValid(typeof root==='string' && isAbsolute(root) && Array.isArray(files) &&
    files.length<=100 && Array.isArray(editable) && editable.every(f=>files.includes(f)) && Array.isArray(commands))
  const cwd=realpathSync.native(root)
  function locate(file) {
    requireValid(files.includes(file) && typeof file==='string' && !/secret|credential|password|token|private[_-]?key/i.test(file))
    let path=cwd
    for(const part of file.split('/')) {
      requireValid(/^[a-z0-9_-][\w .-]*$/i.test(part) && !/[. ]$/.test(part))
      path=join(path,part)
      requireValid(!lstatSync(path).isSymbolicLink())
    }
    const stat=lstatSync(path)
    requireValid(stat.isFile() && stat.nlink===1 && stat.size<=100000 &&
      /\.(m?[jt]sx?|cjs|py|md|css|html|rs|go|java|cpp|h|vue|sql|json)$/i.test(file))
    return path
  }
  files.forEach(locate)
  for(const c of commands) requireValid(isAbsolute(c.program) && Array.isArray(c.args) && c.args.every(a=>typeof a==='string'))
  const seen=new Map()
  const scope=createHash('sha256').update(JSON.stringify([cwd,files,editable,commands])).digest('hex')
  function prepare(op) {
    if(['read_many','index','changes'].includes(op.kind)){
      return contextAction(op,files,file=>{
        const text=readFileSync(locate(file),'utf8')
        requireValid(!text.includes('\0')&&!text.includes('\uFFFD'))
        return text
      },versions,scope)
    }
    if(op.kind==='batch') {
      requireValid(Array.isArray(op.edits) && op.edits.length>=2 && op.edits.length<=8)
      const paths=new Set()
      const actions=op.edits.map(({file,before,after})=>{
        const action=prepare({kind:'edit',file,before,after})
        const key=realpathSync.native(locate(file)).toLowerCase()
        requireValid(!paths.has(key))
        paths.add(key)
        return action
      })
      return {preview:{kind:'batch',cwd,edits:actions.map(a=>a.preview),scope:'all listed replacements'},execute(){
        actions.forEach(a=>a.check())
        const applied=[]
        try {
          for(const action of actions) {
            action.execute()
            applied.push(action)
          }
          return 'applied'
        } catch {
          for(const action of applied.reverse()) {
            try { action.undo() } catch { /* preserve concurrent changes */ }
          }
          return 'write failed; inspect all batch files'
        }
      }}
    }
    if(op.kind==='command') {
      requireValid(Number.isInteger(op.index) && commands[op.index])
      const {program,args}=commands[op.index]
      return {preview:{kind:'command',program,args,cwd,scope:'host process, no filesystem confinement',stdin:''}}
    }
    const {file,before,after}=op
    const path=locate(file)
    const source=readFileSync(path,'utf8')
    requireValid(!source.includes('\0') && !source.includes('\uFFFD'))
    if(op.kind==='summary') {
      const sha256=createHash('sha256').update(source).digest('hex')
      const key=JSON.stringify([scope,file,sha256])
      if(!op.force && summaries.has(key))return summaries.get(key)
      const value=JSON.stringify({file,sha256,bytes:Buffer.byteLength(source),lines:source.split('\n').length,
        preview:source.slice(0,160)})
      if(summaries.size>=64)summaries.delete(summaries.keys().next().value)
      summaries.set(key,value)
      return value
    }
    if(op.kind==='read') {
      if(op.ifUnchanged && seen.get(file)===source) return 'Unchanged since last read'
      seen.set(file,source)
      return source
    }
    requireValid(op.kind==='edit' && editable.includes(file) && typeof before==='string' && before &&
      typeof after==='string' && after.length<=20000 && source.includes(before) && source.indexOf(before)===source.lastIndexOf(before))
    const sha256=createHash('sha256').update(source).digest('hex')
    const updated=source.replace(before,()=>after)
    requireValid(Buffer.byteLength(updated)<=100000 && !/[\0\uFFFD]/.test(updated) && updated.isWellFormed())
    const check=(expected=source)=>requireValid(locate(file)===path && readFileSync(path,'utf8')===expected)
    return {preview:{kind:'edit',cwd,file,before,after,sha256,scope:'one exact replacement'},check,
      undo(){check(updated);writeFileSync(path,source)},execute(){
      check()
      writeFileSync(path,updated)
      return 'applied'
    }}
  }
  return {catalog:{files,editable,commands},prepare}
}
