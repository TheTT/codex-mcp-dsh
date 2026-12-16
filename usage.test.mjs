import test from 'node:test'
import assert from 'node:assert/strict'
import {summarize} from './usage.mjs'
const rates={DSH_INPUT_PER_MILLION:'3',DSH_OUTPUT_PER_MILLION:'15',DSH_CACHE_READ_PER_MILLION:'0.30',DSH_CACHE_WRITE_PER_MILLION:'3.75'}
test('disjoint cached token billing',()=>{
  const usage={inputTokens:1000000,cacheReadTokens:200000,cacheWriteTokens:100000,outputTokens:500000}
  assert.equal(summarize([{usage}],rates).estimatedCost,10.935)
  assert.equal(summarize([{usage}],{}).estimatedCost,undefined)
})
test('legacy records do not imply free cache',()=>{
  const stats=summarize([{usage:{inputTokens:200000,outputTokens:100000}}],rates)
  assert(stats.incomplete)
  assert.equal(stats.estimatedCost,undefined)
})
