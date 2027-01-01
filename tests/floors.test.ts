import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HEIGHT, elevation, levelOpen, levels, tierOpen, tiers } from '../src/levels.ts'
import { Key, Sim } from '../src/sim.ts'

const find = (name: string) => levels.find(l => l.name === name)!
const hold = (s: Sim, input: number, ticks: number) => { for (let i = 0; i < ticks; i++) s.step(input) }

test('maps are rectangular and everything stands on free floor', () => {
  assert.equal(new Set(levels.map(l => l.name)).size, levels.length)
  for (const l of levels) {
    for (const row of [...l.tiles, ...l.upper ?? l.tiles]) assert.equal(row.length, l.tiles[0].length, l.name)
    assert.equal((l.upper ?? l.tiles).length, l.tiles.length, l.name)
    for (const p of [l.start, l.loot, l.exit, ...l.pads, ...l.panels, ...l.guards, ...l.doors, ...l.belts ?? [], ...(l.ports ?? []).flat(), ...l.guards.flatMap(g => g.patrol ?? [])]) {
      assert.equal(l.tiles[p.z][p.x], '.', `${l.name} ${p.x},${p.z}`)
      assert.ok([0, HEIGHT].includes(elevation(l, p)), `${l.name} ${p.x},${p.z} is on stairs`)
    }
  }
})

test('each tier opens after enough wins in the one before', () => {
  assert.deepEqual(tiers.map((_, t) => levels.filter(l => l.tier === t).length), [4, 4, 4, 20, 20, 20, 20, 20])
  const rookie = levels.filter(l => l.tier === 0).map(l => l.name), crew = levels.filter(l => l.tier === 1).map(l => l.name)
  assert.equal(tierOpen(1, rookie.slice(0, 2)), false)
  assert.equal(tierOpen(1, rookie.slice(1)), true)
  assert.equal(tierOpen(2, crew), false)
  assert.equal(tierOpen(2, [...rookie, ...crew.slice(1)]), true)
  const nine = levels.filter(l => l.tier === 3).slice(0, 9).map(l => l.name), master = levels.filter(l => l.tier === 2).map(l => l.name)
  assert.equal(tierOpen(4, [...rookie, ...crew, ...master, ...nine]), false)
  assert.equal(tierOpen(4, [...rookie, ...crew, ...master, ...nine, levels.filter(l => l.tier === 3)[9].name]), true)
  // A heist that was already won stays open.
  assert.equal(levelOpen(find('Crossed Wires'), ['Crossed Wires']), true)
})

test('runners reach the upper floor only by the stairs, which rise smoothly', () => {
  const l = find('High Ground')
  const climb = new Sim(l)
  hold(climb, Key.Left, 20)
  let last = 0
  for (let i = 0; i < 100; i++) {
    climb.step(Key.Up)
    const h = elevation(l, climb.player)
    assert.ok(h >= last && h - last < 0.05)
    last = h
  }
  assert.equal(last, HEIGHT)
  hold(climb, Key.Right, 120)
  assert.ok(climb.player.x < 3.5, 'The edge of the upper floor should have a railing')
  const below = new Sim(l)
  hold(below, Key.Right, 20)
  hold(below, Key.Up, 120)
  hold(below, Key.Left, 120)
  assert.ok(below.player.x > 3.5, 'Nobody should climb up from the ground')
})

test('sight and sound stay on their own floor', () => {
  const l = find('Two Alarms')
  const s = new Sim(l)
  // From the foot and the top of the stairs, looking along them.
  assert.ok(s.sightRange({ x: 8, z: 6 }, 0, -1, 6) <= 1.5)
  assert.ok(s.sightRange({ x: 8, z: 1 }, 0, 1, 6) <= 1.5)
  hold(s, Key.Up, 40)
  hold(s, Key.Left, 40)
  s.step(Key.Act)
  assert.ok(s.active('Bell'))
  assert.ok(s.guards[0].until > 0)
  assert.equal(s.guards[1].until, -1)
})
