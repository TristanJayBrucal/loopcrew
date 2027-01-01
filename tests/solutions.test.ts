import assert from 'node:assert/strict'
import { test } from 'node:test'
import { levels } from '../src/levels.ts'
import { HZ, Sim } from '../src/sim.ts'
import { solutions } from './solutions.ts'

test('every heist has a solution', () => assert.equal(solutions.length, levels.length))

for (const [index, level] of levels.entries()) {
  test(`${level.name} can be won with ${solutions[index].length} runs`, () => {
    const sim = new Sim(level)
    const runs = solutions[index]
    for (const [i, tape] of runs.entries()) {
      for (const [tick, input] of tape.entries()) {
        sim.step(input)
        assert.notEqual(sim.status, 'alarm', `Run ${i + 1}, tick ${tick + 1}: ${sim.reason}`)
        if (sim.status === 'won') break
      }
      assert.equal(sim.clones.length, i)
      assert.ok(sim.clones.every(c => !c.confused), `Clone diverged in run ${i + 1}`)
      if (i < runs.length - 1) {
        sim.end()
        assert.equal(sim.status, 'ended')
        assert.ok(sim.keep())
      }
    }
    assert.equal(sim.status, 'won', sim.reason)
    assert.ok(sim.tapes.length <= level.par!.clones && sim.tick <= level.par!.seconds * HZ, 'The solution should earn every star')
  })
}
