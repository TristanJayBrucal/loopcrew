import { HEIGHT, edges, elevation, type Level, type Panel, type Point, type Post, type Sensor } from './levels.ts'

export const HZ = 60
export const LIMIT = 5
export const Key = { Up: 1, Down: 2, Left: 4, Right: 8, Act: 16 }
const radius = 0.22
export type Frame = Point & { input: number; result: string }
export type Tape = readonly Frame[]
export type Actor = Point & {
  id: number; dx: number; dz: number; confused: boolean; stoppedAt: number; moving: boolean; warped: boolean
}
type Guard = Post & { route: Point[]; until: number; returning: boolean; leg: number; home: Sensor }
type Bounds = { x0: number; z0: number; x1: number; z1: number }
type Noise = Point & { tick: number; source: number }
type Status = 'running' | 'alarm' | 'won' | 'ended'

const round = (v: number) => Math.round(v * 1e6) / 1e6
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
const actor = (at: Point, id: number): Actor =>
  ({ ...at, id, dx: 0.3, dz: 1, confused: false, stoppedAt: -1, moving: false, warped: false })

// Slab intersections are shared by the sight test and the rendered cone.
function clip(p: Point, dx: number, dz: number, max: number, b: Bounds) {
  let near = 0, far = max
  if (dx === 0) {
    if (p.x < b.x0 || p.x > b.x1) return max
  } else {
    const a = (b.x0 - p.x) / dx, c = (b.x1 - p.x) / dx
    near = Math.max(near, Math.min(a, c))
    far = Math.min(far, Math.max(a, c))
  }
  if (dz === 0) {
    if (p.z < b.z0 || p.z > b.z1) return max
  } else {
    const a = (b.z0 - p.z) / dz, c = (b.z1 - p.z) / dz
    near = Math.max(near, Math.min(a, c))
    far = Math.min(far, Math.max(a, c))
  }
  return near <= far ? near : max
}

function canStand(p: Point, walls: Bounds[]) {
  return walls.every(b => p.x <= b.x0 - radius || p.x >= b.x1 + radius ||
    p.z <= b.z0 - radius || p.z >= b.z1 + radius)
}

function route(from: Point, target: Point, walls: Bounds[]): Point[] {
  // Flood fill to the closest reachable point, including for off-grid sounds.
  type Node = Point & { prev?: Node }
  const start = { x: Math.round(from.x), z: Math.round(from.z) }
  const queue: Node[] = [start]
  const seen = new Set([start.x + ',' + start.z])
  let best: Node = start
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i]
    if (distance(cur, target) < distance(best, target)) best = cur
    if (distance(best, target) < 0.5) break
    for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const step = { x: cur.x + dx, z: cur.z + dz, prev: cur }
      const k = step.x + ',' + step.z
      // The midpoint catches railings, which are thinner than a tile.
      if (seen.has(k) || !canStand(step, walls) ||
        !canStand({ x: cur.x + dx / 2, z: cur.z + dz / 2 }, walls)) continue
      seen.add(k)
      queue.push(step)
    }
  }
  const result: Point[] = []
  for (let n: Node | undefined = best; n; n = n.prev) result.unshift({ x: n.x, z: n.z })
  if (distance(from, start) < 0.001) result.shift()
  return result
}

export class Sim {
  readonly level: Level
  readonly duration: number
  readonly tapes: Tape[]
  private readonly blocks: Bounds[] = []
  private readonly landings: Bounds[] = []
  walls: Bounds[] = []
  tick = 0
  status: Status = 'running'
  reason = ''
  player!: Actor
  clones: Actor[] = []
  guards: Guard[] = []
  cameras: Sensor[] = []
  record: Frame[] = []
  signals: Record<string, number> = {}
  noises: Noise[] = []
  carrier: number | null = null

  constructor(level: Level, tapes: Tape[] = []) {
    this.level = level
    this.duration = (level.seconds ?? 20) * HZ
    this.tapes = tapes.slice(0, LIMIT)
    const w = level.tiles[0].length, h = level.tiles.length
    this.blocks.push(
      { x0: -2, x1: -0.5, z0: -2, z1: h + 1 },
      { x0: w - 0.5, x1: w + 1, z0: -2, z1: h + 1 },
      { x0: -2, x1: w + 1, z0: -2, z1: -0.5 },
      { x0: -2, x1: w + 1, z0: h - 0.5, z1: h + 1 },
    )
    level.tiles.forEach((row, z) => [...row].forEach((t, x) => {
      if (t !== '.') this.blocks.push({ x0: x - 0.5, x1: x + 0.5, z0: z - 0.5, z1: z + 0.5 })
    }))
    // Railings stop runners at the edge of the upper floor. Both ends of a
    // staircase only stop sight, so each floor is watched separately.
    for (const e of edges(level)) (e.open ? this.landings : this.blocks).push(e)
    this.retry()
  }

  retry() {
    this.tick = 0
    this.status = 'running'
    this.reason = ''
    this.player = actor(this.level.start, 0)
    this.clones = this.tapes.map((_, i) => actor(this.level.start, i + 1))
    this.guards = this.level.guards.map(g => ({ ...g, route: [], until: -1, returning: false, leg: 0, home: g }))
    this.aim()
    this.carrier = null
    this.signals = {}
    this.noises = []
    this.record = []
    this.updateDoors()
  }

  restart() { this.tapes.length = 0; this.retry() }
  keep() {
    if (!this.record.length || this.status === 'running' || this.status === 'won' ||
        this.tapes.length >= LIMIT) return false
    this.tapes.push(this.record)
    this.retry()
    return true
  }
  remove(index: number) {
    if (!Number.isInteger(index) || index < 0 || index >= this.tapes.length) return
    this.tapes.splice(index, 1)
    this.retry()
  }
  end() {
    if (this.status !== 'running') return
    this.status = 'ended'
    this.reason = this.tick === this.duration ? 'Time expired' : 'Loop ended'
  }

  active(id: string) { return (this.signals[id] ?? 0) > this.tick }
  get actors() { return [...this.clones, this.player] }

  private updateDoors() {
    for (const pad of this.level.pads) {
      this.signals[pad.id] = this.actors.some(a => distance(a, pad) <= 0.56) ? Infinity : 0
    }
    this.walls = this.blocks.slice()
    for (const door of this.level.doors) {
      if (!door.needs.every(id => this.active(id))) {
        this.walls.push(door.across
          ? { x0: door.x - 0.5, x1: door.x + door.size - 0.5, z0: door.z - 0.28, z1: door.z + 0.28 }
          : { x0: door.x - 0.28, x1: door.x + 0.28, z0: door.z - 0.5, z1: door.z + door.size - 0.5 })
      }
    }
  }

  // Cameras swing at a steady speed, so every loop sees the same sweep.
  private aim() {
    this.cameras = this.level.cameras.map(c => {
      if (!c.sweep) return c
      const phase = this.tick / (c.sweep.period * HZ) % 1
      const swing = (phase < 0.25 ? phase * 4 : phase < 0.75 ? 2 - phase * 4 : phase * 4 - 4) / 2
      const angle = Math.atan2(c.dz, c.dx) + c.sweep.arc * swing * Math.PI / 180
      return { ...c, dx: round(Math.cos(angle)), dz: round(Math.sin(angle)) }
    })
  }

  sightRange(p: Point, dx: number, dz: number, range: number) {
    for (const b of this.walls) range = clip(p, dx, dz, range, b)
    for (const b of this.landings) range = clip(p, dx, dz, range, b)
    return range
  }
  private sees(g: Sensor, a: Actor) {
    const d = distance(a, g)
    if (d < 0.38) return true
    if (d > g.range) return false
    const dx = (a.x - g.x) / d, dz = (a.z - g.z) / d
    return dx * g.dx + dz * g.dz >= Math.cos(g.angle * Math.PI / 360)
      && this.sightRange(g, dx, dz, d) >= d
  }

  private noise(p: Point, source: number, duration: number) {
    this.noises.push({ x: p.x, z: p.z, tick: this.tick, source })
    const upstairs = (at: Point) => elevation(this.level, at) >= HEIGHT / 2
    for (const guard of this.guards) {
      // Sound does not carry between floors.
      if (upstairs(guard) !== upstairs(p)) continue
      // A patrolling guard goes back to where the noise reached them.
      if (guard.until < 0 && guard.patrol)
        guard.home = { ...guard, x: Math.round(guard.x), z: Math.round(guard.z) }
      guard.until = this.tick + Math.round(duration * HZ)
      guard.returning = false
      guard.route = route(guard, p, this.walls)
    }
  }
  private patrol(g: Guard) {
    const next = g.patrol![(g.leg + 1) % g.patrol!.length]
    const d = distance(g, next), step = Math.min(0.025, d)
    if (d > 0) {
      g.dx = round((next.x - g.x) / d)
      g.dz = round((next.z - g.z) / d)
      g.x = round(g.x + g.dx * step)
      g.z = round(g.z + g.dz * step)
    }
    if (d <= 0.025) g.leg = (g.leg + 1) % g.patrol!.length
  }
  private investigate(g: Guard) {
    const home = g.home
    if (g.until < 0) { if (g.patrol) this.patrol(g); return }
    if (!g.returning && this.tick >= g.until) {
      g.returning = true
      g.route = route(g, home, this.walls)
    }
    const next = g.route[0]
    if (!next) {
      if (g.returning) {
        if (distance(g, home) > 0.01) {
          if (this.tick % 15 === 0) g.route = route(g, home, this.walls)
          return
        }
        g.until = -1
        g.dx = home.dx
        g.dz = home.dz
      }
      return
    }
    const d = distance(g, next)
    g.dx = (next.x - g.x) / d
    g.dz = (next.z - g.z) / d
    const pos = { x: round(g.x + g.dx * Math.min(0.035, d)), z: round(g.z + g.dz * Math.min(0.035, d)) }
    if (!canStand(pos, this.walls)) { g.route = []; return }
    g.x = pos.x
    g.z = pos.z
    if (d <= 0.035) g.route.shift()
  }

  target(a: Actor = this.player): Panel | 'loot' | undefined {
    const close = (p: Point) => distance(p, a) <= 0.88 &&
      this.sightRange(a, p.x - a.x, p.z - a.z, 1) >= 1
    if (this.carrier === null && close(this.level.loot)) return 'loot'
    return this.level.panels.find(close)
  }
  private interact(a: Actor) {
    const p = this.target(a)
    if (!p) return 'miss'
    if (p === 'loot') {
      this.carrier = a.id
      return 'loot'
    }
    if (this.active(p.id)) return 'busy:' + p.id
    this.signals[p.id] = p.duration ? this.tick + Math.round(p.duration * HZ) : Infinity
    if (p.noiseAt) this.noise(p.noiseAt, a.id, p.duration ?? 3)
    return p.id
  }

  // Belts carry runners whether or not they walk.
  private carry(a: Actor) {
    const belt = this.level.belts?.find(b => {
      // The upstream edge is not part of the belt, so steps stay on the grid.
      const along = (a.x - b.x) * b.dx + (a.z - b.z) * b.dz, side = (a.x - b.x) * b.dz + (a.z - b.z) * b.dx
      return along > -0.5 && along <= 0.5 && Math.abs(side) <= 0.5
    })
    if (!belt) return
    const to = { x: round(a.x + belt.dx * 0.05), z: round(a.z + belt.dz * 0.05) }
    if (canStand(to, this.walls)) Object.assign(a, to)
  }
  // Teleporters keep the runner's offset from the center, so walking stays smooth.
  private warp(a: Actor) {
    let near = false
    for (const [from, to] of this.level.ports ?? []) for (const [p, q] of [[from, to], [to, from]]) {
      const d = distance(a, p)
      if (d <= 0.6) near = true
      if (d > 0.35 || a.warped) continue
      a.x = round(a.x - p.x + q.x)
      a.z = round(a.z - p.z + q.z)
      a.warped = true
      return
    }
    if (!near) a.warped = false
  }

  move(a: Actor, input: number) {
    this.walk(a, input)
    this.carry(a)
    this.warp(a)
  }
  walk(a: Actor, input: number) {
    const dx = +!!(input & Key.Right) - +!!(input & Key.Left)
    const dz = +!!(input & Key.Down) - +!!(input & Key.Up)
    a.moving = false
    if (!dx && !dz) return
    a.dx = dx
    a.dz = dz
    const speed = dx && dz ? 0.05 * Math.SQRT1_2 : 0.05
    for (const axis of ['x', 'z'] as const) {
      const v = axis === 'x' ? dx : dz
      if (!v) continue
      const before = a[axis]
      a[axis] = round(before + v * speed)
      if (!canStand(a, this.walls)) {
        // Allow a runner caught in a closing shutter to back out.
        const leaving = this.level.doors.some(g => {
          const along = g.across ? 'x' : 'z', through = g.across ? 'z' : 'x'
          return axis === through && Math.abs(before - g[through]) < 0.5 && (before - g[through]) * v >= 0
            && a[along] >= g[along] - 0.5 && a[along] <= g[along] + g.size - 0.5
        })
        if (!leaving) a[axis] = before
      }
      if (before !== a[axis]) a.moving = true
    }
  }

  // The reason this actor would raise the alarm right now, if any.
  danger(a: Actor) {
    for (const beam of this.level.lasers) {
      if (this.active(beam.off)) continue
      const dx = beam.end.x - beam.x, dz = beam.end.z - beam.z
      const t = Math.max(0, Math.min(1, ((a.x - beam.x) * dx + (a.z - beam.z) * dz) / (dx * dx + dz * dz)))
      if (distance(a, { x: beam.x + t * dx, z: beam.z + t * dz }) <= radius) return 'laser'
    }
    if (this.guards.some(g => this.sees(g, a))) return 'guard'
    if (this.cameras.some(c => (!c.off || !this.active(c.off)) && this.sees(c, a))) return 'camera'
    return ''
  }
  private checkAlarm() {
    for (const a of this.actors) {
      const who = a.id ? 'Clone ' + a.id : 'You', cause = this.danger(a)
      if (cause === 'laser') return who + ' hit a laser'
      if (cause) return (cause === 'guard' ? 'Guard' : 'Camera') + ' spotted ' + who.toLowerCase()
    }
    return ''
  }

  step(input: number) {
    if (this.status !== 'running') return
    // Oldest tape has priority. Each actor actually moves and interacts in the
    // current world. Its trace is only a reference for detecting divergence.
    for (const a of this.clones) {
      if (a.confused) continue
      const frame = this.tapes[a.id - 1][this.tick]
      if (!frame) { a.moving = false; this.move(a, 0); continue }
      this.move(a, frame.input)
      const result = frame.input & Key.Act ? this.interact(a) : ''
      if (result !== frame.result || distance(a, frame) > 0.12) {
        a.confused = true
        a.stoppedAt = this.tick
        a.moving = false
        this.noise(a, a.id, 4)
      }
    }
    this.move(this.player, input)
    const result = input & Key.Act ? this.interact(this.player) : ''
    this.record.push({ x: this.player.x, z: this.player.z, input, result })
    this.updateDoors()
    this.guards.forEach(g => this.investigate(g))
    this.aim()
    const alarm = this.checkAlarm()
    this.tick++
    this.updateDoors()
    if (alarm) {
      this.status = 'alarm'
      this.reason = alarm
    } else if (this.actors.some(a => a.id === this.carrier && distance(a, this.level.exit) <= 0.55)) {
      this.status = 'won'
      this.reason = 'Loot secured'
    } else if (this.tick >= this.duration) this.end()
  }
}
