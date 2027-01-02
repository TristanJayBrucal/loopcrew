import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { HEIGHT, elevation, type Level, type Point } from './levels'

export const yellow = 0xffd428, cyan = 0x41eaff, mint = 0x36ffae, red = 0xff345b
export const shades = [0x45eaff, 0xcd90ff, 0xff88bb, 0x73ffb7, 0xff9455]
// Plates and the lamps on their doors share a color.
export const padColors = [cyan, 0xff8ad8, 0xffb04a, 0xa8ff5c]
const ink = 0x14171c, edge = 0x50565e, trim = 0x959ba3, dark = 0x2d3238

// A standard material that reads roughness, metalness and wear from each vertex.
// Stains, scratches and grain come from noise, so no image files are needed.
export function worn(params: T.MeshStandardMaterialParameters) {
  const m = new T.MeshStandardMaterial({ ...params, roughness: 1, metalness: 1 })
  m.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 finish; varying vec3 vFinish; varying vec3 vSpot;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish; vSpot = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFinish; varying vec3 vSpot;
        float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float noise3(vec3 x) {
          vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float stain = noise3(vSpot * 1.3 + 7.0) * 0.6 + noise3(vSpot * 4.1) * 0.4;
        float speck = noise3(vSpot * 38.0);
        float scratch = smoothstep(0.78, 0.9, noise3(vSpot * vec3(5.0, 60.0, 9.0)));
        diffuseColor.rgb *= 1.0 + vFinish.z * ((stain - 0.5) * 0.62 + (speck - 0.5) * 0.22 + scratch * 0.16);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vFinish.x + vFinish.z * ((stain - 0.5) * 0.5 - scratch * 0.12), 0.06, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;')
  }
  return m
}

// Batch the hard-surface models into a lit mesh and an emissive mesh.
// Coordinates below use X, height, Z, in tiles.
export class Parts {
  lit: T.BufferGeometry[] = []
  bright: T.BufferGeometry[] = []
  private rough = 0.7
  private metal = 0
  private grain = 0.5
  // Sets the finish of everything added next. Grain is how worn it looks.
  surface(rough: number, metal: number, grain = 0.5) {
    Object.assign(this, { rough, metal, grain })
    return this
  }
  add(g: T.BufferGeometry, x: number, y: number, z: number, color: number, light = false) {
    if (g.index) g = g.toNonIndexed()
    g.translate(x, y, z)
    const a = new Float32Array(g.getAttribute('position').count * 3)
    const c = new T.Color(color)
    for (let i = 0; i < a.length; i += 3) c.toArray(a, i)
    g.setAttribute('color', new T.BufferAttribute(a, 3))
    if (!light) {
      const f = new Float32Array(a.length)
      for (let i = 0; i < f.length; i += 3) f.set([this.rough, this.metal, this.grain], i)
      g.setAttribute('finish', new T.BufferAttribute(f, 3))
    }
    g.deleteAttribute('uv')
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
      const mat = batch === this.lit ? worn(params) : new T.MeshBasicMaterial({ ...params, toneMapped: false })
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
  b.box(cx, -0.795, cz, w - 0.08, 0.37, d - 0.08, 0x101317)
  b.box(cx, -0.685, cz, w + 0.34, 0.05, d + 0.34, 0x3f454c)
  b.box(cx, -0.16, cz, w + 0.4, 0.18, d + 0.4, 0x24282d)
  b.surface(0.62, 0, 0.9)
  const palette = [0x484a4e, 0x4b4d50, 0x4f5153, 0x46484c, 0x4d4e50, 0x47494c]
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
  b.surface(0.5, 0.55, 0.7)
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
        wall(i, -0.31, front + 0.28, 0.91, 0.3, 0.08, 0x40464d)
        wall(i, -0.312, front + 0.33, 0.72, 0.15, 0.022, ink)
        wall(i, -0.31, front + 0.35, 0.54, 0.064, 0.025, 0x59caff, true)
      } else {
        for (let t = -2; t <= 2; t++) wall(i + t * 0.143, -0.34, front + 0.26, 0.058, 0.29, 0.05, dark)
      }
      if (i % 3 === 0) wall(i, 0.094, front, 0.38, 0.02, 0.035, trim)
      wall(i, 0.43, -0.535, 0.986, 1.04, 0.34, dark)
      wall(i, 0.985, -0.535, 0.994, 0.12, 0.42, edge)
      wall(i, 0.45, -0.35, 0.86, 0.62, 0.05, 0x484e55)
      wall(i, 0.075, -0.32, 0.98, 0.13, 0.16, ink)
      if (i % 3 === 1) {
        wall(i, 0.73, -0.295, 0.94, 0.24, 0.1, ink)
        wall(i, 0.73, -0.234, 0.73, 0.065, 0.04, 0x83ddff, true)
      } else if (i % 3 === 0) {
        wall(i - 0.38, 0.5, -0.405, 0.19, 1.17, 0.49, ink)
        wall(i - 0.38, 1.076, -0.405, 0.235, 0.085, 0.54, 0x6b7178)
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
      b.surface(0.85, 0, 0.9)
      b.box(x, 0.56, z, 0.79, 1.13, 1, dark)
      b.box(x, 1.16, z, 0.88, 0.13, 0.98, 0x6b7077)
      b.box(x, 1.23, z, 0.67, 0.02, 0.82, 0x555a61)
      b.box(x, 0.105, z, 0.93, 0.21, 0.985, ink)
      for (const a of [-1, 1]) {
        b.box(x + a * 0.396, 0.66, z, 0.04, 0.8, 0.79, 0x4e545b)
        b.box(x + a * 0.41, 0.87, z, 0.05, 0.05, 0.78, 0x23272c)
      }
      if (z % 3 === 1) for (let i = -2; i <= 2; i++) b.box(x, 1.25, z + i * 0.11, 0.46, 0.02, 0.05, dark)
    } else if (t === 'C') {
      b.surface(0.8, 0, 1)
      // Cargo boxes with recessed panels, corner protection and hazard tape.
      b.box(x, 0.385, z, 0.86, 0.75, 0.86, 0x6e5334)
      b.box(x, 0.77, z, 0.74, 0.045, 0.74, edge)
      b.box(x, 0.795, z, 0.53, 0.02, 0.49, 0x5b4429)
      for (const i of [-0.36, 0.36]) {
        b.box(x + i, 0.407, z, 0.09, 0.81, 0.9, 0x8c6b43)
        b.box(x, 0.407, z + i, 0.9, 0.81, 0.09, 0x8c6b43)
      }
      for (const j of [-1, 0, 1]) {
        b.box(x + j * 0.126, 0.81, z, 0.056, 0.015, 0.23, 0xe8ac3e, false, -0.33)
        b.box(x + j * 0.11, 0.52, z + 0.435, 0.063, 0.1, 0.02, 0xc49043)
      }
    } else if (t === 'S') {
      b.surface(0.34, 0.75, 0.35)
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
  b.surface(0.45, 0.7, 0.6)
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
      b.surface(0.6, 0, 0.9)
      b.box(x, HEIGHT / 2 - 0.06, z, 1, HEIGHT - 0.12, 1, 0x2a2e33)
      b.box(x, HEIGHT - 0.055, z, 0.986, 0.11, 0.986, (x + z) % 2 ? 0x64666a : 0x6a6c6f)
      // Panels on the two visible faces, with a light strip under the lip.
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        if (type(x + dx, z + dz) !== '.') continue
        const face = (y: number, out: number, w: number, h: number, d: number, c: number, lit = false) =>
          b.box(x + dx * out, y, z + dz * out, dx ? d : w, h, dx ? w : d, c, lit)
        face(HEIGHT * 0.44, 0.505, 0.84, 0.62, 0.03, 0x3c4147)
        face(HEIGHT - 0.2, 0.515, 0.94, 0.045, 0.03, 0x59caff, true)
        face(HEIGHT + 0.03, 0.47, 1, 0.07, 0.07, 0xe8ac3e)
      }
      // The walls behind rise with the floor.
      if (!z) { b.box(x, HEIGHT + 0.43, -0.535, 0.986, 1.04, 0.34, dark); b.box(x, HEIGHT + 0.985, -0.535, 0.994, 0.12, 0.42, edge)
        b.box(x, HEIGHT + 0.45, -0.35, 0.86, 0.62, 0.05, 0x484e55) }
      if (!x) { b.box(-0.535, HEIGHT + 0.43, z, 0.34, 1.04, 0.986, dark); b.box(-0.535, HEIGHT + 0.985, z, 0.42, 0.12, 0.994, edge)
        b.box(-0.35, HEIGHT + 0.45, z, 0.05, 0.62, 0.86, 0x484e55) }
    } else if (t !== '.') {
      b.surface(0.5, 0.45, 0.8)
      const sideways = t === '<' || t === '>'
      for (let i = 0; i < 4; i++) {
        const k = -0.375 + i * 0.25
        const p = sideways ? { x: x + k, z } : { x, z: z + k }
        const h = elevation(level, p)
        b.box(p.x, h / 2, p.z, sideways ? 0.25 : 1, h, sideways ? 1 : 0.25, i % 2 ? 0x6a6e72 : 0x74787c)
        b.box(p.x, h + 0.008, p.z, sideways ? 0.05 : 0.9, 0.016, sideways ? 0.9 : 0.05, yellow, true)
      }
      // Low rails close off the open sides.
      for (const s of [-1, 1]) {
        if (type(x + (sideways ? 0 : s), z + (sideways ? s : 0)) === t) continue
        for (let i = 0; i < 4; i++) {
          const k = -0.375 + i * 0.25
          const p = sideways ? { x: x + k, z } : { x, z: z + k }
          b.box(p.x + (sideways ? 0 : s * 0.47), elevation(level, p) + 0.14, p.z + (sideways ? s * 0.47 : 0),
            sideways ? 0.26 : 0.07, 0.3, sideways ? 0.07 : 0.26, 0xa3a9ae)
        }
      }
    }
  }))
  return b.finish()
}

export function plate(on: boolean, color = cyan) {
  const b = new Parts()
  b.surface(0.35, 0.7, 0.4)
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
  b.surface(0.3, 0.85, 0.3)
  b.box(0, 0.097, 0, 1.04, 0.19, 1.04, dark)
  b.box(0, 0.201, 0, 0.938, 0.035, 0.938, yellow, true)
  b.box(0, 0.25, 0, 0.97, 0.084, 0.97, ink)
  b.box(0, 0.3, 0, 0.74, 0.025, 0.74, 0x775323)
  for (const i of [-1, 1]) for (const j of [-1, 1]) {
    b.box(i * 0.388, 0.32, j * 0.388, 0.14, 0.07, 0.14, yellow, true)
  }
  return b.finish()
}

// A brilliant cut stone: flat table, sloped crown and a deep pavilion.
export function gem() {
  const points: [number, number][] = [[0.23, 0.17], [0.34, 0.1], [0.42, 0.01], [0.42, -0.02], [0.2, -0.24], [0, -0.45]]
  const rings = points.map(([r, y], n) => Array.from({ length: 16 }, (_, i) => {
    const a = (i + (n % 2) / 2) * Math.PI / 8
    return new T.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
  }))
  const tri: T.Vector3[] = []
  const top = new T.Vector3(0, 0.17, 0)
  for (let i = 0; i < 16; i++) {
    const k = (i + 1) % 16
    tri.push(top, rings[0][k], rings[0][i])
    for (let n = 0; n < rings.length - 1; n++) {
      const a = rings[n], b = rings[n + 1], odd = n % 2
      tri.push(a[i], a[k], b[odd ? k : i], odd ? a[i] : a[k], b[k], b[i])
    }
  }
  const geometry = new T.BufferGeometry().setFromPoints(tri)
  geometry.computeVertexNormals()
  const stone = new T.Mesh(geometry, new T.MeshStandardMaterial({ color: 0xffc233, roughness: 0.08, metalness: 0.9,
    emissive: 0xff8a00, emissiveIntensity: 0.16, flatShading: true, side: T.DoubleSide, envMapIntensity: 3.5 }))
  stone.castShadow = true
  return new T.Group().add(stone)
}

// People about a tile and a half tall. Joints are groups, so limbs swing from
// the shoulder, hip and knee.
export function runner(color: number, ghost = false, guard = false) {
  const opacity = ghost ? 0.78 : 1
  const skin = guard ? 0xb07a5a : 0xc68f6c
  const cloth = guard ? 0x1f2b40 : new T.Color(color).lerp(new T.Color(0x20242a), 0.1).getHex()
  const pants = guard ? 0x191f2b : ghost ? new T.Color(color).lerp(new T.Color(0x1a1d22), 0.62).getHex() : 0x23262b, boots = 0x121316, strap = 0x1a1c20
  const round = (b: Parts, x: number, y: number, z: number, r: number, h: number, c: number, sx = 1, sz = 1) =>
    b.add(new T.CapsuleGeometry(r, h, 5, 12).scale(sx, 1, sz), x, y, z, c)
  const ball = (b: Parts, x: number, y: number, z: number, r: number, c: number, sx = 1, sy = 1, sz = 1) =>
    b.add(new T.SphereGeometry(r, 18, 14).scale(sx, sy, sz), x, y, z, c)
  const b = new Parts().surface(0.9, 0, 0.45)
  // Jacket, hips and collar.
  round(b, 0, 0.85, 0, 0.145, 0.2, cloth, 1.22, 0.82)
  ball(b, 0, 0.98, 0, 0.17, cloth, 1.28, 0.62, 0.8)
  round(b, 0, 0.655, 0, 0.125, 0.03, pants, 1.16, 0.86)
  b.surface(0.55, 0.1, 0.3)
  b.add(new T.CylinderGeometry(0.15, 0.15, 0.045, 18).scale(1.1, 1, 0.84), 0, 0.7, 0, strap)
  b.surface(0.3, 0.9, 0.2)
  b.box(0, 0.7, 0.127, 0.05, 0.036, 0.016, trim)
  b.surface(0.65, 0, 0.25)
  round(b, 0, 1.085, 0, 0.055, 0.04, guard ? skin : boots)
  if (guard) {
    ball(b, 0, 1.225, 0.005, 0.112, skin, 0.92, 1.14, 1)
    ball(b, 0, 1.215, 0.112, 0.02, skin)
    b.surface(0.7, 0, 0.3)
    // Peaked cap, tie, badge, radio and holster.
    b.add(new T.CylinderGeometry(0.15, 0.118, 0.075, 20), 0, 1.335, -0.005, 0x1b2537)
    b.add(new T.CylinderGeometry(0.121, 0.121, 0.03, 20), 0, 1.295, 0, boots)
    b.add(new T.CylinderGeometry(0.12, 0.12, 0.014, 20).scale(0.86, 1, 0.75), 0, 1.288, 0.085, boots)
    b.box(0, 0.93, 0.136, 0.034, 0.2, 0.012, boots)
    b.box(0.17, 0.66, 0.02, 0.05, 0.13, 0.1, boots)
    b.surface(0.25, 0.9, 0.1)
    b.box(-0.075, 0.99, 0.133, 0.034, 0.042, 0.014, 0xd9b65a)
    b.box(0, 1.335, 0.14, 0.036, 0.034, 0.014, 0xd9b65a)
    b.box(0.1, 1.0, 0.125, 0.03, 0.06, 0.03, strap)
    b.box(0.1, 1.035, 0.14, 0.012, 0.012, 0.012, red, true)
  } else {
    // A knitted balaclava leaves only the eyes. The hood hangs behind.
    b.surface(0.95, 0, 0.5)
    ball(b, 0, 1.225, 0, 0.118, 0x1b1d21, 0.94, 1.16, 1)
    b.surface(0.6, 0, 0.1)
    b.box(0, 1.245, 0.1, 0.13, 0.042, 0.03, skin, false, 0, 0.014)
    for (const i of [-1, 1]) b.box(0.033 * i, 1.246, 0.117, 0.02, 0.016, 0.006, 0x0a0a0c)
    b.surface(0.9, 0, 0.45)
    ball(b, 0, 1.08, -0.08, 0.115, cloth, 1.15, 0.6, 0.8)
    // Backpack with straps, and a strip that catches the light.
    b.box(0, 0.88, -0.19, 0.25, 0.34, 0.13, strap, false, 0, 0.045)
    b.box(0, 0.8, -0.262, 0.18, 0.13, 0.04, 0x25282d, false, 0, 0.015)
    for (const i of [-1, 1]) b.box(0.095 * i, 0.94, 0.118, 0.032, 0.24, 0.018, strap)
    b.box(0, 0.965, -0.258, 0.15, 0.016, 0.006, color, true)
  }
  const body = b.finish(opacity)
  const arms = [-1, 1].map(i => {
    const arm = new Parts().surface(0.9, 0, 0.45)
    round(arm, i * 0.012, -0.115, 0, 0.052, 0.14, cloth)
    round(arm, i * 0.016, -0.29, 0.03, 0.043, 0.13, cloth)
    arm.surface(0.6, 0, 0.2)
    ball(arm, i * 0.016, -0.41, 0.045, 0.045, guard ? skin : boots, 0.8, 1.15, 1)
    if (guard && i > 0) {
      arm.surface(0.35, 0.8, 0.2)
      arm.add(new T.CylinderGeometry(0.022, 0.022, 0.17, 12).rotateX(Math.PI / 2), 0.016, -0.42, 0.12, strap)
      arm.add(new T.CylinderGeometry(0.034, 0.026, 0.05, 12).rotateX(Math.PI / 2), 0.016, -0.42, 0.215, 0xfff1c4, true)
    }
    const mesh = arm.finish(opacity)
    mesh.position.set(i * 0.215, 1.0, 0)
    return mesh
  })
  body.add(...arms)
  const knees: T.Group[] = []
  const legs = [-1, 1].map(i => {
    const thigh = new Parts().surface(0.92, 0, 0.5)
    round(thigh, 0, -0.14, 0, 0.072, 0.17, pants)
    const shin = new Parts().surface(0.92, 0, 0.5)
    round(shin, 0, -0.12, 0, 0.055, 0.17, pants)
    shin.surface(0.5, 0.05, 0.3)
    shin.box(0, -0.245, 0, 0.105, 0.11, 0.12, boots, false, 0, 0.03)
    shin.box(0, -0.285, 0.045, 0.108, 0.07, 0.23, boots, false, 0, 0.03)
    const leg = thigh.finish(opacity), knee = shin.finish(opacity)
    knee.position.y = -0.3
    leg.add(knee)
    knees.push(knee)
    leg.position.set(i * 0.078, 0.625, 0)
    return leg
  })
  const group = new T.Group()
  group.add(body, ...legs)
  // Clones glow faintly in their own shade, so they stand out from the real thief.
  if (ghost) group.traverse(o => {
    const m = (o as T.Mesh).material as T.MeshStandardMaterial | undefined
    if (m?.isMeshStandardMaterial) { m.emissive.setHex(color); m.emissiveIntensity = 0.16 }
  })
  return { group, body, arms, legs, knees }
}

export function at<TObj extends T.Object3D>(o: TObj, p: Point, y = 0) {
  o.position.set(p.x, y, p.z)
  return o
}
