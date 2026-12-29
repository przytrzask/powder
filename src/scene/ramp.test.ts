import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { LOOP } from '../game/config'
import { generateCourse, type Ramp } from '../game/course'
import { unpackInput } from '../game/replay'
import { createSim, stepSim } from '../game/sim'
import { createTerrain } from '../game/terrain'
import { rampGeometry } from './ramp'
import { drawnSnowHeight } from './snowMesh'

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8]
const idle = unpackInput(0)
const DOWN = new THREE.Vector3(0, -1, 0)

type Snow = ReturnType<typeof createTerrain>

/** The kicker's mesh, standing where Features.tsx puts it. */
function placeRamp(ramp: Ramp, snow: Snow) {
  const mesh = new THREE.Mesh(rampGeometry(ramp))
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
