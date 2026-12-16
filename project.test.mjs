import test from 'node:test'
import assert from 'node:assert/strict'
import {projectAccess} from './project.mjs'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
test('project grants, exact edits and stale approval',t=>{
  const root=mkdtempSync(join(tmpdir(),'grant-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const file='sample.js'
  const path=join(root,file)
  writeFileSync(path,'old')
  const access=projectAccess({root,files:[file],editable:[file]})
  assert.equal(access.prepare({kind:'read',file}),'old')
  assert.throws(()=>access.prepare({kind:'read',file:'other.js'}))
  assert.throws(()=>projectAccess({root,files:['../sample.js']}))
  assert.throws(()=>access.prepare({kind:'command',index:0}))
  const edit=access.prepare({kind:'edit',file,before:'old',after:'new'})
  assert.equal(readFileSync(path,'utf8'),'old')
  assert.equal(edit.execute(),'applied')
  assert.equal(readFileSync(path,'utf8'),'new')
  assert.throws(()=>edit.execute())
})

test('conditional reads and batch validation are scoped to a grant',t=>{
  const root=mkdtempSync(join(tmpdir(),'batch-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const files=['a.js','b.js']
  const put=(i,text)=>writeFileSync(join(root,files[i]),text)
  files.forEach((_,i)=>put(i,'old'))
  const grant={root,files,editable:files}
  const access=projectAccess(grant)
  const read={kind:'read',file:files[0],ifUnchanged:true}
  assert.equal(access.prepare(read),'old')
  assert.equal(access.prepare(read),'Unchanged since last read')
  assert.equal(projectAccess(grant).prepare(read),'old')
  const edits=files.map(file=>({file,before:'old',after:'new'}))
  const batch={kind:'batch',edits}
  assert.throws(()=>projectAccess({...grant,editable:[files[0]]}).prepare(batch))
  assert.throws(()=>access.prepare({...batch,edits:[edits[0],edits[0]]}))
  const stale=access.prepare(batch)
  put(1,'external')
  assert.throws(()=>stale.execute())
  assert.equal(access.prepare({...read,ifUnchanged:false}),'old')
  put(1,'old')
  assert.equal(access.prepare(batch).execute(),'applied')
  assert.equal(access.prepare(read),'new')
  assert.equal(access.prepare({...read,file:files[1]}),'new')
})
