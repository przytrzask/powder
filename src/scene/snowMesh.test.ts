import * as THREE from 'three'
import { expect, it } from 'vitest'

import { CAMERA, COURSE } from '../game/config'
import { playedCourse } from '../game/course'
import { terrainHeight } from '../game/terrain'
import { drawnSnowHeight, snowGeometry, snowPatches, snowPieces } from './snowMesh'

const course = playedCourse()
const HALF = (COURSE.width + 110) / 2 // where the bumps end
const g = snowGeometry()
const pieces = snowPieces()
const snow = new THREE.Mesh(g)
const down = new THREE.Vector3(0, -1, 0)
const heightAt = (x: number, z: number) => new THREE.Raycaster(new THREE.Vector3(x, 50, z), down).intersectObject(snow)[0]?.point.y

it('faces up everywhere', () => {
  const normal = g.getAttribute('normal')
  for (let i = 0; i < normal.count; i++) if (normal.getY(i) <= 0) throw new Error(`vertex ${i} faces down`)
  const index = g.getIndex()?.array ?? []
  const pos = g.getAttribute('position')
  const triangle = new THREE.Triangle()
  const n = new THREE.Vector3()
  for (let i = 0; i < index.length; i += 3) {
    triangle.setFromAttributeAndIndices(pos, index[i] ?? 0, index[i + 1] ?? 0, index[i + 2] ?? 0)
    if (triangle.getArea() > 0 && triangle.getNormal(n).y <= 0) throw new Error(`triangle ${i / 3} faces down`)
  }
})

it('runs on past where fog hides it, all around, so its edge never shows against the sky', () => {
  // the corners of an ultra-wide (32:9) chase view look this far to the side of its middle, where fog depth is measured
  const corner = Math.hypot(1, Math.tan(((CAMERA.chase.fov / 2) * Math.PI) / 180) * (32 / 9))
  const seen = CAMERA.chase.fog[1] * corner
  for (const z of [0, COURSE.length + 40])
    for (const side of [-1, 1])
      for (const turn of [0, 45, 90, 135]) {
        const a = (turn * Math.PI) / 180
        const x = side * (COURSE.corridor + 4 + Math.sin(a) * seen)
        expect(heightAt(x, z + Math.cos(a) * seen), `${side} ${turn}° from ${z} m`).toBeDefined()
      }
})

it('follows the bumps of the slope up to its sides', () => {
  const pos = g.getAttribute('position')
  let checked = 0
  for (let i = 0; i < pos.count; i++) {
    const [x, z] = [pos.getX(i), pos.getZ(i)]
    if (Math.abs(x) > HALF + 0.001 || z < -120.001 || z > COURSE.length + 140.001) continue
    if (Math.abs(pos.getY(i) - terrainHeight(x, z)) > 0.01) throw new Error(`${pos.getY(i)} m high at ${x}, ${z}`)
    checked++
  }
  expect(checked).toBeGreaterThan(100_000)
})

it('knows how far each point stands above or below the snow around it', () => {
  const pos = g.getAttribute('position')
  const relief = g.getAttribute('relief')
  expect(relief.count).toBe(pos.count)
  const row = Math.round((2 * HALF) / (pos.getX(1) - pos.getX(0))) + 1
  for (const i of [row * 200 + 40, row * 481 + 60, row * 700 + 75]) {
    let sum = 0
    for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) sum += pos.getY(i + dz * row + dx)
    expect(relief.getX(i)).toBeCloseTo(pos.getY(i) - sum / 81, 4)
  }
  const values = [...relief.array]
  expect(values.some((r) => r > 0.5)).toBe(true)
  expect(values.some((r) => r < -0.42)).toBe(true)
  // the flat snow past the map has neither crests nor hollows
  expect(relief.getX(relief.count - 1)).toBe(0)
})

it('joins the snow around the slope without a gap', () => {
  for (let z = -100; z < COURSE.length + 100; z += 149.3)
    for (const side of [-1, 1]) {
      const inside = heightAt(side * (HALF - 0.001), z)
      expect(inside).toBeDefined()
      expect(heightAt(side * (HALF + 0.001), z)).toBeCloseTo(inside ?? Number.NaN, 2)
    }
})

/** Where two long lists of numbers first differ, or -1. Far quicker than `toEqual`, which times out on CI at this size. */
function firstDifference(a: ArrayLike<number>, b: ArrayLike<number>) {
  const length = Math.max(a.length, b.length)
  for (let i = 0; i < length; i++) if (a[i] !== b[i]) return i
  return -1
}

it('is drawn in pieces that together are the very same snow, so no seam shows', () => {
  // every triangle once, in the old order
  let from = 0
  const whole = g.getIndex()?.array ?? []
  for (const [i, piece] of pieces.entries()) {
    const corners = piece.getIndex()?.array ?? []
    expect(firstDifference(corners, whole.slice(from, from + corners.length)), `triangles of piece ${i}`).toBe(-1)
    from += corners.length
  }
  expect(from).toBeGreaterThan(0)
  expect(from).toBe(whole.length)
  for (const [name, { array }] of Object.entries(g.attributes)) {
    const shared = pieces[0]?.getAttribute(name)
    expect(firstDifference(shared?.array ?? [], array), name).toBe(-1)
    // one copy for all, on the graphics card too
    expect(
      pieces.every((piece) => piece.getAttribute(name) === shared),
      `${name} is shared`,
    ).toBe(true)
  }
})

it('knows where each piece of snow is, so none in view is left out and few others are drawn', () => {
  const corner = new THREE.Vector3()
  const lengths = pieces.map((piece) => {
    const pos = piece.getAttribute('position')
    const { center, radius } = piece.boundingSphere ?? new THREE.Sphere()
    const box = new THREE.Box3()
    for (const i of new Set(piece.getIndex()?.array)) {
      box.expandByPoint(corner.fromBufferAttribute(pos, i))
      if (corner.distanceTo(center) > radius + 0.001) throw new Error(`corner ${i} is outside its piece's bounds`)
    }
    return box.max.z - box.min.z
  })
  // the last is the snow past the map, all around
  expect(Math.max(...lengths.slice(0, -1))).toBeLessThan(101)
})

it('marks on the snow lie in the drawn snow and reach all around their spot', () => {
  const spots = course.obstacles.filter((_, i) => i % 50 === 0).map(({ x, z, scale }) => ({ x, z, r: 1.95 * scale }))
  expect(spots.length).toBeGreaterThan(20)
  for (const spot of spots) {
    const patch = snowPatches([spot])
    const pos = patch.getAttribute('position')
    const uv = patch.getAttribute('uv')
    let covered = 0
    for (let i = 0; i < pos.count; i += 3) {
      const corners = [i, i + 1, i + 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, k))
      const [a, b, c] = corners
      if (!a || !b || !c) throw new Error('half a triangle')
      for (const [ka, kb, kc] of [
        [0.34, 0.33, 0.33],
        [0.8, 0.1, 0.1],
        [0.1, 0.1, 0.8],
      ] as const) {
        const p = new THREE.Vector3().addScaledVector(a, ka).addScaledVector(b, kb).addScaledVector(c, kc)
        expect(drawnSnowHeight(p.x, p.z)).toBeCloseTo(p.y, 3)
      }
      const facing = b.clone().sub(a).cross(c.clone().sub(a))
      expect(facing.y).toBeGreaterThan(0)
      covered += facing.y / 2
      expect(uv.getX(i)).toBeCloseTo(0.5 + (a.x - spot.x) / spot.r / 2, 3)
      expect(uv.getY(i)).toBeCloseTo(0.5 + (a.z - spot.z) / spot.r / 2, 3)
    }
    patch.computeBoundingBox()
    const { min, max } = patch.boundingBox ?? new THREE.Box3()
    expect(min.x).toBeLessThanOrEqual(spot.x - spot.r + 1e-3)
    expect(max.x).toBeGreaterThanOrEqual(spot.x + spot.r - 1e-3)
    expect(min.z).toBeLessThanOrEqual(spot.z - spot.r + 1e-3)
    expect(max.z).toBeGreaterThanOrEqual(spot.z + spot.r - 1e-3)
    // no gaps, nothing twice
    expect(covered).toBeCloseTo((max.x - min.x) * (max.z - min.z), 1)
  }
})

it('marks use the very corners of the drawn snow, so neither can cover the other', () => {
  const pos = g.getAttribute('position')
  // the grid's corners come first, row by row
  const columns = Math.round((2 * HALF) / (pos.getX(1) - pos.getX(0))) + 1
  const drawnAt = (x: number, z: number) => {
    const column = Math.round((x - pos.getX(0)) / (pos.getX(1) - pos.getX(0)))
    const row = Math.round((z - pos.getZ(0)) / (pos.getZ(columns) - pos.getZ(0)))
    return new THREE.Vector3().fromBufferAttribute(pos, row * columns + column)
  }
  const spots = course.obstacles.filter((o) => Math.abs(o.x) < COURSE.corridor + 4).map(({ x, z, scale }) => ({ x, z, r: 1.95 * scale }))
  const marks = snowPatches(spots).getAttribute('position')
  let astray = 0
  for (let i = 0; i < marks.count; i++) {
    const corner = new THREE.Vector3().fromBufferAttribute(marks, i)
    astray = Math.max(astray, corner.distanceTo(drawnAt(corner.x, corner.z)))
  }
  expect(marks.count).toBeGreaterThan(1000)
  expect(astray).toBeLessThan(0.001) // m
})
