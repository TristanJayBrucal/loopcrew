import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { levels } from '../src/levels.ts'
import { solutions } from './solutions.ts'
import { Key, HZ } from '../src/sim.ts'

// Advance the browser clock in small increments so keyboard transitions land
// in the same simulation windows on fast and slow graphics hardware.
// The two parts share nothing, so they can run side by side.
export async function heist(browser, url, shots, errors, later = false) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'))
  await page.addInitScript(() => localStorage.setItem('loopcrew-story', 'seen'))
  await page.goto(url)
  const state = () => page.locator('#app').evaluate(el => ({ ...el.dataset }))
  const advance = async ms => {
    while (ms > 0) {
      const step = Math.min(ms, 200)
      await page.clock.fastForward(step)
      ms -= step
    }
  }
  const hold = async (key, ms) => {
    await page.keyboard.down(key)
    await advance(ms)
    await page.keyboard.up(key)
  }
  const click = async selector => {
    await page.locator(selector).evaluate(b => b.click())
    await advance(50)
  }
  const shot = name => page.screenshot({ path: resolve(shots, name + '.png') })
  // Replay the remaining solutions as regular key events, including idle
  // intervals. Each clock increment is capped above to match the frame budget.
  const keys = new Map([[Key.Up, 'w'], [Key.Left, 'a'], [Key.Down, 's'], [Key.Right, 'd'], [Key.Act, 'e']])
  const msAt = tick => Math.ceil(1000 * tick / HZ)
  async function record(inputs) {
    if (inputs[0] === 0) {
      // Start the clock without moving. Cycle 1x -> 2x -> 4x -> 1x.
      for (let i = 0; i < 3; i++) await page.keyboard.press('f')
    }
    for (let from = 0; from < inputs.length;) {
      let to = from + 1
      while (to < inputs.length && inputs[to] === inputs[from]) to++
      const key = keys.get(inputs[from])
      const ms = msAt(to) - msAt(from)
      if (key) await hold(key, ms)
      else await advance(ms)
      from = to
    }
  }

  await advance(50)
  if (!later) await classics()
  else await laterTiers()
  await page.close()

  async function classics() {
    await hold('w', 1334)
    await page.keyboard.press('Space')
    await click('#keep')
    await hold('w', 334)
    await hold('d', 2667)
    await hold('w', 1000)
    await hold('e', 50)
    assert.equal((await state()).carrier, '0', JSON.stringify(await state()))
    await shot('loot')
    await hold('d', 334)
    await hold('s', 1450)
    const won = await state()
    assert.equal(won.state, 'won', JSON.stringify(won))
    await shot('won')
    await click('#watch')
    assert.equal((await state()).state, 'replay')
    await page.keyboard.press('f')
    await advance(4000)
    const replay = await state()
    assert.equal(replay.state, 'won')
    assert.equal(replay.tick, won.tick)
    await click('#next')
    assert.equal((await state()).level, '2')
    await shot('guard')
    await hold('d', 1600)
    assert.equal((await state()).state, 'alarm')
    await click('#retry')
    await click('#levels')
    await click('#level2')
    await shot('heist')
    await hold('w', 1334)
    await page.keyboard.press('Space')
    await click('#keep')
    await click('#slots button')
    await click('#delete')
    assert.equal((await state()).clones, '0')
    console.log('Win, full replay, fast-forward, alarm, retry, level menu and deletion passed')

    for (let i = 1; i < 12; i++) {
      if (i === 1) {
        await click('#levels')
        await click('#level1')
      } else await click('#next')
      assert.equal(+(await state()).level, i + 1)
      const runs = solutions[i]
      for (const tape of runs.slice(0, -1)) {
        await record(tape)
        await page.keyboard.press('Space')
        await click('#keep')
      }
      if (i === 5) {
        await hold('s', 334)
        await hold('e', 50)
        await hold('a', 500)
        await advance(400)
        assert.equal(await page.locator('#slots button').nth(1).textContent(), '!')
        await shot('confused')
        await page.keyboard.press('r')
        await advance(50)
      }
      await record(runs.at(-1))
      const end = await state()
      assert.equal(end.state, 'won', 'Level ' + (i + 1) + ' ' + JSON.stringify(end))
      console.log('Level ' + (i + 1) + ' won through keyboard input')
    }
    await shot('complete')
  }

  async function laterTiers() {
    // One heist from each later tier. The other solutions run without a browser.
    await page.evaluate(names => localStorage.setItem('loopcrew-wins', JSON.stringify(names)), levels.map(l => l.name))
    await page.reload()
    await advance(50)
    for (const tier of [3, 4, 5, 6, 7]) {
      const i = levels.findIndex(l => l.tier === tier) + 10
      await click('#levels')
      await click('#tier' + tier)
      await click('#level' + i)
      for (const tape of solutions[i].slice(0, -1)) {
        await record(tape)
        await page.keyboard.press('Space')
        await click('#keep')
      }
      await record(solutions[i].at(-1))
      if ((await state()).state === 'running') await advance(200)
      const end = await state()
      assert.equal(end.state, 'won', levels[i].name + ' ' + JSON.stringify(end))
      await shot('tier' + tier)
      console.log(levels[i].name + ' won through keyboard input')
      await click('#next')
    }
  }
}
