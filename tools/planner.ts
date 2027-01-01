import type { Level, Point } from '../src/levels.ts'
import { HZ, Key, Sim, type Actor, type Tape } from '../src/sim.ts'

// Finds input tapes by searching over tile centers and time. Every step keeps
// clear of sensors and shutters for SLACK ticks either side, so a person
// playing the same plan has room for error.
const SLACK = 8, WAIT = 10
const moves = [Key.Up, Key.Left, Key.Down, Key.Right]
type Snap = Sim
export type World = { snaps: Snap[]; final: Sim; probe: Sim; cache: Map<string, boolean> }

// Plays the crew, plus an optional opening for the player, and keeps every tick.
export function world(level: Level, tapes: Tape[], prefix: number[] = []): World | undefined {
  const sim = new Sim(level, tapes)
  const snaps: Snap[] = []
  const keep = () => {
    const snap = Object.create(Sim.prototype)
    Object.assign(snap, {
      level, walls: sim.walls, landings: (sim as any).landings, tick: sim.tick,
      guards: sim.guards.map(g => ({ ...g })), cameras: sim.cameras, signals: { ...sim.signals },
    })
    snaps.push(snap)
  }
  keep()
  for (let t = 0; t < sim.duration; t++) {
    sim.step(prefix[t] ?? 0)
    if (sim.status === 'alarm' || sim.status === 'won' || sim.clones.some(c => c.confused)) return
    keep()
    if (t === prefix.length - 1) (sim as any).mark = { ...sim.player }
  }
  return { snaps, final: sim, probe: new Sim(level), cache: new Map() }
}

function safe(w: World, a: Actor, t: number) {
  const key = a.x + ',' + a.z + ',' + t
  const known = w.cache.get(key)
  if (known !== undefined) return known
  const ok = [t - SLACK, t, t + SLACK].every(at => {
    const snap = w.snaps[Math.max(0, Math.min(at, w.snaps.length - 1))]
    return !snap.danger(a)
  })
  w.cache.set(key, ok)
  return ok
}

// A move to the next tile center, obeying belts, teleporters and shutters.
function glide(w: World, from: Actor, t: number, input: number): { at: Actor; ticks: number } | undefined {
  const a = { ...from }
  for (let n = 1; n <= 30; n++) {
    const now = w.snaps[t + n + SLACK]
    if (!now) return
    w.probe.walls = now.walls
    const before = a.x + ',' + a.z
    w.probe.move(a, input)
    if (before === a.x + ',' + a.z) return
    // A shutter must also have been open a moment ago.
    w.probe.walls = w.snaps[Math.max(0, t + n - SLACK)].walls
    const back = { ...a }
    w.probe.walk(back, input)
    if (back.x === a.x && back.z === a.z && Math.hypot(a.x - Math.round(a.x), a.z - Math.round(a.z)) > 0.01) return
    if (n % 3 === 0 && !safe(w, a, t + n)) return
    if (Math.hypot(a.x - Math.round(a.x), a.z - Math.round(a.z)) < 1e-6) {
      a.x = Math.round(a.x); a.z = Math.round(a.z)
      return safe(w, a, t + n) ? { at: a, ticks: n } : undefined
    }
  }
}

type Node = { at: Actor; t: number; input: number; ticks: number; prev?: Node }
export function plan(w: World, from: Actor, start: number, goal: Point, stay = false, limit = w.snaps.length - 20): number[] | undefined {
  const origin: Node = { at: { ...from }, t: start, input: 0, ticks: 0 }
  const buckets: Node[][] = []
  const push = (n: Node) => (buckets[n.t] ??= []).push(n)
  push(origin)
  const seen = new Set<string>()
  for (let t = start; t < Math.max(buckets.length, start + 1) && t < limit; t++) for (const n of buckets[t] ?? []) {
    const key = n.at.x + ',' + n.at.z + ',' + Math.floor(t / 5)
    if (seen.has(key)) continue
    seen.add(key)
    if (n.at.x === goal.x && n.at.z === goal.z && (!stay || lasting(w, n.at, t))) {
      const parts: number[][] = []
      for (let i: Node | undefined = n; i?.prev; i = i.prev) parts.unshift(Array(i.ticks).fill(i.input))
      return parts.flat()
    }
    for (const input of moves) {
      const g = glide(w, n.at, t, input)
      if (g) push({ at: g.at, t: t + g.ticks, input, ticks: g.ticks, prev: n })
    }
    const rest = { ...n.at }
    w.probe.walls = w.snaps[t].walls
    w.probe.move(rest, 0)
    if (rest.x === n.at.x && rest.z === n.at.z && safe(w, n.at, t + 5) && safe(w, n.at, t + WAIT))
      push({ at: n.at, t: t + WAIT, input: 0, ticks: WAIT, prev: n })
  }
}
const lasting = (w: World, a: Actor, t: number) => {
  for (let i = t; i < w.snaps.length; i += 6) if (w.snaps[i].danger(a)) return false
  return true
}
export const playerAt = (w: World) => ({ ...((w.final as any).mark ?? w.final.player) }) as Actor

// Replays tapes in the real game. Returns the crew, or nothing if a run fails.
export function crew(level: Level, inputs: number[][]): Sim | undefined {
  const sim = new Sim(level)
  for (const [i, tape] of inputs.entries()) {
    for (const input of tape) { sim.step(input); if (sim.status !== 'running') break }
    if (sim.clones.some(c => c.confused) || sim.status === 'alarm') return
    if (i === inputs.length - 1) return sim.status === 'won' ? sim : undefined
    sim.end()
    if (!sim.keep()) return
  }
  return sim
}
export const seconds = (ticks: number) => ticks / HZ
