import * as T from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { HEIGHT, elevation, type Level, type Point, type Sensor } from './levels'
import type { Actor, Sim } from './sim'
import { Chips } from './effects'
import { Parts, at as place, cyan, deck, exitPad, floor, gem, mint, obstacles, padColors, plate, red, runner, shades, vault, yellow } from './models'

const yaw = 33 * Math.PI / 180, pitch = 35 * Math.PI / 180
const dark = 0x2d3238, ink = 0x14171c
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0')
const panelNames = { decoy: 'Decoy', laser: 'Laser', timer: 'Timer', camera: 'Camera' }

function glowMap() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')!
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [offset, alpha] of [[0,1],[0.25,0.76],[0.5,0.37],[0.8,0.05],[1,0]])
    grad.addColorStop(offset, 'rgba(255,255,255,' + alpha + ')')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 128, 128)
  return new T.CanvasTexture(c)
}
const gradient = glowMap()
// Heights below are measured from whichever floor or stair is at that point.
let ground = (_: Point) => 0
const at = <O extends T.Object3D>(o: O, p: Point, y = 0) => place(o, p, y + ground(p))
const loc = new T.Vector3()
type Update = (s: Sim, now: number, dt: number) => void
const calm = matchMedia('(prefers-reduced-motion: reduce)')
// Frame-rate independent easing toward a target.
const ease = (from: number, to: number, rate: number, dt: number) => to + (from - to) * Math.exp(-rate * dt)
const turn = (from: number, to: number, rate: number, dt: number) =>
  ease(from, from + Math.atan2(Math.sin(to - from), Math.cos(to - from)), rate, dt)
const portColors = [0x8f9bff, 0xffe45c]
const confetti = [yellow, mint, cyan, 0xff88bb, 0xffffff]

// How tall people stand next to the walls and crates.
const SIZE = 1.18

export class View {
  scene = new T.Scene()
  renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' })
  camera = new T.OrthographicCamera(-10, 10, 10, -10, 0.1, 100)
  stage = new T.Group()
  level!: Level
  width = 0
  height = 0
  updates: Update[] = []
  chips = new Chips(p => ground(p))
  // Set by the game each frame. Beat falls from 1 to 0 after each strong beat.
  beat = 0
  urgent = false
  // The opening story points the camera at one spot. The game shows the whole map.
  focus: { x: number; z: number; zoom: number } | undefined
  // Slow devices first lower the resolution, then drop reflections and moving shadows.
  private sharpness = 1.75
  private pace = { at: 0, slow: 0 }
  private lite = false
  // People and diamonds. Their shadows would stay behind once the shadow map stops updating.
  private movers: T.Object3D[] = []
  private moves<O extends T.Object3D>(o: O) {
    this.movers.push(o)
    if (this.lite) o.traverse(part => { part.castShadow = false })
    return o
  }
  private sky = new T.HemisphereLight(0xbfd2ee, 0x3a3a40, 0.75)
  private look = { x: 0, z: 0, zoom: 1 }
  private base = new T.Vector3()
  private shake = 0
  private last = 0
  private loaded = -10
  private born = -10
  private time = 0
  private prev = { sim: undefined as Sim | undefined, tick: 0, status: '', carrier: null as number | null, noises: 0 }
  el: HTMLElement
  labels: HTMLElement

  constructor(el: HTMLElement) {
    this.el = el
    this.labels = document.createElement('div')
    this.labels.id = 'labels'
    el.append(this.renderer.domElement, this.labels)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFShadowMap
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.toneMapping = T.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.12
    // Soft studio reflections give metal, leather and the stone something to mirror.
    const studio = new T.PMREMGenerator(this.renderer)
    this.scene.environment = studio.fromScene(new RoomEnvironment(), 0.04).texture
    this.scene.environmentIntensity = 0.42
    studio.dispose()
    const sun = new T.DirectionalLight(0xffe6c4, 2.9)
    sun.target.position.set(6, 0, 4)
    sun.position.set(2, 11, 9)
    sun.castShadow = true
    const detail = matchMedia('(pointer:coarse)').matches ? 1024 : 2048
    sun.shadow.mapSize.set(detail, detail)
    sun.shadow.radius = 2.5
    Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 9, bottom: -9, near: 1, far: 32 })
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.normalBias = 0.018
    sun.shadow.bias = -0.00028
    const rim = new T.DirectionalLight(0x7fb0e8, 1.3)
    rim.position.set(4, 3, -8)
    this.scene.add(this.sky, sun, sun.target, rim, this.stage, this.chips.mesh)
    new ResizeObserver(() => this.resize()).observe(el)
  }

  resize() {
    if (!this.level) return
    this.width = this.el.clientWidth
    this.height = this.el.clientHeight
    if (!this.width || !this.height) return
    const w = this.level.tiles[0].length, d = this.level.tiles.length
    // The upper floor raises the top of the scene.
    const lift = this.level.upper ? HEIGHT / 2 : 0
    const center = new T.Vector3((w - 1) / 2, 0.15 + lift, (d - 1) / 2)
    this.camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .multiplyScalar(32).add(center)
    this.camera.lookAt(center)
    this.base.copy(this.camera.position)
    const scale = Math.min(this.width / (w * Math.cos(yaw) + d * Math.sin(yaw) + 1.4),
      this.height / ((w * Math.sin(yaw) + d * Math.cos(yaw)) * Math.sin(pitch) + 2.28 + lift * 2 * Math.cos(pitch)))
    this.camera.right = this.width / (2 * scale)
    this.camera.left = -this.camera.right
    this.camera.top = this.height / (2 * scale)
    this.camera.bottom = -this.camera.top
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld()
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.sharpness))
    this.renderer.setSize(this.width, this.height, false)
  }

  private tag(content: string, color: number, style = '') {
    const el = document.createElement('span')
    el.className = 'tag ' + style
    el.textContent = content
    el.style.color = hex(color)
    this.labels.append(el)
    return (pos: Point, y: number, visible = true, text = content) => {
      el.hidden = !visible
      if (!visible) return
      if (text !== el.textContent) el.textContent = text
      loc.set(pos.x, y + ground(pos), pos.z).project(this.camera)
      const x = Math.round(this.width * (1 + loc.x) / 2), top = Math.round(this.height * (1 - loc.y) / 2)
      el.style.transform = 'translate(' + x + 'px,' + top + 'px) translate(-50%, -100%)'
    }
  }

  private pool(p: Point, color: number, size: number, opacity = 0.62, h = 0.035) {
    const m = new T.Mesh(new T.PlaneGeometry(size, size), new T.MeshBasicMaterial({
      color, transparent: true, opacity, map: gradient, depthWrite: false, toneMapped: false,
      blending: color ? T.AdditiveBlending : T.NormalBlending,
    }))
    m.rotation.x = -Math.PI / 2
    this.stage.add(at(m, p, h))
    return m
  }

  private flare(p: Point, color: number, height: number, size: number, opacity: number) {
    const glow = new T.Sprite(new T.SpriteMaterial({ map: gradient, color, transparent: true,
      opacity, depthWrite: false, blending: T.AdditiveBlending }))
    glow.scale.set(size, size, 1)
    this.stage.add(at(glow, p, height))
    return glow
  }

  private addRunner(id: number, guard = false) {
    const color = guard ? red : id ? shades[id - 1] : yellow
    const model = runner(color, !guard && !!id, guard)
    this.moves(model.group)
    const bad = id && !guard ? runner(red, true) : null
    const disc = new Parts()
    disc.ring(0, 0, 0, 0.475, 0.032, color)
    const ring = disc.finish(1, false)
    this.stage.add(model.group, ring)
    if (bad) this.stage.add(this.moves(bad.group))
    const tag = this.tag(guard ? '!' : id ? String(id) : 'You', color, guard || id ? 'number' : 'you')
    const error = this.tag('!', red, 'number')
    const shadow = this.pool(this.level.start, 0, 0.9, 0.7)
    const shine = this.pool(this.level.start, color, 1.87, id || guard ? 0.46 : 0.25)
    const carried = this.moves(gem())
    carried.scale.setScalar(0.6)
    this.stage.add(carried)
    const last = { x: 0, z: 0 }
    let facing = 0, lean = 0, seen = false, appeared = -10, stride = 0, startled = -10
    this.updates.push((sim, t, dt) => {
      const a = guard ? sim.guards[id] : id ? sim.clones[id - 1] : sim.player
      const hidden = !a || (!guard && id > 0 && Math.hypot(a.x - sim.player.x, a.z - sim.player.z) < 0.32)
      const confused = !!(a as Actor)?.confused
      const m = (confused && bad) || model
      model.group.visible = !hidden && !confused
      if (bad) bad.group.visible = !hidden && confused
      shadow.visible = shine.visible = !hidden
      ring.visible = !hidden && !confused
      carried.visible = !guard && sim.carrier === id && !hidden
      if (hidden) { seen = false; tag(this.level.start, 0, false); error(this.level.start, 0, false); return }
      const moving = guard ? sim.guards[id].route.length || (sim.guards[id].patrol && sim.guards[id].until < 0) : (a as Actor).moving
      const fresh = sim.tick < 2
      if (!seen) {
        seen = true
        appeared = t
        facing = Math.atan2(a.dx, a.dz)
        // Clones peel away from the spawn point with a flicker of their color.
        if (id && !guard && sim.tick < 90) this.chips.burst(a, { count: 7, color, y: 0.7, speed: 1, up: 1.2, life: 0.4 })
      }
      // A jump in position between frames means a teleporter was used.
      if (!guard && !fresh && Math.hypot(a.x - last.x, a.z - last.z) > 1.5)
        for (const end of [last, a]) this.chips.burst(end, { count: 16, color: [color, 0xffffff], y: 0.6, speed: 1.2, up: 2.4, life: 0.5 })
      Object.assign(last, { x: a.x, z: a.z })
      const cycle = moving ? Math.sin(sim.tick * 0.316) : 0
      const h = sim.level.pads.some(p => Math.hypot(p.x - a.x, p.z - a.z) < 0.66) ? 0.175 : 0.035
      at(m.group, a, h)
      const alerted = guard && sim.guards[id].until >= 0
      if (!alerted) startled = -10
      else if (startled < 0) startled = t
      facing = turn(facing, Math.atan2(a.dx, a.dz), 18, dt)
      // Idle runners glance around. A confused clone shudders.
      m.group.rotation.y = facing + (confused ? Math.sin(t * 21) * 0.14 :
        moving || guard ? 0 : Math.sin(t * 0.9 + id * 2) * 0.16 * Number(!fresh || !id))
      lean = ease(lean, moving ? 0.17 : 0, 12, dt)
      m.body.rotation.x = lean
      m.body.rotation.z = cycle * 0.045
      const hop = alerted ? Math.max(0, Math.sin(Math.min(1, (t - startled) / 0.28) * Math.PI)) * 0.3 : 0
      const bob = moving ? (1 - Math.abs(cycle)) * 0.035 - 0.03 : 0
      m.body.position.y = hop + bob + (moving ? 0 : 0.006 * Math.sin(t * 2.2 + id))
      // Squash on landing, stretch in stride, and spring out of the floor at spawn.
      const age = t - (id || guard ? appeared : this.born)
      const grow = calm.matches ? 1 : age < 0.42 ? 1 - Math.exp(-age * 11) * Math.cos(age * 19) : 1
      const stretch = moving ? 0 : 0.004 * Math.sin(t * 2.2 + id)
      m.group.scale.set(SIZE * grow * (1 - stretch * 0.6), SIZE * Math.max(0.05, grow) * (1 + stretch), SIZE * grow * (1 - stretch * 0.6))
      m.arms.forEach((arm, i) => {
        arm.rotation.x = moving ? (i ? -1 : 1) * cycle * 0.75 - 0.25 : 0.04 * Math.sin(t * 2.2 + i) - 0.08
        arm.rotation.z = (i ? 1 : -1) * (confused ? 0.9 + 0.3 * Math.sin(t * 24) : 0.08)
      })
      // Every footfall kicks up dust, and runners shed a little of their color.
      const step = Math.floor(sim.tick * 0.316 / Math.PI)
      if (moving && step !== stride && sim.status === 'running') {
        this.chips.burst({ x: a.x - a.dx * 0.15, z: a.z - a.dz * 0.15 },
          { count: 2, color: 0x8fa6cc, y: 0.06, speed: 0.5, up: 0.7, size: 0.045, life: 0.35, fall: 1.5 })
        if (!guard) this.chips.burst(a, { count: 1, color, y: 0.55, speed: 0.15, up: 0.25, size: 0.055, life: 0.5, fall: 0 })
      }
      stride = step
      ring.scale.setScalar(1 + (moving ? 0 : 0.06 * Math.sin(t * 4 + id)))
      m.legs.forEach((l, i) => {
        // The knee folds while the leg swings forward, and straightens to land.
        const side = i ? 1 : -1, swing = moving ? Math.cos(sim.tick * 0.316) * side : 0
        l.rotation.x = -side * cycle * 0.62 - Math.max(0, swing) * 0.25
        l.position.y = 0.625 + hop + bob
        m.knees[i].rotation.x = 0.06 + Math.max(0, swing) * 0.95
      })
      at(shadow, a, h + 0.009)
      at(shine, a, h + 0.015)
      at(ring, a, h + 0.022)
      at(carried, a, h + 1.98)
      carried.rotation.y = t * 2.4
      carried.position.y += 0.05 * Math.sin(t * 6)
      tag(a, h + (carried.visible ? 2.45 : 1.86), !confused && (!guard || sim.guards[id].until >= 0))
      error(a, 1.86, confused)
    })
  }

  private sensor(index: number, camera: boolean) {
    const n = 96
    const geo = new T.BufferGeometry()
    const pos = new T.BufferAttribute(new Float32Array((n + 2) * 3), 3)
    geo.setAttribute('position', pos)
    geo.setIndex(Array.from({ length: n }, (_, i) => [0, i + 1, i + 2]).flat())
    const field = new T.Mesh(geo, new T.MeshBasicMaterial({ color: 0xff3348,
      opacity: 0.4, transparent: true, side: T.DoubleSide, depthWrite: false }))
    field.frustumCulled = false
    const wire = new T.BufferGeometry()
    wire.setAttribute('position', pos)
    const border = new T.LineLoop(wire, new T.LineBasicMaterial({ color: 0xff465f }))
    border.frustumCulled = false
    this.stage.add(field, border)
    let led: T.Sprite | undefined, head: T.Group | undefined
    if (camera) {
      const c = this.level.cameras[index]
      const b = new Parts()
      b.disc(0, 0.63, 0, 0.068, 1.28, dark)
      b.box(0, 1.24, 0, 0.4, 0.37, 0.76, 0xcbd4e0)
      b.box(0, 1.24, 0.4, 0.33, 0.29, 0.1, ink)
      b.box(0, 1.24, 0.465, 0.154, 0.14, 0.037, red, true)
      head = at(b.finish(), c)
      this.stage.add(head)
      led = this.flare({ x: c.x + c.dx * 0.52, z: c.z + c.dz * 0.52 }, red, 1.25, 1.25, 0.9)
    } else this.addRunner(index, true)
    // A bright arc sweeps outward inside the cone. The cone itself is exact.
    const wave = new T.BufferAttribute(new Float32Array((n + 1) * 3), 3)
    const arc = new T.BufferGeometry()
    arc.setAttribute('position', wave)
    const scan = new T.Line(arc, new T.LineBasicMaterial({ color: 0xff8a98, transparent: true }))
    scan.frustumCulled = false
    this.stage.add(scan)
    this.updates.push((sim, t) => {
      const g: Sensor = camera ? sim.cameras[index] : sim.guards[index]
      field.visible = border.visible = scan.visible = !g.off || !sim.active(g.off)
      if (led) led.visible = field.visible
      if (head) head.rotation.y = Math.atan2(g.dx, g.dz)
      if (led) at(led, { x: g.x + g.dx * 0.52, z: g.z + g.dz * 0.52 }, 1.25)
      if (!field.visible) return
      const hunting = !camera && sim.guards[index].until >= 0
      const sweep = t * (hunting ? 1.5 : 0.75) % 1
      scan.material.opacity = 0.8 * (1 - sweep)
      field.material.opacity = 0.38 + (hunting ? 0.1 : 0) + 0.05 * Math.sin(t * 3)
      if (led) led.scale.setScalar(1.1 + 0.3 * Math.sin(t * 5))
      const base = ground(g)
      pos.setXYZ(0, g.x, base + 0.115, g.z)
      for (let i = 0; i <= n; i++) {
        const a = Math.atan2(g.dz, g.dx) + g.angle * Math.PI / 180 * (i / n - 0.5)
        const dx = Math.cos(a), dz = Math.sin(a)
        const r = sim.sightRange(g, dx, dz, g.range)
        pos.setXYZ(i + 1, g.x + dx * r, base + 0.115, g.z + dz * r)
        const reach = Math.min(r, g.range * sweep)
        wave.setXYZ(i, g.x + dx * reach, base + 0.12, g.z + dz * reach)
      }
      pos.needsUpdate = wave.needsUpdate = true
    })
  }

  load(level: Level) {
    this.stage.traverse(m => {
      if (m instanceof T.Mesh || m instanceof T.Line) m.geometry.dispose()
      if (m instanceof T.Mesh || m instanceof T.Line || m instanceof T.Sprite) m.material.dispose()
    })
    this.stage.clear()
    this.labels.replaceChildren()
    this.updates = []
    this.level = level
    ground = p => elevation(level, p)
    this.chips.clear()
    this.loaded = this.time
    this.prev.sim = undefined
    this.movers = []
    this.stage.add(floor(level), deck(level), obstacles(level), at(exitPad(), level.exit), at(vault(), level.loot))
    this.resize()
    this.renderer.shadowMap.needsUpdate = true
    const idle = (sim: Sim, p: Point) => sim.actors.every(a => Math.hypot(a.x - p.x, a.z - p.z) > 0.75)
    const loot = this.moves(at(gem(), level.loot, 0.98))
    this.stage.add(loot)
    const sparkle = this.flare(level.loot, 0xffba13, 0.95, 2, 0.14)
    const lootPool = this.pool(level.loot, 0xffa000, 3.3, 0.54)
    const exitPool = this.pool(level.exit, mint, 3.7, 0.48, 0.083)
    // Rings climb from the exit once someone is carrying the loot.
    const beacons = [0, 1, 2].map(() => {
      const b = new Parts()
      b.ring(0, 0, 0, 0.72, 0.05, mint)
      const ring = b.finish(0.8, false)
      this.stage.add(at(ring, level.exit))
      return ring
    })
    const lootTag = this.tag('Loot', yellow), exitTag = this.tag('Exit', mint)
    this.updates.push((s, t) => {
      loot.visible = sparkle.visible = s.carrier === null
      lootPool.visible = loot.visible
      loot.position.y = ground(level.loot) + 1.015 + 0.068 * Math.sin(t * 2.5)
      loot.rotation.y = t * 1.1
      sparkle.scale.setScalar(2.2 + 0.28 * Math.sin(t * 4) + 0.35 * this.beat)
      exitPool.material.opacity = 0.48 + (s.carrier === null ? 0 : 0.35 * this.beat)
      beacons.forEach((ring, i) => {
        const k = (t * 0.7 + i / 3) % 1
        ring.visible = s.carrier !== null
        ring.position.y = ground(level.exit) + 0.12 + k * 1.5
        ring.scale.setScalar(1 - k * 0.75)
      })
      lootTag(level.loot, 1.68, loot.visible && idle(s, level.loot))
      exitTag(level.exit, 0.98, idle(s, level.exit))
    })
    const lamps: [T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>, number][] = []
    level.tiles.forEach((row, z) => [...row].forEach((ch, x) => {
      if (ch !== '.') this.pool({ x, z }, 0, 2.18, 0.66, 0.016)
      if (!z && x % 3 === 1) lamps.push([this.pool({ x, z }, 0x368eff, 2.6, 0.4), x])
      if (!x && z % 3 === 1) lamps.push([this.pool({ x, z }, 0x368eff, 2.6, 0.35), -z])
    }))
    // Wall lamps breathe with the music and turn red as time runs out.
    const blue = new T.Color(0x368eff), alarm = new T.Color(0xff2c4c)
    let heat = 0
    this.updates.push((s, t, dt) => {
      heat = ease(heat, this.urgent || s.status === 'alarm' ? 1 : 0, 6, dt)
      for (const [lamp, offset] of lamps) {
        lamp.material.color.lerpColors(blue, alarm, heat)
        lamp.material.opacity = 0.3 + 0.1 * Math.sin(t * 2 - offset * 0.55) + 0.28 * this.beat
      }
    })
    level.pads.forEach((p, i) => {
      const color = padColors[i % padColors.length]
      const on = at(plate(true, color), p), off = at(plate(false, color), p)
      const tag = this.tag('Plate', color)
      this.stage.add(on, off)
      const aura = this.pool(p, color, 3.2, 0.42)
      let down = false, sink = 0
      this.updates.push((s, t, dt) => {
        on.visible = s.active(p.id)
        off.visible = !on.visible
        if (on.visible && !down) this.chips.burst(p, { count: 14, color: [color, mint], y: 0.2, speed: 2.2, up: 1.6 })
        down = on.visible
        sink = ease(sink, down ? 1 : 0, 16, dt)
        on.position.y = off.position.y = ground(p) - 0.045 * sink
        aura.scale.setScalar(1 + (down ? 0.22 * this.beat : 0))
        aura.material.opacity = 0.49 + 0.12 * Math.sin(t * 3)
        tag(p, 1.03, idle(s, p))
      })
    })
    level.doors.forEach(d => {
      const half = (d.size - 1) / 2
      const p = d.across ? { x: d.x + half, z: d.z } : { x: d.x, z: d.z + half }
      const b = new Parts()
      b.box(0, 0.65, 0, 0.19, 1.19, d.size - 0.13, 0x431b38)
      for (let i = 0; i < 7; i++) {
        b.box(0, 0.14 + i * 0.16, 0, 0.23, 0.124, d.size - 0.14, 0x83223e)
        b.box(0, 0.15 + i * 0.16, 0, 0.24, 0.022, d.size - 0.13, red, true)
      }
      b.box(0, 1.22, 0, 0.27, 0.094, d.size, 0xff4963, true)
      for (const s of [-1, 1]) b.box(0, 0.68, s * (d.size / 2 - 0.126), 0.66, 1.25, 0.05, red, true)
      const door = at(b.finish(1, false), p)
      if (d.across) door.rotation.y = Math.PI / 2
      this.stage.add(door)
      // One lamp per signal, in its plate's color, turns green while that signal is on.
      const lamps = d.needs.map((id, i) => {
        const pad = level.pads.findIndex(pad => pad.id === id)
        const color = pad < 0 ? 0xb049ff : padColors[pad % padColors.length]
        const lamp = new T.Mesh(new T.SphereGeometry(0.13, 12, 8), new T.MeshBasicMaterial({ color }))
        const side = d.size / 2, back = -0.17 + i * 0.34
        this.stage.add(at(lamp, p, 1.53))
        lamp.position.x += d.across ? -side : back
        lamp.position.z += d.across ? back : -side
        return { id, color, lamp }
      })
      const pool = this.pool(p, red, 3.4, 0.5, 0.098), glow = this.flare(p, red, 1.08, 2.3, 0.42)
      const tag = this.tag('', red, 'lock')
      let slide = 0, was = false
      this.updates.push((s, _, dt) => {
        // The shutter drops into the floor. Collision already follows the signal.
        const open = d.needs.every(id => s.active(id))
        if (open && !was) for (const side of [-0.5, 0, 0.5])
          this.chips.burst({ x: p.x + (d.across ? side * d.size : 0), z: p.z + (d.across ? 0 : side * d.size) }, { count: 7, color: [red, 0xffb54d], y: 0.15, speed: 1.5, up: 2.4 })
        for (const { id, color, lamp } of lamps) lamp.material.color.set(s.active(id) ? mint : color)
        was = open
        slide = ease(slide, open ? 1 : 0, 15, dt)
        door.visible = slide < 0.985
        door.position.y = ground(p) - 1.32 * slide
        glow.visible = !open
        glow.material.opacity = 0.36 + 0.2 * this.beat
        pool.material.color.set(open ? mint : red)
        tag(p, 1.48, !open)
      })
    })
    level.panels.forEach(p => {
      const b = new Parts()
      b.box(0, 0.215, 0, 0.592, 0.43, 0.48, dark)
      b.box(0, 0.499, 0, 0.701, 0.179, 0.561, ink)
      b.box(0, 0.589, 0, 0.52, 0.04, 0.36, 0xc396ff, true)
      b.box(0, 0.49, 0.282, 0.33, 0.05, 0.02, 0xd5aaff, true)
      this.stage.add(at(b.finish(), p))
      const pool = this.pool(p, 0xb049ff, 2.3, 0.44)
      const tag = this.tag(panelNames[p.kind], 0xe7beff)
      let was = false
      this.updates.push((s, t) => {
        const on = s.active(p.id)
        if (on && !was) this.chips.burst(p, { count: 16, color: [0xc396ff, mint], y: 0.65, speed: 1.9, up: 2.4 })
        was = on
        pool.scale.setScalar(on ? 1.25 + 0.2 * Math.sin(t * 9) : 1 + 0.06 * Math.sin(t * 3))
        pool.material.color.set(on ? mint : 0xb049ff)
        const remaining = p.duration ? ((s.signals[p.id] - s.tick) / 60).toFixed(1) + 's' : 'Off'
        const avoidSpawn = p.kind === 'laser' || p.kind === 'camera'
        const anchor = avoidSpawn ? { x: p.x - 0.57, z: p.z + 0.14 } : p
        tag(anchor, 1.1, idle(s, p), on ? remaining : panelNames[p.kind])
      })
    })
    level.lasers.forEach(l => {
      const b = new Parts()
      for (let i = 0; i < 3; i++) b.line(l.x, l.z, l.end.x, l.end.z, 0.23 + i * 0.25, 0.048, 0xff2145)
      const beam = b.finish()
      beam.position.y = ground(l)
      const g = this.pool({ x: (l.x + l.end.x) / 2, z: (l.z + l.end.z) / 2 }, red, 2.45, 0.45)
      this.stage.add(beam)
      const spark = this.flare(l, red, 0.5, 0.9, 0.9)
      let was = true
      this.updates.push((s, t) => {
        const on = !s.active(l.off)
        beam.visible = g.visible = spark.visible = on
        if (!on && was) for (let i = 0; i <= 4; i++)
          this.chips.burst({ x: l.x + (l.end.x - l.x) * i / 4, z: l.z + (l.end.z - l.z) * i / 4 },
            { count: 5, color: red, y: 0.5, speed: 0.9, up: 1 })
        was = on
        // A hot spot races along the beams.
        const k = 0.5 - 0.5 * Math.cos(t * 3.2)
        spark.position.set(l.x + (l.end.x - l.x) * k, ground(l) + 0.5, l.z + (l.end.z - l.z) * k)
        g.material.opacity = 0.42 + 0.08 * Math.sin(t * 7)
      })
    })
    level.belts?.forEach(belt => {
      const bed = new Parts()
      bed.box(0, 0.012, 0, 0.98, 0.024, 0.98, 0x18233a)
      for (const side of [-1, 1]) bed.box(0, 0.05, side * 0.47, 1, 0.07, 0.05, 0xe8ac3e)
      const base = at(bed.finish(1, false), belt)
      const arrows = [0, 1].map(() => {
        const arrow = new Parts()
        for (const side of [-1, 1]) arrow.line(-0.13, side * 0.26, 0.09, 0, 0.034, 0.075, 0xffc35a)
        return arrow.finish(1, false)
      })
      const angle = Math.atan2(-belt.dz, belt.dx)
      base.rotation.y = angle
      this.stage.add(base, ...arrows)
      // Arrows run at the speed of the belt, in game time.
      this.updates.push(s => arrows.forEach((a, i) => {
        const k = (s.tick * 0.05 + i * 0.5) % 1 - 0.5
        at(a, { x: belt.x + belt.dx * k, z: belt.z + belt.dz * k })
        a.position.y = ground(belt)
        a.rotation.y = angle
      }))
    })
    level.ports?.forEach((pair, n) => {
      const color = portColors[n % portColors.length]
      for (const p of pair) {
        const b = new Parts()
        b.disc(0, 0.04, 0, 0.56, 0.08, ink)
        b.ring(0, 0.085, 0, 0.54, 0.07, color)
        b.ring(0, 0.086, 0, 0.3, 0.035, color)
        this.stage.add(at(b.finish(), p))
        const glow = this.pool(p, color, 2.6, 0.5, 0.1), tag = this.tag('Port', color)
        const rings = [0, 1].map(() => {
          const r = new Parts()
          r.ring(0, 0, 0, 0.46, 0.035, color)
          const ring = r.finish(0.75, false)
          this.stage.add(ring)
          return ring
        })
        this.updates.push((s, t) => {
          rings.forEach((ring, i) => {
            const k = (t * 0.6 + i / 2) % 1
            at(ring, p, 0.1 + k * 1.1)
            ring.scale.setScalar(1 - k * 0.5)
          })
          glow.scale.setScalar(1 + 0.12 * Math.sin(t * 4))
          tag(p, 1.1, idle(s, p))
        })
      }
    })
    // Dots mark the path of each patrol.
    level.guards.forEach(g => g.patrol?.forEach((a, i, all) => {
      const b = all[(i + 1) % all.length], steps = Math.round(Math.hypot(b.x - a.x, b.z - a.z) * 2)
      if (all.length === 2 && i) return
      for (let n = 0; n <= steps; n++) {
        const dot = new Parts()
        dot.disc(0, 0.012, 0, 0.055, 0.012, 0xff6b80, true, 10)
        this.stage.add(at(dot.finish(0.8, false), { x: a.x + (b.x - a.x) * n / steps, z: a.z + (b.z - a.z) * n / steps }))
      }
    }))
    level.cameras.forEach((_, i) => this.sensor(i, true))
    level.guards.forEach((_, i) => this.sensor(i, false))
    for (let i = 5; i >= 0; i--) this.addRunner(i)
    for (let i = 0; i < 3; i++) {
      const b = new Parts()
      b.ring(0, 0, 0, 1, 0.027, red)
      const pulse = b.finish(0.73, false)
      this.stage.add(pulse)
      this.updates.push(s => {
        const noise = s.noises.at(-1)
        const r = noise ? (s.tick - noise.tick - 9 * i) / 24 : -1
        pulse.visible = r >= 0 && r < 2.8
        if (noise && pulse.visible) {
          at(pulse, noise, 0.2)
          pulse.scale.setScalar(r)
        }
      })
    }
  }

  // Compare with the last frame and celebrate whatever changed.
  private react(s: Sim, t: number) {
    const p = this.prev
    const rewound = s !== p.sim || s.tick < p.tick
    if (rewound) {
      this.born = t
      this.chips.burst(s.level.start, { count: 18, color: [yellow, 0xffffff], y: 0.1, speed: 1.7, up: 3, life: 0.5 })
    } else {
      if (s.carrier !== null && p.carrier === null) {
        this.chips.burst(s.level.loot, { count: 34, color: [yellow, 0xffffcc, 0xff9c1a], y: 1, speed: 2.4, up: 3.2, size: 0.075, life: 0.9 })
        this.shake = Math.max(this.shake, 0.06)
      }
      if (s.noises.length > p.noises) {
        const noise = s.noises.at(-1)!
        this.chips.burst(noise, { count: 14, color: red, y: 0.9, speed: 2, up: 2 })
        this.shake = Math.max(this.shake, 0.05)
      }
      if (s.status === 'won' && p.status === 'running')
        for (let i = 0; i < 4; i++)
          this.chips.burst(s.level.exit, { count: 34, color: confetti, y: 0.4, speed: 1.2 + i, up: 6 + i, size: 0.085, life: 2.2, fall: 7 })
      if (s.status === 'alarm' && p.status === 'running') this.shake = 0.26
    }
    Object.assign(p, { sim: s, tick: s.tick, status: s.status, carrier: s.carrier, noises: s.noises.length })
  }

  private keepPace() {
    const now = performance.now(), gap = now - this.pace.at
    this.pace.at = now
    // Long gaps are pauses or hidden tabs, not slow frames.
    if (gap > 400) return
    this.pace.slow = Math.max(0, this.pace.slow + (gap > 26 ? 1 : -1))
    if (this.pace.slow < 45 || this.lite) return
    this.pace.slow = 0
    if (Math.min(window.devicePixelRatio, this.sharpness) <= 1) {
      this.lite = true
      this.scene.environment = null
      for (const mover of this.movers) mover.traverse(part => { part.castShadow = false })
      // Brighter ambient light stands in for the reflections.
      this.sky.intensity = 1.9
      this.renderer.shadowMap.needsUpdate = true
      return
    }
    this.sharpness = Math.max(1, Math.min(window.devicePixelRatio, this.sharpness) - 0.25)
    this.resize()
  }

  render(s: Sim, t: number) {
    this.keepPace()
    const dt = Math.max(0, Math.min(0.1, t - this.last))
    this.last = this.time = t
    this.react(s, t)
    // Push in on a new level, then drift, and jolt when something goes wrong.
    this.shake = this.shake < 0.002 ? 0 : this.shake * Math.exp(-7 * dt)
    const still = calm.matches
    const k = still ? 0 : this.shake
    const drift = still ? 0 : 0.045
    const center = { x: (this.level.tiles[0].length - 1) / 2, z: (this.level.tiles.length - 1) / 2 }
    const aim = this.focus ? { x: this.focus.x - center.x, z: this.focus.z - center.z, zoom: this.focus.zoom } : { x: 0, z: 0, zoom: 1 }
    for (const key of ['x', 'z', 'zoom'] as const) this.look[key] = still ? aim[key] : ease(this.look[key], aim[key], 2.2, dt)
    this.camera.position.copy(this.base)
    this.camera.position.x += this.look.x
    this.camera.position.z += this.look.z
    this.camera.translateX(Math.sin(t * 47) * k + Math.sin(t * 0.43) * drift)
    this.camera.translateY(Math.cos(t * 39) * k + Math.sin(t * 0.31) * drift)
    this.camera.zoom = this.look.zoom * (still ? 1 : 1 - 0.13 * Math.exp(-4.5 * Math.max(0, t - this.loaded)))
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld()
    for (const update of this.updates) update(s, t, dt)
    this.chips.update(dt)
    // People cast real shadows, so the map follows them every frame.
    if (!this.lite) this.renderer.shadowMap.needsUpdate = true
    this.renderer.render(this.scene, this.camera)
  }
}
