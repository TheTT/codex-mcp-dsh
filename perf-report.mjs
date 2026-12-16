import {readFileSync} from 'node:fs'
for(const label of process.argv.slice(2)){
 const rows=readFileSync('.trial/'+label+'/samples.jsonl','utf8').trim().split('\n').map(JSON.parse)
 for(const row of rows)if(row.usage&&!row.init){
   const events=readFileSync('.trial/'+label+'/task-'+row.id+'.jsonl','utf8').trim().split('\n').map(JSON.parse)
   const at=phases=>events.find(e=>phases.includes(e.phase))?.time-events[0].time
   row.init=at(['initialized'])
   row.first=at(['reasoning','tool','output'])
   row.tool=at(['tool'])
   row.exit=events.at(-1).time-events.findLast(e=>e.phase==='output')?.time
 }
 const live=rows.filter(r=>r.usage)
 for(const group of [live.slice(0,1),live.slice(1)])if(group.length){
   const x=group.map(r=>r.ms).sort((a,b)=>a-b)
   console.log('n, median, min, max, init median',x.length,x[Math.floor(x.length/2)],x[0],x.at(-1),group.map(r=>r.init).sort((a,b)=>a-b)[Math.floor(x.length/2)])
 }
 for(const k of [0,1,2,'all'])for(const mode of k==='all'?['DS']:['A','B','C']){
   const a=rows.filter(r=>k==='all'?r.mode!=='A':r.k===k&&r.mode===mode)
   const stats=f=>{
     const x=a.map(f).filter(Number.isFinite).sort((a,b)=>a-b)
     if(!x.length)return "N/A"
     return [x[Math.floor((x.length-1)/2)]/2+x[Math.floor(x.length/2)]/2,x[0],x.at(-1)].map(n=>+n.toFixed(2)).join('/')
   }
   console.log(label,k,mode,stats(r=>r.ms),a.filter(r=>r.pass).length,a.reduce((s,r)=>s+r.rework,0))
   if(k==='all'){
     for(const key of ['init','first','tool','exit','approval','accept','bytes','overlap'])console.log(key,stats(r=>r[key]))
     for(const key of Object.keys(a[0].usage))console.log(key,a.reduce((s,r)=>s+r.usage[key],0))
     console.log('first',stats(r=>r.firstUsage.inputTokens+r.firstUsage.cacheReadTokens),'total',a.reduce((s,r)=>s+r.ms,0))
   }
 }
}
