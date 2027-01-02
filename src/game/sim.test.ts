import { describe, expect, it } from 'vitest'

import { PHYS, SCORE, TOP_SPEED } from './config'
import { type Course, generateCourse } from './course'
import { createSim, stepSim, type Input, type SimEvent } from './sim'
import { steer } from './testBots'
import { judgeLanding } from './tricks'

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
const DT = 1 / 120

const emptyCourse = (over: Partial<Course> = {}): Course => ({
  ...generateCourse(),
  obstacles: [],
  ramps: [],
  gates: [],
  length: 5000,
  ...over,
})

function run(sim: ReturnType<typeof createSim>, seconds: number, input: (t: number) => Partial<Input> = () => ({})) {
  const events: SimEvent[] = []
  for (let t = 0; t < seconds; t += DT) events.push(...stepSim(sim, { ...idle, ...input(t) }, DT))
  return events
}

describe('judgeLanding', () => {
  it('names and scores a clean backflip 360 with a grab', () => {
    const r = judgeLanding(Math.PI * 2, Math.PI * 2, 0.5, 1.2)
    expect(r).toMatchObject({ clean: true, name: 'Cork 360 Safety', switchStance: false })
  })

  it('adds Shifty to a flip, but not to a spin', () => {
    expect(judgeLanding(0, Math.PI * 2, 0, 1.2, Math.PI / 2)).toMatchObject({ name: 'Backflip Shifty' })
    expect(judgeLanding(Math.PI * 2, 0, 0, 1.2, Math.PI * 2)).toMatchObject({ name: '360' })
  })

  it.each([
    [1, 2, 0, 'safety', 'Cork 360', 'Misty 360', 845],
    [1, 3, 0, 'safety', 'Cork 540', 'Misty 540', 1105],
    [1, 4, 0.5, 'mute', 'Cork 720 Mute', 'Misty 720 Mute', 1593],
    [1, 2, 0.5, 'safety', 'Cork 360 Safety', 'Misty 360 Safety', 970],
    [1, 2, 0.5, 'tail', 'Cork 360 Tail Grab', 'Misty 360 Tail Grab', 989],
    [2, 6, 0, 'safety', 'Double Cork 1080', 'Double Misty 1080', 2795],
  ] as const)(
    '%i flip(s) with %i half spins, %f s of %s: %s backwards, %s forwards, same points',
    (flips, halfSpins, held, grab, cork, misty, points) => {
      const flip = flips * Math.PI * 2
      for (const spin of [halfSpins * Math.PI, -halfSpins * Math.PI]) {
        expect(judgeLanding(spin, flip, held, 2, 0, grab)).toMatchObject({ clean: true, name: cork, points })
        expect(judgeLanding(spin, -flip, held, 2, 0, grab)).toMatchObject({ clean: true, name: misty, points })
      }
    },
  )

  it('keeps the names of plain flips and spins, in both directions', () => {
    const names = [
      [0, 1],
      [0, -1],
      [0, -2],
      [1, 0],
      [-1, 0],
    ].map(([spins = 0, flips = 0]) => judgeLanding(spins * Math.PI * 2, flips * Math.PI * 2, 0, 1.2))
    expect(names).toMatchObject(['Backflip', 'Frontflip', 'Double Frontflip', '360', '360'].map((name) => ({ name })))
  })

  it('lands a 180 switch', () => {
    expect(judgeLanding(Math.PI + 0.2, 0, 0, 0.6)).toMatchObject({ clean: true, name: '180', switchStance: true })
  })

  it('rejects sideways and over-rotated landings', () => {
    expect(judgeLanding(Math.PI / 2, 0, 0, 1).clean).toBe(false)
    expect(judgeLanding(0, Math.PI, 0, 1).clean).toBe(false)
  })
})

describe('stepSim', () => {
  // Hold a key for `hold` seconds after takeoff, then let go and let the assist finish.
  function tapInAir(key: keyof Input, hold: number) {
    const sim = createSim(emptyCourse({ ramps: [{ x: 0, z: 30, w: 4.5, l: 5, h: 1.3 }] }))
    sim.skier.speed = 12
    const events = run(sim, 4, () => (sim.skier.airborne && sim.skier.airTime < hold ? { [key]: true } : {}))
    return events.find((e) => e.type === 'trick' || e.type === 'crash')
  }

  it('a quick twist that swings back is a shifty', () => {
    expect(tapInAir('left', 0.12)).toMatchObject({ type: 'trick', name: 'Shifty' })
  })

  it('a tiny twist is not a shifty', () => {
    expect(tapInAir('right', 0.03)).toMatchObject({ type: 'trick', name: 'Big Air' })
  })

  it('a slightly longer hold commits to a 180', () => {
    expect(tapInAir('right', 0.22)).toMatchObject({ type: 'trick', name: '180' })
  })

  it('a short tap is enough for a 360 — the assist finishes the rotation', () => {
    expect(tapInAir('right', 0.5)).toMatchObject({ type: 'trick', name: '360' })
  })

  it('a short hold of up is enough for a backflip', () => {
    expect(tapInAir('up', 0.55)).toMatchObject({ type: 'trick', name: 'Backflip' })
  })

  /** A plain hop holding `key` from takeoff until `late` seconds after touchdown; `after` is extra input once landed. */
  function grabHop(key: 'grab' | 'mute' | 'tail', late: number, after: Partial<Input> = {}) {
    const sim = createSim(emptyCourse())
    sim.skier.speed = 10
    const events: SimEvent[] = []
    let sinceLanding = 0 // steps
    let landed = false
    for (let i = 0; i < 240; i++) {
      if (landed) sinceLanding++
      const holding = !landed || sinceLanding < Math.round(late / DT)
      const step = stepSim(sim, { ...idle, jump: i === 0, [key]: holding, ...(landed ? after : {}) }, DT)
      if (step.some((e) => e.type === 'land')) landed = true
      events.push(...step)
    }
    return { sim, events, outcomes: events.filter((e) => e.type === 'trick' || e.type === 'crash') }
  }

  it.each(['grab', 'mute', 'tail'] as const)('holding %s through the landing crashes', (key) => {
    const { sim, outcomes } = grabHop(key, 1)
    expect(outcomes).toEqual([{ type: 'crash', reason: "Didn't let go", lost: 0 }])
    expect(sim.combo.tricks).toEqual([])
  })

  it('letting go of a grab within the grace period lands clean, worth what it was at touchdown', () => {
    const onTime = grabHop('grab', 0)
    const late = grabHop('grab', PHYS.grabGrace)
    expect(onTime.outcomes).toMatchObject([{ type: 'trick', name: 'Safety' }])
    expect(late.outcomes).toEqual(onTime.outcomes)
  })

  it('letting go just after the grace period crashes', () => {
    expect(grabHop('grab', PHYS.grabGrace + DT).outcomes).toMatchObject([{ type: 'crash', reason: "Didn't let go" }])
  })

  it('swapping one grab key for another is not letting go', () => {
    expect(grabHop('grab', 0, { mute: true }).outcomes).toMatchObject([{ type: 'crash', reason: "Didn't let go" }])
  })

  it('hopping again during the grace period crashes, even if the grab is let go in the air', () => {
    const { events, outcomes } = grabHop('grab', PHYS.grabGrace / 2, { jump: true })
    expect(outcomes[0]).toMatchObject({ type: 'crash', reason: "Didn't let go" })
    expect(events.filter((e) => e.type === 'trick')).toHaveLength(0)
  })

  it('a held grab loses the pot, which cannot bank during the grace period', () => {
    const sim = createSim(emptyCourse())
    sim.combo = { base: 500, kickers: 2, tricks: ['360', 'Backflip'], bankIn: DT * 3 }
    const events = run(sim, 2, (t) => ({ jump: t === 0, grab: true }))
    expect(events.find((e) => e.type === 'crash')).toMatchObject({ reason: "Didn't let go", lost: 1000 })
    expect(events.some((e) => e.type === 'bank')).toBe(false)
    expect(sim.style).toBe(0)
  })

  it('a bad rotation still crashes at touchdown with its own reason', () => {
    const sim = createSim(emptyCourse())
    const events = run(sim, 2, (t) => ({ jump: t === 0, grab: true, right: true }))
    expect(events.find((e) => e.type === 'crash')).toMatchObject({ reason: 'Sideways landing' })
  })

  it('past the finish line a held grab counts as let go', () => {
    const sim = createSim(emptyCourse({ length: 5 }))
    sim.skier.speed = 10
    const events = run(sim, 2, (t) => ({ jump: t === 0, grab: true }))
    expect(events.some((e) => e.type === 'crash')).toBe(false)
    expect(events.find((e) => e.type === 'trick')).toMatchObject({ name: 'Safety' })
  })

  it('a held grab landed right on the line, almost stopped, still counts before the run finishes', () => {
    const slowHop = (length: number) => {
      const sim = createSim(emptyCourse({ length }))
      sim.skier.speed = 0.2
      let landedAt = Infinity
      const events = run(sim, 2, (t) => {
        if (t > 0 && !sim.skier.airborne) landedAt = Math.min(landedAt, sim.skier.z)
        return { jump: t === 0, grab: true }
      })
      return { events, landedAt }
    }
    const { events } = slowHop(slowHop(5000).landedAt)
    expect(events.map((e) => e.type)).toEqual(['jump', 'land', 'cross', 'trick', 'bank', 'finish'])
  })

  it('names the grab by its key, and a Mute is worth more than a Safety', () => {
    const mute = tapInAir('mute', 0.8)
    const safety = tapInAir('grab', 0.8)
    expect(mute).toMatchObject({ type: 'trick', name: 'Mute' })
    expect(tapInAir('tail', 0.8)).toMatchObject({ type: 'trick', name: 'Tail Grab' })
    expect(mute?.type === 'trick' && safety?.type === 'trick' && mute.points > safety.points).toBe(true)
  })

  it('accelerates downhill and tuck is faster than brake', () => {
    const tuck = createSim(emptyCourse())
    const brake = createSim(emptyCourse())
    run(tuck, 4, () => ({ down: true }))
    run(brake, 4, () => ({ up: true }))
    expect(tuck.skier.speed).toBeGreaterThan(10)
    expect(brake.skier.speed).toBeLessThan(tuck.skier.speed / 2)
  })

  describe('speed is earned', () => {
    /** Straight down 1400 m. */
    const straight = (down: boolean) => {
      const sim = createSim(emptyCourse({ length: 1400 }))
      let fastest = 0
      for (let i = 0; i < 120 * 120 && !sim.crossed; i++) {
        stepSim(sim, { ...idle, down }, DT)
        fastest = Math.max(fastest, sim.skier.speed)
      }
      return { time: sim.time, fastest: fastest * 3.6 }
    }

    it('a tuck is much faster over a whole straight run, and drag alone sets both top speeds', () => {
      const [standing, tucked] = [straight(false), straight(true)]
      expect(standing.fastest).toBeGreaterThan(66)
      expect(standing.fastest).toBeLessThan(69)
      expect(tucked.fastest).toBeGreaterThan(88)
      expect(tucked.fastest).toBeLessThan(91)
      expect(tucked.fastest / 3.6).toBeCloseTo(TOP_SPEED, 1)
      expect(TOP_SPEED).toBeLessThan(PHYS.maxSpeed)
      expect(tucked.time).toBeLessThan(standing.time - 15)
    })

    it('gains next to nothing in a tuck while swinging from side to side', () => {
      const swing = (tuck: boolean) => {
        const sim = createSim(emptyCourse())
        let side = 1
        run(sim, 30, () => {
          if (Math.abs(sim.skier.heading - side * 0.5) < 0.08) side = -side
          return steer(sim, side * 0.5, tuck)
        })
        return sim.skier.z
      }
      expect(swing(true)).toBeLessThan(swing(false) * 1.02)
    })
  })

  describe('turning', () => {
    /** Radius (m) of a full turn at a steady speed. */
    const radius = (kmh: number, down = false) => {
      const sim = createSim(emptyCourse())
      const s = sim.skier
      Object.assign(s, { z: 100, heading: -1 })
      run(sim, 0.5, () => {
        s.speed = kmh / 3.6
        return { right: true, down }
      })
      return kmh / 3.6 / s.turning
    }

    it('takes a much wider arc at top speed than at low speed, and a wider one still in a tuck', () => {
      expect(radius(20)).toBeLessThan(3)
      expect(radius(68)).toBeGreaterThan(3.5 * radius(20))
      // wider than speed alone makes it
      expect(radius(68) / 68).toBeGreaterThan((1.2 * radius(20)) / 20)
      expect(radius(68, true)).toBeGreaterThan(1.5 * radius(68))
      expect(radius(TOP_SPEED * 3.6, true)).toBeGreaterThan(25)
    })

    it('builds up and ends over a moment, and stops at the widest angle', () => {
      const sim = createSim(emptyCourse())
      const s = sim.skier
      run(sim, PHYS.turnEase / 2, () => ({ left: true }))
      const half = s.turning
      run(sim, PHYS.turnEase, () => ({ left: true }))
      expect(half).toBeLessThan(0)
      expect(s.turning).toBeLessThan(1.7 * half)
      run(sim, PHYS.turnEase + DT)
      expect(s.turning).toBe(0)
      const { heading } = s
      run(sim, 0.5)
      expect(s.heading).toBe(heading)
      run(sim, 2, () => ({ left: true }))
      expect(s.heading).toBe(-PHYS.maxHeading)
      // and turns back without a delay
      run(sim, 0.1, () => ({ right: true }))
      expect(s.heading).toBeGreaterThan(-PHYS.maxHeading + 0.02)
    })

    it('does not carry over from before a jump or a crash', () => {
      const jump = createSim(emptyCourse())
      run(jump, 0.3, () => ({ right: true }))
      stepSim(jump, { ...idle, right: true, jump: true }, DT)
      expect(jump.skier).toMatchObject({ airborne: true, turning: 0 })
      const crash = createSim(emptyCourse({ obstacles: [{ kind: 'tree', x: 0, z: 3, r: 2, h: 5, scale: 1, rot: 0 }] }))
      run(crash, 0.3, () => ({ right: true }))
      expect(crash.skier.crashT).toBeGreaterThan(0)
      expect(crash.skier.turning).toBe(0)
    })
  })

  it('launches off a ramp, spins, and banks the combo after clean riding', () => {
    const sim = createSim(emptyCourse({ ramps: [{ x: 0, z: 30, w: 4.5, l: 5, h: 1.3 }] }))
    sim.skier.speed = 15
    let spun = false
    const events = run(sim, 8, () => {
      if (!sim.skier.airborne) return {}
      // spin until a full 360 is reached, then stop rotating
      if (sim.skier.spin < Math.PI * 2) return { right: true }
      spun = true
      return {}
    })
    expect(spun).toBe(true)
    expect(events.find((e) => e.type === 'jump')).toEqual({ type: 'jump', big: true })
    const trick = events.find((e) => e.type === 'trick')
    expect(['360', '540']).toContain(trick?.name)
    expect(events.some((e) => e.type === 'bank')).toBe(true)
    expect(sim.style).toBeGreaterThan(0)
  })

  it('crash wipes the unbanked combo and cuts speed', () => {
    const sim = createSim(emptyCourse({ obstacles: [{ kind: 'tree', x: 0, z: 20, r: 0.7, h: 5, scale: 1, rot: 0 }] }))
    sim.skier.speed = 15
    sim.combo = { base: 500, kickers: 2, tricks: ['360', 'Backflip'], bankIn: 99 }
    const events = run(sim, 1.5)
    expect(events.find((e) => e.type === 'crash')).toMatchObject({ lost: 1000 })
    expect(sim.combo.tricks).toEqual([])
    expect(sim.style).toBe(0)
    expect(sim.skier.speed).toBeLessThan(15 * PHYS.crashSpeedFactor + 1)
  })

  it('never crash-loops into the same tree', () => {
    const sim = createSim(emptyCourse({ obstacles: [{ kind: 'tree', x: 0, z: 20, r: 0.7, h: 5, scale: 1, rot: 0 }] }))
    sim.skier.speed = 15
    const events = run(sim, 8)
    expect(events.filter((e) => e.type === 'crash')).toHaveLength(1)
    expect(sim.skier.z).toBeGreaterThan(30)
  })

  it('holding Space on a ramp loads a pop that fires on release, longer holds popping higher', () => {
    // press as the skis reach the kicker, let go at `releaseAt` of the way up
    const airFor = (releaseAt: number | null) => {
      const sim = createSim(emptyCourse({ ramps: [{ x: 0, z: 30, w: 4.5, l: 5, h: 1.3 }] }))
      sim.skier.speed = 12
      let air = 0
      run(sim, 5, () => {
        if (sim.skier.airborne) air = Math.max(air, sim.skier.airTime)
        const p = (sim.skier.z - 27.5) / 5
        return { jumpHeld: releaseAt !== null && !sim.skier.airborne && sim.skier.onRamp !== null && p < releaseAt }
      })
      return air
    }
    const none = airFor(null)
    const early = airFor(0.15)
    const late = airFor(0.85)
    expect(early).toBeGreaterThan(none)
    expect(late).toBeGreaterThan(early)
  })

  it('releasing the pop mid-ramp launches immediately instead of waiting for the natural lip', () => {
    const sim = createSim(emptyCourse({ ramps: [{ x: 0, z: 30, w: 4.5, l: 5, h: 1.3 }] }))
    sim.skier.speed = 12
    let launchedAt = -1
    const events = run(sim, 5, () => {
      const p = (sim.skier.z - 27.5) / 5
      if (sim.skier.airborne && launchedAt < 0) launchedAt = p
      return { jumpHeld: !sim.skier.airborne && sim.skier.onRamp !== null && p < 0.4 }
    })
    expect(events.find((e) => e.type === 'jump')).toEqual({ type: 'jump', big: true })
    expect(events.some((e) => e.type === 'pop')).toBe(true)
    expect(launchedAt).toBeLessThan(0.6)
  })

  it('on flat snow, Space loads while held and a longer hold ollies higher on release', () => {
    const airFor = (hold: number) => {
      const sim = createSim(emptyCourse())
      sim.skier.speed = 10
      let air = 0
      const events = run(sim, 3, (t) => {
        if (sim.skier.airborne) air = Math.max(air, sim.skier.airTime)
        return { jumpHeld: t < hold }
      })
      return { air, jumped: events.filter((e) => e.type === 'jump').length }
    }
    const tap = airFor(0.02)
    const loaded = airFor(0.5)
    expect(tap.jumped).toBe(1)
    expect(loaded.jumped).toBe(1)
    expect(loaded.air).toBeGreaterThan(tap.air)
  })

  it('holding Space does not jump until it is released', () => {
    const sim = createSim(emptyCourse())
    sim.skier.speed = 10
    const events = run(sim, 1, () => ({ jumpHeld: true }))
    expect(events.some((e) => e.type === 'jump')).toBe(false)
    expect(sim.skier.pop).toBe(1)
  })

  it('bigger ramps give more air', () => {
    const airFor = (h: number) => {
      const sim = createSim(emptyCourse({ ramps: [{ x: 0, z: 30, w: 4.5, l: 5, h }] }))
      sim.skier.speed = 12
      let air = 0
      run(sim, 5, () => {
        air = Math.max(air, sim.skier.airborne ? sim.skier.airTime : 0)
        return {}
      })
      return air
    }
    expect(airFor(2.2)).toBeGreaterThan(airFor(0.8) + 0.4)
  })

  it('clock stops at the line; a trick landed past it still counts; results after stopping', () => {
    const sim = createSim(emptyCourse({ length: 40, ramps: [{ x: 0, z: 38, w: 4.5, l: 5, h: 1.3 }] }))
    sim.skier.speed = 14
    const events = run(sim, 10, () => (sim.skier.airborne && sim.skier.airTime < 0.5 ? { right: true } : {}))
    const cross = events.findIndex((e) => e.type === 'cross')
    const trick = events.findIndex((e) => e.type === 'trick')
    const finish = events.findIndex((e) => e.type === 'finish')
    expect(cross).toBeGreaterThan(-1)
    expect(trick).toBeGreaterThan(cross)
    expect(finish).toBeGreaterThan(trick)
    expect(sim.style).toBeGreaterThan(0)
    expect(sim.time).toBeLessThan(4)
    expect(sim.skier.speed).toBeLessThan(1)
  })

  it('awards gate bonus and finishes the course', () => {
    const sim = createSim(emptyCourse({ length: 40, gates: [{ x: 0, z: 20, halfWidth: 3, color: 'red' }] }))
    sim.skier.speed = 12
    const events = run(sim, 6)
    expect(events.filter((e) => e.type === 'gate')).toHaveLength(1)
    expect(events.at(-1)).toEqual({ type: 'finish' })
    expect(sim.style).toBe(SCORE.gate)
  })

  describe('what tricks pay', () => {
    const kicker = (z: number) => ({ x: 0, z, w: 4.5, l: 5, h: 1.3 })

    /** Rides down the middle doing a 360 on every jump; `hop` says when to tap Space on the snow. */
    function ride360(course: Course, seconds: number, hop: (sim: ReturnType<typeof createSim>) => boolean) {
      const sim = createSim(course)
      sim.skier.speed = 12
      const events = run(sim, seconds, () => {
        const s = sim.skier
        return s.airborne ? { right: s.airTime < 0.5 } : { jump: s.onRamp === null && hop(sim) }
      })
      return { sim, events, tricks: events.filter((e) => e.type === 'trick') }
    }

    it('hops fade to nothing, and one that pays nothing does not hold up the bank', () => {
      const { events, tricks, sim } = ride360(emptyCourse(), 12, () => true)
      expect(tricks.length).toBeGreaterThan(5)
      expect(tricks.map((e) => e.points)).toEqual([250, 125, 63, ...tricks.slice(3).map(() => 0)])
      expect(tricks.every((e) => e.multiplier === 1)).toBe(true)
      expect(events.filter((e) => e.type === 'bank')).toEqual([{ type: 'bank', points: 438 }])
      expect(sim.combo.tricks).toEqual([])
    })

    it('plain hops do not hold up the bank either', () => {
      const sim = createSim(emptyCourse())
      sim.combo = { base: 500, kickers: 2, tricks: ['360', 'Backflip'], bankIn: SCORE.bankDelay }
      let bankedAt = Infinity
      const events: SimEvent[] = []
      for (let t = 0; t < 6 && bankedAt === Infinity; t += DT) {
        events.push(...stepSim(sim, { ...idle, jump: true }, DT))
        if (events.some((e) => e.type === 'bank')) bankedAt = t
      }
      // on the first landing after the delay
      expect(bankedAt).toBeGreaterThanOrEqual(SCORE.bankDelay - DT)
      expect(bankedAt).toBeLessThan(SCORE.bankDelay + 1)
      expect(sim.style).toBe(1000)
    })

    it('nor do unpaid grabs let go in the same step as the next takeoff', () => {
      const sim = createSim(emptyCourse())
      sim.hops = SCORE.hopShares.length
      sim.combo = { base: 500, kickers: 2, tricks: ['360', 'Backflip'], bankIn: SCORE.bankDelay }
      const events: SimEvent[] = []
      // hold the grab and Space through the landing, let go of both a moment later, press again in the air
      let onSnow = 0
      for (let t = 0; t < 6; t += DT) {
        onSnow = sim.skier.airborne ? 0 : onSnow + 1
        const holding = onSnow < 5
        events.push(
          ...stepSim(sim, { ...idle, jumpHeld: holding, grab: sim.skier.airborne || (holding && sim.skier.lateGrab !== null) }, DT),
        )
      }
      expect(events.filter((e) => e.type === 'crash')).toEqual([])
      expect(events.filter((e) => e.type === 'jump').length).toBeGreaterThan(4)
      expect(events.filter((e) => e.type === 'bank')).toEqual([{ type: 'bank', points: 1000 }])
    })

    it('a new kicker raises the multiplier and makes hops fresh again', () => {
      const { tricks } = ride360(emptyCourse({ ramps: [kicker(80), kicker(160)] }), 22, (sim) => {
        const next = sim.course.ramps.find((r) => r.z > sim.skier.z)
        return !next || next.z - sim.skier.z > 25
      })
      const kickers = tricks.flatMap((e, i) => (e.from === 'kicker' ? [i] : []))
      expect(kickers).toHaveLength(2)
      expect(kickers.map((i) => tricks[i]?.multiplier)).toEqual([1, 2])
      for (const i of kickers) {
        expect(tricks[i]).toMatchObject({ share: 1, points: 250 })
        expect(tricks[i + 1]).toMatchObject({ from: 'snow', share: 1 })
      }
      expect(tricks[(kickers[1] ?? 0) + 1]).toMatchObject({ multiplier: 2 })
    })

    it('the multiplier stops at its maximum', () => {
      const ramps = Array.from({ length: 10 }, (_, i) => kicker(30 + i * 45))
      const { tricks } = ride360(emptyCourse({ ramps }), 50, () => false)
      expect(tricks.map((e) => e.multiplier)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 8, 8])
      expect(tricks.at(-1)?.pot).toBe(2500 * SCORE.maxMultiplier)
    })

    it('neither banking nor crashing makes hops fresh again', () => {
      const sim = createSim(emptyCourse())
      const hop = () => run(sim, 1.2, (t) => ({ jump: t === 0, right: sim.skier.airborne && sim.skier.airTime < 0.5 }))
      const pays = (events: SimEvent[]) => events.find((e) => e.type === 'trick')?.share
      expect(pays(hop())).toBe(1)
      run(sim, 3)
      expect(sim.style).toBe(250)
      expect(pays(hop())).toBe(0.5)
      const fall = run(sim, 2, (t) => ({ jump: t === 0, grab: true }))
      expect(fall.some((e) => e.type === 'crash')).toBe(true)
      run(sim, 3)
      expect(pays(hop())).toBe(0.25)
      expect(pays(hop())).toBe(0)
    })
  })
})
