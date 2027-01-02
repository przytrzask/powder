import { describe, expect, it } from 'vitest'

import { LOOP, PHYS, TOP_SPEED } from './config'
import { bucketObstacles, type Gate, generateCourse, type Obstacle, offPiste } from './course'
import { courseOf } from './maps'
import { createSim, type Input, stepSim } from './sim'

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1)
const APPROACH = 15
const EXIT = 10
const TREE_BRANCHES = 1.5 // radius of the lowest branches of a tree at scale 1 (src/scene/pine.ts)

const idle: Input = {
  left: false,
  right: false,
  up: false,
  down: false,
  jump: false,
  jumpHeld: false,
  grab: false,
  mute: false,
  tail: false,
}

describe.each([...SEEDS, 'slalom'] as const)('gates of course %s', (which) => {
  const course = which === 'slalom' ? courseOf(which) : generateCourse(which)

  /** What rides straight at the gate, `off` metres from its middle, run into between the approach and the exit. */
  function crashesAt(gate: Gate, off: number) {
    // without the kickers: jumping over something in the way must not hide it
    const sim = createSim({ ...course, ramps: [] })
    Object.assign(sim.skier, { x: gate.x + off, z: gate.z - APPROACH, speed: 12 })
    const events = []
    while (sim.skier.z < gate.z + EXIT && events.length === 0) {
      events.push(...stepSim(sim, idle, 1 / 120).filter((e) => e.type === 'crash'))
    }
    return events
  }

  it('can be ridden straight through anywhere between the flags', () => {
    expect(course.gates.length).toBeGreaterThan(0)
    for (const gate of course.gates) {
      const edge = gate.halfWidth - PHYS.skierRadius
      for (const off of [-edge, -edge / 2, 0, edge / 2, edge]) {
        expect(crashesAt(gate, off), `gate at ${gate.z} m, ${off} m off its middle`).toEqual([])
      }
    }
  })

  it('have no tree, rock or pole reaching into the opening, the approach or the exit', () => {
    for (const gate of course.gates) {
      const inTheWay = course.obstacles.filter((o) => {
        // as drawn: branches reach further than the trunk you crash into
        const reach = o.kind === 'tree' ? TREE_BRANCHES * o.scale : o.r
        return Math.abs(o.x - gate.x) < gate.halfWidth + reach && o.z > gate.z - APPROACH - o.r && o.z < gate.z + EXIT + o.r
      })
      expect(inTheWay, `gate at ${gate.z} m`).toEqual([])
    }
  })
})

it('builds the first course exactly as it is known, saved under the name its best scores have', () => {
  const { scoreKey, par, obstacles, ramps, gates, liftX, length } = generateCourse()
  let hash = 0
  for (const c of JSON.stringify({ obstacles, ramps, gates, liftX, length }))
    hash = (Math.imul(hash, 31) + (c.codePointAt(0) ?? 0)) % 2 ** 31
  expect(hash).toBe(2_117_058_723)
  expect(scoreKey).toBe('1400')
  expect(par).toBeCloseTo(1400 / 12)
  expect(generateCourse(2).scoreKey).not.toBe(scoreKey)
})

describe.each([...SEEDS, 'slalom'] as const)('landings of course %s', (which) => {
  const course = which === 'slalom' ? courseOf(which) : generateCourse(which)

  it('are clear straight off every kicker, at top speed standing and tucked, popped or not', () => {
    for (const ramp of course.ramps)
      for (const speed of [18.9, TOP_SPEED])
        for (const pop of [0, 1]) {
          const sim = createSim(course)
          const s = sim.skier
          Object.assign(s, { x: ramp.x, z: ramp.z + ramp.l / 2 - 0.3, speed, pop })
          let landed = 0
          // and for 0.4 s after it, enough to start steering
          for (let i = 0; i < 5 / LOOP.dt && landed < 0.4 / LOOP.dt; i++) {
            const events = stepSim(sim, { ...idle, jumpHeld: pop === 1 && i < 3 }, LOOP.dt)
            expect(
              events.filter((e) => e.type === 'crash'),
              `kicker at ${ramp.z} m, ${speed} m/s, pop ${pop}`,
            ).toEqual([])
            if (i > 10 && !s.airborne) landed++
            if (sim.crossed) break
          }
        }
  })
})

describe('a piste that winds and forks', () => {
  // 20 m wide round x = z / 2; from 100 m on there is a narrower one 30 m to its left
  const lanes = (z: number) =>
    z < 100
      ? ([{ x: z / 2, half: 10, heading: 0 }] as const)
      : ([
          { x: z / 2, half: 10, heading: 0 },
          { x: z / 2 - 30, half: 5, heading: 0 },
        ] as const)
  const course = { ...generateCourse(), obstacles: [], ramps: [], gates: [], lanes }

  it('is measured from its nearest edge', () => {
    expect(offPiste(course, 32, 40)).toEqual({ out: 2, lane: { x: 20, half: 10, heading: 0 } })
    expect(offPiste(course, 21, 100)).toEqual({ out: -4, lane: { x: 20, half: 5, heading: 0 } })
    expect(offPiste(course, 37, 100).out).toBe(3)
  })

  it('throws skiers who leave it back to its edge, on either side and off either branch', () => {
    for (const [x, z, edge] of [
      [13.5, 0, 13],
      [-13.5, 0, -13],
      [11, 100, 12],
    ] as const) {
      const sim = createSim(course)
      Object.assign(sim.skier, { x, z, speed: 0 })
      expect(stepSim(sim, idle, 1 / 120)).toEqual([{ type: 'crash', reason: 'Lost in the woods', lost: 0 }])
      expect(sim.skier.x).toBeCloseTo(edge)
    }
  })

  it('has trees to crash into along its edges only, wherever they are', () => {
    const tree = (x: number): Obstacle => ({ kind: 'tree', x, z: 60, r: 1, h: 5, scale: 1, rot: 0 })
    const nearby = bucketObstacles({ lanes, obstacles: [tree(30), tree(43), tree(45), tree(0)] })
    expect(nearby(60).map((o) => o.x)).toEqual([30, 43])
  })
})
