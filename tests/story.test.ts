import assert from 'node:assert/strict'
import test from 'node:test'
import { beats, Scene } from '../src/story.ts'

const play = (n: number) => {
  const scene = new Scene(beats[n])
  for (let i = beats[n].from; i < beats[n].to; i++) scene.step()
  return scene.sim
}
const open = (n: number) => { const s = play(n); return s.level.doors.every(d => d.needs.every(id => s.active(id))) }

test('the story acts out what its captions say', () => {
  assert.equal(open(1), false, 'The door starts shut')
  assert.equal(open(2), true, 'Standing on the plate opens it')
  assert.equal(play(3).clones.length, 1, 'The watch leaves a clone behind')
  const last = play(4)
  assert.equal(last.carrier, 0, 'Wren ends up with the diamond')
  assert.equal(last.clones[0].confused, false)
  assert.equal(last.status, 'running')
})
