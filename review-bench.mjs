import {projectAccess} from './project.mjs'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const files=['context','guard','host','jobs','lanes','project','sdk','usage','warm','watch','server','codex-usage'].map(f=>f+'.mjs')
const root=mkdtempSync(join(tmpdir(),'review-'))
try{
  for(const file of files)writeFileSync(join(root,file),readFileSync(file))
  const {prepare}=projectAccess({root,files})
  const full=prepare({kind:'read_many'})
  const index=prepare({kind:'index'})
  for(const [file,before,after] of [['watch.mjs','>= 90000','>= 97000'],['usage.mjs','/1e6','/1e5']]){
    const path=join(root,file)
    const src=readFileSync(path,'utf8')
    if(!src.includes(before))throw Error('Stale fixture')
    writeFileSync(path,src.replace(before,after))
  }
  const changes=prepare({kind:'changes'})
  const result=JSON.parse(changes)
  if(result.length!==2||!result.every(r=>r.patch?.added===1))throw Error('Missing evidence')
  console.log({full:Buffer.byteLength(full),index:Buffer.byteLength(index),changes:Buffer.byteLength(changes)})
}finally{rmSync(root,{recursive:true,force:true})}
