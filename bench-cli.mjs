import {counters} from './codex-usage.mjs'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import assert from 'node:assert/strict'

export async function codex(root,prompt,row){
 const cli=join(process.env.APPDATA,'npm/node_modules/@openai/codex/bin/codex.js')
 const child=spawn(process.execPath,[cli,'exec','--json','--ignore-user-config','--ephemeral','--skip-git-repo-check','--sandbox','read-only','-'],{cwd:root,windowsHide:true,stdio:['pipe','pipe','ignore'],timeout:120000})
 const done=new Promise(resolve=>child.on('close',resolve))
 child.stdin.end('Local-only benchmark. No tools or file access. '+prompt)
 let result
 for await(const line of createInterface({input:child.stdout})){
   const e=JSON.parse(line)
   if(e.type==='turn.completed')row.codex=counters(e.usage)
   if(e.item?.type==='agent_message')result=e.item.text
 }
 assert.equal(await done,0,'Codex CLI unavailable')
 assert.ok(row.codex)
 return result
}
