const fields={inputTokens:'INPUT',outputTokens:'OUTPUT',cacheReadTokens:'CACHE_READ',cacheWriteTokens:'CACHE_WRITE'}
export function summarize(events,env=process.env) {
  const totals={calls:0,inputTokens:0,outputTokens:0,cacheReadTokens:0,cacheWriteTokens:0}
  for(const {usage} of events) if(usage) {
    totals.calls++
    for(const key in fields) {
      if(!Number.isSafeInteger(usage[key]) || usage[key]<0) totals.incomplete=true
      else totals[key]+=usage[key]
    }
  }
  if(!totals.calls || totals.incomplete) return totals
  let cost=0
  for(const [key,name] of Object.entries(fields)) {
    if(!totals[key]) continue
    const price=env['DSH_'+name+'_PER_MILLION']
    if(!price?.trim() || !Number.isFinite(+price) || +price<0) return totals
    cost+=totals[key]*Number(price)
  }
  totals.estimatedCost=cost/1e6
  return totals
}
