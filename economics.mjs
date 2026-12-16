import {readFileSync,globSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {counters,delta} from './codex-usage.mjs'
import {summarize} from './usage.mjs'

const valid=n=>Number.isSafeInteger(n)&&n>=0
const round=n=>Number.isFinite(n)?Number(n.toFixed(8)):null
const rates={flash:[1,0.02,4],high:[4.5,0.15,13.5]}
function uncached(u){
  return valid(u?.input_tokens)&&valid(u?.cached_input_tokens)&&u.input_tokens>=u.cached_input_tokens
    ?u.input_tokens-u.cached_input_tokens:null
}
export function dsCost(rows,tier='flash'){
  const [input,cache,output]=rates[tier]
  if(rows.some(r=>!r||r.incomplete||!r.calls||r.cacheWriteTokens!==0||
    ![r.inputTokens,r.cacheReadTokens,r.outputTokens].every(valid)))return null
  return round(rows.reduce((s,r)=>s+r.inputTokens*input+r.cacheReadTokens*cache+r.outputTokens*output,0)/1e6)
}
export function compare(saved,cost,monthly=140,capacity){
  if(!Number.isFinite(saved)||cost===null)return null
  return {savedUncached:saved,breakEvenMonthlyTokens:saved>0&&cost>0?Math.round(monthly*saved/cost):null,
    netValueCny:capacity?round(saved*monthly/capacity-cost):null}
}
function events(path,session=false){
  return readFileSync(path,'utf8').trim().split('\n').filter(Boolean).map((line,i)=>{
    if(session&&!line.includes('"token_count"'))return null
    try{return JSON.parse(line)}catch{if(session)return null;throw Error('Invalid JSONL at line '+(i+1))}
  }).filter(Boolean)
}
export function windowStats(rows,since=-Infinity,until=Infinity){
  const points=[]
  for(const {type,timestamp,payload:p} of rows){
    if(type!=='event_msg'||p?.type!=='token_count')continue
    const time=Date.parse(timestamp),u=counters(p.info?.total_token_usage)
    if(!u||!Number.isFinite(time)||time>until)continue
    const limits=p.rate_limits
    points.push({time,u,limits:limits?.limit_id==='codex'?limits:null})
  }
  points.sort((a,b)=>a.time-b.time)
  const selected=points.filter(p=>p.time>=since)
  const baseline=points.findLast(p=>p.time<since)
  if(baseline)selected.unshift(baseline)
  const tokens=since===-Infinity?points.at(-1)?.u??null:delta(baseline?.u,points.at(-1)?.u)
  const result={tokens,uncached:uncached(tokens)}
  for(const [key,name,minutes] of [['primary','fiveHours',300],['secondary','week',10080]]){
    const samples=selected.filter(p=>{
      const w=p.limits?.[key]
      return w?.window_minutes===minutes&&Number.isFinite(w.used_percent)&&w.used_percent>=0&&w.used_percent<=100&&valid(w.resets_at)
    })
    const last=samples.at(-1)
    if(!last){result[name]=null;continue}
    const current=last.limits[key]
    let i=samples.length-1
    while(i>0&&samples[i-1].limits[key].resets_at===current.resets_at&&
      samples[i-1].limits[key].used_percent<=samples[i].limits[key].used_percent)i--
    const first=samples[i]
    const change=first===last?null:round(current.used_percent-first.limits[key].used_percent)
    const used=uncached(delta(first.u,last.u))
    result[name]={from:new Date(first.time).toISOString(),to:new Date(last.time).toISOString(),
      usedPercent:current.used_percent,changePoints:change,resetAt:current.resets_at,
      sessionUncachedInSegment:used,segmentOnly:i>0,
      apparentTokensPerWindow:change>0&&used>0?Math.round(used*100/change):null}
  }
  return result
}
export function benchmark(rows,{tier='flash',monthly=140,capacity}={}){
  const baseline=rows.filter(r=>r.mode==='A')
  const average=group=>group.length&&group.every(r=>r.pass===true&&uncached(r.codex)!==null)
    ?group.reduce((n,r)=>n+uncached(r.codex),0)/group.length:null
  const ref=average(baseline)
  const output={}
  for(const mode of ['A','B','C','D','BCD']){
    const group=rows.filter(r=>mode.includes(r.mode))
    if(!group.length)continue
    const mean=average(group)
    const cost=dsCost(group.flatMap(r=>r.ds),tier)
    output[mode]={tasks:group.length,passed:group.filter(r=>r.pass).length,dsCny:cost,
      avgUncached:round(mean),estimate:ref!==null&&mean!==null?compare(Math.round((ref-mean)*group.length),cost,monthly,capacity):null}
  }
  return output
}
function current(){
  const id=process.env.CODEX_THREAD_ID
  if(!/^[a-f0-9-]{36}$/.test(id??''))throw Error('Provide --rollout PATH')
  const cwd=join(process.env.CODEX_HOME||join(homedir(),'.codex'),'sessions')
  const files=globSync('**/*'+id+'.jsonl',{cwd})
  if(files.length!==1)throw Error('Provide --rollout PATH')
  return join(cwd,files[0])
}
function main(){
  const {values:v}=parseArgs({options:{
    ...Object.fromEntries(['rollout','since','until','bench','tier','monthly','capacity','baseline'].map(k=>[k,{type:'string'}])),
    ds:{type:'string',multiple:true},current:{type:'boolean'}
  }})
  const tier=v.tier??'flash',monthly=Number(v.monthly??140)
  let capacity=v.capacity===undefined||v.capacity==='weekly'?null:Number(v.capacity)
  if(!Object.hasOwn(rates,tier)||!Number.isFinite(monthly)||monthly<=0||capacity!==null&&(!valid(capacity)||!capacity))throw Error('Invalid scenario')
  const report={tier,monthlyCny:monthly,assumedMonthlyUncached:capacity}
  if(v.capacity==='weekly'||v.rollout||v.current||(!v.bench&&!v.ds)){
    const start=v.since?Date.parse(v.since):-Infinity,end=v.until?Date.parse(v.until):Infinity
    if(!(start<=end))throw Error('Invalid time range')
    report.session=windowStats(events(v.rollout??current(),true),start,end)
  }
  if(v.capacity==='weekly'){
    const week=report.session.week
    if(!week?.apparentTokensPerWindow)throw Error('No usable weekly change')
    capacity=Math.round(week.apparentTokensPerWindow*365.25/84)
    report.assumedMonthlyUncached=capacity
    report.warning='Scenario only. Account-wide quota changes include other activity and output. Not a subscription limit.'
  }
  if(v.bench){
    const labels=v.bench.split(',')
    if(new Set(labels).size!==labels.length||labels.some(x=>!/^[a-z0-9-]+$/.test(x)))throw Error('Invalid labels')
    report.benchmark=benchmark(labels.flatMap(x=>events(join('.trial',x,'rows.jsonl'))),{tier,monthly,capacity})
  }
  if(v.ds){
    const ids=new Set()
    const totals=v.ds.map(path=>{
      const rows=events(path)
      const id=rows[0]?.session
      if(!id||ids.has(id))throw Error('Missing or duplicate DS session')
      ids.add(id)
      return rows.at(-1)?.exit?summarize(rows,{}):null
    })
    report.dsTasks=totals.map(row=>({usage:row,dsCny:dsCost([row],tier)}))
    report.dsCny=dsCost(totals,tier)
    if(v.baseline!==undefined){
      const base=Number(v.baseline)
      if(!valid(base)||!valid(report.session?.uncached))throw Error('Need valid baseline and session counters')
      report.estimate=compare(base-report.session.uncached,report.dsCny,monthly,capacity)
    }
  }
  console.log(JSON.stringify(report,null,2))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{main()}catch(e){console.error(e.message);process.exitCode=1}
}
