import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { generateCourse } from '../game/course'
import { terrainHeight } from '../game/terrain'
import { cablesGeometry, chairGeometry, chairSpots, liftGeometry, poleGeometry } from './lift'
import { drawnSnowHeight } from './snowMesh'
import { THEMES } from './theme'

const course = generateCourse()
const poles = course.obstacles.filter((o) => o.kind === 'pole')
const COLORS = { pole: '#000001', arm: '#000002', pad: '#000003', cable: '#000004', chair: '#000005' }

/** The corners of a geometry, or only those of one colour. */
function corners(geometry: THREE.BufferGeometry, color?: string) {
  const [position, painted] = [geometry.getAttribute('position'), geometry.getAttribute('color')]
  return Array.from({ length: position.count }, (_, i) => i)
    .filter((i) => color === undefined || `#${new THREE.Color().fromBufferAttribute(painted, i).getHexString()}` === color)
    .map((i) => new THREE.Vector3().fromBufferAttribute(position, i))
}
const boxOf = (points: THREE.Vector3[]) => new THREE.Box3().setFromPoints(points)

describe('the lift', () => {
  it('hangs a chair every 8 m, in turn from either cable, those going back up turned round', () => {
    const spots = chairSpots(course)
    const cables = boxOf(corners(cablesGeometry(course)))
    const chair = boxOf(corners(chairGeometry(COLORS)))
    expect(spots.length).toBeGreaterThan(course.length / 8)
    for (const [i, { x, z, uphill }] of spots.entries()) {
      expect(z).toBe(-60 + i * 8)
      expect(x).toBeCloseTo(course.liftX + (uphill ? 1.8 : -1.8), 6)
      expect(uphill).toBe(i % 2 === 1)
      expect(cables.min.z < z && z < cables.max.z + 0.01).toBe(true)
    }
    // the hanger reaches the cable and no further
    const middle = (cables.min.y + cables.max.y) / 2
    expect(middle + chair.max.y).toBeGreaterThan(cables.min.y)
    expect(middle + chair.max.y).toBeLessThan(cables.max.y + 0.01)
  })

  it('has chairs with a seat to sit on, a back behind it and a bar in front', () => {
    const geometry = chairGeometry(COLORS)
    const cloth = corners(geometry, COLORS.chair)
    const frame = corners(geometry, COLORS.pole)
    const seatTop = -1.99
    expect(boxOf(cloth).max.y).toBeGreaterThan(seatTop + 0.5) // the back
    for (const { y, z } of cloth) if (y > seatTop + 0.01) expect(z).toBeLessThan(-0.15)
    const bar = frame.filter(({ z }) => z > 0.35)
    expect(boxOf(bar).getSize(new THREE.Vector3()).x).toBeCloseTo(1.5, 5)
    for (const { y } of bar) expect(y - seatTop).toBeGreaterThan(0.2)
  })

  it('has poles as high as what you hit, and pads as thick, standing in the drawn snow', () => {
    for (const pole of poles) {
      const geometry = poleGeometry(pole, COLORS)
      const ground = terrainHeight(pole.x, pole.z)
      expect(Math.abs(boxOf(corners(geometry, COLORS.pole)).max.y - ground - pole.h)).toBeLessThan(0.001)
      const pad = corners(geometry, COLORS.pad)
      expect(Math.max(...pad.map((p) => Math.hypot(p.x - pole.x, p.z - pole.z)))).toBeCloseTo(pole.r, 4)
      expect(boxOf(pad).max.y - ground).toBeGreaterThan(1.7)
      for (const p of pad) if (p.y < ground - 0.1) expect(p.y).toBeLessThan(drawnSnowHeight(p.x, p.z))
    }
  })

  it('has every pole and chair, and few enough triangles to draw as one', () => {
    const triangles = (g: THREE.BufferGeometry) => g.getAttribute('position').count / 3
    const all = liftGeometry(course, COLORS)
    const [pole] = poles
    if (!pole) throw new Error('no poles')
    expect(triangles(all)).toBe(
      chairSpots(course).length * triangles(chairGeometry(COLORS)) + poles.length * triangles(poleGeometry(pole, COLORS)),
    )
    expect(triangles(all)).toBeLessThan(15_000)
  })

  it.each(Object.entries(THEMES))('keeps its chairs far duller than the gates in %s', (_name, { lift, gates }) => {
    const saturation = (hex: string) => new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).s
    for (const gate of Object.values(gates)) expect(saturation(lift.chair)).toBeLessThan(saturation(gate) / 2)
  })
})
