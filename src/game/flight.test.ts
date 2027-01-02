import { describe, expect, it } from 'vitest'

import { LOOP, PHYS, TOP_SPEED } from './config'
import { playedCourse, setPlayedCourse } from './course'
import { type Flight, flightGround, planFlight } from './flight'
import { isRecording, recordedCourse, unpackInput } from './replay'
import { createSim, type Input, type Sim, stepSim } from './sim'
import { terrainHeight } from './terrain'

const course = playedCourse()
const saved = import.meta.glob<unknown>('./replays/*.json', { eager: true, import: 'default' })
const idle = unpackInput(0)

const snowUnder = ({ skier: s }: Sim) => terrainHeight(s.x, s.z)

type Jump = {
  flight: Flight
  /** drawn height of the skis, and the snow under them, at every step from take-off to touchdown */
  path: { drawn: number; snow: number }[]
  /** the last step in the air, and the one that ended the jump */
  last: { x: number; z: number }
  end: { x: number; z: number; airTime: number; crashed: boolean }
  /** cleared by the sim, but drawn below its top */
  through: number
  /** the snow of its course where it was planned to end */
  level: number
}
/** Plays a run and draws every jump in it. */
function jumpsOf(sim: Sim, steps: number, keys: (step: number) => Input) {
  const jumps: Jump[] = []
  let jump: Jump | null = null
  const { skier: s } = sim
  for (let i = 0; i < steps && !sim.finished; i++) {
    const from = { x: s.x, z: s.z }
    const crashed = stepSim(sim, keys(i), LOOP.dt).some((e) => e.type === 'crash')
    if (s.airborne) {
      if (!jump) {
        const flight = planFlight(sim, snowUnder(sim))
        const level = terrainHeight(flight.x, flight.z)
        jump = { flight, path: [], last: from, end: { ...from, airTime: 0, crashed: false }, through: 0, level }
      }
      const drawn = flightGround(jump.flight, s.airTime) + s.y
      jump.path.push({ drawn, snow: snowUnder(sim) })
      for (const o of sim.nearby(s.z)) {
        const near = Math.hypot(s.x - o.x, s.z - o.z) < o.r + PHYS.skierRadius
        if (near && s.recoverT <= 0 && drawn < terrainHeight(o.x, o.z) + o.h - 1e-9) jump.through++
      }
    } else if (jump) {
      jumps.push({ ...jump, last: from, end: { x: s.x, z: s.z, airTime: s.airTime, crashed } })
      jump = null
    }
  }
  return jumps
}

const hopping = (x: number) => {
  const sim = createSim(course)
  Object.assign(sim.skier, { x, recoverT: 1e9 }) // through the trees
  return jumpsOf(sim, 6000, (i) => ({ ...idle, down: !sim.skier.airborne, jump: i % 150 === 0 }))
}
const recorded = Object.values(saved).flatMap((run) => {
  if (!isRecording(run)) throw new Error('not a recording')
  setPlayedCourse(recordedCourse(run)) // jumps are drawn over the snow of the course being played
  const jumps = jumpsOf(createSim(playedCourse()), run.inputs.length, (i) => unpackInput(run.inputs[i] ?? 0))
  setPlayedCourse(course)
  return jumps
})

describe.each([
  ['the saved runs', recorded],
  ['hopping over moguls', [-24, -8, 0, 12, 27].flatMap(hopping)],
])('jumps in %s', (_, jumps) => {
  it('are drawn as one arc', () => {
    expect(jumps.length).toBeGreaterThan(5)
    for (const { path } of jumps) {
      const bends = path.slice(2).map(({ drawn }, i) => drawn - 2 * (path[i + 1]?.drawn ?? 0) + (path[i]?.drawn ?? 0))
      const [first = 0] = bends
      expect(first).toBeLessThanOrEqual(-PHYS.gravity * LOOP.dt ** 2 + 1e-9) // never floatier than the sim
      for (const bend of bends) expect(bend).toBeCloseTo(first, 9)
    }
  })

  it('end when and where the sim lands, at snow level', () => {
    for (const { flight, last, end, level } of jumps) {
      expect(flight.end).toBeCloseTo(end.airTime, 9)
      const at = end.crashed ? last : end
      expect(Math.hypot(flight.x - at.x, flight.z - at.z)).toBeLessThan(1e-9 + (end.crashed ? TOP_SPEED * LOOP.dt : 0))
      expect(flightGround(flight, end.airTime)).toBeCloseTo(level, 9)
    }
  })

  it('stay out of the snow and over whatever the sim clears', () => {
    for (const { path, through } of jumps) {
      for (const { drawn, snow } of path) expect(drawn - snow).toBeGreaterThan(-0.101)
      expect(through).toBe(0)
    }
  })
})

it('flies the same whatever is pressed in the air', () => {
  const land = (keys: Partial<Input>) => {
    const sim = createSim(course)
    Object.assign(sim.skier, { z: 352, speed: 20 })
    const [jump] = jumpsOf(sim, 240, (i) => (i === 0 ? { ...idle, jump: true } : { ...idle, ...keys }))
    return jump?.path
  }
  expect(land({ left: true, up: true })).toEqual(land({}))
})

it('carries on from where it is after a late pop, higher and further', () => {
  const [ramp] = course.ramps
  if (!ramp) throw new Error('no kicker')
  const sim = createSim(course)
  const { skier: s } = sim
  Object.assign(s, { x: ramp.x, z: ramp.z, speed: 15 })
  while (!s.airborne) stepSim(sim, idle, LOOP.dt)
  const flight = planFlight(sim, snowUnder(sim))
  for (let i = 0; i < 5; i++) stepSim(sim, idle, LOOP.dt)
  expect(stepSim(sim, { ...idle, jump: true }, LOOP.dt).map((e) => e.type)).toContain('pop')
  const before = flightGround(flight, s.airTime)
  const popped = planFlight(sim, before)
  expect(flightGround(popped, s.airTime)).toBeCloseTo(before, 9)
  expect(popped.end).toBeGreaterThan(flight.end)
  while (s.airborne) stepSim(sim, idle, LOOP.dt)
  expect(s.airTime).toBeCloseTo(popped.end, 9)
})

it('is drawn above a rock the sim flies over, and not above one it hits', () => {
  const rocks = course.obstacles.filter((o) => o.kind === 'rock' && Math.abs(o.x) < 30)
  let cleared = 0
  let hit = 0
  for (const rock of rocks) {
    for (const back of [4, 8, 14]) {
      const sim = createSim(course)
      Object.assign(sim.skier, { x: rock.x, z: rock.z - back, speed: 18 })
      const [jump] = jumpsOf(sim, 200, (i) => ({ ...idle, jump: i === 0 }))
      if (!jump) continue
      expect(jump.through).toBe(0)
      if (jump.end.crashed) {
        const top = jump.path.at(-1)
        if (top && Math.hypot(jump.last.x - rock.x, jump.last.z - rock.z) < 2) {
          expect(top.drawn).toBeLessThan(terrainHeight(rock.x, rock.z) + rock.h + 0.3)
          hit++
        }
      } else cleared++
    }
  }
  expect(cleared).toBeGreaterThan(10)
  expect(hit).toBeGreaterThan(5)
})
