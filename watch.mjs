export class Watch {
  phase = 'starting'
  set(phase, now = performance.now()) {
    if (this.phase === phase || this.phase === 'stopping') return
    this.phase = phase
    this.start = now
    this.guided = false
  }
  tick(now = performance.now()) {
    if (this.phase !== 'reasoning') return
    const elapsed = now - this.start
    if (elapsed >= 150000) {
      this.set('stopping', now)
      return 'checkpoint-stop'
    }
    if (elapsed >= 90000 && !this.guided) {
      this.guided = true
      return 'guide'
    }
  }
}
