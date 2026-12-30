import * as THREE from 'three'
import { expect, it } from 'vitest'

import { CAMERA, COURSE } from '../game/config'
import { terrainHeight } from '../game/terrain'
import { snowGeometry } from './snowMesh'

const HALF = (COURSE.width + 110) / 2 // where the bumps end
const g = snowGeometry()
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

it('joins the snow around the slope without a gap', () => {
  for (let z = -100; z < COURSE.length + 100; z += 149.3)
    for (const side of [-1, 1]) {
      const inside = heightAt(side * (HALF - 0.001), z)
      expect(inside).toBeDefined()
      expect(heightAt(side * (HALF + 0.001), z)).toBeCloseTo(inside ?? Number.NaN, 2)
    }
})
