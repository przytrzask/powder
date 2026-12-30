import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { LOOP } from '../game/config'
import { generateCourse, type Ramp } from '../game/course'
import { unpackInput } from '../game/replay'
import { createSim, stepSim } from '../game/sim'
import { createTerrain } from '../game/terrain'
import { rampGeometry } from './ramp'
import { drawnSnowHeight } from './snowMesh'
import { THEMES } from './theme'

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8]
const idle = unpackInput(0)
const DOWN = new THREE.Vector3(0, -1, 0)

type Snow = ReturnType<typeof createTerrain>

/** The kicker's mesh, standing where Features.tsx puts it. */
function placeRamp(ramp: Ramp, snow: Snow) {
  const mesh = new THREE.Mesh(rampGeometry(ramp, THEMES.morning))
  mesh.position.set(ramp.x, snow(ramp.x, ramp.z), ramp.z)
  mesh.updateMatrixWorld()
  return mesh
}

/** Rides straight over a kicker, `side` from -1 to 1 across it; how far the skier is drawn off the deck, at each step. */
function rideOver(course: ReturnType<typeof generateCourse>, ramp: Ramp, side: number, snow: Snow) {
  const mesh = placeRamp(ramp, snow)
  const sim = createSim({ ...course, obstacles: [] }) // on some seeds something stands in the way
  const s = sim.skier
  Object.assign(s, { x: ramp.x + side * ramp.w * 0.45, z: ramp.z - ramp.l / 2 - 1, speed: 12 })
  const gaps: number[] = []
  for (let step = 0; step < 240 && !s.airborne; step++) {
    stepSim(sim, idle, LOOP.dt)
    if (!s.onRamp) continue
    const [deck] = new THREE.Raycaster(new THREE.Vector3(s.x, mesh.position.y + 10, s.z), DOWN).intersectObject(mesh)
    // the sim is on the kicker from 0.5 m before it, where there is only snow
    gaps.push(snow(s.x, s.z) + s.y - (deck?.point.y ?? drawnSnowHeight(s.x, s.z, snow)))
  }
  return gaps
}

describe.each(SEEDS)('kickers of course %i', (seed) => {
  const course = generateCourse(seed)
  const snow = createTerrain(course.ramps)

  it('carry the skier on their deck from entry to lip', () => {
    expect(course.ramps.length).toBeGreaterThan(0)
    for (const ramp of course.ramps) {
      for (const side of [-1, 0, 1]) {
        const gaps = rideOver(course, ramp, side, snow)
        expect(gaps.length).toBeGreaterThan(20)
        // the skis are drawn up to 3 cm above this (Skier.test.tsx), which leaves 2 of the 5 cm allowed
        expect(Math.max(...gaps.map(Math.abs))).toBeLessThan(0.02)
      }
    }
  })

  it('sit on the drawn snow with their whole base', () => {
    for (const ramp of course.ramps) {
      const base = placeRamp(ramp, snow).position.y
      let off = 0
      for (let u = -0.5; u <= 0.5; u += 0.05) {
        for (let v = -0.5; v <= 0.5; v += 0.05)
          off = Math.max(off, Math.abs(drawnSnowHeight(ramp.x + u * ramp.w, ramp.z + v * ramp.l, snow) - base))
      }
      expect(off).toBeLessThan(1e-6)
    }
  })

  it('stand on pads that blend into the bumps without a step', () => {
    const bumps = createTerrain([])
    const slope = (x: number, z: number) => Math.hypot(snow(x + 0.1, z) - snow(x, z), snow(x, z + 0.1) - snow(x, z)) / 0.1
    for (const ramp of course.ramps) {
      let steepest = 0
      for (let x = ramp.x - 14; x <= ramp.x + 14; x += 0.5) {
        for (let z = ramp.z - 15; z <= ramp.z + 15; z += 0.5) steepest = Math.max(steepest, slope(x, z))
      }
      expect(steepest).toBeLessThan(1) // the moguls reach 0.8
      const beyond = ramp.z + ramp.l / 2 + 9.5
      expect(snow(ramp.x, beyond)).toBe(bumps(ramp.x, beyond))
    }
  })
})

describe.each([
  ['small', { w: 4, l: 4, h: 0.8 }],
  ['medium', { w: 4.5, l: 5, h: 1.3 }],
  ['big', { w: 5.5, l: 7, h: 2.2 }],
])('a %s kicker', (_, size) => {
  const ramp: Ramp = { x: 0, z: 0, ...size }
  const colors = { deck: '#ff0000', deckRim: '#00ff00', deckBank: '#0000ff' }
  const mesh = new THREE.Mesh(rampGeometry(ramp, colors))
  /** What lies under a point of the deck, given from -1 to 1 across and along it. */
  const seen = (across: number, along: number) => {
    const from = new THREE.Vector3((across * ramp.w) / 2, 10, (along * ramp.l) / 2)
    const [hit] = new THREE.Raycaster(from, DOWN).intersectObject(mesh)
    if (!hit?.face) throw new Error(`a hole in the deck at ${across}, ${along}`)
    const color = new THREE.Color().fromBufferAttribute(mesh.geometry.getAttribute('color'), hit.face.a)
    return { y: hit.point.y, color: `#${color.getHexString()}` }
  }
  const steps = Array.from({ length: 41 }, (__, i) => -0.999 + (i * 1.998) / 40)

  it('is one closed, straight slope from the snow to the lip', () => {
    for (const across of steps) for (const along of steps) expect(seen(across, along).y).toBeCloseTo((ramp.h * (along + 1)) / 2, 5)
  })

  it('has a dark rim along both sides and the lip', () => {
    for (const t of steps) for (const rim of [seen(-0.99, t), seen(0.99, t), seen(t, 0.99)]) expect(rim.color).toBe(colors.deckRim)
  })

  it('has arrows that point over the lip', () => {
    // along the middle: deck and arrow in turn
    const middle = Array.from({ length: 200 }, (__, i) => -0.99 + i * 0.0085).map((along) => seen(0.01, along))
    const starts = middle.filter(({ color }, i) => color === colors.deckRim && middle[i - 1]?.color === colors.deck)
    expect(starts.length).toBeGreaterThanOrEqual(2)
    // and their arms trail uphill, evenly to both sides
    for (const along of steps) expect(seen(-0.5, along).color).toBe(seen(0.5, along).color)
    const firstDark = (across: number) => steps.find((along) => seen(across, along).color === colors.deckRim) ?? Number.NaN
    expect(firstDark(0.7)).toBeLessThan(firstDark(0.01))
  })

  it('leans its sides out over the level snow it stands on', () => {
    const box = new THREE.Box3().setFromObject(mesh)
    expect(box.min.y).toBe(0)
    expect(box.max.y).toBeCloseTo(ramp.h, 6)
    expect(box.max.x - ramp.w / 2).toBeGreaterThan(0.2)
    expect(box.max.x - ramp.w / 2).toBeLessThan(0.31)
  })
})
