import { levels } from './levels.ts'
import { HZ, Key, Sim } from './sim.ts'

// The opening story plays on the first map, with the game's own simulation.
export const stage = levels[0]
type Beat = {
  title: string
  text: string
  // Where the camera looks, and how close it gets.
  focus: { x: number; z: number; zoom: number }
  // The loop being acted out, and the ticks shown during this beat.
  loop: 0 | 1
  from: number
  to: number
}

const plate = stage.pads[0], { start, loot } = stage
// Runners cross three tiles a second.
const walk = (key: number, tiles: number) => Array<number>(Math.round(tiles * HZ / 3)).fill(key)
const first = walk(Key.Up, start.z - plate.z)
const WAIT = Math.round(HZ * 1.6)
const second = [
  ...Array<number>(WAIT).fill(0),
  ...walk(Key.Up, 1), ...walk(Key.Right, 8), ...walk(Key.Up, 3), Key.Act,
]
const scripts = [first, second]

export const beats: Beat[] = [
  {
    title: 'Halden Tower, 11:40 PM',
    text: 'One steel door guards the Halden Diamond. Nobody has ever made it out with the stone.',
    focus: { ...loot, zoom: 2.1 }, loop: 0, from: 0, to: 0,
  },
  {
    title: 'You are Wren',
    text: 'You open locks for a living, and you owe the wrong people. They want the diamond by sunrise. Your crew never showed up.',
    focus: { ...start, zoom: 2.8 }, loop: 0, from: 0, to: 0,
  },
  {
    title: 'A job for two',
    text: 'The door only stays open while someone stands on the plate. Step off and it shuts.',
    focus: { x: (plate.x + 6) / 2, z: plate.z + 1, zoom: 1.9 }, loop: 0, from: 0, to: first.length + HZ,
  },
  {
    title: 'The watch',
    text: 'Then there is the watch you stole last week. Press it and twenty seconds unwind, but a clone stays behind and repeats everything you did.',
    focus: { x: plate.x + 1, z: plate.z + 2, zoom: 2.2 }, loop: 1, from: 0, to: WAIT,
  },
  {
    title: 'Be your own crew',
    text: 'Your clone holds the door. You take the diamond. You can have up to five of them. Be out by sunrise.',
    focus: { x: 7, z: 3.5, zoom: 1.35 }, loop: 1, from: WAIT, to: second.length + HZ,
  },
]

// Acts out one beat. Ticks before it are replayed, so skipping ahead stays in step.
export class Scene {
  sim: Sim
  private beat: Beat
  constructor(beat: Beat) {
    this.beat = beat
    this.sim = new Sim(stage)
    if (beat.loop) {
      for (const input of first) this.sim.step(input)
      this.sim.end()
      this.sim.keep()
    }
    while (this.sim.tick < beat.from) this.advance()
  }
  private advance() { this.sim.step(scripts[this.beat.loop][this.sim.tick] ?? 0) }
  step() { if (this.sim.tick < this.beat.to) this.advance() }
}
