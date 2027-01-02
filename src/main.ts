import './style.css'
import { levelOpen, levels, pass, tierOpen, tiers, type Level } from './levels'
import { Sim, Key, HZ, LIMIT, type Tape } from './sim'
import { View } from './view'
import { Sound } from './audio'
import { shades } from './models'
import { icon } from './icons'
import { beats, Scene, stage } from './story'

const el = (id: string) => document.getElementById(id)!
const app = el('app')
const track = el('tracks') as HTMLCanvasElement
const ctx = track.getContext('2d')!
const sound = new Sound()
const view = createView()
// Without WebGL nothing can be drawn, so explain that in place of an empty board.
function createView() {
  try {
    return new View(el('arena'))
  } catch (error) {
    for (const part of app.children) if (part.id !== 'shade') part.setAttribute('inert', '')
    el('modal').innerHTML = '<div class="eyebrow">Loopcrew</div><h2 id="modalTitle">Graphics unavailable</h2>' +
      '<p>LOOPCREW needs WebGL 2, and this browser could not start it.</p>' +
      '<p>Turn on hardware acceleration in your browser settings, update the browser or try another one.</p>' +
      '<button id="reload" class="primary">Try again</button>'
    el('reload').onclick = () => location.reload()
    el('shade').hidden = false
    el('reload').focus()
    throw error
  }
}
const colors = shades.map(n => '#' + n.toString(16).padStart(6, '0'))
const number = (n: number) => String(n).padStart(2, '0')
const setText = (e: Element, value: string) => { if (e.textContent !== value) e.textContent = value }
document.querySelectorAll<HTMLElement>('[data-icon]').forEach(i => { i.innerHTML = icon(i.dataset.icon!) })

const directions: Record<string, number> = {
  KeyW: Key.Up, ArrowUp: Key.Up, KeyA: Key.Left, ArrowLeft: Key.Left,
  KeyS: Key.Down, ArrowDown: Key.Down, KeyD: Key.Right, ArrowRight: Key.Right,
}
const keys = new Set<string>()
let index = 0, sim: Sim, started = false, speed = 1, attempt = 1
let overlay = '', action = false, joystick = 0, captured: number | null = null
let pressed = 0
let last = performance.now(), accumulator = 0, elapsed = 0, toastUntil = 0
let afterglow = 0, openedAt = 0
let replay: { winner: Sim; frames: Tape } | undefined
let complete: string[] = []
try {
  const saved: unknown = JSON.parse(localStorage.getItem('loopcrew-wins') || '[]')
  // Wins were once saved as positions in the original five levels.
  const original = ['Pressure Point', 'False Signal', 'Blind Spot', 'Time Lock', 'Crossed Wires']
  // Ignore anything that is not a known level, in case the saved data is damaged.
  if (Array.isArray(saved)) complete = levels.map(l => l.name)
    .filter(name => saved.includes(name) || (original.includes(name) && saved.includes(original.indexOf(name))))
} catch { /* Storage can be unavailable. */ }
try { sound.music = localStorage.getItem('loopcrew-music') !== 'off' } catch { /* Storage can be unavailable. */ }

// The best run of each heist. Stars is a set of bits: 1 win, 2 small crew, 4 fast.
type Best = { ticks: number; clones: number; stars: number }
const best: Record<string, Best> = {}
try {
  const saved: unknown = JSON.parse(localStorage.getItem('loopcrew-best') || '{}')
  for (const l of levels) {
    const b = (saved as Record<string, Partial<Best>> | null)?.[l.name]
    if (b && [b.ticks, b.clones, b.stars].every(n => Number.isInteger(n) && n! >= 0)) best[l.name] = b as Best
  }
} catch { /* Storage can be unavailable. */ }
const starsOf = (l: Level) => best[l.name]?.stars ?? (complete.includes(l.name) ? 1 : 0)
const starCount = (bits: number) => [1, 2, 4].filter(b => bits & b).length
const starRow = (bits: number) => '<em class="stars" role="img" aria-label="' + starCount(bits) + ' of 3 stars">' +
  [1, 2, 3].map(n => '<i' + (n <= starCount(bits) ? ' class="on"' : '') + '>' + icon('star') + '</i>').join('') + '</em>'

const calm = matchMedia('(prefers-reduced-motion: reduce)')
// A tint washes over the floor and fades: cyan for a rewind, red for an alarm.
function wash(kind: 'rewind' | 'alarm' | 'won') {
  const fx = el('fx')
  fx.dataset.kind = kind
  fx.getAnimations().forEach(a => a.cancel())
  fx.animate(kind === 'rewind' && !calm.matches
    ? [{ opacity: 0.8, backgroundPositionY: '0%' }, { opacity: 0, backgroundPositionY: '-160%' }]
    : [{ opacity: kind === 'rewind' ? 0.3 : 0.75 }, { opacity: 0 }],
  { duration: kind === 'rewind' ? 420 : 1100, easing: 'ease-out' })
}

// The opening story. It shows once, and the help and pause menus can replay it.
let scene: Scene | undefined, page = 0
function tell(n: number) {
  page = n
  const beat = beats[n], rewound = n > 0 && beat.loop > beats[n - 1].loop
  scene = new Scene(beat)
  view.focus = beat.focus
  accumulator = 0
  el('storyTitle').textContent = beat.title
  el('storyText').textContent = beat.text
  el('storyDots').innerHTML = beats.map((_, i) => '<i' + (i === n ? ' class="on"' : '') + '></i>').join('')
  el('storyNext').textContent = n < beats.length - 1 ? 'Next' : 'Start the job'
  if (rewound) {
    sound.play('reset')
    wash('rewind')
  }
}
function story() {
  close()
  overlay = 'story'
  if (view.level !== stage) view.load(stage)
  for (const part of document.querySelectorAll('header, #field, footer')) part.setAttribute('inert', '')
  el('story').hidden = false
  tell(0)
  updateHud()
  el('storyNext').focus({ preventScroll: true })
}
function leaveStory() {
  try { localStorage.setItem('loopcrew-story', 'seen') } catch { /* Optional persistence. */ }
  scene = view.focus = undefined
  accumulator = 0
  el('story').hidden = true
  for (const part of document.querySelectorAll('[inert]')) part.removeAttribute('inert')
  if (view.level !== sim.level) view.load(sim.level)
  close()
  // A loop that was already under way waits behind the pause menu.
  if (started) pause()
  else updateHud()
}
const turnPage = () => { if (page < beats.length - 1) tell(page + 1); else leaveStory() }
el('storySkip').onclick = e => { e.stopPropagation(); leaveStory() }
el('story').onclick = turnPage

function clearInput() {
  keys.clear()
  pressed = 0
  action = false
  joystick = 0
  captured = null
  el('stick').firstElementChild!.removeAttribute('style')
}
function toast(message = '', seconds = 1.5) {
  el('toast').textContent = message
  toastUntil = elapsed + seconds
}
function setSpeed(value: number) {
  speed = value
  el('speed').classList.toggle('fast', value !== 1)
  el('speed').lastElementChild!.textContent = value + '×'
}
function start() {
  if (!started) {
    started = true
    last = performance.now()
    accumulator = 0
    sound.play('start')
  }
}
function close() {
  overlay = ''
  el('shade').hidden = true
  el('modal').replaceChildren()
  clearInput()
  last = performance.now()
}
function reset() {
  close()
  replay = undefined
  started = false
  accumulator = 0
  app.dataset.action = ''
  setSpeed(1)
  toast()
  el('replaying').hidden = true
  el('end').querySelector('span')!.textContent = 'End loop'
  refreshCrew()
  updateHud()
}
function selectLevel(i: number) {
  index = i
  sim = new Sim(levels[i])
  attempt = 1
  view.load(sim.level)
  app.dataset.intro = app.dataset.intro === 'a' ? 'b' : 'a'
  el('tier').textContent = tiers[sim.level.tier]
  el('levelNum').textContent = number(i + 1)
  el('levelCount').textContent = '/ ' + number(levels.length)
  el('name').textContent = sim.level.name
  el('scale').innerHTML = Array.from({length: 5}, (_, n) =>
    '<span>' + (n * sim.duration / HZ / 4) + 's</span>').join('')
  reset()
}
function retry() {
  if (replay) { stopReplay(); return }
  sim.retry()
  sound.play('reset')
  wash('rewind')
  reset()
}
function restart() {
  sim.restart()
  attempt = 1
  sound.play('reset')
  wash('rewind')
  reset()
}
function keep() {
  if (!sim.keep()) return
  sound.play('keep')
  wash('rewind')
  attempt++
  reset()
}
function end() {
  if (replay) { stopReplay(); return }
  if (!sim.tick) sim.step(0)
  sim.end()
  result()
}
function cycleSpeed() {
  setSpeed(speed === 1 ? 2 : speed === 2 ? 4 : 1)
  start()
}
function watch() {
  replay = { winner: sim, frames: sim.record }
  sim = new Sim(sim.level, sim.tapes)
  close()
  setSpeed(1)
  toast()
  accumulator = 0
  started = true
  el('replaying').hidden = false
  el('end').querySelector('span')!.textContent = 'Skip replay'
}
function stopReplay() {
  sim = replay!.winner
  replay = undefined
  el('replaying').hidden = true
  el('end').querySelector('span')!.textContent = 'End loop'
  result(false)
}

function refreshCrew() {
  el('slots').replaceChildren()
  el('total').textContent = sim.tapes.length + ' / ' + LIMIT
  el('loop').textContent = 'Loop ' + number(attempt)
  for (let i = 0; i < LIMIT; i++) {
    const tape = sim.tapes[i]
    const slot = document.createElement(tape ? 'button' : 'span')
    if (tape) {
      slot.textContent = String(i + 1)
      slot.style.color = colors[i]
      slot.title = 'Delete clone ' + (i + 1) + ' · ' + (tape.length / HZ).toFixed(2) + 's'
      slot.setAttribute('aria-label', 'Delete clone ' + (i + 1))
      slot.onclick = () => {
        if (overlay || replay) return
        dialog('delete', 'Crew management', 'Delete clone ' + (i + 1) + '?',
          '<p>This restarts the current loop. Other clones keep their recordings and may lose their timing.</p>', [
            ['delete', 'Delete clone', 'trash', () => { sim.remove(i); reset() }], ['cancel', 'Cancel', '', close],
          ], true)
      }
    } else slot.innerHTML = icon('clone')
    el('slots').append(slot)
  }
}

function timeline() {
  const w = track.clientWidth, h = track.clientHeight
  if (track.width !== w * 2 || track.height !== h * 2) {
    track.width = w * 2
    track.height = h * 2
  }
  ctx.setTransform(2, 0, 0, 2, 0, 0)
  ctx.clearRect(0, 0, w, h)
  for (let i = 0; i <= sim.duration / HZ * 4; i++) {
    ctx.fillStyle = i % 4 === 0 ? '#46536b' : '#29364c'
    const size = i % 4 === 0 ? h * 0.73 : h * 0.34
    ctx.fillRect(i * w * HZ / sim.duration / 4, (h - size) / 2, 1, size)
  }
  const unit = w / sim.duration, rows = sim.tapes.length + 1
  const dh = h / rows
  const draw = (tape: Tape, row: number, color: string, stop = -1) => {
    const y = row * dh
    ctx.fillStyle = color
    ctx.globalAlpha = 0.28
    ctx.fillRect(0, y, tape.length * unit, dh - 0.55)
    ctx.globalAlpha = 1
    let from = -1
    for (let i = 0; i <= tape.length; i++) {
      const f = tape[i]
      if (f && (f.input & 15)) {
        if (from < 0) from = i
      } else if (from >= 0) {
        ctx.fillRect(from * unit, y + dh * 0.16, (i - from) * unit, dh * 0.63)
        from = -1
      }
      if (f?.result) {
        ctx.fillStyle = '#fff'
        ctx.fillRect(i * unit, y, 3, dh)
        ctx.fillStyle = color
      }
    }
    if (stop >= 0) {
      ctx.fillStyle = '#ff4966'
      ctx.fillRect(stop * unit, y, Math.max(4, (sim.tick - stop) * unit), dh)
    }
  }
  sim.tapes.forEach((t, i) => draw(t, i, colors[i], sim.clones[i].stoppedAt))
  draw(sim.record, rows - 1, '#ffda36')
  el('cursor').style.left = 100 * sim.tick / sim.duration + '%'
}

const interactions = { decoy: 'Trigger decoy', camera: 'Disable camera', timer: 'Start vault timer', laser: 'Disable laser' }
function hint() {
  const target = sim.target()
  if (replay) return 'Watching your winning run with every clone.'
  if (sim.carrier !== null) return sim.carrier ? 'Your clone has the loot. Keep its route clear.' : 'Loot secured. Move onto the green exit.'
  if (target === 'loot') return 'Press E to grab the loot.'
  if (target) return sim.active(target.id) ? 'Switch active.' : 'Press E · ' + interactions[target.kind]
  if (sim.level.pads.some(p => Math.hypot(p.x - sim.player.x, p.z - sim.player.z) <= 0.56))
    return 'Plate active. End the loop and choose Keep to leave a clone here.'
  if (index === 0) return sim.clones.length
    ? 'Cross the open door and press E beside the loot.'
    : !started && !matchMedia('(pointer:coarse), (max-width:760px)').matches
      ? 'Hold W to reach the blue plate, then end the loop to create a clone.'
      : 'Stand on the blue plate, then end the loop to create a clone.'
  return sim.level.hint
}
function updateHud() {
  const ticks = Math.max(0, sim.duration - sim.tick)
  const time = Math.ceil(100 * ticks / HZ)
  setText(el('seconds'), number(Math.floor(time / 100)))
  setText(el('ms'), '.' + number(time % 100))
  el('clock').classList.toggle('late', ticks <= HZ * 5)
  el('meter').firstElementChild!.setAttribute('style', 'transform:scaleX(' + ticks / sim.duration + ')')
  setText(el('runState'), replay ? 'Replay' : started ? 'Recording' : 'Ready')
  setText(el('objective').lastElementChild!, sim.carrier === null ? 'Steal the loot and reach the exit' : 'Reach the exit with the loot')
  setText(el('hint').lastElementChild!, hint())
  if (elapsed > toastUntil && el('toast').textContent) toast()
  for (const a of sim.clones) {
    const slot = el('slots').children[a.id - 1] as HTMLElement
    slot.style.color = a.confused ? '#ff5272' : colors[a.id - 1]
    setText(slot, a.confused ? '!' : String(a.id))
  }
  app.dataset.loot = sim.carrier === null ? '' : 'taken'
  const state = overlay === 'story' ? 'story' : overlay && overlay !== 'result' ? 'paused' : replay ? 'replay' :
    sim.status !== 'running' ? sim.status : started ? 'running' : 'ready'
  Object.assign(app.dataset, {
    state, tick: sim.tick, x: sim.player.x, z: sim.player.z, clones: sim.clones.length,
    cloneZ: sim.clones[0]?.z ?? '', level: index + 1, carrier: sim.carrier ?? '',
  })
  timeline()
}

type Choice = [string, string, string, () => void, boolean?]
function dialog(type: string, kicker: string, title: string, body: string, choices: Choice[], closable = false) {
  if (!overlay) openedAt = performance.now()
  overlay = type
  clearInput()
  const modal = el('modal')
  modal.dataset.type = type
  modal.innerHTML = '<div class="eyebrow">' + kicker + '</div><h2 id="modalTitle">' + title + '</h2>' + body
  for (const [id, label, glyph, cb, disabled] of choices) {
    const button = document.createElement('button')
    button.id = id
    button.disabled = !!disabled
    button.innerHTML = (glyph ? icon(glyph) : '') + label
    if (type === 'levels') button.className = 'level' + (id === 'level' + index ? ' current' : '')
    else if (!modal.querySelector('.primary') && !disabled) button.className = 'primary'
    button.onclick = cb
    modal.append(button)
  }
  if (closable) {
    const button = document.createElement('button')
    button.setAttribute('aria-label', 'Close')
    button.className = 'close'
    button.innerHTML = icon('close')
    button.onclick = close
    modal.append(button)
  }
  el('shade').hidden = false
  el('shade').dataset.type = ''
  modal.scrollTop = 0
  modal.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  updateHud()
}
const resetChoice: Choice = ['restart', 'Restart level', 'loop', restart]
function result(chime = true) {
  const win = sim.status === 'won', alarm = sim.status === 'alarm'
  let opened = ''
  const par = sim.level.par!
  const goals = [['Win the heist', win], ['Use ' + par.clones + (par.clones === 1 ? ' clone' : ' clones') + ' or fewer', sim.tapes.length <= par.clones],
    ['Finish in ' + par.seconds + ' seconds', sim.tick <= par.seconds * HZ]] as const
  let record = ''
  if (win && chime) {
    const old = best[sim.level.name]
    const earned = goals.reduce((bits, [, met], i) => bits | (met ? 1 << i : 0), 0)
    if (old && sim.tick < old.ticks) record = 'New best time'
    best[sim.level.name] = { ticks: Math.min(sim.tick, old?.ticks ?? Infinity), clones: Math.min(sim.tapes.length, old?.clones ?? Infinity),
      stars: starsOf(sim.level) | earned }
    try { localStorage.setItem('loopcrew-best', JSON.stringify(best)) } catch { /* Optional persistence. */ }
  }
  if (win && !complete.includes(sim.level.name)) {
    const before = tiers.filter((_, t) => tierOpen(t, complete))
    complete.push(sim.level.name)
    opened = tiers.find((name, t) => tierOpen(t, complete) && !before.includes(name)) ?? ''
    try { localStorage.setItem('loopcrew-wins', JSON.stringify(complete)) } catch { /* Optional persistence. */ }
  }
  if (chime) {
    sound.finish(win ? 'won' : alarm ? 'alarm' : 'end')
    if (win || alarm) wash(win ? 'won' : 'alarm')
    afterglow = elapsed + 2.6
  }
  const full = sim.tapes.length >= LIMIT
  const label = tiers[sim.level.tier] + ' ' + number(index + 1) + ' &nbsp; / &nbsp; ' + sim.level.name
  const details = (sim.tick / HZ).toFixed(2) + 's &nbsp; · &nbsp; ' + sim.tapes.length + ' clone' + (sim.tapes.length === 1 ? '' : 's')
  const next = index + 1 < levels.length && levelOpen(levels[index + 1], complete)
  if (win) {
    dialog('result', label, complete.length === levels.length ? 'All heists complete' : 'Heist complete',
      '<p>' + details + ' &nbsp; · &nbsp; ' + (record || 'Best ' + (best[sim.level.name].ticks / HZ).toFixed(2) + 's') + '</p><ul class="goals">' +
      goals.map(([text, met]) => '<li' + (met ? ' class="on"' : '') + '>' + icon('star') + text + '</li>').join('') + '</ul>' +
      (opened ? '<p class="opened">' + opened + ' tier unlocked</p>' :
        !next && index + 1 < levels.length ? '<p>' + unlockRule(levels[index + 1].tier) + '</p>' : ''), [
        next ? ['next', 'Next level', 'arrow', () => selectLevel(index + 1)] : ['all', 'Level select', 'grid', () => levelMenu()],
        ['watch', 'Watch full replay', 'play', watch], resetChoice,
      ])
  } else {
    const message = full ? 'Crew full. Retry and delete a clone to make room.' :
      'Keep this recording to create a clone, or retry with the current crew.'
    dialog('result', label, alarm ? '<span class="danger">Alarm triggered</span>' : sim.reason,
      '<p>' + (alarm ? sim.reason + '. ' : '') + message + '</p>', [
        ['keep', full ? 'Crew full' : 'Keep · ' + (sim.tick / HZ).toFixed(2) + 's', 'plus', keep, full],
        ['retry', 'Retry', 'loop', retry], resetChoice,
      ])
  }
  // Let the confetti or the alarm land before the dialog slides in.
  if (chime && (win || alarm)) el('shade').dataset.type = 'dramatic'
}
// Names the first tier still to be finished, even when several are locked.
function unlockRule(tier: number) {
  while (!tierOpen(tier - 1, complete)) tier--
  const left = pass(tier - 1) - levels.filter(l => l.tier === tier - 1 && complete.includes(l.name)).length
  return 'Win ' + left + ' more ' + tiers[tier - 1] + (left === 1 ? ' heist' : ' heists') + ' to unlock ' + tiers[tier] + '.'
}
function levelMenu(tab: unknown = sim.level.tier) {
  const wasWon = sim.status === 'won', tier = typeof tab === 'number' ? tab : sim.level.tier
  const own = levels.filter(l => l.tier === tier)
  dialog('levels', 'Loopcrew', 'Select level',
    '<p>' + levels.reduce((n, l) => n + starCount(starsOf(l)), 0) + ' of ' + levels.length * 3 + ' stars. Switching levels starts a new crew.</p>', own.map(l => {
      const i = levels.indexOf(l), open = levelOpen(l, complete)
      return ['level' + i, '<span>' + number(i + 1) + '</span><b>' + l.name + '</b>' +
        (open ? starRow(starsOf(l)) : icon('lock')), '', () => selectLevel(i), !open]
    }), !wasWon)
  const tabs = document.createElement('div')
  tabs.className = 'tabs'
  tiers.forEach((name, t) => {
    const button = document.createElement('button')
    button.id = 'tier' + t
    button.innerHTML = (tierOpen(t, complete) ? '' : icon('lock')) + name
    button.setAttribute('aria-pressed', String(t === tier))
    button.onclick = () => {
      levelMenu(t)
      el('tier' + t).focus({ preventScroll: true })
    }
    tabs.append(button)
  })
  const heading = document.createElement('h3')
  heading.innerHTML = tiers[tier] + '<small>' + (tierOpen(tier, complete)
    ? own.filter(l => complete.includes(l.name)).length + ' / ' + own.length + ' won' : unlockRule(tier)) + '</small>'
  el('level' + levels.indexOf(own[0])).before(tabs, heading)
}
function mute() {
  const enabled = sound.toggle()
  el('sound').innerHTML = icon(enabled ? 'volume' : 'muted')
  el('sound').setAttribute('aria-label', enabled ? 'Mute sound' : 'Enable sound')
  if (overlay === 'paused') pause()
}
function pause() {
  dialog('paused', sim.level.name, 'Paused', '', [
    ['resume', 'Resume', 'play', close],
    ...(replay ? [['skip', 'Skip replay', 'speed', stopReplay] as Choice] :
      [['retry', 'Retry loop', 'loop', retry] as Choice, resetChoice]),
    ['audio', sound.enabled ? 'Mute sound' : 'Enable sound', sound.enabled ? 'volume' : 'muted', mute],
    ['music', sound.music ? 'Turn music off' : 'Turn music on', sound.music ? 'note' : 'muted', () => {
      sound.toggleMusic()
      try { localStorage.setItem('loopcrew-music', sound.music ? 'on' : 'off') } catch { /* Optional persistence. */ }
      pause()
      el('music').focus({ preventScroll: true })
    }],
    ['watchStory', 'Watch the story', 'play', story],
  ], true)
}
function help() {
  dialog('help', 'Field guide', 'How to play',
    '<p>Move with WASD, arrows or the joystick. W moves up-right and D moves down-right. Press E near a switch or the diamond. Carry the loot onto the green exit.</p>' +
    '<p>The clock starts on your first input. End early with Space. Choose Keep to replay your movements as a clone. It stays where you stopped. Select a numbered clone to delete it.</p>' +
    '<p>Changed actions and blocked routes turn clones red. Their noise attracts guards. A red beam or a sighting of anyone ends the loop.</p>' +
    '<p>Patrols and sweeping cameras follow the same pattern every loop. Conveyor belts only go one way. Teleporters link two pads of the same color.</p>' +
    '<p>Timeline bars show movement. White marks show interactions. Press F to cycle through 1×, 2× and 4× speed.</p>' +
    '<details><summary>Show hints for ' + sim.level.name + '</summary><ol>' +
    sim.level.guide.map(s => '<li>' + s + '</li>').join('') + '</ol></details>',
    [['back', 'Got it', 'check', close], ['watchStory', 'Watch the story', 'play', story]], true)
}

for (const [id, fn] of Object.entries({ levels: levelMenu, help, pause, end, sound: mute, speed: cycleSpeed })) {
  el(id).onclick = () => { if (!overlay) (fn as () => void)() }
}
document.addEventListener('pointerdown', () => sound.unlock(), { passive: true })
document.addEventListener('click', e => {
  if ((e.target as Element).closest('button')) sound.play('click')
})
window.addEventListener('keydown', e => {
  if (e.altKey || e.metaKey || e.ctrlKey) return
  sound.unlock()
  const k = e.code
  // Space presses the focused dialog button, unless it is held or tapped again
  // from ending the loop. Everywhere else it is a game key.
  const press = overlay && !e.repeat && performance.now() - openedAt > 400
  if ((k === 'Space' && !press && overlay !== 'story') || directions[k]) e.preventDefault()
  if (e.repeat) return
  if (k === 'KeyM') { mute(); return }
  if (overlay === 'story') {
    // Space and Enter press the focused button on their own.
    if (k === 'Escape') leaveStory()
    else if (k === 'ArrowRight' || k === 'KeyE') turnPage()
    return
  }
  if (overlay) {
    if (k === 'Tab') {
      const buttons = [...el('modal').querySelectorAll<HTMLElement>('button:enabled, summary')]
      const at = buttons.indexOf(document.activeElement as HTMLElement)
      if (e.shiftKey && at <= 0) { buttons.at(-1)?.focus(); e.preventDefault() }
      else if (!e.shiftKey && (at < 0 || at === buttons.length - 1)) { buttons[0]?.focus(); e.preventDefault() }
    } else if (overlay === 'result') {
      if (k === 'KeyR' && sim.status !== 'won') retry()
      if (k === 'KeyK') keep()
    } else if (k === 'Escape') {
      if (sim.status === 'won' && !replay) result(false)
      else close()
    }
    return
  }
  if (k === 'Escape' || k === 'KeyP') pause()
  else if (k === 'Slash') help()
  else if (k === 'Space') end()
  else if (k === 'KeyF') cycleSpeed()
  else if (k === 'KeyR') retry()
  else if (!replay && (directions[k] || k === 'KeyE')) {
    if (k === 'KeyE') action = true
    else {
      keys.add(k)
      pressed |= directions[k]
    }
    start()
  }
})
window.addEventListener('keyup', e => keys.delete(e.code))
function autoPause() {
  clearInput()
  if (!overlay && started) pause()
}
window.addEventListener('blur', autoPause)
document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause() })

const stick = el('stick')
function steer(e: PointerEvent) {
  if (captured !== e.pointerId) return
  const box = stick.getBoundingClientRect()
  const x = e.clientX - box.left - box.width / 2, y = e.clientY - box.top - box.height / 2
  const length = Math.hypot(x, y), factor = Math.min(1, box.width * 0.29 / (length || 1))
  stick.firstElementChild!.setAttribute('style', 'transform:translate(' + x * factor + 'px,' + y * factor + 'px)')
  if (length < box.width * 0.09) { joystick = 0; return }
  const angle = Math.atan2(y / 0.574, x) - 33 * Math.PI / 180
  const sectors = [8, 10, 2, 6, 4, 5, 1, 9]
  joystick = sectors[(Math.round(angle * 4 / Math.PI) + 8) % 8]
  start()
}
stick.onpointerdown = e => {
  if (overlay || replay) return
  captured = e.pointerId
  stick.setPointerCapture(captured)
  steer(e)
}
stick.onpointermove = steer
stick.onlostpointercapture = e => {
  if (captured !== e.pointerId) return
  captured = null
  joystick = 0
  stick.firstElementChild!.removeAttribute('style')
}
el('action').onpointerdown = e => {
  e.preventDefault()
  if (!overlay && !replay) { action = true; start() }
}

function tick() {
  let input = joystick | pressed
  pressed = 0
  for (const k of keys) input |= directions[k] || 0
  if (action) input |= Key.Act
  action = false
  const wasOpen = sim.level.doors.every(d => d.needs.every(id => sim.active(id)))
  const loot = sim.carrier, count = sim.noises.length
  sim.step(replay ? replay.frames[sim.tick]?.input ?? 0 : input)
  const outcome = sim.record.at(-1)?.result
  if (outcome) {
    app.dataset.action = outcome
    if (!replay) {
      if (outcome === 'miss') toast('Move closer to interact', 1.1)
      else if (outcome.startsWith('busy:')) toast('Already active')
    }
    if (outcome !== 'miss') sound.play('switch')
  }
  const confused = sim.clones.find(a => a.stoppedAt === sim.tick - 1)
  if (confused) {
    sound.play('confused')
    toast('Clone ' + confused.id + ' is confused!', 2.25)
  } else if (count < sim.noises.length) sound.play('switch')
  if (sim.carrier !== loot) sound.play('loot')
  if (!wasOpen && sim.level.doors.every(d => d.needs.every(id => sim.active(id)))) sound.play('door')
  if (sim.duration - sim.tick <= 3 * HZ && sim.tick % HZ === 0 && sim.status === 'running') sound.play('count')
  if (sim.status !== 'running') {
    if (replay) stopReplay()
    else result()
  }
}
function conduct() {
  const left = (sim.duration - sim.tick) / HZ
  sound.conduct({
    state: overlay === 'result' || sim.status !== 'running' ? 'over' : overlay && started ? 'paused' : started ? 'running' : 'ready',
    level: index, progress: sim.tick / sim.duration, left: left / speed, speed,
    loot: sim.carrier !== null, alert: sim.guards.some(g => g.until >= 0),
  })
  // Without music the lights keep time on their own.
  view.beat = (1 - (sound.phase() ?? elapsed * 1.25 % 1)) ** 2
  view.urgent = started && left <= 5 && sim.status === 'running'
}
function frame(now: number) {
  const dt = Math.max(0, Math.min(0.25, (now - last) / 1000))
  last = now
  if (!overlay) {
    elapsed += dt
    if (started) {
      accumulator += dt * HZ * speed
      while (accumulator >= 1 && !overlay) {
        tick()
        accumulator--
      }
    }
    updateHud()
  } else if (overlay === 'result' && elapsed < afterglow) elapsed += dt
  if (scene) {
    elapsed += dt
    accumulator += dt * HZ
    for (; accumulator >= 1; accumulator--) scene.step()
  }
  conduct()
  if (scene) view.render(scene.sim, elapsed)
  // Pausing freezes the scene. A finished loop plays out behind the dialog.
  if (!overlay || (overlay === 'result' && elapsed < afterglow)) view.render(sim, elapsed)
  requestAnimationFrame(frame)
}
selectLevel(0)
let seen = false
try { seen = localStorage.getItem('loopcrew-story') !== null } catch { /* Show it when storage is unavailable. */ }
if (!seen) story()
requestAnimationFrame(frame)
