import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { HEIGHT, elevation, type Level, type Point } from './levels'

export const yellow = 0xffd428, cyan = 0x41eaff, mint = 0x36ffae, red = 0xff345b
export const shades = [0x45eaff, 0xcd90ff, 0xff88bb, 0x73ffb7, 0xff9455]
// Plates and the lamps on their doors share a color.
export const padColors = [cyan, 0xff8ad8, 0xffb04a, 0xa8ff5c]
const ink = 0x131c32, edge = 0x394966, trim = 0x7386a7, dark = 0x212e47

// Batch the hard-surface models into a lit mesh and an emissive mesh.
// Coordinates below use X, height, Z, in tiles.
export class Parts {
  lit: T.BufferGeometry[] = []
  bright: T.BufferGeometry[] = []
  add(g: T.BufferGeometry, x: number, y: number, z: number, color: number, light = false) {
    if (g.index) g = g.toNonIndexed()
    g.translate(x, y, z)
    const a = new Float32Array(g.getAttribute('position').count * 3)
    const c = new T.Color(color)
    for (let i = 0; i < a.length; i += 3) c.toArray(a, i)
    g.setAttribute('color', new T.BufferAttribute(a, 3))
    ;(light ? this.bright : this.lit).push(g)
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, light = false, angle = 0, bevel = 0) {
    const geo = bevel ? new RoundedBoxGeometry(w, h, d, 1, bevel) : new T.BoxGeometry(w, h, d)
    this.add(geo.rotateY(angle), x, y, z, color, light)
  }
  disc(x: number, y: number, z: number, r: number, h: number, color: number, light = false, n = 32) {
    this.add(new T.CylinderGeometry(r, r, h, n), x, y, z, color, light)
  }
  ring(x: number, y: number, z: number, r: number, thick: number, color: number, light = true) {
    this.add(new T.RingGeometry(r - thick, r, 48).rotateX(-Math.PI / 2), x, y, z, color, light)
  }
  line(x: number, z: number, x2: number, z2: number, y: number, size: number, color: number) {
    this.box((x + x2) / 2, y, (z + z2) / 2, Math.hypot(x - x2, z - z2), 0.012, size,
      color, true, Math.atan2(z - z2, x2 - x))
  }
  finish(opacity = 1, cast = true) {
    const group = new T.Group()
    for (const batch of [this.lit, this.bright]) {
      if (!batch.length) continue
      const params = { vertexColors: true, transparent: opacity < 1, opacity }
      const mat = batch === this.lit ? new T.MeshLambertMaterial(params) : new T.MeshBasicMaterial(params)
      const mesh = new T.Mesh(mergeGeometries(batch), mat)
      mesh.castShadow = cast && batch === this.lit
      mesh.receiveShadow = batch === this.lit
      group.add(mesh)
      batch.length = 0
    }
    return group
  }
}

export function floor(level: Level) {
  const b = new Parts()
  const w = level.tiles[0].length, d = level.tiles.length
  const cx = (w - 1) / 2, cz = (d - 1) / 2
  b.box(cx, -0.51, cz, w + 0.3, 0.69, d + 0.3, ink)
  b.box(cx, -0.795, cz, w - 0.08, 0.37, d - 0.08, 0x0e182b)
  b.box(cx, -0.685, cz, w + 0.34, 0.05, d + 0.34, 0x314666)
  b.box(cx, -0.16, cz, w + 0.4, 0.18, d + 0.4, 0x1b2942)
  const palette = [0x455775, 0x475875, 0x495c79, 0x435574, 0x485a78, 0x435675]
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    b.box(x, -0.055, z, 0.986, 0.11, 0.986, palette[(x * 73 + z * 47 + x * z * 3) % 6])
    if ((x + 2 * z) % 5 === 1) {
      for (const s of [-1, 1]) for (const t of [-1, 1]) {
        b.box(x + 0.408 * s, 0.003, z + 0.407 * t, 0.033, 0.006, 0.033, dark)
      }
    }
    if ((x === 3 && z === 2) || (x === 8 && z === 6) || (x === 1 && z === 6) || (x === 11 && z === 3)) {
      b.box(x, 0.006, z, 0.58, 0.012, 0.52, edge)
      for (let j = -2; j <= 2; j++) b.box(x, 0.013, z + j * 0.089, 0.46, 0.009, 0.04, dark)
    }
  }
  // The front parapets stay low, leaving sight lines to the runners.
  for (let face = 0; face < 2; face++) {
    const n = face ? d : w, span = face ? w : d
    const wall = (u: number, y: number, v: number, a: number, h: number, t: number, c: number, lit = false) =>
      face ? b.box(v, y, u, t, h, a, c, lit) : b.box(u, y, v, a, h, t, c, lit)
    for (let i = 0; i < n; i++) {
      const front = span - 0.43
      wall(i, -0.3, front, 0.975, 0.6, 0.47, dark)
      wall(i, 0.035, front, 0.97, 0.1, 0.32, edge)
      wall(i, -0.345, front + 0.24, 0.81, 0.38, 0.035, ink)
      if (i % 4 === 1 || i === n - 1) {
        wall(i, -0.31, front + 0.28, 0.91, 0.3, 0.08, 0x304563)
        wall(i, -0.312, front + 0.33, 0.72, 0.15, 0.022, ink)
        wall(i, -0.31, front + 0.35, 0.54, 0.064, 0.025, 0x59caff, true)
      } else {
        for (let t = -2; t <= 2; t++) wall(i + t * 0.143, -0.34, front + 0.26, 0.058, 0.29, 0.05, dark)
      }
      if (i % 3 === 0) wall(i, 0.094, front, 0.38, 0.02, 0.035, trim)
      wall(i, 0.43, -0.535, 0.986, 1.04, 0.34, dark)
      wall(i, 0.985, -0.535, 0.994, 0.12, 0.42, edge)
      wall(i, 0.45, -0.35, 0.86, 0.62, 0.05, 0x32445f)
      wall(i, 0.075, -0.32, 0.98, 0.13, 0.16, ink)
      if (i % 3 === 1) {
        wall(i, 0.73, -0.295, 0.94, 0.24, 0.1, ink)
        wall(i, 0.73, -0.234, 0.73, 0.065, 0.04, 0x83ddff, true)
      } else if (i % 3 === 0) {
        wall(i - 0.38, 0.5, -0.405, 0.19, 1.17, 0.49, ink)
        wall(i - 0.38, 1.076, -0.405, 0.235, 0.085, 0.54, 0x526585)
      }
    }
  }
  // A cable joins a lone plate to its door when both are on the ground floor.
  for (const door of level.upper ? [] : level.doors) {
    const pad = level.pads[0]
    const z = door.z + 0.5
    if (pad) {
      const x = door.x - 1.15
      for (const [a, c, e, f] of [[pad.x, pad.z, x, pad.z], [x, pad.z, x, z], [x, z, door.x, z]]) {
        b.line(a, c, e, f, 0.012, 0.116, ink)
        b.line(a, c, e, f, 0.022, 0.038, 0x40bce5)
      }
      for (const j of [z, pad.z]) b.disc(x, 0.026, j, 0.077, 0.02, cyan, true, 8)
    }
  }
  return b.finish(1, false)
}

export function obstacles(level: Level) {
  const b = new Parts()
  // Lift each finished piece onto its own floor.
  const lift = (from: number[], y: number) => {
    if (y) [b.lit, b.bright].forEach((list, i) => list.slice(from[i]).forEach(g => g.translate(0, y, 0)))
  }
  level.tiles.forEach((row, z) => [...row].forEach((t, x) => {
    const from = [b.lit.length, b.bright.length]
    if (t === '#') {
      b.box(x, 0.56, z, 0.79, 1.13, 1, dark)
      b.box(x, 1.16, z, 0.88, 0.13, 0.98, 0x4d617f)
      b.box(x, 1.23, z, 0.67, 0.02, 0.82, 0x3b4d6c)
      b.box(x, 0.105, z, 0.93, 0.21, 0.985, ink)
      for (const a of [-1, 1]) {
        b.box(x + a * 0.396, 0.66, z, 0.04, 0.8, 0.79, 0x36496a)
        b.box(x + a * 0.41, 0.87, z, 0.05, 0.05, 0.78, 0x1a2941)
      }
      if (z % 3 === 1) for (let i = -2; i <= 2; i++) b.box(x, 1.25, z + i * 0.11, 0.46, 0.02, 0.05, dark)
    } else if (t === 'C') {
      // Cargo boxes with recessed panels, corner protection and hazard tape.
      b.box(x, 0.385, z, 0.86, 0.75, 0.86, 0x27334c)
      b.box(x, 0.77, z, 0.74, 0.045, 0.74, edge)
      b.box(x, 0.795, z, 0.53, 0.02, 0.49, 0x303e57)
      for (const i of [-0.36, 0.36]) {
        b.box(x + i, 0.407, z, 0.09, 0.81, 0.9, 0x52617a)
        b.box(x, 0.407, z + i, 0.9, 0.81, 0.09, 0x52617a)
      }
      for (const j of [-1, 0, 1]) {
        b.box(x + j * 0.126, 0.81, z, 0.056, 0.015, 0.23, 0xe8ac3e, false, -0.33)
        b.box(x + j * 0.11, 0.52, z + 0.435, 0.063, 0.1, 0.02, 0xc49043)
      }
    } else if (t === 'S') {
      b.box(x, 0.695, z, 0.86, 1.39, 0.82, ink)
      b.box(x, 1.424, z, 0.89, 0.07, 0.88, edge)
      for (let i = 0; i < 6; i++) {
        const y = 0.21 + i * 0.19
        b.box(x, y, z + 0.419, 0.72, 0.134, 0.025, edge)
        b.box(x + 0.44, y, z, 0.025, 0.134, 0.66, dark)
        b.box(x - 0.21, y, z + 0.44, 0.11, 0.04, 0.022, i === 1 ? yellow : cyan, true)
        b.box(x + 0.46, y, z + 0.23, 0.016, 0.04, 0.048, 0x3eadff, true)
      }
      for (let i = -2; i <= 2; i++) b.box(x + i * 0.11, 1.465, z, 0.06, 0.018, 0.48, dark)
    }
    lift(from, elevation(level, { x, z }))
  }))
  for (const g of level.doors) {
    const from = [b.lit.length, b.bright.length]
    const half = (g.size - 1) / 2
    const x = g.across ? g.x + half : g.x, z = g.across ? g.z : g.z + half
    // U runs along the opening and V through it.
    const part = (u: number, y: number, v: number, along: number, h: number, through: number, c: number, angle = 0) => g.across
      ? b.box(x + u, y, z + v, along, h, through, c, false, angle) : b.box(x + v, y, z + u, through, h, along, c, false, angle)
    for (const s of [-1, 1]) {
      part(s * g.size / 2, 0.675, 0, 0.21, 1.35, 0.85, ink)
      part(s * g.size / 2, 1.38, 0, 0.26, 0.11, 0.92, trim)
      for (let j = 0; j < 5; j++) part(s * g.size / 2, 0.24 + j * 0.19, 0.432, 0.18, 0.09, 0.03, 0xfcad31)
    }
    part(0, 0.036, 0, g.size, 0.066, 0.59, ink)
    for (let i = -4; i <= 4; i++) part(i * 0.19, 0.075, 0, 0.082, 0.028, 0.44, 0xcc943e, -0.39)
    lift(from, elevation(level, { x: g.x, z: g.z }))
  }
  return b.finish()
}

// The upper floor: a raised slab with lit edges, its own back wall and stairs.
export function deck(level: Level) {
  const b = new Parts()
  const type = (x: number, z: number) => level.upper?.[z]?.[x] ?? '.'
  level.upper?.forEach((row, z) => [...row].forEach((t, x) => {
    if (t === '=') {
      b.box(x, HEIGHT / 2 - 0.06, z, 1, HEIGHT - 0.12, 1, 0x1a2740)
      b.box(x, HEIGHT - 0.055, z, 0.986, 0.11, 0.986, (x + z) % 2 ? 0x566a8e : 0x5b7096)
      // Panels on the two visible faces, with a light strip under the lip.
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        if (type(x + dx, z + dz) !== '.') continue
        const face = (y: number, out: number, w: number, h: number, d: number, c: number, lit = false) =>
          b.box(x + dx * out, y, z + dz * out, dx ? d : w, h, dx ? w : d, c, lit)
        face(HEIGHT * 0.44, 0.505, 0.84, 0.62, 0.03, 0x2b3d5e)
        face(HEIGHT - 0.2, 0.515, 0.94, 0.045, 0.03, 0x59caff, true)
        face(HEIGHT + 0.03, 0.47, 1, 0.07, 0.07, 0xe8ac3e)
      }
      // The walls behind rise with the floor.
      if (!z) { b.box(x, HEIGHT + 0.43, -0.535, 0.986, 1.04, 0.34, dark); b.box(x, HEIGHT + 0.985, -0.535, 0.994, 0.12, 0.42, edge)
        b.box(x, HEIGHT + 0.45, -0.35, 0.86, 0.62, 0.05, 0x32445f) }
      if (!x) { b.box(-0.535, HEIGHT + 0.43, z, 0.34, 1.04, 0.986, dark); b.box(-0.535, HEIGHT + 0.985, z, 0.42, 0.12, 0.994, edge)
        b.box(-0.35, HEIGHT + 0.45, z, 0.05, 0.62, 0.86, 0x32445f) }
    } else if (t !== '.') {
      const sideways = t === '<' || t === '>'
      for (let i = 0; i < 4; i++) {
        const k = -0.375 + i * 0.25
        const p = sideways ? { x: x + k, z } : { x, z: z + k }
        const h = elevation(level, p)
        b.box(p.x, h / 2, p.z, sideways ? 0.25 : 1, h, sideways ? 1 : 0.25, i % 2 ? 0x4e6288 : 0x586d95)
        b.box(p.x, h + 0.008, p.z, sideways ? 0.05 : 0.9, 0.016, sideways ? 0.9 : 0.05, yellow, true)
      }
      // Low rails close off the open sides.
      for (const s of [-1, 1]) {
        if (type(x + (sideways ? 0 : s), z + (sideways ? s : 0)) === t) continue
        for (let i = 0; i < 4; i++) {
          const k = -0.375 + i * 0.25
          const p = sideways ? { x: x + k, z } : { x, z: z + k }
          b.box(p.x + (sideways ? 0 : s * 0.47), elevation(level, p) + 0.14, p.z + (sideways ? s * 0.47 : 0),
            sideways ? 0.26 : 0.07, 0.3, sideways ? 0.07 : 0.26, 0x8fa6cc)
        }
      }
    }
  }))
  return b.finish()
}

export function plate(on: boolean, color = cyan) {
  const b = new Parts()
  b.disc(0, 0.061, 0, 0.735, 0.12, ink, false, 12)
  b.disc(0, 0.11, 0, 0.661, 0.07, 0x186b92)
  b.disc(0, 0.15, 0, 0.555, 0.04, on ? 0x20aebc : 0x165574)
  b.ring(0, 0.176, 0, 0.658, 0.055, on ? mint : color)
  b.ring(0, 0.179, 0, 0.53, 0.012, color)
  for (const s of [-1, 1]) {
    for (const j of [-1, 1]) b.line(j * 0.213, s * 0.225, 0, s * 0.064, 0.19, 0.068, 0xa5ffff)
  }
  return b.finish()
}

export function exitPad() {
  const b = new Parts()
  b.box(0, 0.032, 0, 1.52, 0.064, 1.52, ink)
  b.box(0, 0.07, 0, 1.42, 0.01, 1.42, 0x124c48)
  for (const s of [-1, 1]) {
    b.box(0, 0.09, 0.697 * s, 1.43, 0.032, 0.04, mint, true)
    b.box(0.697 * s, 0.09, 0, 0.04, 0.032, 1.43, mint, true)
    for (const k of [-1, 1]) {
      b.box(0.7 * k, 0.14, 0.7 * s, 0.112, 0.23, 0.112, dark)
      b.box(0.7 * k, 0.27, 0.7 * s, 0.106, 0.039, 0.106, mint, true)
    }
    for (const j of [-0.18, 0.12]) b.line(0.31 * s, j - 0.155, 0, j + 0.055, 0.102, 0.092, mint)
  }
  return b.finish()
}

export function vault() {
  const b = new Parts()
  b.box(0, 0.097, 0, 1.04, 0.19, 1.04, dark)
  b.box(0, 0.201, 0, 0.938, 0.035, 0.938, yellow, true)
  b.box(0, 0.25, 0, 0.97, 0.084, 0.97, ink)
  b.box(0, 0.3, 0, 0.74, 0.025, 0.74, 0x775323)
  for (const i of [-1, 1]) for (const j of [-1, 1]) {
    b.box(i * 0.388, 0.32, j * 0.388, 0.14, 0.07, 0.14, yellow, true)
  }
  return b.finish()
}

export function gem() {
  const b = new Parts()
  const palette = [0xffac00, 0xffed5a, 0xff8a00, 0xffc400, 0xffe240, 0xffb008, 0xffdf43, 0xffaa0d]
  // Eight separate facets keep the diamond readable as it spins.
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4
    const top = new T.CylinderGeometry(0.235, 0.438, 0.225, 1, 1, true, angle, Math.PI / 4)
    const lower = new T.CylinderGeometry(0.438, 0, 0.46, 1, 1, true, angle, Math.PI / 4)
    b.add(top, 0, 0.112, 0, i % 2 ? 0xffd62e : 0xfffaaa, true)
    b.add(lower, 0, -0.23, 0, palette[i], true)
  }
  b.disc(0, 0.225, 0, 0.235, 0.01, 0xffffcc, true, 8)
  return b.finish(1, false)
}

export function runner(color: number, ghost = false, guard = false) {
  const b = new Parts()
  const c = guard ? 0x435373 : color
  const black = ghost ? 0x15304a : 0x0b1327
  // Oversized hood and glossy dark visor, utility belt and backpack.
  b.box(0, 0.56, 0, 0.48, 0.53, 0.36, c, false, 0, 0.08)
  b.box(0, 0.515, -0.23, 0.386, 0.44, 0.22, dark, false, 0, 0.055)
  b.box(0, 0.385, 0, 0.51, 0.124, 0.394, black, false, 0, 0.021)
  b.box(0, 0.39, 0.211, 0.124, 0.077, 0.033, trim)
  b.box(0, 0.969, 0, 0.703, 0.622, 0.647, c, false, 0, 0.16)
  b.box(0, 0.954, 0.225, 0.664, 0.36, 0.306, black, false, 0, 0.112)
  for (const i of [-1, 1]) {
    b.box(0.127 * i, 0.959, 0.381, 0.059, 0.123, 0.028, guard ? red : ghost ? color : 0xfffada, true, 0, 0.012)
  }
  if (guard) {
    b.box(0, 1.217, 0.068, 0.795, 0.152, 0.825, dark, false, 0, 0.048)
    b.box(0, 1.241, 0.482, 0.216, 0.062, 0.014, red, true)
  } else {
    b.box(0, 1.284, -0.065, 0.071, 0.013, 0.348, 0xffffff, true)
  }
  const body = b.finish(ghost ? 0.67 : 1, false)
  // Arms hang from the shoulder so they can swing against the legs.
  const arms = [-1, 1].map(i => {
    const arm = new Parts()
    arm.box(0, -0.13, 0, 0.16, 0.3, 0.215, c, false, 0, 0.063)
    arm.box(0, -0.277, 0.034, 0.172, 0.174, 0.211, black, false, 0, 0.055)
    const mesh = arm.finish(ghost ? 0.67 : 1, false)
    mesh.position.set(i * 0.292, 0.72, 0)
    return mesh
  })
  body.add(...arms)
  const legs = [-1, 1].map(i => {
    const leg = new Parts()
    leg.box(0, 0.236, 0, 0.178, 0.28, 0.199, black, false, 0, 0.026)
    leg.box(0, 0.109, 0.052, 0.21, 0.175, 0.302, black, false, 0, 0.044)
    leg.box(0, 0.056, 0.05, 0.211, 0.05, 0.303, c)
    const mesh = leg.finish(ghost ? 0.68 : 1, false)
    mesh.position.x = i * 0.135
    return mesh
  })
  const group = new T.Group()
  group.add(body, ...legs)
  return { group, body, arms, legs }
}

export function at<TObj extends T.Object3D>(o: TObj, p: Point, y = 0) {
  o.position.set(p.x, y, p.z)
  return o
}
