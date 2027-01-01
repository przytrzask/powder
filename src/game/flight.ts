import { LOOP, PHYS } from './config'
import { type Input, type Sim, stepSim } from './sim'
import { terrainHeight } from './terrain'

// Where a jump is drawn. The sim flies over level snow; drawn over the real snow, a jump would copy every bump below it.
// Instead the whole jump is drawn as one parabola, from where it left the snow to where the sim will touch down.

/** The height a jump is drawn from: add the sim's `y` to it. */
export type Flight = {
  /** `airTime` when it starts and ends */
  start: number
  end: number
  /** snow height under the skier then */
  from: number
  to: number
  /** added in the middle, for snow on the way that a straight line between the two would cut through */
  rise: number
  /** where it ends */
  x: number
  z: number
}

const NO_KEYS: Input = {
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

const copy = (sim: Sim): Sim => ({
  ...sim,
  usedKickers: new Set(sim.usedKickers),
  skier: { ...sim.skier, grabTimes: { ...sim.skier.grabTimes }, lateGrab: null },
  combo: { ...sim.combo, tricks: [...sim.combo.tricks] },
})

// The skis may be this deep in the snow on the arc: the knees lift them out (stance.ts). Without it, leaving the snow just
// before a crest would send the whole arc up.
const SLACK = 0.1

const MAX_STEPS = 10 / LOOP.dt // far longer than any jump

/** 0 at take-off, 1 at the end. */
const progress = (f: Flight, airTime: number) => Math.min(1, Math.max(0, (airTime - f.start) / (f.end - f.start)))
const hump = (t: number) => 4 * t * (1 - t)

/** The height the skier's `y` counts from at this point of the jump. */
export function flightGround(f: Flight, airTime: number) {
  const t = progress(f, airTime)
  return f.from + (f.to - f.from) * t + f.rise * hump(t)
}

/** The trees, rocks and poles a skier at this spot touches or passes over. */
const under = (sim: Sim, x: number, z: number) =>
  sim.nearby(z).filter((o) => (x - o.x) ** 2 + (z - o.z) ** 2 < (o.r + PHYS.skierRadius) ** 2)

/**
 * The parabola for a jump that has just started, or popped on the way, drawn from `from` now. It plays the sim ahead to
 * see where the jump ends: keys only turn the body in the air, so it flies the same whatever is pressed.
 */
export function planFlight(sim: Sim, from: number): Flight {
  const ahead = copy(sim)
  const { skier: s } = ahead
  const start = s.airTime
  /** the lowest it may be drawn from at each step */
  const least: { airTime: number; ground: number }[] = []
  let { x, z } = s
  for (let i = 0; i < MAX_STEPS && s.airborne; i++) {
    const crashed = stepSim(ahead, NO_KEYS, LOOP.dt).some((e) => e.type === 'crash')
    if (crashed)
      break // and thrown to the side: the jump ends where it was a step before
    ;({ x, z } = s)
    let ground = terrainHeight(x, z) - SLACK
    // what the sim flies over has to be flown over on screen too
    if (s.recoverT <= 0) for (const o of under(ahead, x, z)) ground = Math.max(ground, terrainHeight(o.x, o.z) + o.h)
    if (s.airborne) least.push({ airTime: s.airTime, ground: ground - s.y })
  }
  const flight: Flight = { start, end: Math.max(s.airTime, start + LOOP.dt), from, to: terrainHeight(x, z), rise: 0, x, z }
  for (const { airTime, ground } of least) {
    const share = hump(progress(flight, airTime))
    if (share > 0) flight.rise = Math.max(flight.rise, flight.rise + (ground - flightGround(flight, airTime)) / share)
  }
  return flight
}
