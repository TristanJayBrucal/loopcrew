// An original score in D minor, synthesized note by note. A 16th-note sequencer
// plays an eight-bar progression and adds orchestral layers as the heist heats up.
export type Mood = {
  state: 'ready' | 'running' | 'paused' | 'over'
  level: number
  progress: number
  // Real seconds until the loop closes, after fast-forward.
  left: number
  speed: number
  loot: boolean
  alert: boolean
}
export type Ending = 'won' | 'alarm' | 'end'

type Chord = { bass: number; tones: number[]; brass: number[] }
const Dm: Chord = { bass: 38, tones: [62, 65, 69, 74, 77], brass: [50, 57, 62, 65] }
const Bb: Chord = { bass: 34, tones: [62, 65, 70, 74, 77], brass: [46, 53, 58, 65] }
const Gm: Chord = { bass: 31, tones: [62, 67, 70, 74, 79], brass: [43, 50, 58, 62] }
const Eb: Chord = { bass: 39, tones: [63, 67, 70, 75, 79], brass: [51, 55, 58, 63] }
const Cdim: Chord = { bass: 37, tones: [61, 64, 67, 70, 76], brass: [49, 55, 58, 64] }
const A: Chord = { bass: 33, tones: [61, 64, 69, 73, 76], brass: [45, 52, 57, 61] }
const bars = [Dm, Dm, Bb, Bb, Gm, Eb, Cdim, A]

// Horn theme: [midi, first 16th, length in 16ths] for each bar.
const theme = [
  [[62, 0, 6], [65, 6, 6], [64, 12, 4]], [[69, 0, 12], [68, 12, 4]],
  [[70, 0, 6], [69, 6, 6], [65, 12, 4]], [[67, 0, 8], [65, 8, 8]],
  [[67, 0, 6], [70, 6, 6], [69, 12, 4]], [[75, 0, 12], [74, 12, 4]],
  [[73, 0, 8], [70, 8, 8]], [[69, 0, 8], [73, 8, 8]],
]
// Each heist has its own string figure. Digits index the chord tones.
const figures = [
  '0010201030201020', '0210321002103210', '0120123012012310', '0302030203120321', '0123210432101234',
].map(s => [...s].map(Number))
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
const LOOKAHEAD = 0.2

export class Score {
  private ctx: BaseAudioContext
  private tone: BiquadFilterNode
  private reverb: ConvolverNode
  // Layers that stop dead when a loop ends, separate from stingers and the ready bed.
  private chase: GainNode
  private bed: GainNode
  private hits: GainNode
  private noise: AudioBuffer
  private riser?: { gain: GainNode; sources: AudioScheduledSourceNode[] }
  private step = 0
  private next = 0
  private quietUntil = 0
  private state: Mood['state'] = 'ready'
  private alert = false
  private beats: number[] = []

  constructor(ctx: BaseAudioContext, out: AudioNode) {
    this.ctx = ctx
    this.tone = ctx.createBiquadFilter()
    this.tone.type = 'lowpass'
    this.tone.frequency.value = 16000
    this.tone.Q.value = 0.4
    this.tone.connect(out)

    const seconds = 1.7, length = Math.ceil(ctx.sampleRate * seconds)
    const room = ctx.createBuffer(2, length, ctx.sampleRate)
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const hiss = this.noise.getChannelData(0)
    for (let i = 0; i < hiss.length; i++) hiss[i] = Math.random() * 2 - 1
    for (let c = 0; c < 2; c++) {
      const data = room.getChannelData(c)
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3.2
    }
    const reverb = ctx.createConvolver(), wet = ctx.createGain()
    reverb.buffer = room
    wet.gain.value = 0.22
    reverb.connect(wet).connect(this.tone)
    this.reverb = reverb
    this.chase = this.bus()
    this.bed = this.bus()
    this.hits = this.bus()
  }

  private bus() {
    const g = this.ctx.createGain()
    g.connect(this.tone)
    g.connect(this.reverb)
    return g
  }

  // 0 on a strong beat, rising to 1 by the next. Lights follow it.
  phase(now: number) {
    while (this.beats.length > 2 && this.beats[1] <= now) this.beats.shift()
    const [from, to] = this.beats
    return from === undefined || to === undefined || now < from || now > to + 0.1 ? undefined
      : Math.min(1, (now - from) / (to - from))
  }

  update(mood: Mood, now: number) {
    if (mood.state !== this.state) this.change(mood.state, now)
    if (this.next < now) this.next = now + 0.04
    const running = mood.state === 'running'
    const final = running && mood.left <= 5
    if (final && !this.riser) this.rise(now, Math.max(0.3, mood.left))
    if (!final && this.riser && mood.state !== 'paused') this.dropRiser(now)
    if (running && mood.alert && !this.alert) this.stab(now)
    this.alert = mood.alert
    const heat = !running ? 0 : final ? 4 : mood.loot || mood.alert || mood.left <= 8 ? 3
      : mood.progress > 0.3 ? 2 : 1
    const tempo = 148 + Math.min(20, mood.level * 2) + (final ? 8 : 0) + (running ? [0, 0, 6, 0, 12][mood.speed] ?? 0 : 0)
    const length = 15 / tempo
    while (this.next < now + LOOKAHEAD) {
      if (this.step % 8 === 0) {
        this.beats.push(this.next)
        if (this.beats.length > 8) this.beats.shift()
      }
      if (this.next >= this.quietUntil) this.play(this.step, this.next, length, heat, mood.level)
      this.next += length
      this.step = (this.step + 1) % 128
    }
  }

  finish(kind: Ending, now: number) {
    this.change('over', now)
    this.dropRiser(now)
    if (kind === 'won') {
      // The minor key finally resolves: Bb, C, then a full D major chord.
      const chords: [number, number, number[]][] = [
        [0, 0.24, [46, 58, 62, 65, 70]], [0.26, 0.24, [48, 60, 64, 67, 72]], [0.52, 2.4, [38, 50, 57, 62, 66, 74]],
      ]
      for (const [at, length, notes] of chords) {
        for (const n of notes) this.brass(this.hits, now + at, n, length, 0.05, 2600)
        this.drum(this.hits, now + at, 0.5)
      }
      this.crash(now + 0.52, 0.11, 1.8)
      this.quietUntil = now + 2.9
    } else if (kind === 'alarm') {
      // A low cluster with a falling tail, as if the tape were pulled.
      for (const n of [26, 38, 39, 45, 51]) this.brass(this.hits, now, n, 1.6, 0.075, 1900, 0.84)
      this.drum(this.hits, now, 0.75)
      this.crash(now, 0.1, 1.2)
      this.quietUntil = now + 1.8
    } else {
      this.brass(this.hits, now, 38, 0.9, 0.09, 700)
      this.brass(this.hits, now, 33, 0.9, 0.08, 500)
      this.drum(this.hits, now, 0.55)
      this.quietUntil = now + 0.9
    }
  }

  private change(state: Mood['state'], now: number) {
    const paused = state === 'paused', running = state === 'running'
    this.tone.frequency.setTargetAtTime(paused ? 420 : 16000, now, 0.07)
    this.chase.gain.setTargetAtTime(running ? 1 : paused ? 0.35 : 0, now, running ? 0.005 : 0.05)
    this.riser?.gain.gain.setTargetAtTime(paused ? 0 : 1, now, 0.05)
    if (running && this.state !== 'paused') {
      // Every loop starts on a downbeat with a hit.
      this.step = 0
      this.next = now + 0.03
      this.beats = []
      this.quietUntil = 0
      // Cut off any stinger still ringing from the last loop.
      this.hits.gain.setTargetAtTime(0, now, 0.03)
      this.hits = this.bus()
      this.drum(this.hits, now + 0.03, 0.2)
      this.brass(this.hits, now + 0.03, 50, 0.5, 0.07, 1400)
    }
    this.state = state
  }

  private play(step: number, t: number, s: number, heat: number, level: number) {
    const bar = Math.floor(step / 16), n = step % 16, chord = bars[bar]
    // The clock never stops, even before the loop starts.
    if (n % 4 === 0 || (heat > 2 && n % 2 === 0)) this.tick(t, n % 8 ? 1750 : 2300, n % 4 ? 0.035 : 0.07)
    if (!heat) {
      if (n === 0) {
        this.pad(t, chord.bass + 12, s * 16, 0.05)
        this.pad(t, chord.tones[bar % 2 ? 1 : 2], s * 16, 0.018)
      }
      if (n === 0 || n === 3) this.drum(this.bed, t, n ? 0.16 : 0.25)
      if (n % 4 === 2) this.string(this.bed, t, chord.tones[figures[level % 5][n]], s * 1.2, 0.022, 900)
      return
    }
    // Spiccato strings drive every 16th, accented 3+3+2.
    const accent = n % 8 === 0 || n % 8 === 3 || n % 8 === 6
    const tone = chord.tones[figures[level % 5][n]]
    this.string(this.chase, t, tone, s * 0.95, accent ? 0.115 : 0.06, accent ? 3400 : 1900, n % 2 ? 0.3 : -0.3)
    if (heat > 2) this.string(this.chase, t, tone + 12, s * 0.7, accent ? 0.046 : 0.024, 5200, n % 2 ? -0.5 : 0.5)
    // Cellos and basses pulse in eighths and jump the octave on accents.
    if (n % 2 === 0) this.bass(t, chord.bass + (n === 6 || n === 14 ? 12 : 0), s * 1.7, n % 8 ? 0.11 : 0.16)
    // Taikos thicken with each stage.
    if (n === 0 || n === 6) this.drum(this.chase, t, n ? 0.42 : 0.6)
    if (heat > 1) {
      if (n === 10 || n === 11) this.drum(this.chase, t, 0.34)
      if (n === 4 || n === 12) this.snap(t, 0.13)
      if (n % 2) this.hat(t, 0.03)
      for (const [midi, from, length] of theme[bar])
        if (n === from) this.brass(this.chase, t, midi - 12, length * s * 0.95, 0.048, 1300)
    }
    if (heat > 2) {
      if (n === 0 || n === 3 || n === 6) for (const m of chord.brass) this.brass(this.chase, t, m, s * 1.5, 0.026, 2300)
      if (n === 8 || n === 14) this.drum(this.chase, t, 0.4)
    }
    if (heat > 3) {
      // Trembling half steps and a snare roll for the last seconds.
      this.string(this.chase, t, n % 2 ? 87 : 86, s * 0.8, 0.02, 6000)
      this.snap(t, 0.035 + 0.05 * n / 16)
    }
  }

  private envelope(out: AudioNode, t: number, level: number, attack: number, length: number, pan = 0) {
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(level, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack + 0.02, length))
    if (pan) {
      const p = this.ctx.createStereoPanner()
      p.pan.value = pan
      g.connect(p).connect(out)
    } else g.connect(out)
    return g
  }
  private osc(type: OscillatorType, f: number, t: number, length: number, out: AudioNode, detune = 0) {
    const o = this.ctx.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(f, t)
    o.detune.value = detune
    o.connect(out)
    o.start(t)
    o.stop(t + length + 0.03)
    return o
  }
  private filter(type: BiquadFilterType, f: number, t: number, out: AudioNode, q = 0.7) {
    const b = this.ctx.createBiquadFilter()
    b.type = type
    b.frequency.setValueAtTime(f, t)
    b.Q.value = q
    b.connect(out)
    return b
  }
  private hiss(t: number, length: number, out: AudioNode) {
    const n = this.ctx.createBufferSource()
    n.buffer = this.noise
    n.loop = true
    n.connect(out)
    n.start(t, Math.random() * 0.9)
    n.stop(t + length + 0.03)
    return n
  }

  private string(out: AudioNode, t: number, midi: number, length: number, level: number, bright: number, pan = 0) {
    const g = this.envelope(out, t, level, 0.007, length, pan)
    const f = this.filter('lowpass', bright, t, g, 1.1)
    f.frequency.exponentialRampToValueAtTime(bright * 0.3, t + length)
    this.osc('sawtooth', hz(midi), t, length, f, -7)
    this.osc('sawtooth', hz(midi), t, length, f, 8)
  }
  private bass(t: number, midi: number, length: number, level: number) {
    const g = this.envelope(this.chase, t, level, 0.006, length)
    const f = this.filter('lowpass', 950, t, g, 2)
    f.frequency.exponentialRampToValueAtTime(190, t + length)
    this.osc('sawtooth', hz(midi), t, length, f)
    this.osc('square', hz(midi), t, length, f, 6)
  }
  private brass(out: AudioNode, t: number, midi: number, length: number, level: number, bright: number, fall = 1) {
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(level, t + 0.035)
    g.gain.setTargetAtTime(level * 0.7, t + 0.05, 0.12)
    g.gain.setTargetAtTime(0, t + length * 0.75, length * 0.09)
    g.connect(out)
    const f = this.filter('lowpass', 260, t, g, 1)
    f.frequency.exponentialRampToValueAtTime(bright, t + Math.min(0.09, length * 0.4))
    f.frequency.exponentialRampToValueAtTime(Math.max(260, bright * 0.45), t + length)
    for (const cents of [-9, 0, 10]) {
      const o = this.osc('sawtooth', hz(midi), t, length * 1.25, f, cents)
      if (fall !== 1) o.frequency.exponentialRampToValueAtTime(hz(midi) * fall, t + length)
    }
  }
  private pad(t: number, midi: number, length: number, level: number) {
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(level, t + length * 0.35)
    g.gain.linearRampToValueAtTime(0, t + length * 1.2)
    g.connect(this.bed)
    const f = this.filter('lowpass', 620, t, g)
    this.osc('sawtooth', hz(midi), t, length * 1.2, f, -8)
    this.osc('sawtooth', hz(midi), t, length * 1.2, f, 7)
  }
  private drum(out: AudioNode, t: number, level: number) {
    const g = this.envelope(out, t, level, 0.003, 0.34)
    const o = this.osc('sine', 128, t, 0.34, g)
    o.frequency.exponentialRampToValueAtTime(46, t + 0.13)
    const skin = this.envelope(out, t, level * 0.35, 0.002, 0.07)
    this.hiss(t, 0.07, this.filter('lowpass', 900, t, skin))
  }
  private snap(t: number, level: number) {
    const g = this.envelope(this.chase, t, level, 0.002, 0.11)
    this.hiss(t, 0.11, this.filter('bandpass', 1900, t, g, 0.6))
  }
  private hat(t: number, level: number) {
    const g = this.envelope(this.chase, t, level, 0.001, 0.04, 0.35)
    this.hiss(t, 0.04, this.filter('highpass', 7500, t, g))
  }
  private tick(t: number, f: number, level: number) {
    const g = this.envelope(this.bed, t, level, 0.001, 0.035, -0.2)
    this.osc('triangle', f, t, 0.035, g)
  }
  private crash(t: number, level: number, length: number) {
    const g = this.envelope(this.hits, t, level, 0.004, length)
    this.hiss(t, length, this.filter('highpass', 3800, t, g))
  }
  private stab(t: number) {
    for (const n of [50, 51, 57, 63]) this.brass(this.hits, t, n, 0.45, 0.05, 3000)
    this.drum(this.hits, t, 0.5)
  }
  private rise(t: number, length: number) {
    const gain = this.ctx.createGain()
    gain.connect(this.hits)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.001, t)
    g.gain.exponentialRampToValueAtTime(0.075, t + length)
    g.gain.setTargetAtTime(0, t + length, 0.05)
    g.connect(gain)
    const f = this.filter('bandpass', 500, t, g, 1.6)
    f.frequency.exponentialRampToValueAtTime(5200, t + length)
    const sources: AudioScheduledSourceNode[] = [this.hiss(t, length + 0.3, f)]
    for (const midi of [50, 57]) {
      const o = this.osc('sawtooth', hz(midi), t, length + 0.3, f)
      o.frequency.exponentialRampToValueAtTime(hz(midi + 24), t + length)
      sources.push(o)
    }
    this.riser = { gain, sources }
  }
  private dropRiser(now: number) {
    if (!this.riser) return
    this.riser.gain.gain.setTargetAtTime(0, now, 0.03)
    for (const s of this.riser.sources) s.stop(now + 0.25)
    this.riser = undefined
  }
}
