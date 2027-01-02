import { LOOP, PHYS } from './config'
import type { Course, Ramp } from './course'
import { assistTarget, createSim, type Input, type Sim, type SimEvent, stepSim, timeBonus, turnRateAt } from './sim'

// Scripted players for the scoring tests: they press keys like a person would, through `stepSim` alone.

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

/** Half-spins, flips, and a grab held for as long as it is safe. */
export type Trick = { halfSpins: number; flips: number; grab?: 'grab' | 'mute' | 'tail' }

const airLeft = ({ vy, y }: Sim['skier']) => (vy + Math.sqrt(vy * vy + 2 * PHYS.gravity * y)) / PHYS.gravity

/** The keys that make the trick, letting go once the assist will finish it. */
function trickKeys({ skier: s }: Sim, { halfSpins, flips, grab }: Trick): Input {
  const spinTo = Math.abs(assistTarget(s.spin, Math.PI, PHYS.firstSpinCommit, PHYS.spinCommit))
  const flipTo = Math.abs(assistTarget(s.flip, Math.PI * 2, PHYS.flipCommit, PHYS.flipCommit))
  const keys = { ...idle, right: spinTo < (halfSpins - 0.5) * Math.PI, up: flipTo < (flips - 0.5) * Math.PI * 2 }
  if (grab && airLeft(s) > 0.06) keys[grab] = true
  return keys
}

const copy = (sim: Sim): Sim => ({
  ...sim,
  usedKickers: new Set(sim.usedKickers),
  skier: { ...sim.skier, grabTimes: { ...sim.skier.grabTimes }, lateGrab: sim.skier.lateGrab && { ...sim.skier.lateGrab } },
  combo: { ...sim.combo, tricks: [...sim.combo.tricks] },
})

const crashes = (events: SimEvent[]) => events.some((e) => e.type === 'crash')

/** Whether the trick lands clean if started now, with a moment of riding after it. */
function lands(sim: Sim, trick: Trick) {
  const trial = copy(sim)
  for (let after = 0; after < 40;) {
    if (crashes(stepSim(trial, trial.skier.airborne ? trickKeys(trial, trick) : idle, LOOP.dt))) return false
    if (!trial.skier.airborne) after++
  }
  return true
}

/** The first trick of the list, from `turn` on, that this jump has the air for. */
function pick(sim: Sim, tricks: Trick[], turn: number): Trick {
  const start = turn % Math.max(1, tricks.length)
  return [...tricks.slice(start), ...tricks.slice(0, start)].find((t) => lands(sim, t)) ?? { halfSpins: 0, flips: 0 }
}

/** Plays a run to the results (or `maxTime`): `ride` presses the keys on the snow, each jump takes the next trick. */
function play(course: Course, tricks: Trick[], maxTime: number, ride: (sim: Sim) => Input) {
  const sim = createSim(course)
  const events: SimEvent[] = []
  const inputs: Input[] = []
  let slowest = Infinity
  let trick: Trick = { halfSpins: 0, flips: 0 }
  let jumps = 0
  for (let step = 0; step < maxTime / LOOP.dt && !sim.finished; step++) {
    const keys = sim.skier.airborne ? trickKeys(sim, trick) : ride(sim)
    const now = stepSim(sim, keys, LOOP.dt)
    if (now.some((e) => e.type === 'jump')) trick = pick(sim, tricks, jumps++)
    events.push(...now)
    inputs.push(keys)
    if (sim.time > 4 && !sim.crossed) slowest = Math.min(slowest, sim.skier.speed)
  }
  return { sim, events, inputs, slowest, total: sim.style + timeBonus(sim.time, course.par) }
}

export type Hopper = {
  tricks: Trick[]
  /** seconds Space is held before each hop */
  charge: number
  /** stand still, turned across the slope, for this long before riding on down */
  standFor: number
  /** first ride onto the course's first kicker and stop there */
  onKicker?: boolean
  /** after this many hops, wait for the combo to bank */
  bankEvery: number
}

/** Hops on the spot for a while, then all the way down. */
export function playHopper(course: Course, { tricks, charge, standFor, onKicker = false, bankEvery }: Hopper) {
  let held = 0
  let hops = 0
  let stoodAt = onKicker ? Infinity : 0
  return play(course, tricks, standFor + 400, (sim) => {
    const { skier: s, time } = sim
    if (onKicker && stoodAt === Infinity) {
      if (s.onRamp) stoodAt = time
      // crawl, so there is still room to stop on the kicker
      return { ...idle, up: s.speed > 1.5 }
    }
    const standing = time - stoodAt < standFor
    const keys = { ...idle, up: standing && s.speed > 0, right: standing, left: !standing && s.heading > 0.02 }
    if (s.crashT > 0 || s.lateGrab || (standing && s.speed > 0)) return keys
    if (hops >= bankEvery) {
      if (sim.combo.tricks.length > 0) return keys
      hops = 0
    }
    held += LOOP.dt
    if (held <= charge) return { ...keys, jumpHeld: true }
    held = 0
    hops++
    return { ...keys, jump: true }
  })
}

/** Steers like someone who knows the skis: lets go in time for the turn to ease out at the heading. */
export const steer = ({ skier: s }: Sim, heading: number, tuck = false): Input => {
  const after = s.heading + (s.turning * Math.abs(s.turning) * PHYS.turnEase) / (2 * turnRateAt(s.speed, tuck))
  return { ...idle, down: tuck, left: after > heading + 0.03, right: after < heading - 0.03 }
}

/** The heading that leads up the middle of the kicker, or down the middle of the course. */
const aim = ({ skier: s }: Sim, ramp: Ramp | undefined) => {
  if (!ramp) return -s.x * 0.02
  const ahead = Math.max(3, ramp.z - ramp.l / 2 - s.z)
  return Math.atan2(ramp.x - s.x, ahead * 0.8) * Math.min(1, ahead / 6)
}

type Aim = (sim: Sim) => number

/** Whether riding `detour` off the aim for a moment, then back on it, hits nothing soon. */
const clear = (sim: Sim, aimed: Aim, detour: number, tuck: boolean) => {
  const trial = copy(sim)
  for (let i = 0; i < 150 && !trial.skier.airborne; i++) {
    if (crashes(stepSim(trial, steer(trial, aimed(trial) + (i < 90 ? detour : 0), tuck), LOOP.dt))) return false
  }
  return true
}

const DETOURS = [0, 0.15, -0.15, 0.3, -0.3, 0.5, -0.5, 0.75, -0.75, 1, -1]

/** Rides towards the aim, around what stands in the way. */
function rider(tuck: boolean) {
  let detour = 0
  let steps = 0
  return (sim: Sim, aimed: Aim) => {
    if (steps++ % 10 === 0) detour = DETOURS.find((d) => clear(sim, aimed, d, tuck)) ?? 0
    return steer(sim, aimed(sim) + detour, tuck)
  }
}

/** Rides the course kicker to kicker around the obstacles, one trick off each, never hopping. */
export function playKickers(course: Course, tricks: Trick[], tuck = false) {
  const ride = rider(tuck)
  return play(course, tricks, 200, (sim) => {
    const ramp = course.ramps.find((r) => r.z + r.l / 2 > sim.skier.z)
    return ride(sim, (at) => aim(at, ramp))
  })
}

/**
 * Follows the middle of the piste, aiming as far ahead as it gets in `look` s, and never brakes. Where the piste forks
 * it takes `branch`. With tricks it also rides the kickers near its way, one trick off each.
 */
export function playPiste(
  course: Course,
  { branch = 0, look = 0.35, tuck = false, tricks }: { branch?: number; look?: number; tuck?: boolean; tricks?: Trick[] },
) {
  const ride = rider(tuck)
  const along: Aim = ({ skier: s }) => {
    const ahead = Math.max(4, s.speed * look)
    const across = course.lanes(s.z + ahead)
    return Math.atan2((across[branch] ?? across[0]).x - s.x, ahead)
  }
  return play(course, tricks ?? [], 200, (sim) => {
    const { x, z } = sim.skier
    const ramp = tricks && course.ramps.find((r) => r.z + r.l / 2 > z && r.z - z < 35 && Math.abs(r.x - x) < 15)
    return ride(sim, ramp ? (at) => aim(at, ramp) : along)
  })
}
