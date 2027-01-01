import * as T from 'three'
import type { Point } from './levels'

const MAX = 360
type Chip = {
  x: number; y: number; z: number; vx: number; vy: number; vz: number
  age: number; life: number; size: number; spin: number; fall: number
}
type Burst = { count: number; color: number | number[]; y?: number; speed?: number; up?: number; size?: number; life?: number; fall?: number }

// One instanced mesh draws every spark, puff of dust and piece of confetti.
export class Chips {
  mesh = new T.InstancedMesh(new T.OctahedronGeometry(1), new T.MeshBasicMaterial({ transparent: true, opacity: 0.92, depthWrite: false }), MAX)
  private chips: (Chip | undefined)[] = Array(MAX).fill(undefined)
  private cursor = 0
  private dummy = new T.Object3D()
  private color = new T.Color()

  private ground: (p: Point) => number

  constructor(ground: (p: Point) => number) {
    this.ground = ground
    this.mesh.frustumCulled = false
    for (let i = 0; i < MAX; i++) this.mesh.setColorAt(i, this.color.set(0xffffff))
    this.clear()
  }
  clear() {
    this.chips.fill(undefined)
    this.dummy.scale.setScalar(0)
    this.dummy.updateMatrix()
    for (let i = 0; i < MAX; i++) this.mesh.setMatrixAt(i, this.dummy.matrix)
    this.mesh.instanceMatrix.needsUpdate = true
  }
  burst(p: Point, { count, color, y = 0.5, speed = 1.6, up = 2, size = 0.06, life = 0.6, fall = 5 }: Burst) {
    for (let n = 0; n < count; n++) {
      const i = this.cursor = (this.cursor + 1) % MAX
      const angle = Math.random() * Math.PI * 2, push = speed * (0.35 + 0.65 * Math.random())
      this.chips[i] = {
        x: p.x, y: y + this.ground(p), z: p.z, vx: Math.cos(angle) * push, vz: Math.sin(angle) * push, vy: up * (0.4 + 0.6 * Math.random()),
        age: 0, life: life * (0.6 + 0.4 * Math.random()), size: size * (0.6 + 0.6 * Math.random()),
        spin: Math.random() * 12 - 6, fall,
      }
      this.mesh.setColorAt(i, this.color.set(typeof color === 'number' ? color : color[n % color.length]))
    }
    this.mesh.instanceColor!.needsUpdate = true
  }
  update(dt: number) {
    const d = this.dummy
    let changed = false
    this.chips.forEach((c, i) => {
      if (!c) return
      changed = true
      c.age += dt
      if (c.age >= c.life) {
        this.chips[i] = undefined
        d.scale.setScalar(0)
      } else {
        c.vy -= c.fall * dt
        c.x += c.vx * dt
        c.z += c.vz * dt
        c.y += c.vy * dt
        const rest = this.ground(c) + 0.03
        if (c.y < rest) { c.y = rest; c.vy *= -0.35; c.vx *= 0.7; c.vz *= 0.7 }
        d.position.set(c.x, c.y, c.z)
        d.rotation.set(c.age * c.spin, c.age * c.spin * 0.7, 0)
        d.scale.setScalar(c.size * Math.min(1, 2.2 * (1 - c.age / c.life)))
      }
      d.updateMatrix()
      this.mesh.setMatrixAt(i, d.matrix)
    })
    if (changed) this.mesh.instanceMatrix.needsUpdate = true
  }
}
