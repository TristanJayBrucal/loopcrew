// Each note specifies an offset, frequency, decay, level and optional pitch glide.
type Note = [ms: number, hz: number, lengthMs: number, level: number, toHz?: number, wave?: OscillatorType]
const cues = {
  click: [[0, 1120, 35, .035, 740], [0, 440, 54, .04, 230]],
  start: [[0, 294, 100, .08], [55, 587, 130, .055]],
  keep: [[0, 440, 130, .08], [60, 659, 180, .065], [115, 880, 245, .05]],
  reset: [[0, 880, 145, .055, 294], [40, 440, 175, .06, 147]],
  door: [[0, 110, 265, .11, 220, 'triangle'], [140, 587, 110, .045]],
  switch: [[0, 392, 70, .07, 330], [50, 784, 125, .055]],
  loot: [[0, 740, 180, .07], [65, 1175, 260, .065], [78, 1760, 240, .025]],
  confused: [[0, 350, 95, .075, 220, 'triangle'], [80, 466, 170, .075, 175, 'triangle']],
  alarm: [[0, 740, 255, .1, 392, 'triangle'], [205, 740, 350, .1, 294, 'triangle']],
  won: [[0, 294, 415, .1], [70, 440, 230, .075], [150, 587, 330, .07],
    [230, 740, 330, .06], [315, 880, 450, .065], [415, 1175, 630, .055]],
  end: [[0, 440, 145, .065], [95, 294, 290, .08]],
  count: [[0, 880, 85, .045]],
} satisfies Record<string, Note[]>

export class Sound {
  enabled = true
  private context?: AudioContext
  private volume?: GainNode

  // Browsers may require a fresh user gesture after a background interruption.
  unlock() {
    if (!this.enabled || typeof AudioContext === 'undefined') return
    try {
      if (!this.context || this.context.state === 'closed') {
        this.context = new AudioContext()
        this.volume = this.context.createGain()
        this.volume.connect(this.context.destination)
      }
      if (this.context.state !== 'running') void this.context.resume().catch(() => {})
    } catch {
      // An unavailable audio device must not interrupt play.
      this.enabled = false
    }
  }

  toggle() {
    this.enabled = !this.enabled
    if (this.enabled) this.unlock()
    if (this.context && this.volume) {
      this.volume.gain.setTargetAtTime(Number(this.enabled), this.context.currentTime, .005)
    }
    return this.enabled
  }

  play(cue: keyof typeof cues) {
    const ctx = this.context
    if (!this.enabled || !ctx || !this.volume || ctx.state !== 'running') return
    const now = ctx.currentTime
    for (const [offset, hz, length, level, glide, wave] of cues[cue]) {
      const start = now + offset / 1000
      const end = start + length / 1000
      const osc = ctx.createOscillator()
      const env = ctx.createGain()
      osc.type = wave ?? 'sine'
      osc.frequency.setValueAtTime(hz, start)
      if (glide) osc.frequency.exponentialRampToValueAtTime(glide, end)
      env.gain.setValueAtTime(0, start)
      env.gain.linearRampToValueAtTime(level, start + .004)
      env.gain.exponentialRampToValueAtTime(.0001, end)
      osc.connect(env).connect(this.volume)
      osc.start(start)
      osc.stop(end)
    }
  }
}
