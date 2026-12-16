import {createInterface} from 'node:readline'
import {createReadStream} from 'node:fs'
import {pathToFileURL} from 'node:url'
export function counters(u){
  if(!u)return null
  const keys=['input_tokens','cached_input_tokens','output_tokens','reasoning_output_tokens','total_tokens']
  if(![keys[0],keys[2]].every(k=>Number.isSafeInteger(u[k])))return null
  return Object.fromEntries(keys.map(k=>[k,Number.isSafeInteger(u[k])?u[k]:null]))
}
export async function usage(file){
  let latest=null
  for await(const line of createInterface({input:createReadStream(file)})){
    if(!line.includes('"token_count"'))continue
    try{
      const {type,payload}=JSON.parse(line)
      if(type==='event_msg'&&payload.type==='token_count')latest=counters(payload.info?.total_token_usage)??latest
    }catch{}
  }
  return latest
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await usage(process.argv[2])))
