import type { Belt, Door, Level, Panel, Point } from '../src/levels.ts'
import { HZ, Key, Sim, type Tape } from '../src/sim.ts'
import { crew, plan, playerAt, world, type World } from './planner.ts'

// Draws random floor plans, hides a puzzle in them and keeps only those where
// the planner finds a win and no clone can be left out.
export type Recipe = { rooms: [number, number]; clones: [number, number]; feature: Feature[]; extra: Feature[] }
export type Feature = 'patrol' | 'sweep' | 'port' | 'belt'
export type Made = { level: Level; inputs: number[][]; shape: string }
type Room = { x0: number; z0: number; x1: number; z1: number; up: boolean }
type Link = { from: number; to: number; gap: Point[]; across: boolean; kind: 'gap' | 'stairs' | 'port' | 'belt' }

export function random(seed: number) {
  return () => {
    seed = seed + 0x6d2b79f5 | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

export const why: Record<string, number> = {}
const no = (reason: string) => { why[reason] = (why[reason] ?? 0) + 1; return undefined }
const plates = ['blue', 'pink', 'orange', 'green']

export function make(recipe: Recipe, rnd: () => number): Made | undefined {
  const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1))
  const pick = <T>(list: T[]) => list[Math.floor(rnd() * list.length)]
  const chance = (n: number) => rnd() < n
  const mix = <T>(list: T[]) => list.map(v => [rnd(), v] as const).sort((a, b) => a[0] - b[0]).map(v => v[1])
  const W = int(13, 16), D = int(8, 10)

  // Split the floor into rooms.
  const want = int(...recipe.rooms)
  let rooms: Room[] = [{ x0: 0, z0: 0, x1: W - 1, z1: D - 1, up: false }]
  for (let guard = 0; rooms.length < want && guard < 40; guard++) {
    const r = [...rooms].sort((a, b) => (b.x1 - b.x0) * (b.z1 - b.z0) - (a.x1 - a.x0) * (a.z1 - a.z0))[chance(0.7) ? 0 : Math.min(1, rooms.length - 1)]
    const w = r.x1 - r.x0 + 1, d = r.z1 - r.z0 + 1
    const vertical = w >= 7 && (d < 7 || chance(0.65))
    if (!vertical && d < 7) continue
    const at = vertical ? int(r.x0 + 3, r.x1 - 3) : int(r.z0 + 3, r.z1 - 3)
    rooms = rooms.filter(o => o !== r).concat(vertical
      ? [{ ...r, x1: at - 1 }, { ...r, x0: at + 1 }] : [{ ...r, z1: at - 1 }, { ...r, z0: at + 1 }])
  }
  if (rooms.length !== want) return no('rooms')
  rooms.sort((a, b) => a.x0 + a.z0 - b.x0 - b.z0)

  // Neighbors share a wall. Keep each shared stretch of wall tiles.
  const shared = (a: Room, b: Room) => {
    const list: Point[] = []
    if (b.x0 === a.x1 + 2) for (let z = Math.max(a.z0, b.z0); z <= Math.min(a.z1, b.z1); z++) list.push({ x: a.x1 + 1, z })
    if (b.z0 === a.z1 + 2) for (let x = Math.max(a.x0, b.x0); x <= Math.min(a.x1, b.x1); x++) list.push({ x, z: a.z1 + 1 })
    return list
  }
  // Raised rooms sit at the back, so they never hide the ground floor.
  const raised = int(1, Math.max(1, want - 2))
  for (const b of rooms) {
    const behind = rooms.filter(a => shared(a, b).length)
    b.up = rooms.filter(r => r.up).length < raised && behind.every(a => a.up) && chance(0.8)
  }
  if (!rooms.some(r => r.up) || rooms.every(r => r.up)) return no('floors')

  // Link the rooms into a tree that grows from the start.
  const start = pick(rooms.map((_, i) => i))
  const links: Link[] = []
  const inside = [start]
  let ports = recipe.feature.includes('port') || (recipe.extra.includes('port') && chance(0.4)) ? int(1, 2) : 0
  while (inside.length < rooms.length) {
    const options: Link[] = []
    for (const from of inside) for (let to = 0; to < rooms.length; to++) {
      if (inside.includes(to)) continue
      const a = rooms[from], b = rooms[to]
      const wall = shared(a, b).length ? shared(a, b) : shared(b, a)
      if (wall.length < 2) continue
      const across = wall[0].z === wall[1].z
      const k = int(0, wall.length - 2)
      options.push({ from, to, gap: [wall[k], wall[k + 1]], across, kind: a.up === b.up ? 'gap' : 'stairs' })
    }
    const fresh = options.filter(o => links.every(l => l.gap.every(g => o.gap.every(h => Math.abs(g.x - h.x) + Math.abs(g.z - h.z) > 2))))
    if (ports && inside.length > 1 && chance(0.5)) {
      const to = pick(rooms.map((_, i) => i).filter(i => !inside.includes(i)))
      links.push({ from: pick(inside), to, gap: [], across: false, kind: 'port' })
      inside.push(to); ports--
      continue
    }
    if (!fresh.length) return no('links')
    // Favor long chains over stars.
    const deep = fresh.filter(o => o.from === inside[inside.length - 1])
    const link = pick(deep.length && chance(0.65) ? deep : fresh)
    links.push(link); inside.push(link.to)
  }
  if (recipe.feature.includes('port') && !links.some(l => l.kind === 'port')) return no('no port')

  const parent = new Map(links.map(l => [l.to, l]))
  const trail = (i: number): Link[] => parent.has(i) ? [...trail(parent.get(i)!.from), parent.get(i)!] : []
  const depth = (i: number) => trail(i).length
  const order = mix(rooms.map((_, i) => i).filter(i => i !== start)).sort((a, b) => depth(b) - depth(a))
  const lootRoom = order[0]
  if (depth(lootRoom) < 2) return no('shallow')
  const exitRoom = pick(rooms.map((_, i) => i).filter(i => i !== lootRoom))
  const inward = trail(lootRoom), outward = trail(exitRoom)
  const common = inward.filter(l => outward.includes(l))
  // Links the runner walks back through.
  const reversed = inward.filter(l => !outward.includes(l))
  const route = [...new Set([...inward, ...outward])]

  // Lay out the tiles.
  const grid = Array.from({ length: D }, () => Array<string>(W).fill('#'))
  const upper = Array.from({ length: D }, () => Array<string>(W).fill('.'))
  const cells = (r: Room) => {
    const list: Point[] = []
    for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) list.push({ x, z })
    return list
  }
  rooms.forEach(r => cells(r).forEach(c => { grid[c.z][c.x] = '.'; if (r.up) upper[c.z][c.x] = '=' }))
  const solid = (x: number, z: number) => grid[z]?.[x] === '#'
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) if (solid(x, z)) {
    let high = true
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const near = rooms.find(r => x + a >= r.x0 && x + a <= r.x1 && z + b >= r.z0 && z + b <= r.z1)
      if (near && !near.up) high = false
    }
    if (high) upper[z][x] = '='
  }
  const taken = new Set<string>()
  const id = (q: Point) => q.x + ',' + q.z
  const take = (q: Point) => taken.add(id(q))
  const belts: Belt[] = []
  const beltable = (l: Link) => l.kind === 'gap' && !reversed.includes(l) && route.includes(l)
  let wantBelts = recipe.feature.includes('belt') ? int(1, 2) : recipe.extra.includes('belt') && chance(0.4) ? 1 : 0
  for (const l of mix(links)) {
    if (l.kind === 'port') continue
    const a = rooms[l.from], b = rooms[l.to]
    const [dx, dz] = l.across ? [0, b.z0 > a.z0 ? 1 : -1] : [b.x0 > a.x0 ? 1 : -1, 0]
    for (const g of l.gap) {
      grid[g.z][g.x] = '.'
      take(g)
      for (const s of [-1, 1]) take({ x: g.x + dx * s, z: g.z + dz * s })
    }
    if (l.kind === 'stairs') {
      // Steps run down from the gap into the lower room.
      const low = a.up ? b : a
      const [sx, sz] = a.up ? [dx, dz] : [-dx, -dz]
      const room = l.across ? low.z1 - low.z0 : low.x1 - low.x0
      if (room < 3) return no('stairs')
      for (const g of l.gap) {
        upper[g.z][g.x] = '='
        for (const n of [1, 2]) {
          const s = { x: g.x + sx * n, z: g.z + sz * n }
          if (taken.has(id(s)) && n > 1) return no('stairs')
          upper[s.z][s.x] = l.across ? '^' : '<'
          take(s)
        }
        take({ x: g.x + sx * 3, z: g.z + sz * 3 })
      }
    } else {
      if (a.up) for (const g of l.gap) upper[g.z][g.x] = '='
      if (wantBelts && beltable(l)) {
        wantBelts--
        l.kind = 'belt'
        for (const g of l.gap) for (const s of [-1, 0, 1]) belts.push({ x: g.x + dx * s, z: g.z + dz * s, dx, dz })
        for (const g of l.gap) for (const s of [-2, 2]) take({ x: g.x + dx * s, z: g.z + dz * s })
      }
    }
  }
  if (recipe.feature.includes('belt') && !belts.length) return no('no belt')
  const free = (i: number, edge = 0) => {
    const r = rooms[i]
    return mix(cells(r).filter(c => !taken.has(id(c)) && grid[c.z][c.x] === '.' && upper[c.z][c.x] === (r.up ? '=' : '.')
      && c.x >= r.x0 + edge && c.x <= r.x1 - edge && c.z >= r.z0 + edge && c.z <= r.z1 - edge))
  }
  // Large pieces keep a little distance from each other.
  const placed: Point[] = []
  const put = (i: number, apart = 2) => {
    const far = free(i).filter(c => placed.every(p => Math.hypot(p.x - c.x, p.z - c.z) >= apart))
    // Walls in front would hide small things, so use those spots last.
    const c = far.find(c => !solid(c.x, c.z + 1) && !solid(c.x + 1, c.z + 1)) ?? far[0]
    if (c) { take(c); placed.push(c) }
    return c
  }
  const begin = put(start), loot = put(lootRoom), exit = put(exitRoom, 2.5)
  if (!begin || !loot || !exit) return no('place')
  const level: Level = {
    name: '', tier: 0, hint: '', guide: [], seconds: 40, tiles: [], upper: [], start: begin, loot, exit,
    pads: [], panels: [], doors: [], cameras: [], guards: [], lasers: [], belts, ports: [],
  }
  for (const l of links) if (l.kind === 'port') {
    const a = put(l.from), b = put(l.to)
    if (!a || !b) return no('place port')
    level.ports!.push([a, b])
  }

  // Guard each link on the runner's route.
  type Task = { press: Panel[]; pad?: number }
  const tasks: Task[] = []
  const known = [start]
  const used: string[] = []
  const limit = int(...recipe.clones)
  let timed = 0
  const size = () => tasks.length
  const spare: Panel[] = []
  const near = (r: Room, l: Link) => l.gap.length ? l.gap[0] : rooms.indexOf(r) === l.to ? level.ports!.find(p => id(p[1]))![1] : begin
  const watch = (i: number, l: Link, reach: number) => {
    // A spot with a straight view of the way in.
    const gap = near(rooms[i], l)
    const spots = free(i).filter(c => {
      const d = Math.hypot(c.x - gap.x, c.z - gap.z)
      return d >= 2.5 && d <= reach - 0.5 && placed.every(p => Math.hypot(p.x - c.x, p.z - c.z) >= 1.5)
    })
    const c = spots[0]
    if (!c) return
    const horizontal = Math.abs(gap.x - c.x) > Math.abs(gap.z - c.z)
    take(c); placed.push(c)
    return { ...c, dx: horizontal ? Math.sign(gap.x - c.x) : 0, dz: horizontal ? 0 : Math.sign(gap.z - c.z), range: 6, angle: 64 }
  }
  for (const l of links) {
    if (!route.includes(l)) { known.push(l.to); continue }
    const last = !links.slice(links.indexOf(l) + 1).some(o => route.includes(o) && trail(o.to).includes(l))
    const choices: string[] = ['none']
    if (size() < limit && l.kind !== 'port') choices.push('plate', 'plate', 'plate')
    if (size() < limit - 1 && level.pads.length < 3 && l.kind !== 'port') choices.push('double', 'double')
    if (l.kind !== 'port' && l.kind !== 'belt' && !used.includes('laser')) choices.push('laser', 'laser')
    if (last && timed < 2 && size() < limit) {
      choices.push('guard', 'guard', 'feed')
      if (l.kind === 'gap') choices.push('timer')
    }
    const type = pick(choices)
    used.push(type)
    const door = (...needs: string[]) => {
      const g = l.gap[0]
      level.doors.push({ x: g.x, z: g.z, size: 2, needs, ...(l.across ? { across: true } : {}) } as Door)
    }
    const plate = () => {
      const c = put(pick(known))
      if (!c || level.pads.length > 3) return
      const name = 'ABCD'[level.pads.length]
      level.pads.push({ ...c, id: name })
      tasks.push({ press: [], pad: level.pads.length - 1 })
      return name
    }
    const panel = (kind: Panel['kind'], more: Partial<Panel> = {}) => {
      const c = put(pick(known))
      if (!c) return
      const made: Panel = { ...c, id: kind[0].toUpperCase() + kind.slice(1) + (level.panels.length + 1), kind, ...more }
      level.panels.push(made)
      return made
    }
    if (type === 'plate') { const a = plate(); if (!a) return no('pad'); door(a) }
    if (type === 'double') { const a = plate(), b = plate(); if (!a || !b) return no('pad'); door(a, b) }
    if (type === 'laser') {
      const made = panel('laser')
      if (!made) return no('panel')
      const [g, h] = l.gap
      level.lasers.push(l.across ? { x: g.x - 0.45, z: g.z, end: { x: h.x + 0.45, z: h.z }, off: made.id }
        : { x: g.x, z: g.z - 0.45, end: { x: h.x, z: h.z + 0.45 }, off: made.id })
      spare.push(made)
    }
    if (type === 'timer') {
      const made = panel('timer', { duration: 1.6 })
      if (!made) return no('panel')
      if (chance(0.5) && size() < limit - 1) { const a = plate(); if (!a) return no('pad'); door(a, made.id) } else door(made.id)
      tasks.push({ press: [made] }); timed++
    }
    if (type === 'guard') {
      const g = watch(l.to, l, 6)
      if (!g) return no('watch')
      // Something behind the guard makes the noise.
      const behind = free(l.to).filter(c => (c.x - g.x) * g.dx + (c.z - g.z) * g.dz < -0.5 || (c.x === g.x && g.dx) || (c.z === g.z && g.dz))[0]
      if (!behind) return no('noise')
      take(behind)
      const made = panel('decoy', { duration: 2 + int(1, 5) * 0.4, noiseAt: { x: behind.x, z: behind.z } })
      if (!made) return no('panel')
      level.guards.push(g); tasks.push({ press: [made] }); timed++
    }
    if (type === 'feed') {
      const c = watch(l.to, l, 6)
      if (!c) return no('watch')
      const made = panel('camera', { duration: int(3, 6) })
      if (!made) return no('panel')
      level.cameras.push({ ...c, off: made.id }); tasks.push({ press: [made] }); timed++
    }
    known.push(l.to)
  }
  if (size() < recipe.clones[0] || size() > recipe.clones[1]) return no('crew size')

  // Hazards with no switch. The runner has to read them.
  const roam = mix(route)
  const hazards: (() => boolean)[] = []
  const addPatrol = () => {
    for (const l of roam) {
      const r = rooms[l.to]
      const spots = free(l.to)
      for (const a of spots.slice(0, 6)) {
        const far = spots.filter(b => (a.x === b.x) !== (a.z === b.z) && Math.abs(a.x - b.x) + Math.abs(a.z - b.z) >= 2)
          .sort((p, q) => Math.hypot(q.x - a.x, q.z - a.z) - Math.hypot(p.x - a.x, p.z - a.z))[0]
        if (!far || level.guards.some(g => cells(r).some(c => c.x === Math.round(g.x) && c.z === Math.round(g.z)))) continue
        const d = Math.hypot(far.x - a.x, far.z - a.z)
        for (let n = 0; n <= d; n++) take({ x: a.x + (far.x - a.x) * n / d, z: a.z + (far.z - a.z) * n / d })
        level.guards.push({ x: a.x, z: a.z, dx: Math.sign(far.x - a.x), dz: Math.sign(far.z - a.z), range: 4, angle: 64,
          patrol: [{ x: a.x, z: a.z }, { x: far.x, z: far.z }] })
        return true
      }
    }
    return false
  }
  const addSweep = () => {
    for (const l of roam) {
      if (level.cameras.some(c => c.x >= rooms[l.to].x0 && c.x <= rooms[l.to].x1 && c.z >= rooms[l.to].z0 && c.z <= rooms[l.to].z1)) continue
      const c = watch(l.to, l, 6)
      if (!c) continue
      level.cameras.push({ ...c, angle: 44, sweep: { arc: int(8, 13) * 10, period: int(4, 7) } })
      return true
    }
    return false
  }
  for (const [name, add] of [['patrol', addPatrol], ['sweep', addSweep]] as const) {
    if (recipe.feature.includes(name) || (recipe.extra.includes(name) && chance(0.35))) hazards.push(add)
    if (recipe.feature.includes(name) && chance(0.3)) hazards.push(add)
  }
  for (const add of hazards) add()
  if (recipe.feature.includes('patrol') && !level.guards.some(g => g.patrol)) return no('no patrol')
  if (recipe.feature.includes('sweep') && !level.cameras.some(c => c.sweep)) return no('no sweep')

  // Dress the rooms without touching anything in use.
  rooms.forEach((r, i) => {
    for (const c of free(i).slice(0, int(0, Math.ceil((r.x1 - r.x0) * (r.z1 - r.z0) / 7)))) {
      const edge = c.x === 0 || c.z === 0
      const clear = placed.every(p => Math.abs(p.x - c.x) + Math.abs(p.z - c.z) > 1 && !(c.z === p.z + 1 && c.x === p.x + 1))
      if (clear) grid[c.z][c.x] = edge && chance(0.6) ? 'S' : 'C'
    }
  })
  level.tiles = grid.map(r => r.join(''))
  level.upper = upper.map(r => r.join(''))

  // Hand the spare laser switches to plate holders, who use them on the way.
  for (const made of spare) {
    const roomOf = (q: Point) => rooms.findIndex(r => q.x >= r.x0 && q.x <= r.x1 && q.z >= r.z0 && q.z <= r.z1)
    const fit = tasks.filter(t => t.pad !== undefined && depth(roomOf(level.pads[t.pad])) >= 0)
    const host = fit.length ? pick(fit) : undefined
    if (host) host.press.push(made)
    else if (tasks.length < 5) tasks.push({ press: [made] })
    else return no('laser role')
  }
  const jobs = [...tasks.filter(t => !t.press.some(p => p.duration)), ...tasks.filter(t => t.press.some(p => p.duration))]

  // Plan each clone in turn, then the runner.
  const inputs: number[][] = []
  const crewSoFar = () => world(level, record(level, inputs))
  const perform = (job: Task, hold: number): number[] | undefined => {
    let tape: number[] = []
    for (const p of job.press) {
      const w = world(level, record(level, inputs), tape)
      if (!w) return
      const path = plan(w, playerAt(w), tape.length, p)
      if (!path) return
      tape = [...tape, ...path, ...Array(hold).fill(0), Key.Act, ...Array(7).fill(0)]
      // Presses leave the clock off the ten tick rhythm. Settle back onto it.
      while (tape.length % 10) tape.push(0)
    }
    if (job.pad !== undefined) {
      const w = world(level, record(level, inputs), tape)
      if (!w) return
      const path = plan(w, playerAt(w), tape.length, level.pads[job.pad], true)
      if (!path) return
      tape = [...tape, ...path]
    }
    return tape.length ? tape : undefined
  }
  const steal = (w: World, cap?: number): number[] | undefined => {
    const first = plan(w, playerAt(w), 0, loot, false, cap)
    if (!first) return
    const tape = [...first, Key.Act, ...Array(9).fill(0)]
    const second = plan(w, { ...playerAt(w), x: loot.x, z: loot.z, warped: false }, tape.length, exit, false, cap)
    return second && [...tape, ...second]
  }
  const steady = jobs.filter(j => !j.press.some(p => p.duration)), clocks = jobs.filter(j => j.press.some(p => p.duration))
  // Later plates may sit behind earlier doors, so try each order that works.
  let waiting = [...steady]
  const done: Task[] = []
  while (waiting.length) {
    let moved = false
    for (const job of waiting) {
      const tape = perform(job, 0)
      if (!tape) continue
      inputs.push(tape)
      if (!crewSoFar()) { inputs.pop(); continue }
      waiting = waiting.filter(j => j !== job); done.push(job); moved = true
      break
    }
    if (!moved) return no('clone plan')
  }
  let runner: number[] | undefined
  const base = inputs.length
  for (let n = 0; n < (clocks.length ? 7 * clocks.length : 1) && !runner; n++) {
    inputs.length = base
    let ok = true
    for (const job of clocks) {
      const tape = perform(job, clocks.length > 1 ? int(0, 8) * 30 : n * 45)
      if (!tape || tape.length > 24 * HZ) { ok = false; break }
      inputs.push(tape)
    }
    if (!ok) continue
    const w = crewSoFar()
    if (w) runner = steal(w)
  }
  if (!runner) return no('runner plan')
  const all = [...inputs, runner]
  const longest = Math.max(...all.map(t => t.length)) / HZ
  if (longest > 27) return no('too long')
  if (longest < 7) return no('too short')
  if (!crew(level, all)) return no('replay')

  // No clone may be spare, even for a runner with perfect timing.
  for (let i = 0; i < inputs.length; i++) {
    const w = world(level, record(level, inputs.filter((_, j) => j !== i)) )
    if (w && steal(w)) return no('spare clone')
  }
  // Hazards without a switch must lie in the way.
  for (const [list, name] of [[level.guards, 'patrol'], [level.cameras, 'sweep']] as const) {
    for (const item of [...list]) {
      if (!(name in item)) continue
      const bare = { ...level, guards: level.guards.filter(g => g !== item), cameras: level.cameras.filter(c => c !== item) }
      const w = world(bare, record(level, inputs))
      const path = w && steal(w)
      if (path && crew(level, [...inputs, path])) {
        list.splice(list.indexOf(item as never), 1)
        if (recipe.feature.includes(name as Feature) && !list.some(o => name in o)) return no('idle hazard')
      }
    }
  }
  // A slightly late start must still win.
  level.seconds = Math.min(34, Math.max(16, Math.ceil(longest * 1.45 + 3)))
  for (const delay of [0, 5]) if (!crew(level, [...inputs, [...Array(delay).fill(0), ...runner]])) return no('fragile')
  level.par = { clones: inputs.length, seconds: Math.ceil(runner.length / HZ * 1.25 + 0.5) }

  // Describe the plan in the order it was recorded.
  const names: Record<string, string> = { laser: 'laser panel', decoy: 'speaker panel', camera: 'camera panel', timer: 'timer panel' }
  const describe = (job: Task, i: number) => {
    const nth = ['first', 'second', 'third', 'fourth', 'fifth'][i]
    const parts = job.press.map(p => 'press E at the ' + names[p.kind] + (p.duration ? ' at the right moment' : ''))
    if (job.pad !== undefined) parts.push('stand on the ' + plates[job.pad] + ' plate')
    return 'Your ' + nth + ' clone should ' + parts.join(', then ') + '.'
  }
  level.guide = [...done, ...clocks].map(describe)
  if (level.guards.some(g => g.patrol)) level.guide.push('Watch the patrol and cross behind the guard.')
  if (level.cameras.some(c => c.sweep)) level.guide.push('Wait until the sweeping camera turns away.')
  if (belts.length) level.guide.push('The conveyor belt only goes one way, so finish everything before you ride it.')
  if (level.ports!.length) level.guide.push('Step on a teleporter to reach the room with the matching color.')
  level.guide.push('Take the gold and carry it to the green exit.')
  if (!level.ports!.length) delete level.ports
  if (!belts.length) delete level.belts
  const shape = [links.map(l => l.kind[0]).sort().join(''), level.pads.length, level.panels.map(p => p.kind[0]).sort().join(''), level.doors.length, rooms.length, level.guards.length, level.cameras.length].join('|')
  return { level, inputs: all, shape }
}

// Turns inputs into recordings by playing them in order.
const memo = new WeakMap<Level, Map<string, Tape[]>>()
function record(level: Level, inputs: number[][]): Tape[] {
  const key = inputs.map(t => t.length + ':' + t.reduce((h, k) => (h * 31 + k) | 0, 7)).join('/')
  let store = memo.get(level)
  if (!store) memo.set(level, store = new Map())
  const hit = store.get(key)
  if (hit) return hit
  const sim = new Sim(level)
  for (const tape of inputs) {
    for (const input of tape) sim.step(input)
    sim.end()
    if (!sim.keep()) return []
  }
  store.set(key, [...sim.tapes])
  return [...sim.tapes]
}
