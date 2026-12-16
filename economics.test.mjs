import test from 'node:test'
import assert from 'node:assert/strict'
import {benchmark,windowStats,compare,dsCost} from './economics.mjs'
const ds={calls:28,inputTokens:17918,cacheReadTokens:41216,cacheWriteTokens:0,outputTokens:8714}
test('disjoint prices and missing usage',()=>{
  assert.equal(dsCost([ds]),0.05359832)
  assert.equal(dsCost([ds],'high'),0.2044524)
  for(const row of [null,{...ds,calls:0},{...ds,incomplete:true},{...ds,cacheWriteTokens:1},{...ds,inputTokens:-1}])assert.equal(dsCost([row]),null)
  assert.equal(compare(9043,dsCost([ds]),140,10000000).netValueCny,0.07300368)
  assert.equal(compare(9043,dsCost([ds])).breakEvenMonthlyTokens,23620516)
  assert.equal(compare(9043,dsCost([ds])).netValueCny,null)
})
const point=(n,p,reset=100)=>({timestamp:new Date(n*1000).toISOString(),type:'event_msg',payload:{
  type:'token_count',info:{total_token_usage:{input_tokens:n*100,cached_input_tokens:n*20,output_tokens:n}},
  rate_limits:{limit_id:'codex',primary:{used_percent:p,window_minutes:300,resets_at:reset},
    secondary:{used_percent:n,window_minutes:10080,resets_at:9999}}
}})
test('resets, unchanged percentage and absent baseline are not savings',()=>{
 const data=[point(1,90),point(2,99),point(3,0,200),point(4,2,200)]
 const report=windowStats(data,2000)
 assert.equal(report.uncached,240)
 assert.equal(report.fiveHours.changePoints,2)
 assert.equal(report.fiveHours.sessionUncachedInSegment,80)
 assert.equal(report.fiveHours.segmentOnly,true)
 assert.equal(report.week.changePoints,3)
 assert.equal(windowStats(data,0).tokens,null)
 assert.equal(windowStats([point(1,10),point(2,10)]).fiveHours.apparentTokensPerWindow,null)
 assert.equal(windowStats(data,2000,3000).fiveHours.changePoints,null)
})
test('compare equal work counts, avoid credit for failed tasks',()=>{
 const row=(mode,count)=>({mode,pass:true,codex:{input_tokens:count,cached_input_tokens:1},ds:mode==='A'?[]:[ds]})
 const a=row('A',100),b=row('B',80)
 assert.equal(benchmark([a,b,b]).BCD.estimate.savedUncached,40)
 assert.equal(benchmark([a,{...b,pass:false}]).BCD.estimate,null)
 assert.equal(benchmark([b]).B.estimate,null)
})
