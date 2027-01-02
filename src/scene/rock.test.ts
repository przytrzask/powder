import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { COURSE, LOOP } from '../game/config'
import { generateCourse, type Obstacle } from '../game/course'
import { unpackInput } from '../game/replay'
import { createSim, stepSim } from '../game/sim'
import { createTerrain, terrainHeight } from '../game/terrain'
import { ROCK_SHAPES, rockGeometry, rockScale, rockShape } from './rock'
import { drawnSnowHeight } from './snowMesh'

const course = generateCourse(COURSE.seed)
const rocks = course.obstacles.filter((o) => o.kind === 'rock')
const onEdge = (o: Obstacle) => Math.abs(o.x) > COURSE.corridor
/** Close enough to the corridor to be hit before the forest stops you. */
const reachable = rocks.filter((o) => Math.abs(o.x) < COURSE.corridor + 3)
const idle = unpackInput(0)

const SHAPES = Array.from({ length: ROCK_SHAPES }, (_, shape) => {
  // snow in pure white, to tell it from the stone
  const geometry = rockGeometry(shape, { rock: '#808080', rockSnow: '#ffffff' })
  geometry.computeBoundingBox()
  return { shape, geometry, box: geometry.boundingBox ?? new THREE.Box3() }
})
/** Top of the drawn rock above the snow it stands on. */
const drawnHeight = (o: Obstacle) => (SHAPES[rockShape(o)]?.box.max.y ?? Number.NaN) * rockScale(o).y

/** One sim step with the skis `above` the top of the drawn rock, `dx`/`dz` from its centre, in the snow of the course with these kickers. */
function crashesAt(o: Obstacle, above: number, dx: number, dz: number, ramps = course.ramps, snow = terrainHeight) {
  const sim = createSim({ ...course, obstacles: [o], ramps, gates: [], length: Number.POSITIVE_INFINITY })
  const x = o.x + dx
  const z = o.z + dz
  const y = snow(o.x, o.z) + drawnHeight(o) + above - snow(x, z)
  Object.assign(sim.skier, { x, z, y, speed: 0, vy: 0, airborne: true })
  return stepSim(sim, idle, LOOP.dt).some((e) => e.type === 'crash' && e.reason === 'Hit a rock')
}

describe('rocks', () => {
  it('block as high as they are drawn, on the course and along the forest edge', () => {
    expect(rocks.filter(onEdge).length).toBeGreaterThan(0)
    expect(rocks.filter((o) => !onEdge(o)).length).toBeGreaterThan(0)
    for (const o of rocks) expect(Math.abs(o.h - drawnHeight(o)), `rock at x ${o.x}, z ${o.z}`).toBeLessThan(0.05)
  })

  it('let you pass when the skis are above the drawn rock, and crash you below its top, bumps included', () => {
    expect(reachable.some(onEdge)).toBe(true)
    for (const o of reachable) {
      for (const [dx, dz] of [
        [0, 0],
        [o.r, 0],
        [-o.r, 0],
        [0, o.r],
        [0, -o.r],
      ] as const) {
        const where = `rock at x ${o.x}, z ${o.z}, skier ${dx}, ${dz} off its centre`
        expect(crashesAt(o, 0.05, dx, dz), where).toBe(false)
        // (skis that would be under the snow here are on the ground instead, not at this height)
        const underSnow = terrainHeight(o.x, o.z) + drawnHeight(o) - 0.1 <= terrainHeight(o.x + dx, o.z + dz)
        if (!underSnow) expect(crashesAt(o, -0.1, dx, dz), where).toBe(true)
      }
    }
  })

  it('go by the snow around the kickers of their own course, not of the one being played', () => {
    for (const seed of [2, 3, 4, 5]) {
      const { ramps } = generateCourse(seed)
      const snow = createTerrain(ramps)
      for (const ramp of ramps) {
        // beside the kicker, where its level pad blends into the bumps
        const rock: Obstacle = { kind: 'rock', x: ramp.x + ramp.w / 2 + 5, z: ramp.z, r: 1.1, h: 0.57, scale: 1, rot: 0 }
        const where = `rock beside the kicker at ${ramp.z} m of course ${seed}`
        expect(crashesAt(rock, 0.05, -rock.r, 0, ramps, snow), where).toBe(false)
        expect(crashesAt(rock, -0.1, -rock.r, 0, ramps, snow), where).toBe(true)
      }
    }
  })

  /** Rides straight at a rock at 19 m/s (~70 km/h), tapping Space `tapAt` metres before it; null never jumps. */
  function rideAt(o: Obstacle, tapAt: number | null) {
    const sim = createSim({ ...course, obstacles: [o], ramps: [], gates: [], length: Number.POSITIVE_INFINITY })
    Object.assign(sim.skier, { x: o.x, z: o.z - 20, speed: 19 })
    let tapped = false
    for (let i = 0; i < 240 && sim.skier.z < o.z + 5; i++) {
      const jump: boolean = tapAt !== null && !tapped && sim.skier.z >= o.z - tapAt
      tapped ||= jump
      if (stepSim(sim, { ...idle, jump }, LOOP.dt).some((e) => e.type === 'crash')) return 'crash'
    }
    return sim.skier.z >= o.z + 5 ? 'clear' : 'stuck'
  }

  it('can be hopped with a tap of Space, but not skied through', () => {
    const rock = rocks.find((o) => Math.abs(o.x - 17.8) < 0.1 && Math.abs(o.z - 234) < 0.5)
    if (!rock) throw new Error('the rock at x 17.8, 234 m has moved')
    expect(rideAt(rock, 12)).toBe('clear')
    for (const o of reachable) expect(rideAt(o, null)).toBe('crash')
  })
})

it('rocks stand in the drawn snow, with no gap under them, bumps included', () => {
  const up = new THREE.Vector3(0, 1, 0)
  for (const o of reachable) {
    const shape = SHAPES[rockShape(o)]
    if (!shape) throw new Error('a rock without a shape')
    const pos = shape.geometry.getAttribute('position')
    const place = new THREE.Matrix4().compose(
      new THREE.Vector3(o.x, terrainHeight(o.x, o.z), o.z),
      new THREE.Quaternion().setFromAxisAngle(up, o.rot),
      rockScale(o),
    )
    for (let i = 0; i < pos.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(pos, i)
      if (p.y > shape.box.min.y + 1e-6) continue
      p.applyMatrix4(place)
      expect(p.y, `rock at x ${o.x}, z ${o.z}`).toBeLessThan(drawnSnowHeight(p.x, p.z) + 0.02)
    }
  }
})

describe.each(SHAPES)('rock shape $shape', ({ shape, geometry, box }) => {
  /** What a grid of rays from straight above meets, higher than the snow around the rock. */
  const fromAbove = () => {
    const mesh = new THREE.Mesh(geometry)
    const color = geometry.getAttribute('color')
    const step = 0.05
    let [stone, snow] = [0, 0]
    for (let x = -1.3; x <= 1.3; x += step) {
      for (let z = -1.3; z <= 1.3; z += step) {
        const [hit] = new THREE.Raycaster(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh)
        if (!hit?.face || hit.point.y <= 0) continue
        if (color.getX(hit.face.a) === 1) snow++
        else stone++
      }
    }
    return { area: (stone + snow) * step ** 2, snow: snow / (stone + snow) }
  }

  it('is found all over the course', () => {
    expect(reachable.filter((o) => rockShape(o) === shape).length).toBeGreaterThan(reachable.length / 6)
  })

  it('is as wide as the one shape there used to be, so the circle you hit still fits', () => {
    // that one was 1.91 m by 1.89 m and covered 2.68 m²
    const size = box.getSize(new THREE.Vector3())
    for (const width of [size.x, size.z]) expect(Math.abs(width - 1.9)).toBeLessThan(0.2)
    expect(Math.abs(fromAbove().area - 2.68)).toBeLessThan(0.3)
  })

  it('carries some snow, on at most a fifth of its top', () => {
    const { snow } = fromAbove()
    expect(snow).toBeGreaterThan(0.08)
    expect(snow).toBeLessThanOrEqual(0.2)
  })
})
