import { describe, expect, it } from 'vitest'

import { COURSE, LOOP, SCORE } from './config'
import { type Course, generateCourse, mulberry32 } from './course'
import { unpackInput } from './replay'
import { createSim, type SimEvent, stepSim } from './sim'
import { type Hopper, playHopper, playKickers, type Trick } from './testBots'

const course = generateCourse(COURSE.seed)
// the hoppers' best case: nothing to crash into, all of the course's length to hop down
const snow: Course = { ...course, obstacles: [], ramps: [], gates: [] }
const oneKicker: Course = { ...snow, ramps: [{ x: 0, z: 60, w: 5.5, l: 7, h: 2.2 }] }

const spin360: Trick[] = [{ halfSpins: 2, flips: 0 }]
// what most players can land off a kicker
const easy: Trick[] = [
  { halfSpins: 2, flips: 0 },
  { halfSpins: 0, flips: 1 },
  { halfSpins: 1, flips: 0, grab: 'mute' },
  { halfSpins: 2, flips: 0, grab: 'tail' },
  { halfSpins: 0, flips: 0, grab: 'grab' },
]
// about the most a fully loaded hop has the air for
const hard: Trick[] = [
  { halfSpins: 4, flips: 2, grab: 'mute' },
  { halfSpins: 4, flips: 2 },
  { halfSpins: 3, flips: 2, grab: 'tail' },
  { halfSpins: 4, flips: 1, grab: 'mute' },
]

const paid = (events: SimEvent[]) => events.filter((e) => e.type === 'trick' && e.points > 0)
const normal = playKickers(course, easy)
const never = Infinity

describe('a normal run', () => {
  it('lands varied tricks off the kickers of the real course, each paid in full', () => {
    expect(normal.sim.finished).toBe(true)
    const tricks = normal.events.filter((e) => e.type === 'trick')
    expect(tricks.length).toBeGreaterThanOrEqual(7)
    expect(new Set(tricks.map((e) => e.name)).size).toBeGreaterThanOrEqual(3)
    for (const trick of tricks) expect(trick).toMatchObject({ from: 'kicker', share: 1 })
  })
})

describe('hopping alone loses to a normal run', () => {
  const hoppers: [string, Hopper][] = [
    ['riding, 360s', { tricks: spin360, charge: 0.42, standFor: 0, bankEvery: never }],
    ['riding, hard tricks', { tricks: hard, charge: 0.42, standFor: 0, bankEvery: never }],
    ['standing a minute, 360s', { tricks: spin360, charge: 0.42, standFor: 60, bankEvery: never }],
    ['standing five minutes, hard tricks', { tricks: hard, charge: 0.42, standFor: 300, bankEvery: never }],
    ['standing five minutes, banking often', { tricks: hard, charge: 0.42, standFor: 300, bankEvery: 3 }],
  ]
  it.each(hoppers)('%s', (_name, hopper) => {
    const run = playHopper(snow, hopper)
    expect(run.sim.finished).toBe(true)
    expect(run.events.filter((e) => e.type === 'trick').length).toBeGreaterThan(30)
    expect(run.total).toBeLessThan(normal.total)
  })

  it('stopped on a kicker, popping off it over and over', () => {
    const run = playHopper(oneKicker, { tricks: hard, charge: 0.42, standFor: 120, onKicker: true, bankEvery: never })
    const tricks = run.events.filter((e) => e.type === 'trick')
    expect(tricks.filter((e) => e.from === 'usedKicker').length).toBeGreaterThan(10)
    expect(tricks.filter((e) => e.from !== 'snow' && e.share > 0)).toHaveLength(1)
    expect(run.total).toBeLessThan(normal.total)
  })

  it('any mix of tricks, timing, standing and banking a search finds', () => {
    const random = mulberry32(6)
    let best = { total: 0, hopper: '' }
    for (let i = 0; i < 60; i++) {
      const tricks = Array.from({ length: 1 + Math.floor(random() * 6) }, () => ({
        halfSpins: Math.floor(random() * 5),
        flips: Math.floor(random() * 3),
        ...(random() < 0.5 ? { grab: 'mute' as const } : {}),
      }))
      const hopper = { tricks, charge: random() * 0.5, standFor: random() * 60, bankEvery: 1 + Math.floor(random() * 8) }
      const { total } = playHopper(snow, hopper)
      if (total > best.total) best = { total, hopper: JSON.stringify(hopper) }
    }
    expect(best.total, best.hopper).toBeLessThan(normal.total)
  })

  it('random keys never get paid for more hops than there are shares, without a kicker', () => {
    let mostPaid = 0
    for (let seed = 1; seed <= 40; seed++) {
      const random = mulberry32(seed)
      const sim = createSim({ ...snow, length: 1e6 })
      const events: SimEvent[] = []
      for (let chunk = 0; chunk < 200; chunk++) {
        const keys = unpackInput(Math.floor(random() * 512))
        const steps = 5 + Math.floor(random() * 60)
        for (let i = 0; i < steps; i++) events.push(...stepSim(sim, keys, LOOP.dt))
      }
      mostPaid = Math.max(mostPaid, paid(events).length)
    }
    expect(mostPaid).toBe(SCORE.hopShares.length)
  })
})
