import * as THREE from 'three'
import { expect, it } from 'vitest'

import { course } from '../game/course'
import { drawnSnowHeight, snowPatches } from './snowMesh'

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
