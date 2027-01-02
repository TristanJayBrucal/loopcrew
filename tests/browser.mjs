import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { heist } from './heist.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const shots = resolve(process.env.GAME_SHOTS || resolve(root, 'screenshots'))
await mkdir(shots, { recursive: true })
const errors = []
let server, browser
let url = process.env.BASE_URL

async function openGame(viewport, mobile = false) {
  const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile })
  page.setDefaultTimeout(45_000)
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text() + ' ' + msg.location().url)
  })
  page.on('pageerror', error => errors.push(error.stack || error.message))
  await page.addInitScript(() => localStorage.setItem('loopcrew-story', 'seen'))
  await page.goto(url)
  await page.locator('#arena canvas').waitFor()
  await page.locator('#app[data-state="ready"]').waitFor()
  return page
}

const capture = (page, name) => page.screenshot({ path: resolve(shots, name + '.png') })

async function keyboard() {
  const page = await openGame({ width: 1440, height: 900 })
  const app = page.locator('#app')
  await capture(page, 'desktop')
  await page.keyboard.down('w')
  await page.waitForFunction(() => Number(document.querySelector('#app').dataset.z) < 3.5)
  await page.keyboard.up('w')
  await page.keyboard.press('Space')
  await page.locator('#app[data-state="ended"]').waitFor()
  const tape = await app.evaluate(el => ({ z: +el.dataset.z, ticks: +el.dataset.tick }))
  assert.ok(tape.z < 3.5 && tape.ticks > 0)
  await capture(page, 'loop-ended')
  await page.locator('#keep').click()
  await page.locator('#app[data-clones="1"]').waitFor()
  await page.keyboard.down('ArrowRight')
  await page.waitForFunction(() => +document.querySelector('#app').dataset.x > 2.6)
  await page.keyboard.up('ArrowRight')
  await page.waitForFunction(ticks => +document.querySelector('#app').dataset.tick >= ticks, tape.ticks)
  const replay = await app.evaluate(el => ({ ...el.dataset }))
  assert.equal(replay.state, 'running')
  assert.equal(+replay.z, 5, 'The player should start the next loop back at spawn')
  assert.equal(+replay.cloneZ, tape.z, 'The clone should repeat the recorded walk independently')
  await capture(page, 'clone')
  await page.keyboard.press('Escape')
  await page.locator('#music').click()
  assert.match(await page.locator('#music').textContent(), /music on/)
  await page.reload()
  await page.keyboard.press('p')
  assert.match(await page.locator('#music').textContent(), /music on/, 'The music setting should survive a reload')
  await page.close()
  console.log('Keyboard movement, ending a loop, Keep, clone replay and the music setting passed')
}

async function touch() {
  const page = await openGame({ width: 390, height: 844 }, true)
  const session = await page.context().newCDPSession(page)
  const stick = page.locator('#stick')
  await stick.waitFor()
  await capture(page, 'mobile')
  const box = await stick.boundingBox()
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  const send = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  await send('touchStart', [{ x, y, id: 1 }])
  await send('touchMove', [{ x: x + box.width * 0.42, y, id: 1 }])
  await page.waitForFunction(() => {
    const d = document.querySelector('#app').dataset
    return d.state === 'running' && Math.hypot(+d.x - 2, +d.z - 5) > 0.25
  })
  await send('touchEnd', [])
  await page.locator('#action').tap()
  // Empty floor yields a recorded miss, so the tap must reach the simulation.
  await page.locator('#app[data-action="miss"]').waitFor()
  await capture(page, 'touch')
  await page.locator('#end').tap()
  await page.locator('#app[data-state="ended"]').waitFor()
  await page.close()
  console.log('Touch joystick, interaction and ending a loop passed')
}

async function dialogs() {
  const page = await openGame({ width: 1280, height: 800 })
  const focused = () => page.evaluate(() => document.activeElement.closest('#modal') && document.activeElement.id)
  await page.keyboard.down('Space')
  await page.keyboard.down('Space')
  await page.keyboard.up('Space')
  assert.equal(await page.locator('#app').getAttribute('data-state'), 'ended', 'Holding Space must not also press Keep')
  // Both taps go out in one task, so a slow machine cannot stretch the gap.
  await page.locator('#retry').click()
  const blocked = await page.evaluate(() => [1, 2].map(() => !document.body.dispatchEvent(
    new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true }))))
  assert.deepEqual(blocked, [true, true], 'A double tap must not also press Keep')
  const order = [await focused()]
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Tab'); order.push(await focused()) }
  assert.deepEqual(order, ['keep', 'retry', 'restart', 'keep'], 'Tab should stay inside the dialog')
  await page.keyboard.press('Shift+Tab')
  assert.equal(await focused(), 'restart')
  await page.keyboard.press('Tab')
  await page.waitForTimeout(450)
  await page.keyboard.press('Space')
  await page.locator('#app[data-clones="1"]').waitFor()

  for (const [saved, marks] of [['null', 0], ['{"a":1}', 0], ['[0,0,"x",99]', 1], ['{', 0]]) {
    await page.evaluate(value => localStorage.setItem('loopcrew-wins', value), saved)
    await page.reload()
    await page.locator('#app[data-state="ready"]').waitFor()
    await page.evaluate(() => document.querySelector('#levels').click())
    assert.equal(await page.locator('.tabs svg').count(), 7, 'Later tiers should be locked')
    assert.equal(await page.locator('.level:enabled').count(), 4, 'Level select should open with saved data ' + saved)
    assert.equal(await page.locator('.level .stars .on').count(), marks)
  }
  // Three of the original five wins open the Crew tier, and Time Lock moved.
  for (const [saved, open, won] of [['[0,1,3]', 1, 2], ['[0,1,2]', 4, 3],
    ['["Pressure Point","High Ground","Blind Spot"]', 4, 3]]) {
    await page.evaluate(value => localStorage.setItem('loopcrew-wins', value), saved)
    await page.reload()
    await page.locator('#app[data-state="ready"]').waitFor()
    await page.locator('#levels').click()
    assert.match(await page.locator('#modal h3 small').textContent(), new RegExp('^' + won + ' / 4 won'))
    await page.locator('#tier1').click()
    assert.equal(await page.locator('.level:enabled').count(), open, 'Open Crew heists with saved data ' + saved)
  }
  await capture(page, 'levels')
  await page.close()

  // This page reports errors on purpose, so it skips the shared error listeners.
  const plain = await browser.newPage()
  await plain.addInitScript(() => { HTMLCanvasElement.prototype.getContext = (get => function (type, ...rest) {
    return type.startsWith('webgl') ? null : get.call(this, type, ...rest)
  })(HTMLCanvasElement.prototype.getContext) })
  await plain.goto(url)
  await plain.getByRole('dialog', { name: 'Graphics unavailable' }).waitFor()
  await capture(plain, 'no-webgl')
  await plain.close()
  console.log('Dialog keys, damaged saves and the WebGL message passed')
}

async function story() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(45_000)
  page.on('pageerror', error => errors.push(error.stack || error.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  const state = name => page.locator('#app[data-state="' + name + '"]').waitFor()
  await page.goto(url)
  await state('story')
  await capture(page, 'story')
  const titles = []
  for (let i = 0; i < 5; i++) {
    titles.push(await page.locator('#storyTitle').textContent())
    // Both the button and the keyboard turn the page.
    if (i % 2) await page.keyboard.press('ArrowRight')
    else await page.locator('#storyNext').click()
  }
  assert.equal(new Set(titles).size, 5, 'Each page of the story should be different')
  await state('ready')
  assert.equal(await page.locator('#app').getAttribute('data-tick'), '0', 'The story must not start the clock')
  await page.reload()
  await state('ready')
  // Watching it again in the middle of a loop must keep that loop.
  await page.keyboard.press('e')
  await state('running')
  await page.keyboard.press('Escape')
  const tick = await page.locator('#app').getAttribute('data-tick')
  await page.locator('#watchStory').click()
  await state('story')
  await page.locator('#storySkip').click()
  await state('paused')
  assert.equal(await page.locator('#app').getAttribute('data-tick'), tick)
  await page.locator('#resume').click()
  await state('running')
  await page.close()
  console.log('Opening story, skipping and rewatching passed')
}

try {
  if (!url) {
    server = await createServer({ root, server: { host: '127.0.0.1', port: 0 } })
    await server.listen()
    url = 'http://127.0.0.1:' + server.httpServer.address().port
  }
  browser = await chromium.launch({
    timeout: 120_000,
    channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
    args: ['--enable-unsafe-swiftshader'],
  })
  await keyboard()
  await touch()
  await dialogs()
  await story()
  await Promise.all([heist(browser, url, shots, errors), heist(browser, url, shots, errors, true)])
  assert.deepEqual(errors, [])
  console.log('No browser errors. Screenshots saved in ' + shots)
} finally {
  if (errors.length) console.error(errors.join('\n'))
  await browser?.close()
  await server?.close()
}
