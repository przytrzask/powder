import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { createRig, updateRig } from '../scene/cameraRig'
import { COURSE, LOOP, PHYS } from './config'
import { offPiste } from './course'
import { createPose } from './loop'
import { courseOf } from './maps'
import { unpackInput } from './replay'
import { createSim, type SimEvent, stepSim } from './sim'
import { playPiste } from './testBots'

const course = courseOf('slalom')
const idle = unpackInput(0)
const middle = (z: number) => course.lanes(z)[0]
const crashesIn = (events: SimEvent[]) => events.filter((e) => e.type === 'crash')

describe('the piste', () => {
  it('has no gaps, corners or forest islands across it, and fits the drawn snow', () => {
    for (let z = 0; z < course.length; z++) {
      for (const [i, lane] of course.lanes(z).entries()) {
        const next = course.lanes(z + 1)[i]
        if (next) {
          expect(Math.abs(next.x - lane.x)).toBeLessThan(1.6)
          expect(Math.abs(next.half - lane.half)).toBeLessThan(0.5)
          expect(Math.atan(next.x - lane.x)).toBeCloseTo((lane.heading + next.heading) / 2, 2)
        } else if (i > 0) expect(offPiste(course, lane.x, z + 1).out + lane.half).toBeLessThan(0.1) // ends inside the main one
        // trees up to 30 m in, and snow beyond them
        expect(Math.abs(lane.x) + lane.half + 30).toBeLessThan((COURSE.width + 110) / 2)
      }
    }
    expect(middle(course.length)).toEqual({ x: 0, half: COURSE.corridor, heading: 0 }) // as wide as the finish
  })

  it('leads into the forest when nobody steers', () => {
    for (const down of [false, true]) {
      const sim = createSim(course)
      const events: SimEvent[] = []
      while (crashesIn(events).length === 0 && !sim.crossed) events.push(...stepSim(sim, { ...idle, down }, LOOP.dt))
      expect(sim.skier.z).toBeLessThan(200)
    }
  })

  it.each([
    { branch: 0, tuck: false },
    { branch: 0, tuck: true },
    { branch: 1, tuck: false },
    { branch: 1, tuck: true },
  ])('can be followed to the finish without a crash or a stop ($branch, tuck $tuck)', (how) => {
    const { sim, events, slowest } = playPiste(course, how)
    expect(crashesIn(events)).toEqual([])
    expect(sim.finished).toBe(true)
    expect(slowest).toBeGreaterThan(12)
    expect(sim.time).toBeLessThan(course.par)
  })

  it('keeps the trunks of the forest out of reach of skiers on it', () => {
    const beside = course.obstacles.filter(
      (o) => o.kind === 'tree' && Math.abs(offPiste(course, o.x, o.z).out) < 6 && offPiste(course, o.x, o.z).out > 0,
    )
    expect(beside.length).toBeGreaterThan(1000)
    for (const o of beside) {
      const { out, lane } = offPiste(course, o.x, o.z)
      expect(out * Math.cos(lane.heading), `tree at ${o.z} m`).toBeGreaterThan(0.9)
    }
  })

  it('keeps lift poles off it above the finish area', () => {
    for (const pole of course.obstacles.filter((o) => o.kind === 'pole' && o.z < 1260))
      expect(offPiste(course, pole.x, pole.z).out).toBeGreaterThan(1)
  })
})

describe('kickers', () => {
  it.each(course.ramps.map((ramp) => ({ ramp, at: `${ramp.z} m, ${ramp.h} m high` })))(
    'can be jumped and ridden away from at $at',
    ({ ramp }) => {
      for (const speed of [12, 17, PHYS.maxSpeed])
        for (const heading of [-0.1, 0, 0.1])
          for (const jumpHeld of [false, true]) {
            const sim = createSim(course)
            const s = sim.skier
            const runIn = ramp.l / 2 + 15
            Object.assign(s, { x: ramp.x - Math.tan(heading) * runIn, z: ramp.z - runIn, speed, heading })
            let air = false
            let landed = 0
            while (landed < 1.5 / LOOP.dt) {
              // from the landing on it steers down the piste
              const ahead = Math.max(4, s.speed * 0.5)
              const aim = Math.atan2(offPiste(course, s.x, s.z + ahead).lane.x - s.x, ahead)
              const riding = air && !s.airborne
              const keys = {
                ...idle,
                jumpHeld: jumpHeld && !air && s.z < ramp.z + ramp.l / 2 - 0.3,
                left: riding && s.heading > aim + 0.03,
                right: riding && s.heading < aim - 0.03,
              }
              const events = stepSim(sim, keys, LOOP.dt)
              expect(crashesIn(events), `${speed} m/s, heading ${heading}, popped ${jumpHeld}`).toEqual([])
              air ||= events.some((e) => e.type === 'jump')
              if (riding) landed++
              if (events.some((e) => e.type === 'land')) expect(offPiste(course, s.x, s.z).out).toBeLessThan(-1)
              if (sim.crossed) break
            }
            expect(air).toBe(true)
          }
    },
  )
})

describe('after a crash', () => {
  /** Hits a tree that stands `dx` m beside the middle of the piste, and gets up with no key pressed. */
  function getUp(on: typeof course, z: number) {
    const [{ x, heading }] = on.lanes(z)
    const sim = createSim({ ...on, ramps: [], obstacles: [{ kind: 'tree', x, z, r: 1, h: 5, scale: 1, rot: 0 }] })
    Object.assign(sim.skier, { x: x + 0.1, z: z - 1, speed: 15, heading })
    stepSim(sim, idle, LOOP.dt)
    expect(sim.skier.crashT).toBeGreaterThan(0)
    while (sim.skier.crashT > 0) stepSim(sim, idle, LOOP.dt)
    return sim
  }

  it('gets up facing along the piste in a bend, and straight downhill on a straight one', () => {
    for (const z of [145, 230, 490, 545, 1030]) {
      const sim = getUp(course, z)
      const { heading } = offPiste(course, sim.skier.x, sim.skier.z).lane
      expect(Math.abs(heading), `at ${z} m`).toBeGreaterThan(0.3)
      expect(sim.skier.heading).toBeCloseTo(heading, 1)
    }
    expect(getUp(course, 330).skier.heading).toBe(0)
    expect(getUp(courseOf('fall-line'), 500).skier.heading).toBe(0)
  })
})

it.each(['classic', 'chase'] as const)('shows at full speed where the piste goes next, in %s', (mode) => {
  // metres downhill; along a bend that is up to 1.8 times as far. At full speed, 20 m is at least 0.9 s
  const ahead = mode === 'classic' ? [10, 20] : [15, 25]
  const rig = createRig(mode)
  const camera = new THREE.PerspectiveCamera(38, 1.6, 1, 260)
  const pose = createPose()
  const dt = 1 / 60
  for (let z = 0; z < course.length - 60; z += PHYS.maxSpeed * dt * Math.cos(middle(z).heading)) {
    const { x, heading } = middle(z)
    Object.assign(pose, { x, z, heading })
    updateRig(rig, camera, pose, mode, dt, z === 0)
    camera.updateMatrixWorld()
    for (const d of ahead) {
      const lane = middle(z + d)
      const seen = [-0.9, -0.45, 0, 0.45, 0.9].filter((part) => {
        const { x: right, y: up } = new THREE.Vector3(lane.x + part * lane.half, 0, z + d).project(camera)
        return Math.abs(right) < 0.98 && Math.abs(up) < 1
      })
      expect(seen, `parts of the piste seen ${d} m ahead at ${z} m`).not.toEqual([])
    }
  }
})
