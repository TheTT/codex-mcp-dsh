import {createInterface} from 'node:readline'
import {createReadStream} from 'node:fs'
import {pathToFileURL} from 'node:url'
export function counters(u){
  if(!u)return null
  const keys=['input_tokens','cached_input_tokens','output_tokens','reasoning_output_tokens','total_tokens']
  if(![keys[0],keys[2]].every(k=>Number.isSafeInteger(u[k])&&u[k]>=0))return null
  return Object.fromEntries(keys.map(k=>[k,Number.isSafeInteger(u[k])&&u[k]>=0?u[k]:null]))
}
export function delta(before,after){
  if(!before||!after)return null
  return Object.fromEntries(Object.keys(after).map(key=>{
    const a=before[key],b=after[key]
    return [key,Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&b>=a?b-a:null]
  }))
}
export async function usage(file,since){
  const start=since===undefined?null:Date.parse(since)
  if(Number.isNaN(start))throw Error('Expected ISO timestamp')
  let latest=null,baseline=null
  for await(const line of createInterface({input:createReadStream(file)})){
    if(!line.includes('"token_count"'))continue
    try{
      const {timestamp,type,payload}=JSON.parse(line)
      if(type==='event_msg'&&payload.type==='token_count'){
        const next=counters(payload.info?.total_token_usage)
        if(!next)continue
        latest=next
        if(start!==null&&Date.parse(timestamp)<start)baseline=next
      }
    }catch{}
  }
  return start===null?latest:delta(baseline,latest)
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await usage(process.argv[2],process.argv[3])))
