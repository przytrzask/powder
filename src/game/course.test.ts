import { describe, expect, it } from 'vitest'

import { PHYS } from './config'
import { type Gate, generateCourse } from './course'
import { createSim, type Input, stepSim } from './sim'

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1)
const APPROACH = 15
const EXIT = 10
const TREE_BRANCHES = 1.5 // radius of the lowest branches of a tree at scale 1 (src/scene/Obstacles.tsx)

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

describe.each(SEEDS)('gates of course %i', (seed) => {
  const course = generateCourse(seed)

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
