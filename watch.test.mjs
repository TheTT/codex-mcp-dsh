import test from 'node:test'
import assert from 'node:assert/strict'
import { Watch } from './watch.mjs'

for (const [name, steps, expected] of [
  ['before guide', [89999], []],
  ['guide', [90000], ['guide']],
  ['once', [90000, 95000], ['guide']],
  ['stream continues', [80000,'reasoning',90000], ['guide']],
  ['tool', [80000,'tool',160000], []],
  ['approval', [80000,'approval',160000], []],
  ['output', [80000,'output',160000], []],
  ['reset', [80000,'tool',90000,'reasoning',179999], []],
  ['late poll', [155000], ['checkpoint-stop']],
  ['stop once', [90000,150000,'output',300000], ['guide','checkpoint-stop']]
]) test(name, () => {
  const w = new Watch()
  let now = 0
  w.set('reasoning', now)
  const actions = []
  for (const step of steps) {
    if (typeof step === 'string') w.set(step, now)
    else actions.push(w.tick(now = step))
  }
  assert.deepEqual(actions.filter(Boolean), expected)
})

for(const guide of ['missing agent','failed','queued','uncertain']) {
  test('guide receipt '+guide,()=>{
    const w=new Watch()
    w.set('reasoning',0)
    assert.equal(w.tick(90000),'guide')
    w.receipt({guide:'failed',segment:-1,attempt:1})
    assert.equal(w.tick(95000),undefined)
    w.receipt({guide,segment:0,attempt:1})
    const retry=['missing agent','failed'].includes(guide)
    assert.equal(w.tick(100000),retry?'guide':undefined)
    if(retry) w.receipt({guide:'failed',segment:0,attempt:2})
    assert.equal(w.tick(145000),undefined)
    assert.equal(w.tick(150000),'checkpoint-stop')
  })
}
