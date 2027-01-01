import { HZ, Key } from '../src/sim.ts'

// Each row is a complete input tape, including the idle ticks used to sync roles.
const ticks = (key: number, count: number) => Array<number>(count).fill(key)
const wait = (seconds: number) => ticks(0, Math.round(seconds * HZ))
const up = (tiles: number) => ticks(Key.Up, 20 * tiles)
const down = (tiles: number) => ticks(Key.Down, 20 * tiles)
const right = (tiles: number) => ticks(Key.Right, 20 * tiles)
const left = (tiles: number) => ticks(Key.Left, 20 * tiles)
const grabAndExit = [Key.Act, ...right(1), ...down(4)]

export const solutions: number[][][] = [
  // Pressure Point. Leave the first runner on the plate.
  [
    up(4),
    [...up(1), ...right(8), ...up(3), ...grabAndExit],
  ],
  // False Signal. Cross the central lane while the guard faces the decoy.
  [
    [...up(4), ...wait(1), Key.Act],
    [...wait(2), ...right(9), ...up(4), ...left(1), ...grabAndExit],
  ],
  // Blind Spot. Disable the camera before the first runner reaches the plate.
  [
    up(4),
    [...down(1), Key.Act, ...up(2), ...right(9), ...up(3), Key.Act, ...down(4)],
  ],
  // Time Lock. The second runner triggers the timer at two seconds.
  [
    up(4),
    [...down(1), ...left(2), ...wait(1), Key.Act],
    [...wait(1), ...up(1), ...right(9), ...up(3), ...left(1), ...grabAndExit],
  ],
  // Crossed Wires. Let the second runner claim the laser switch, then ring the bell.
  [
    up(4),
    [...down(1), ...wait(0.5), Key.Act, ...right(2), ...wait(1.5), Key.Act],
    [...up(1), ...wait(1), ...right(11), ...up(3), Key.Act, ...down(4)],
  ],
]
