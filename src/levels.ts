import { heists } from './heists.ts'

export type Point = { x: number; z: number }
export type Pad = Point & { id: string }
export type Panel = Pad & { kind: 'decoy' | 'camera' | 'laser' | 'timer'; duration?: number; noiseAt?: Point }
// A door spans z tiles by default, or x tiles when it lies across.
export type Door = Point & { size: number; needs: string[]; across?: boolean }
export type Sensor = Point & { dx: number; dz: number; range: number; angle: number; off?: string }
// A camera with a sweep swings across its arc, in degrees, once per period in seconds.
export type Camera = Sensor & { sweep?: { arc: number; period: number } }
// A guard with a patrol walks its points in order, then starts again.
export type Post = Sensor & { patrol?: Point[] }
// A belt tile pushes everyone on it at walking speed.
export type Belt = Point & { dx: number; dz: number }
export type Laser = Point & { end: Point; off: string }
export type Level = {
  name: string
  tier: number
  hint: string
  guide: string[]
  seconds?: number
  // What a clean win takes. Matching each one earns a star.
  par?: { clones: number; seconds: number }
  tiles: string[]
  upper?: string[]
  start: Point
  loot: Point
  exit: Point
  pads: Pad[]
  panels: Panel[]
  doors: Door[]
  cameras: Camera[]
  guards: Post[]
  lasers: Laser[]
  belts?: Belt[]
  // Linked teleporters. Stepping on either end leads to the other.
  ports?: [Point, Point][]
}

// Integer coordinates address tile centers. X runs down-right, Z down-left.
// A wall (#), freight crate (C), server (S) or void (space) blocks travel.
// The optional upper map raises tiles (=) to the second floor. Its arrows are
// stairs that climb toward the top of the map (^), the bottom (v), or sideways.
const p = (x: number, z: number) => ({ x, z })
const base = {
  start: p(2, 5), loot: p(10, 1), exit: p(11, 5),
  cameras: [], guards: [], lasers: [], panels: [], doors: [], pads: [],
}
const gate = (x: number, ...needs: string[]): Door => ({ x, z: 3, size: 2, needs })
const watcher = (x: number, z: number, dx = 0, dz = 1): Sensor => ({ x, z, dx, dz, range: 6, angle: 64 })

export const tiers = ['Rookie', 'Crew', 'Mastermind', 'Specialist', 'Phantom', 'Syndicate', 'Kingpin', 'Legend']
// Winning this many heists in a tier opens the next one.
export const pass = (tier: number) => tier < 3 ? 3 : 10
export function tierOpen(tier: number, won: string[]): boolean {
  return tier === 0 || (tierOpen(tier - 1, won) &&
    levels.filter(l => l.tier === tier - 1 && won.includes(l.name)).length >= pass(tier - 1))
}
export const levelOpen = (level: Level, won: string[]) => won.includes(level.name) || tierOpen(level.tier, won)

export const HEIGHT = 1.2
const slopes: Record<string, [number, number]> = { '^': [0, -1], v: [0, 1], '<': [-1, 0], '>': [1, 0] }
const cell = (level: Level, x: number, z: number) => level.upper?.[z]?.[x] ?? '.'

// Floor height at a point, sloping along each straight run of stairs.
export function elevation(level: Level, at: Point) {
  const x = Math.round(at.x), z = Math.round(at.z), type = cell(level, x, z)
  const slope = slopes[type]
  if (!slope) return type === '=' ? HEIGHT : 0
  const [dx, dz] = slope
  let below = 0, above = 0
  while (cell(level, x - dx * (below + 1), z - dz * (below + 1)) === type) below++
  while (cell(level, x + dx * (above + 1), z + dz * (above + 1)) === type) above++
  return HEIGHT * (below + 0.5 + (at.x - x) * dx + (at.z - z) * dz) / (below + above + 1)
}

// Every seam between two heights. Open seams are the two ends of a staircase.
export type Edge = { x0: number; x1: number; z0: number; z1: number; open: boolean }
export function edges(level: Level): Edge[] {
  const result: Edge[] = []
  if (!level.upper) return result
  level.upper.forEach((row, z) => [...row].forEach((a, x) => {
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      const b = level.upper![z + dz]?.[x + dx]
      if (!b || a === b) continue
      const along = (t: string) => !!slopes[t] && !!slopes[t][0] === !!dx
      // Going from a to b is uphill when the stairs point the same way.
      const open = along(a) ? b === (slopes[a][0] + slopes[a][1] > 0 ? '=' : '.')
        : along(b) ? a === (slopes[b][0] + slopes[b][1] > 0 ? '.' : '=') : false
      result.push(dx ? { x0: x + 0.5, x1: x + 0.5, z0: z - 0.5, z1: z + 0.5, open }
        : { x0: x - 0.5, x1: x + 0.5, z0: z + 0.5, z1: z + 0.5, open })
    }
  }))
  return result
}

const classics: Level[] = [
  {
    ...base, name: 'Pressure Point', tier: 0,
    hint: 'Leave a clone on the plate to hold the door open.',
    guide: [
      'Walk up-right to the blue plate with W. End the loop there and choose Keep.',
      'Wait for your clone to open the door, then cross to the gold.',
      'Press E beside the gold. Carry it to the green exit.',
    ],
    tiles: [
      'S...CS#.....S',
      '......#.....S',
      '......#......',
      'C............',
      '.............',
      '......#..C...',
      '....C.#......',
      '....C.#S.....',
    ],
    pads: [{ ...p(2, 1), id: 'A' }], doors: [gate(6, 'A')],
  },
  {
    ...base, name: 'False Signal', tier: 0,
    hint: 'Trigger the decoy to draw the guard away from the crossing.',
    guide: [
      'Go to the speaker panel at the back left. Wait about a second before pressing E, then keep that loop.',
      'Approach the middle lane. Your clone will ring the decoy behind the guard.',
      'Cross while the guard is looking away. Collect the gold and exit.',
    ],
    tiles: [
      'S....#.#....S',
      '.....#.#....S',
      '.....#.#.....',
      'CC...#.#..C..',
      '.............',
      '.............',
      '.....###.....',
      '...CS###.C...',
    ],
    panels: [{ ...p(2, 1), id: 'Bell', kind: 'decoy', duration: 1.65, noiseAt: p(6, 0) }],
    guards: [watcher(6, 1)],
  },
  {
    ...base, name: 'Blind Spot', tier: 0, seconds: 18,
    hint: 'Cut the camera feed while your clone opens the gate.',
    guide: [
      'Record a walk to the blue plate and keep the loop.',
      'Move down-left to the camera panel and press E as the clone moves. The feed goes dark for six seconds.',
      'Cross the gate and clear the camera lane before the feed returns.',
    ],
    tiles: [
      'S....S#.#.#.S',
      '......#.#.#..',
      '......#.#.#..',
      'C............',
      '.............',
      '......#.#.#..',
      '....C.#.###..',
      '....C.#S###..',
    ],
    pads: [{ ...p(2, 1), id: 'A' }], doors: [gate(6, 'A')],
    panels: [{ ...p(2, 6), id: 'Feed', kind: 'camera', duration: 6 }],
    cameras: [{ ...watcher(9, 1), off: 'Feed' }], loot: p(11, 1),
  },
  {
    name: 'High Ground', tier: 0, cameras: [], guards: [], lasers: [], panels: [],
    hint: 'The plate is on the upper floor. Send a clone up the stairs.',
    guide: [
      'Walk up the stairs to the upper floor and stand on the blue plate. End the loop there and choose Keep.',
      'Wait for your clone to reach the plate, then go through the door on the ground floor.',
      'Take the other stairs up to the gold, then come back down to the exit.',
    ],
    tiles: [
      '....S.#.....S',
      '......#......',
      '......#......',
      '......#......',
      '.............',
      '.............',
      '......#......',
      'C....C#C.....',
    ],
    upper: [
      '====.....====',
      '====.....====',
      '.^^......====',
      '.^^.......^^.',
      '..........^^.',
      '.............',
      '.............',
      '.............',
    ],
    start: p(3, 5), loot: p(11, 1), exit: p(9, 6),
    pads: [{ ...p(0, 0), id: 'A' }], doors: [{ x: 6, z: 4, size: 2, needs: ['A'] }],
  },
  {
    ...base, name: 'Time Lock', tier: 1, seconds: 16,
    hint: 'Hold the plate and time the vault switch for a third runner.',
    guide: [
      'Keep one clone on the plate at the back left.',
      'Walk left to the clock panel near the front. Press E after about two seconds and keep a second clone.',
      'Wait at the gate. The switch opens a short window to slip inside. Grab the gold and exit.',
    ],
    tiles: [
      'S....S#.....S',
      '......#.....S',
      '...CC.#......',
      'C........CC..',
      '.............',
      '......#......',
      '......#..CC..',
      'S.....#S.....',
    ],
    pads: [{ ...p(2, 1), id: 'A' }], doors: [gate(6, 'A', 'Time')],
    panels: [{ ...p(0, 6), id: 'Time', kind: 'timer', duration: 1.35 }],
  },
  {
    ...base, name: 'Crossed Wires', tier: 1, seconds: 24,
    hint: 'Sync the decoy, laser switch and plate. Never steal a clone’s switch.',
    guide: [
      'Keep a plate holder at the back left. This opens the first door and cuts the camera.',
      'Record a second clone using the laser panel at the front, then the speaker panel after three seconds.',
      'Let the clone use the one-shot laser switch. Using it first confuses the clone and ruins the diversion.',
      'Cross when the guard turns away. Get the gold and reach the exit.',
    ],
    tiles: [
      'S...S#.#.#.#..S',
      '.....#.#.#.#...',
      '.....#.#.#.#...',
      'C......#.#.#...',
      '...............',
      '.....#.........',
      '.....#.#####...',
      'S....#C#####.C.',
    ],
    pads: [{ ...p(2, 1), id: 'A' }], doors: [gate(5, 'A')],
    panels: [
      { ...p(2, 6), id: 'Grid', kind: 'laser' },
      { ...p(4, 6), id: 'Bell', kind: 'decoy', duration: 2.7, noiseAt: p(10, 0) },
    ],
    cameras: [{ ...watcher(8, 1), off: 'A' }],
    guards: [watcher(10, 1)],
    lasers: [{ ...p(6.8, 3.5), end: p(6.8, 5.5), off: 'Grid' }],
    loot: p(13, 1), exit: p(13, 5),
  },
  {
    name: 'Double Lock', tier: 1, seconds: 18, cameras: [], guards: [], lasers: [], panels: [],
    hint: 'The door has two lamps. Hold both plates at the same time.',
    guide: [
      'Keep one clone on the plate upstairs.',
      'Keep a second clone on the plate beside the upper floor. Both door lamps turn green.',
      'Cross the door, climb the far stairs for the gold and bring it down to the exit.',
    ],
    tiles: [
      '.....S#.......',
      '......#......S',
      '......#.......',
      'C.....#.......',
      '..............',
      '..............',
      '......#.......',
      'S...CC#C.....C',
    ],
    upper: [
      '====.....=====',
      '====.....=====',
      '.^^......=====',
      '.^^........^^.',
      '...........^^.',
      '..............',
      '..............',
      '..............',
    ],
    start: p(3, 6), loot: p(10, 1), exit: p(9, 6),
    pads: [{ ...p(0, 1), id: 'A' }, { ...p(4, 2), id: 'B' }],
    doors: [{ x: 6, z: 4, size: 2, needs: ['A', 'B'] }],
  },
  {
    name: 'Night Watch', tier: 1, seconds: 18, cameras: [], lasers: [],
    hint: 'A guard watches the top of the stairs. Ring the decoy as you climb.',
    guide: [
      'Keep a clone on the plate to open the door.',
      'Record a second clone at the speaker panel. Wait about two seconds before pressing E.',
      'Wait on the stairs, where nobody can see you. When the guard turns to the wall, run past.',
      'Grab the gold and take the far stairs down to the exit.',
    ],
    tiles: [
      'S...#SSCSC.CS.',
      '....#.........',
      '....#.........',
      '....#.....#...',
      '..........#...',
      '..........#...',
      '....#.C...#...',
      'C...#.....#...',
    ],
    upper: [
      '.....=========',
      '.....=========',
      '.....=========',
      '......^^...^^.',
      '......^^...^^.',
      '..............',
      '..............',
      '..............',
    ],
    start: p(2, 6), loot: p(12, 1), exit: p(12, 6),
    pads: [{ ...p(2, 1), id: 'A' }], doors: [{ x: 4, z: 4, size: 2, needs: ['A'] }],
    panels: [{ ...p(0, 4), id: 'Bell', kind: 'decoy', duration: 2.7, noiseAt: p(10, 0) }],
    guards: [watcher(10, 2, -1, 0)],
  },
  {
    name: 'Relay', tier: 2, seconds: 22, cameras: [], guards: [], lasers: [], panels: [],
    hint: 'Each clone holds the door for the next one.',
    guide: [
      'Keep the first clone on the nearest plate.',
      'Send a second clone through the first door to the next plate.',
      'Send a third clone through both doors and down the stairs to the last plate.',
      'Follow the same path through all three doors to the gold.',
    ],
    tiles: [
      '....#...#CS.#..S',
      '....#.......#...',
      '....#.......#...',
      '....#...#...#...',
      '....#...#...#...',
      '........#.......',
      '........#.......',
      'S..C#..S#C..#C..',
    ],
    upper: [
      '=========.......',
      '=========<<.....',
      '=========<<.....',
      '=========.......',
      '=========.......',
      '=========.......',
      '=========.......',
      '=========.......',
    ],
    start: p(2, 5), loot: p(14, 1), exit: p(14, 6),
    pads: [{ ...p(1, 1), id: 'A' }, { ...p(6, 3), id: 'B' }, { ...p(10, 6), id: 'C' }],
    doors: [{ x: 4, z: 5, size: 2, needs: ['A'] }, { x: 8, z: 1, size: 2, needs: ['B'] },
      { x: 12, z: 5, size: 2, needs: ['C'] }],
  },
  {
    name: 'Two Alarms', tier: 2, seconds: 22, cameras: [], lasers: [],
    hint: 'There is a guard on each floor, and each one only hears their own floor.',
    guide: [
      'Keep a clone on the plate to open the door.',
      'Record a second clone at the first speaker panel. It distracts the guard on the ground floor.',
      'Cross with a third clone and ring the second speaker panel. It distracts the guard upstairs.',
      'Cross with the third clone, wait on the stairs, then run past the upstairs guard. Stay by the gold until the guard turns back.',
    ],
    tiles: [
      'S...#..SCSSC.S.',
      '....#..........',
      '....#..........',
      '....#.C.....#..',
      '............#..',
      '............#..',
      '....#.......#..',
      'C...#.C.....#..',
    ],
    upper: [
      '.......========',
      '.......========',
      '.......========',
      '........^^...^^',
      '........^^...^^',
      '...............',
      '...............',
      '...............',
    ],
    start: p(2, 6), loot: p(13, 1), exit: p(13, 6),
    pads: [{ ...p(2, 1), id: 'A' }], doors: [{ x: 4, z: 4, size: 2, needs: ['A'] }],
    panels: [
      { ...p(0, 4), id: 'Bell', kind: 'decoy', duration: 2.1, noiseAt: p(5, 0) },
      { ...p(10, 6), id: 'Chime', kind: 'decoy', duration: 2.8, noiseAt: p(12, 0) },
    ],
    guards: [watcher(5, 1), watcher(12, 2, -1, 0)],
  },
  {
    name: 'Glass Ceiling', tier: 2, seconds: 22, cameras: [], guards: [],
    hint: 'Open the vault for a moment, and cut the laser below the stairs first.',
    guide: [
      'Keep a clone on the plate upstairs to open the first door.',
      'Send a second clone through. Use the laser panel, then hold the second plate.',
      'Record a third clone at the timer panel. Press E after about four seconds.',
      'Wait beside the second door. Slip through while it is open and climb to the gold.',
    ],
    tiles: [
      '.....S#...#....',
      '......#...#....',
      '......#...#....',
      '......#...#....',
      'C.....#...#....',
      '...............',
      '...............',
      'C....C#...#....',
    ],
    upper: [
      '====.......====',
      '====.......====',
      '.^^........====',
      '.^^.........^^.',
      '............^^.',
      '...............',
      '...............',
      '...............',
    ],
    start: p(3, 6), loot: p(12, 1), exit: p(13, 6),
    pads: [{ ...p(0, 0), id: 'A' }, { ...p(8, 1), id: 'B' }],
    doors: [{ x: 6, z: 5, size: 2, needs: ['A'] }, { x: 10, z: 5, size: 2, needs: ['B', 'Time'] }],
    panels: [
      { ...p(8, 7), id: 'Grid', kind: 'laser' },
      { ...p(5, 2), id: 'Time', kind: 'timer', duration: 1.6 },
    ],
    lasers: [{ ...p(10.6, 4.5), end: p(14.4, 4.5), off: 'Grid' }],
  },
  {
    name: 'The Long Con', tier: 2, seconds: 26, cameras: [],
    hint: 'Two plates open the way in, and two more open the way out.',
    guide: [
      'Keep clones on the two plates in the first room, one upstairs and one below.',
      'Send two more through the door to hold the plates in the middle room. One of them can use the laser panel on the way.',
      'Record a fifth clone at the speaker panel in the middle room. Ring it as the runner reaches the top of the stairs.',
      'Run past the guard, take the gold and go down the far stairs to the exit.',
    ],
    tiles: [
      '.....S#..SCSS.C.',
      '......#.........',
      '......#.........',
      'C.....#......#..',
      '.............#..',
      '.............#..',
      '......#......#..',
      'S....C#......#..',
    ],
    upper: [
      '====.....=======',
      '====.....=======',
      '.^^......=======',
      '.^^......^^...^^',
      '.........^^...^^',
      '................',
      '................',
      '................',
    ],
    start: p(3, 6), loot: p(14, 1), exit: p(14, 7),
    pads: [{ ...p(0, 0), id: 'A' }, { ...p(4, 2), id: 'B' }, { ...p(7, 1), id: 'C' }, { ...p(12, 4), id: 'D' }],
    doors: [{ x: 6, z: 4, size: 2, needs: ['A', 'B'] }, { x: 14, z: 5, size: 2, needs: ['C', 'D'], across: true }],
    panels: [
      { ...p(8, 7), id: 'Grid', kind: 'laser' },
      { ...p(11, 7), id: 'Bell', kind: 'decoy', duration: 3, noiseAt: p(13, 0) },
    ],
    guards: [watcher(13, 2, -1, 0)],
    lasers: [{ ...p(8.6, 4.5), end: p(11, 4.5), off: 'Grid' }],
  },
]

// Crew size and seconds for a clean win of each hand-made heist.
const pars = [[1, 8], [1, 11], [1, 9], [1, 11], [2, 10], [2, 10], [2, 13], [2, 11], [3, 15], [3, 16], [3, 16], [5, 17]]
export const levels: Level[] = [
  ...classics.map((l, i) => ({ ...l, par: { clones: pars[i][0], seconds: pars[i][1] } })), ...heists,
]
