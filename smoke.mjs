import {run} from './sdk.mjs'
import {resolve} from 'node:path'
const timer = setTimeout(()=>worker.stop(),45000)
const worker = run({home:resolve('.trial'),id:'smoke'},m=>{
  console.log(m)
  if(m.exit){ clearTimeout(timer); process.exitCode=Number(m.result!=='ready'||!!m.error) }
})
