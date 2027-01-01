import { test } from 'node:test'
import assert from 'node:assert/strict'
import { levels } from '../src/levels.ts'
import { HZ, Key, Sim } from '../src/sim.ts'
import { solutions } from './solutions.ts'

function run(sim: Sim, inputs: number[]) { for (const input of inputs) sim.step(input) }
function hold(sim: Sim, input: number, count: number) {
  for (let i = 0; i < count; i++) sim.step(input)
}
function save(sim: Sim, inputs: number[]) {
  run(sim, inputs)
  sim.end()
  assert.ok(sim.keep())
}

test('identical inputs give identical complete states, including replay and noise', () => {
  const a = new Sim(levels[4]), b = new Sim(levels[4])
  for (const tape of solutions[4]) {
    for (const input of tape) {
      a.step(input)
      b.step(input)
      if (a.tick % 17 === 0) assert.deepStrictEqual(a, b)
    }
    assert.deepStrictEqual(a, b)
    a.end(); b.end()
    assert.equal(a.keep(), b.keep())
  }
  assert.equal(a.status, 'won')
  const replay = new Sim(a.level, a.tapes)
  run(replay, a.record.map(f => f.input))
  assert.deepStrictEqual(replay, a)
})

test('a blocked clone stops, turns confused and makes exactly one noise', () => {
  const s = new Sim(levels[0])
  save(s, solutions[0][0])
  save(s, solutions[0][1].slice(0, 145))
  s.remove(0) // Without the plate holder the second recording runs into the door.
  hold(s, 0, 140)
  const clone = s.clones[0]
  assert.ok(clone.confused && clone.x < 6)
  assert.equal(s.noises.length, 1)
  assert.equal(s.noises[0].source, clone.id)
  const stopped = { ...clone }
  hold(s, 0, 300)
  assert.deepEqual(clone, stopped)
  assert.equal(s.noises.length, 1)
})

test('taking the laser switch early changes the result and draws a guard', () => {
  const s = new Sim(levels[4])
  save(s, solutions[4][0])
  save(s, solutions[4][1])
  hold(s, Key.Down, 20)
  s.step(Key.Act)
  assert.equal(s.record[20].result, 'Grid')
  hold(s, 0, 60)
  assert.ok(s.clones[1].confused)
  assert.equal(s.noises[0].source, 2)
  assert.ok(s.guards[0].until > 0)
  assert.notEqual(s.guards[0].z, 1)
  hold(s, 0, 120)
  assert.equal(s.active('Bell'), false)
})

test('guard, camera and laser fail the loop, including for a recorded runner', () => {
  const guard = new Sim(levels[1])
  hold(guard, Key.Right, 100)
  assert.equal(guard.status, 'alarm')
  assert.match(guard.reason, /Guard/)
  assert.ok(guard.keep())
  hold(guard, 0, 100)
  assert.match(guard.reason, /clone 1/)
  const cam = new Sim(levels[2])
  save(cam, solutions[2][0])
  hold(cam, Key.Up, 20)
  hold(cam, Key.Right, 155)
  assert.match(cam.reason, /Camera/)
  const laser = new Sim(levels[4])
  save(laser, solutions[4][0])
  hold(laser, Key.Up, 20)
  hold(laser, 0, 60)
  hold(laser, Key.Right, 110)
  assert.match(laser.reason, /laser/)
})

test('a 60 Hz loop ends exactly on its budget and captures each tick', () => {
  const s = new Sim(levels[0])
  hold(s, 0, 20 * HZ - 1)
  assert.equal(s.status, 'running')
  s.step(Key.Act)
  s.step(Key.Right)
  assert.equal(s.status, 'ended')
  assert.equal(s.tick, 1200)
  assert.equal(s.record.length, 1200)
  assert.deepEqual(s.record[1199], { x: 2, z: 5, input: Key.Act, result: 'miss' })
  assert.equal(new Sim(levels[3]).duration, 16 * HZ)
})

test('camera feed shuts off while a clone moves and recovers on schedule', () => {
  const s = new Sim(levels[2])
  save(s, solutions[2][0])
  hold(s, Key.Down, 20)
  s.step(Key.Act)
  assert.equal(s.clones[0].moving, true)
  assert.ok(s.active('Feed'))
  hold(s, 0, 6 * HZ - 2)
  assert.ok(s.active('Feed'))
  s.step(0)
  assert.equal(s.active('Feed'), false)
  assert.equal(s.active('A'), true)
  assert.equal(s.clones[0].moving, false)
})

test('the timed door needs both signals, and closes again after 81 ticks', () => {
  const s = new Sim(levels[3])
  save(s, solutions[3][0])
  save(s, solutions[3][1])
  hold(s, 0, 120)
  const open = () => s.sightRange({ x: 5, z: 4 }, 1, 0, 2) === 2
  assert.ok(s.active('A'))
  assert.equal(open(), false)
  s.step(0)
  assert.equal(open(), true)
  hold(s, 0, 80)
  assert.equal(open(), false)
  assert.ok(s.active('A'))
})

test('retry discards one run, five-clone limit applies, restart clears the level', () => {
  const s = new Sim(levels[0])
  for (let i = 0; i < 5; i++) save(s, [0, i])
  s.step(Key.Right)
  s.end()
  assert.equal(s.keep(), false)
  s.retry()
  assert.equal(s.record.length, 0)
  assert.equal(s.tapes.length, 5)
  s.remove(2)
  assert.deepEqual(s.tapes.map(t => t[1].input), [0, 1, 3, 4])
  s.restart()
  assert.equal(s.clones.length, 0)
  assert.equal(s.tick, 0)
})
