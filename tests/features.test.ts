import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Level } from '../src/levels.ts'
import { HZ, Key, Sim } from '../src/sim.ts'

const room: Level = {
  name: 'Test room', tier: 0, hint: '', guide: [], tiles: Array(5).fill('............'),
  start: { x: 1, z: 2 }, loot: { x: 11, z: 0 }, exit: { x: 11, z: 4 },
  pads: [], panels: [], doors: [], cameras: [], guards: [], lasers: [],
}
const hold = (s: Sim, input: number, ticks: number) => { for (let i = 0; i < ticks; i++) s.step(input) }

const near = (a: number, b: number, gap = 0.06) => assert.ok(Math.abs(a - b) <= gap, `${a} should be close to ${b}`)

test('a belt carries an idle runner, doubles a walk and cannot be climbed', () => {
  const belts = [3, 4, 5].map(x => ({ x, z: 2, dx: 1, dz: 0 }))
  const idle = new Sim({ ...room, belts })
  hold(idle, Key.Right, 31)
  hold(idle, 0, 100)
  assert.ok(idle.player.x > 5.4 && idle.player.x < 5.7, String(idle.player.x))
  hold(idle, Key.Left, 100)
  assert.ok(idle.player.x >= 5.4, 'Walking against the belt should go nowhere')
  const quick = new Sim({ ...room, belts })
  hold(quick, Key.Right, 30 + 30 + 10)
  assert.equal(quick.player.x, 6)
})

test('a teleporter moves a runner once until they step away, and works both ways', () => {
  const s = new Sim({ ...room, ports: [[{ x: 3, z: 2 }, { x: 9, z: 2 }]] })
  hold(s, Key.Right, 40)
  assert.equal(s.player.x, 9)
  hold(s, 0, 60)
  assert.equal(s.player.x, 9)
  hold(s, Key.Right, 20)
  hold(s, Key.Left, 20)
  assert.equal(s.player.x, 3)
})

test('a patrol repeats, answers a noise and picks up where it stopped', () => {
  const s = new Sim({ ...room, start: { x: 0, z: 4 },
    guards: [{ x: 4, z: 0, dx: 1, dz: 0, range: 2, angle: 64, patrol: [{ x: 4, z: 0 }, { x: 8, z: 0 }] }],
    panels: [{ x: 0, z: 4, id: 'Bell', kind: 'decoy', duration: 1, noiseAt: { x: 6, z: 2 } }] })
  hold(s, 0, 160)
  near(s.guards[0].x, 8)
  hold(s, 0, 160)
  near(s.guards[0].x, 4)
  hold(s, 0, 50)
  s.step(Key.Act)
  hold(s, 0, 50)
  assert.ok(s.guards[0].z > 0)
  hold(s, 0, 400)
  assert.equal(s.guards[0].until, -1)
  assert.equal(s.guards[0].z, 0)
})

test('a sweeping camera turns both ways on schedule and sees only where it points', () => {
  const s = new Sim({ ...room, start: { x: 9, z: 4 }, cameras: [{ x: 5, z: 0, dx: 0, dz: 1, range: 6, angle: 30, sweep: { arc: 120, period: 4 } }] })
  const aim = () => Math.round(Math.atan2(s.cameras[0].dx, s.cameras[0].dz) * 180 / Math.PI)
  assert.equal(aim(), 0)
  hold(s, 0, HZ)
  near(aim(), -60, 2)
  hold(s, 0, HZ)
  near(aim(), 0, 2)
  hold(s, 0, HZ)
  assert.equal(s.status, 'alarm', 'The runner at 45 degrees should be seen on the way to 60')
})
