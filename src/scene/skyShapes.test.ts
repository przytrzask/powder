import type * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { MOUNTAIN_RINGS, skyShapes } from './skyShapes'
import { THEMES } from './theme'

const DEG = 180 / Math.PI
const corners = (g: THREE.BufferGeometry) => {
  const pos = g.getAttribute('position')
  return Array.from({ length: pos.count }, (_, i) => {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)]
    return { side: Math.atan2(x, z) * DEG, up: Math.atan2(y, Math.hypot(x, z)) * DEG }
  })
}
const colors = (g: THREE.BufferGeometry) => [...g.getAttribute('color').array]

// drawn last, far to near: clouds, then each ring's 5 rows of 2 triangles per column
const ringSize = (i: 0 | 1 | 2) => MOUNTAIN_RINGS[i].columns * 5 * 2 * 3
const shapes = corners(skyShapes(THEMES.sunset))
const near = shapes.slice(-ringSize(0))
const middle = shapes.slice(-ringSize(0) - ringSize(1), -ringSize(0))
const far = shapes.slice(-ringSize(0) - ringSize(1) - ringSize(2), -ringSize(0) - ringSize(1))
const cloudCorners = shapes.slice(0, -ringSize(0) - ringSize(1) - ringSize(2))
const top = (ring: typeof shapes) => Math.max(...ring.map((c) => c.up))

describe('the mountains', () => {
  it('stand about 3–5°, 5–9° and 7–12° high, near to far', () => {
    for (const [ring, low, high] of [
      [near, 3, 5],
      [middle, 5, 9],
      [far, 7, 12],
    ] as const) {
      expect(top(ring)).toBeGreaterThan(low)
      expect(top(ring)).toBeLessThanOrEqual(high)
    }
  })

  it('go all the way round and stand on the horizon, without a gap', () => {
    for (const ring of [near, middle, far]) {
      for (let side = -180; side < 180; side += 10) {
        const here = ring.filter((c) => Math.abs(c.side - side) < 7)
        expect(Math.min(...here.map((c) => c.up))).toBeLessThan(0)
        expect(top(here)).toBeGreaterThan(1)
      }
    }
  })

  it('leave a gap straight downhill, where the next gates appear', () => {
    const ahead = shapes.slice(cloudCorners.length).filter((c) => Math.abs(c.side) < 6)
    expect(top(ahead)).toBeLessThan(MOUNTAIN_RINGS[2].high * 0.7)
  })
})

it('hangs the clouds above the peaks', () => {
  expect(Math.min(...cloudCorners.map((c) => c.up))).toBeGreaterThan(MOUNTAIN_RINGS[2].high)
})

it('takes every colour from the theme', () => {
  const before = colors(skyShapes(THEMES.morning))
  const [a, b, c] = THEMES.morning.mountains
  const other = '#102030'
  const changes = [
    { snow: other },
    { glow: other },
    { horizon: other },
    { skyTop: other },
    { mountains: [other, b, c] as [string, string, string] },
    { mountains: [a, other, c] as [string, string, string] },
    { mountains: [a, b, other] as [string, string, string] },
  ]
  for (const change of changes) expect(colors(skyShapes({ ...THEMES.morning, ...change }))).not.toEqual(before)
})
