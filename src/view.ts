import * as T from 'three'
import type { Level, Point, Sensor } from './levels'
import type { Actor, Sim } from './sim'
import { Parts, at, cyan, exitPad, floor, gem, mint, obstacles, plate, red, runner, shades, vault, yellow } from './models'

const yaw = 33 * Math.PI / 180, pitch = 35 * Math.PI / 180
const dark = 0x212e47, ink = 0x131c32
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
const loc = new T.Vector3()
type Update = (s: Sim, now: number) => void

export class View {
  scene = new T.Scene()
  renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' })
  camera = new T.OrthographicCamera(-10, 10, 10, -10, 0.1, 100)
  stage = new T.Group()
  level!: Level
  width = 0
  height = 0
  updates: Update[] = []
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
    const sky = new T.HemisphereLight(0xe2edff, 0x8598c9, 1.58)
    const sun = new T.DirectionalLight(0xfff2da, 2.08)
    sun.target.position.set(6, 0, 4)
    sun.position.set(2, 11, 9)
    sun.castShadow = true
    sun.shadow.mapSize.set(1536, 1536)
    Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 9, bottom: -9, near: 1, far: 32 })
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.normalBias = 0.018
    sun.shadow.bias = -0.00028
    const rim = new T.DirectionalLight(0x76baff, 1.4)
    rim.position.set(4, 3, -8)
    this.scene.add(sky, sun, sun.target, rim, this.stage)
    new ResizeObserver(() => this.resize()).observe(el)
  }

  resize() {
    if (!this.level) return
    this.width = this.el.clientWidth
    this.height = this.el.clientHeight
    if (!this.width || !this.height) return
    const w = this.level.tiles[0].length, d = this.level.tiles.length
    const center = new T.Vector3((w - 1) / 2, 0.15, (d - 1) / 2)
    this.camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .multiplyScalar(32).add(center)
    this.camera.lookAt(center)
    const scale = Math.min(this.width / (w * Math.cos(yaw) + d * Math.sin(yaw) + 1.4),
      this.height / ((w * Math.sin(yaw) + d * Math.cos(yaw)) * Math.sin(pitch) + 2.28))
    this.camera.right = this.width / (2 * scale)
    this.camera.left = -this.camera.right
    this.camera.top = this.height / (2 * scale)
    this.camera.bottom = -this.camera.top
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld()
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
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
      loc.set(pos.x, y, pos.z).project(this.camera)
      const x = Math.round(this.width * (1 + loc.x) / 2), top = Math.round(this.height * (1 - loc.y) / 2)
      el.style.transform = 'translate(' + x + 'px,' + top + 'px) translate(-50%, -100%)'
    }
  }

  private pool(p: Point, color: number, size: number, opacity = 0.62, h = 0.035) {
    const m = new T.Mesh(new T.PlaneGeometry(size, size), new T.MeshBasicMaterial({
      color, transparent: true, opacity, map: gradient, depthWrite: false,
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
    const bad = id && !guard ? runner(red, true) : null
    const disc = new Parts()
    disc.ring(0, 0, 0, 0.475, 0.032, color)
    const ring = disc.finish(1, false)
    this.stage.add(model.group, ring)
    if (bad) this.stage.add(bad.group)
    const tag = this.tag(guard ? '!' : id ? String(id) : 'You', color, guard || id ? 'number' : 'you')
    const error = this.tag('!', red, 'number')
    const shadow = this.pool(this.level.start, 0, 1.27, 0.9)
    const shine = this.pool(this.level.start, color, 1.87, id || guard ? 0.46 : 0.25)
    const carried = gem()
    carried.scale.setScalar(0.6)
    this.stage.add(carried)
    this.updates.push((sim, t) => {
      const a = guard ? sim.guards[id] : id ? sim.clones[id - 1] : sim.player
      const hidden = !a || (!guard && id > 0 && Math.hypot(a.x - sim.player.x, a.z - sim.player.z) < 0.32)
      const confused = !!(a as Actor)?.confused
      const m = (confused && bad) || model
      model.group.visible = !hidden && !confused
      if (bad) bad.group.visible = !hidden && confused
      shadow.visible = shine.visible = !hidden
      ring.visible = !hidden && !confused
      carried.visible = !guard && sim.carrier === id && !hidden
      if (hidden) { tag(this.level.start, 0, false); error(this.level.start, 0, false); return }
      const moving = guard ? sim.guards[id].route.length : (a as Actor).moving
      const cycle = moving ? Math.sin(sim.tick * 0.316) : 0
      const h = sim.level.pads.some(p => Math.hypot(p.x - a.x, p.z - a.z) < 0.66) ? 0.175 : 0.035
      at(m.group, a, h)
      m.group.rotation.y = Math.atan2(a.dx, a.dz)
      m.body.position.y = moving ? Math.abs(cycle) * 0.072 : 0.015 * Math.sin(t * 2.5)
      m.legs.forEach((l, i) => {
        l.position.z = (i ? 1 : -1) * cycle * 0.16
        l.position.y = Math.max(0, (i ? 1 : -1) * cycle * 0.12)
      })
      at(shadow, a, h + 0.009)
      at(shine, a, h + 0.015)
      at(ring, a, h + 0.022)
      at(carried, a, h + 1.72)
      carried.rotation.y = t
      tag(a, h + (carried.visible ? 2.2 : 1.69), !confused && (!guard || sim.guards[id].until >= 0))
      error(a, 1.55, confused)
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
    let led: T.Sprite | undefined
    if (camera) {
      const c = this.level.cameras[index]
      const b = new Parts()
      b.disc(0, 0.63, 0, 0.068, 1.28, dark)
      b.box(0, 1.24, 0, 0.4, 0.37, 0.76, 0xcbd4e0)
      b.box(0, 1.24, 0.4, 0.33, 0.29, 0.1, ink)
      b.box(0, 1.24, 0.465, 0.154, 0.14, 0.037, red, true)
      this.stage.add(at(b.finish(), c))
      led = this.flare({ x: c.x, z: c.z + 0.52 }, red, 1.25, 1.25, 0.9)
    } else this.addRunner(index, true)
    this.updates.push(sim => {
      const g: Sensor = camera ? sim.level.cameras[index] : sim.guards[index]
      field.visible = border.visible = !g.off || !sim.active(g.off)
      if (led) led.visible = field.visible
      if (!field.visible) return
      pos.setXYZ(0, g.x, 0.115, g.z)
      for (let i = 0; i <= n; i++) {
        const a = Math.atan2(g.dz, g.dx) + g.angle * Math.PI / 180 * (i / n - 0.5)
        const dx = Math.cos(a), dz = Math.sin(a)
        const r = sim.sightRange(g, dx, dz, g.range)
        pos.setXYZ(i + 1, g.x + dx * r, 0.115, g.z + dz * r)
      }
      pos.needsUpdate = true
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
    this.stage.add(floor(level), obstacles(level), at(exitPad(), level.exit), at(vault(), level.loot))
    this.resize()
    this.renderer.shadowMap.needsUpdate = true
    const idle = (sim: Sim, p: Point) => sim.actors.every(a => Math.hypot(a.x - p.x, a.z - p.z) > 0.75)
    const loot = at(gem(), level.loot, 0.98)
    this.stage.add(loot)
    const sparkle = this.flare(level.loot, 0xffba13, 0.95, 2.35, 0.62)
    const lootPool = this.pool(level.loot, 0xffa000, 3.3, 0.54)
    this.pool(level.exit, mint, 3.7, 0.48, 0.083)
    const lootTag = this.tag('Loot', yellow), exitTag = this.tag('Exit', mint)
    this.updates.push((s, t) => {
      loot.visible = sparkle.visible = s.carrier === null
      lootPool.visible = loot.visible
      loot.position.y = 1.015 + 0.068 * Math.sin(t * 2.5)
      loot.rotation.y = t * 0.72
      lootTag(level.loot, 1.68, loot.visible && idle(s, level.loot))
      exitTag(level.exit, 0.98, idle(s, level.exit))
    })
    level.tiles.forEach((row, z) => [...row].forEach((ch, x) => {
      if (ch !== '.') this.pool({ x, z }, 0, 2.18, 0.66, 0.016)
      if (!z && x % 3 === 1) this.pool({ x, z }, 0x368eff, 2.6, 0.4)
      if (!x && z % 3 === 1) this.pool({ x, z }, 0x368eff, 2.6, 0.35)
    }))
    level.pads.forEach(p => {
      const on = at(plate(true), p), off = at(plate(false), p)
      const tag = this.tag('Plate', cyan)
      this.stage.add(on, off)
      const aura = this.pool(p, cyan, 3.2, 0.42)
      this.updates.push((s, t) => {
        on.visible = s.active(p.id)
        off.visible = !on.visible
        aura.material.opacity = 0.49 + 0.12 * Math.sin(t * 3)
        tag(p, 1.03, idle(s, p))
      })
    })
    level.doors.forEach(d => {
      const p = { x: d.x, z: d.z + (d.size - 1) / 2 }
      const b = new Parts()
      b.box(0, 0.65, 0, 0.19, 1.19, d.size - 0.13, 0x431b38)
      for (let i = 0; i < 7; i++) {
        b.box(0, 0.14 + i * 0.16, 0, 0.23, 0.124, d.size - 0.14, 0x83223e)
        b.box(0, 0.15 + i * 0.16, 0, 0.24, 0.022, d.size - 0.13, red, true)
      }
      b.box(0, 1.22, 0, 0.27, 0.094, d.size, 0xff4963, true)
      for (const s of [-1, 1]) b.box(0, 0.68, s * (d.size / 2 - 0.126), 0.66, 1.25, 0.05, red, true)
      const door = at(b.finish(1, false), p)
      this.stage.add(door)
      const pool = this.pool(p, red, 3.4, 0.5, 0.098), glow = this.flare(p, red, 1.08, 2.3, 0.42)
      const tag = this.tag('', red, 'lock')
      this.updates.push(s => {
        door.visible = glow.visible = !d.needs.every(id => s.active(id))
        pool.material.color.set(door.visible ? red : mint)
        tag(p, 1.48, door.visible)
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
      this.updates.push(s => {
        const on = s.active(p.id)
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
      const g = this.pool({ x: l.x, z: (l.z + l.end.z) / 2 }, red, 2.45, 0.45)
      this.stage.add(beam)
      this.updates.push(s => { beam.visible = g.visible = !s.active(l.off) })
    })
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

  render(s: Sim, t: number) {
    for (const update of this.updates) update(s, t)
    this.renderer.render(this.scene, this.camera)
  }
}
