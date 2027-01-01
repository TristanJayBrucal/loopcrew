import { readFileSync } from 'node:fs'
import { HZ, Key } from '../src/sim.ts'

// Each row is a complete input tape, including the idle ticks used to sync roles.
const ticks = (key: number, count: number) => Array<number>(count).fill(key)
const wait = (seconds: number) => ticks(0, Math.round(seconds * HZ))
const up = (tiles: number) => ticks(Key.Up, 20 * tiles)
const down = (tiles: number) => ticks(Key.Down, 20 * tiles)
const right = (tiles: number) => ticks(Key.Right, 20 * tiles)
const left = (tiles: number) => ticks(Key.Left, 20 * tiles)
const grabAndExit = [Key.Act, ...right(1), ...down(4)]

const classics: number[][][] = [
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
  // High Ground. The plate holder climbs the stairs, then the runner crosses below.
  [
    [...left(1), ...up(5), ...left(2)],
    [...wait(2), ...right(7), ...up(4), ...right(1), Key.Act, ...down(5), ...left(2)],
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
  // Double Lock. One plate upstairs, one below.
  [
    [...left(1), ...up(5), ...left(2)],
    [...right(1), ...up(4)],
    [...wait(2.2), ...up(1), ...right(8), ...up(4), ...left(1), Key.Act, ...right(1), ...down(5), ...left(2)],
  ],
  // Night Watch. Wait on the stairs until the guard faces the wall.
  [
    up(5),
    [...up(2), ...left(2), ...wait(2.2), Key.Act, ...wait(0.1)],
    [...wait(1), ...up(1), ...right(4), ...up(2), ...wait(0.6), ...up(1), ...right(6), ...up(1), Key.Act, ...down(5)],
  ],
  // Relay. Every clone holds the door for the next.
  [
    [...up(4), ...left(1)],
    [...wait(1.3), ...right(4), ...up(2)],
    [...wait(1.3), ...right(4), ...up(3), ...right(5), ...down(4), ...left(1)],
    [...wait(2), ...right(4), ...up(3), ...right(5), ...down(3), ...right(3), ...up(4), Key.Act, ...down(5)],
  ],
  // Two Alarms. Each speaker moves only the guard on its own floor.
  [
    up(5),
    [...up(2), ...left(2), ...wait(1.7), Key.Act, ...wait(0.1)],
    [...up(1), ...right(1), ...wait(2.6), ...right(7), ...down(1), ...wait(0.3), Key.Act, ...wait(0.1)],
    [...up(1), ...right(1), ...wait(2.6), ...right(5), ...up(2), ...wait(1), ...up(1), ...right(5), ...up(1), Key.Act, ...wait(1.3), ...down(5)],
  ],
  // Glass Ceiling. Cut the laser, hold both plates and time the vault door.
  [
    [...left(1), ...up(6), ...left(2)],
    [...wait(2.3), ...right(5), ...down(1), Key.Act, ...up(6)],
    [...right(2), ...up(4), ...wait(5), Key.Act, ...wait(0.1)],
    [...wait(2.3), ...right(6), ...wait(2.95), ...right(3), ...up(5), Key.Act, ...right(1), ...down(5)],
  ],
  // The Long Con. Four plates, a laser and a decoy.
  [
    [...left(1), ...up(6), ...left(2)],
    [...right(1), ...up(4)],
    [...wait(2.4), ...up(1), ...right(5), ...down(2), Key.Act, ...up(2), ...right(4), ...up(1)],
    [...wait(2.4), ...up(1), ...right(4), ...up(4)],
    [...wait(2.4), ...up(1), ...right(8), ...down(2), ...wait(0.4), Key.Act, ...wait(0.1)],
    [...wait(2.6), ...up(1), ...right(6), ...wait(0.4), ...up(2), ...wait(1), ...up(1), ...right(5), ...up(1), Key.Act, ...wait(1.3), ...down(6)],
  ],
]

// Generated heists store each run as pairs of input and tick count.
const generated: number[][][] = JSON.parse(readFileSync(new URL('./heists.json', import.meta.url), 'utf8'))
export const solutions = [...classics, ...generated.map(runs => runs.map(pairs => {
  const tape: number[] = []
  for (let i = 0; i < pairs.length; i += 2) tape.push(...ticks(pairs[i], pairs[i + 1]))
  return tape
}))]
