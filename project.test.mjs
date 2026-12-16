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
