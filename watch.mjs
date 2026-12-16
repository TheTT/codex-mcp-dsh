export class Watch {
  phase = 'starting'
  expired(now=performance.now()) {
    return this.phase==='reasoning' && now-this.start>=150000
  }
  set(phase, now = performance.now()) {
    if (this.phase === phase || this.phase === 'stopping') return
    this.phase = phase
    this.start = now
    this.attempts = 0
    this.pending = false
  }
  receipt({guide,segment,attempt}) {
    if(this.phase!=='reasoning' || segment!==this.start || attempt!==this.attempts) return
    if(guide==='failed'||guide==='missing agent') this.pending=false
  }
  tick(now = performance.now()) {
    if (this.phase !== 'reasoning') return
    const elapsed = now - this.start
    if (this.expired(now)) {
      this.set('stopping', now)
      return 'checkpoint-stop'
    }
    if (elapsed >= 90000 && !this.pending && this.attempts<2) {
      this.pending = true
      this.attempts++
      return 'guide'
    }
  }
}
