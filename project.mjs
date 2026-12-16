import {realpathSync,lstatSync,readFileSync,writeFileSync} from 'node:fs'
import {join,isAbsolute} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'

function requireValid(ok) { if(!ok) throw Error('Invalid project grant') }
export function projectAccess(project) {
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
  return {catalog:{files,editable,commands},prepare(op) {
    if(op.kind==='command') {
      requireValid(Number.isInteger(op.index) && commands[op.index])
      const {program,args}=commands[op.index]
      return {preview:{kind:'command',program,args,cwd,scope:'host process, no filesystem confinement',stdin:''},
        execute(){
          const r=spawnSync(program,args,{cwd,windowsHide:true,shell:false,timeout:10000,maxBuffer:32768,
            encoding:'utf8',input:'',env:{SystemRoot:process.env.SystemRoot}})
          return JSON.stringify({status:r.status,error:r.error?.code,stdout:r.stdout,stderr:r.stderr})
        }}
    }
    const {file,before,after}=op
    const path=locate(file)
    const source=readFileSync(path,'utf8')
    requireValid(!source.includes('\0') && !source.includes('\uFFFD'))
    if(op.kind==='read') return source
    requireValid(op.kind==='edit' && editable.includes(file) && typeof before==='string' && before &&
      typeof after==='string' && after.length<=20000 && source.includes(before) && source.indexOf(before)===source.lastIndexOf(before))
    const sha256=createHash('sha256').update(source).digest('hex')
    return {preview:{kind:'edit',cwd,file,before,after,sha256,scope:'one exact replacement'},execute(){
      requireValid(locate(file)===path && readFileSync(path,'utf8')===source)
      writeFileSync(path,source.replace(before,()=>after))
      return 'applied'
    }}
  }}
}
