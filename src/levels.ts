export type Point = { x: number; z: number }
export type Pad = Point & { id: string }
export type Panel = Pad & { kind: 'decoy' | 'camera' | 'laser' | 'timer'; duration?: number; noiseAt?: Point }
export type Door = Point & { size: number; needs: string[] }
export type Sensor = Point & { dx: number; dz: number; range: number; angle: number; off?: string }
export type Laser = Point & { end: Point; off: string }
export type Level = {
  name: string
  hint: string
  guide: string[]
  seconds?: number
  tiles: string[]
  start: Point
  loot: Point
  exit: Point
  pads: Pad[]
  panels: Panel[]
  doors: Door[]
  cameras: Sensor[]
  guards: Sensor[]
  lasers: Laser[]
}

// Integer coordinates address tile centers. X runs down-right, Z down-left.
// A wall (#), freight crate (C), server (S) or void (space) blocks travel.
const p = (x: number, z: number) => ({ x, z })
const base = {
  start: p(2, 5), loot: p(10, 1), exit: p(11, 5),
  cameras: [], guards: [], lasers: [], panels: [], doors: [], pads: [],
}
const gate = (x: number, ...needs: string[]): Door => ({ x, z: 3, size: 2, needs })
const watcher = (x: number, z: number): Sensor => ({ x, z, dx: 0, dz: 1, range: 6, angle: 64 })

export const levels: Level[] = [
  {
    ...base, name: 'Pressure Point',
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
    ...base, name: 'False Signal',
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
    ...base, name: 'Blind Spot', seconds: 18,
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
    ...base, name: 'Time Lock', seconds: 16,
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
    ...base, name: 'Crossed Wires', seconds: 24,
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
]
