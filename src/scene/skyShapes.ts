import * as THREE from 'three'

import { mulberry32 } from '../game/course'
import { display, skySun } from './air'
import type { Theme } from './theme'

/** Colours are display values (see `display`). */
type Colors = Pick<Theme, 'snow' | 'skyTop' | 'horizon' | 'glow' | 'mountains' | 'sunOffset' | 'skySunHeight'>

const RAD = Math.PI / 180

/** A direction as a point of the sky: degrees to the left of straight downhill, degrees up, and how far out (1 = the usual). */
const at = (side: number, up: number, out = 1) => new THREE.Vector3().setFromSphericalCoords(out, (90 - up) * RAD, side * RAD)

type Corner = THREE.Vector3
type Triangle = readonly [Corner, Corner, Corner]

/** Flat triangles seen from the middle, one colour each. Later ones cover earlier ones: nothing here has depth. */
class Paint {
  private readonly positions: number[] = []
  private readonly colors: number[] = []

  add(corners: Triangle, { r, g, b }: THREE.Color) {
    for (const c of corners) {
      this.positions.push(c.x, c.y, c.z)
      this.colors.push(r, g, b)
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3))
    return g
  }
}

/** Neighbours in a row: [first, second], [second, third] … */
const pairs = <T>(row: readonly T[]) => row.slice(1).flatMap((b, i) => row.slice(i, i + 1).map((a) => [a, b] as const))

const plane = new THREE.Plane()
/** How squarely a triangle faces the sun, on the side the camera sees: -1 … 1. */
function facing(corners: Triangle, sun: THREE.Vector3) {
  const { normal } = plane.setFromCoplanarPoints(...corners)
  return normal.dot(sun) * -Math.sign(normal.dot(corners[0]))
}

/** Near to far: how high the peaks stand (degrees), how finely they are folded, and how much snow shows on them. */
export const MOUNTAIN_RINGS = [
  { seed: 21, low: 3, high: 5, columns: 120, snow: 0.3 },
  { seed: 8, low: 5, high: 9, columns: 108, snow: 0.5 },
  { seed: 3, low: 7, high: 12, columns: 96, snow: 0.62 },
] as const
type Ring = (typeof MOUNTAIN_RINGS)[number]

const ROWS = 5
const FOOT = -0.6 // degrees: just under the horizon

/** Shortest way round between two bearings, in degrees. */
const apart = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180)

/** Mountains stand lower straight downhill, where the next gates and kickers appear. */
const downhillGap = (side: number) => 1 - 0.4 * Math.exp(-((apart(side, 0) / 15) ** 2))

/** One ring of peaks: spurs folded in and out below a jagged crest. */
function ridge(paint: Paint, { seed, low, high, columns, snow }: Ring, color: THREE.Color, snowColor: THREE.Color, sun: THREE.Vector3) {
  const rand = mulberry32(seed)
  const peaks: { side: number; height: number; width: number }[] = []
  for (let side = 0; side < 360; side += 11 + rand() * 12) peaks.push({ side, height: low + rand() * (high - low), width: 9 + rand() * 8 })
  const crestAt = (side: number) =>
    Math.max(low * 0.55, ...peaks.map((p) => p.height * (1 - (apart(side, p.side) / p.width) * 0.75))) * downhillGap(side)

  const step = 360 / columns
  const folds = Array.from({ length: columns }, (_, i) => {
    const crest = crestAt(i * step) * (0.88 + rand() * 0.12)
    const spur = (i % 2 ? 1 : -1) * (0.5 + rand() * 0.5)
    return Array.from({ length: ROWS + 1 }, (_unused, row) => {
      const t = row / ROWS
      const wobble = row > 0 && row < ROWS ? rand() - 0.5 : 0
      const out = 1 + t * 0.22 + spur * 0.035 * (1 - t * 0.6) + wobble * 0.02
      return at((i + wobble * 0.67) * step, FOOT + (crest - FOOT) * t, out)
    })
  })

  const add = (corners: Triangle, row: number) => {
    const lit = THREE.MathUtils.clamp(facing(corners, sun) * 1.6 + 0.45, 0, 1)
    const snowLine = THREE.MathUtils.smoothstep((row + 0.5) / ROWS + (rand() - 0.5) * 0.25, 0.25, 0.75)
    const shaded = color.clone().multiplyScalar(0.93 + lit * 0.07)
    paint.add(corners, shaded.lerp(snowColor, lit * snow * (0.3 + 0.7 * snowLine)))
  }
  for (const [i, [left, right]] of pairs([...folds, ...folds.slice(0, 1)]).entries()) {
    const rungs = left.flatMap((l, row) => right.slice(row, row + 1).map((r) => [l, r] as const))
    for (const [row, [[a, b], [c, d]]] of pairs(rungs).entries())
      // the split turns every other time, which makes the folds look carved
      if ((i + row) % 2) {
        add([a, b, c], row)
        add([b, d, c], row)
      } else {
        add([a, b, d], row)
        add([a, d, c], row)
      }
  }
}

/** Degrees to the left of straight downhill, degrees up, size. */
const CLOUDS = [
  [-31, 15.5, 1],
  [-12, 18.5, 0.62],
  [21, 16.5, 0.8],
  [68, 17, 1.1],
  [104, 15, 0.8],
  [-66, 17.5, 0.9],
  [-105, 15, 1.1],
  [150, 17, 1],
] as const
/** The domes a cloud is made of, back to front: degrees sideways, size. */
const LUMPS = [
  [-3.4, 0.55],
  [3.6, 0.5],
  [-1.4, 1],
  [1.5, 0.82],
  [0.2, 0.6],
] as const
const LUMP_SIDES = 7

/** Flat-bottomed heaps of low domes. */
function clouds(paint: Paint, lit: THREE.Color, shade: THREE.Color, sun: THREE.Vector3) {
  const rand = mulberry32(5)
  for (const [side, up, size] of CLOUDS)
    for (const [offset, lump] of LUMPS) {
      const middle = side + offset * size
      const width = (2.1 + rand() * 0.6) * lump * size + 0.6
      const height = (1.5 + rand() * 0.5) * lump * size
      const spokes = Array.from({ length: LUMP_SIDES + 1 }, (_, i) => {
        const angle = (i / LUMP_SIDES) * Math.PI
        const reach = 0.9 + rand() * 0.2
        const dx = Math.cos(angle) * width
        const dy = Math.sin(angle) * height
        return { rim: at(middle - dx * reach, up + dy * reach), belly: at(middle - dx * 0.5, up + 0.1 + dy * 0.5, 0.985) }
      })
      const base = at(middle, up, 0.985)
      const add = (corners: Triangle, height01: number) => {
        const sunny = THREE.MathUtils.clamp(0.5 + facing(corners, sun) * 0.9, 0, 1)
        paint.add(corners, shade.clone().lerp(lit, THREE.MathUtils.clamp(sunny * 0.45 + height01, 0, 1)))
      }
      for (const [i, [a, b]] of pairs(spokes).entries()) {
        const height01 = Math.sin(((i + 0.5) / LUMP_SIDES) * Math.PI) * 0.6
        add([a.belly, b.belly, a.rim], height01)
        add([a.rim, b.belly, b.rim], height01)
        add([base, b.belly, a.belly], height01 * 0.45)
      }
    }
}

/** Clouds and mountains in one mesh, far to near, around a camera at the origin. */
export function skyShapes(theme: Colors) {
  const paint = new Paint()
  const glow = display(theme.glow)
  // shapes are lit by a higher sun than the painted one, or everything ahead of it would be flat shade
  const sun = skySun(theme).setY(0.45).normalize()
  clouds(paint, display(theme.snow).lerp(glow, 0.35), display(theme.horizon).lerp(display(theme.skyTop), 0.12), sun)
  const snow = display(theme.snow).lerp(glow, 0.3)
  for (const i of [2, 1, 0] as const) ridge(paint, MOUNTAIN_RINGS[i], display(theme.mountains[i]), snow, sun)
  return paint.geometry()
}
