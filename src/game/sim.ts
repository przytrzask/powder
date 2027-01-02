import { PHYS, SCORE } from './config'
import { bucketObstacles, type Course, offPiste, type Obstacle, type Ramp } from './course'
import { createTerrain } from './terrain'
import { type GrabKind, judgeLanding, type Landing } from './tricks'

export type Input = {
  left: boolean
  right: boolean
  up: boolean
  down: boolean
  /** one-shot: true for a single step on keydown, for ollies and the late-pop forgiveness window */
  jump: boolean
  /** live for as long as Space is down: loads a ramp pop while held, fires it on release */
  jumpHeld: boolean
  /** Shift: Safety (same-side hand, outside edge under the boot) */
  grab: boolean
  /** X: Mute (opposite hand across the body, outside edge in front of the boot) */
  mute: boolean
  /** Z: Tail grab (hand reaches back to the tail) */
  tail: boolean
}

/** Which grab the held keys ask for; with several down, the most specific wins. */
export function heldGrab(input: Input): GrabKind | null {
  if (input.mute) return 'mute'
  if (input.tail) return 'tail'
  if (input.grab) return 'safety'
  return null
}

export type SimEvent =
  | { type: 'jump'; big: boolean }
  | { type: 'pop' }
  | { type: 'land' }
  /** `share` is the part of the trick's worth it paid (see `payShare`), `points` what that came to */
  | { type: 'trick'; name: string; points: number; share: number; from: Takeoff; multiplier: number; pot: number }
  | { type: 'bank'; points: number }
  | { type: 'crash'; reason: string; lost: number }
  | { type: 'gate' }
  | { type: 'cross' }
  | { type: 'finish' }

type CleanLanding = Extract<Landing, { clean: true }>

/** Where a jump started: a kicker's first jump of the run, any later jump off that kicker, or flat snow. */
export type Takeoff = 'kicker' | 'usedKicker' | 'snow'

export type Combo = { base: number; kickers: number; tricks: string[]; bankIn: number }

export const multiplier = (c: Combo) => Math.min(SCORE.maxMultiplier, Math.max(1, c.kickers))

/** What the combo would bank now. */
export const potOf = (c: Combo) => c.base * multiplier(c)

export type Skier = {
  x: number
  z: number
  y: number
  vy: number
  heading: number
  speed: number
  /** how fast the heading is turning (rad/s, positive to the right): turns ease in and out */
  turning: number
  airborne: boolean
  airTime: number
  spin: number
  /** largest |spin| reached during this jump — a twist-and-return is a shifty */
  peakSpin: number
  flip: number
  /** seconds held this jump, all grabs together */
  grabTime: number
  /** seconds held this jump, per grab: the one held longest names the trick */
  grabTimes: Record<GrabKind, number>
  grabbing: GrabKind | null
  switchStance: boolean
  tuck: boolean
  crashT: number
  /** invulnerability after getting up, so you never crash-loop into the same tree */
  recoverT: number
  /** which way the body spins while sliding in a wipeout */
  tumbleDir: number
  /** the kicker being ridden up */
  onRamp: Ramp | null
  /** where the current (or last) jump started */
  takeoff: Takeoff
  /** 0..1 pop loaded by holding Space on the snow (knees bend); fired on release, or at the lip */
  pop: number
  /** set right after launching off a ramp; allows a slightly late pop */
  rampLaunch: boolean
  /** touched down still holding a grab: `landing` counts if every grab key is let go within `left` seconds */
  lateGrab: { left: number; landing: CleanLanding } | null
}

export type Sim = {
  course: Course
  nearby: (z: number) => Course['obstacles']
  /** height of the course's snow, for clearing obstacles as drawn */
  snow: (x: number, z: number) => number
  skier: Skier
  time: number
  style: number
  combo: Combo
  /** kickers jumped off this run: each pays once */
  usedKickers: Set<Ramp>
  /** paid hops landed since the last trick off a new kicker; banking or crashing doesn't reset it */
  hops: number
  /** passed the finish line: clock stopped, skier brakes to a halt in the run-out */
  crossed: boolean
  /** seconds since crossing */
  finishWait: number
  finished: boolean
}

const noGrabs = (): Record<GrabKind, number> => ({ safety: 0, mute: 0, tail: 0 })

/** The grab held longest this jump. */
export function mainGrab(times: Record<GrabKind, number>): GrabKind {
  let best: GrabKind = 'safety'
  for (const kind of ['mute', 'tail'] as const) if (times[kind] > times[best]) best = kind
  return best
}

const emptyCombo = (): Combo => ({ base: 0, kickers: 0, tricks: [], bankIn: 0 })

export function createSim(course: Course): Sim {
  return {
    course,
    nearby: bucketObstacles(course),
    snow: createTerrain(course.ramps, course.bank),
    skier: {
      x: 0,
      z: 0,
      y: 0,
      vy: 0,
      heading: 0,
      speed: 4,
      turning: 0,
      airborne: false,
      airTime: 0,
      spin: 0,
      peakSpin: 0,
      flip: 0,
      grabTime: 0,
      grabTimes: noGrabs(),
      grabbing: null,
      switchStance: false,
      tuck: false,
      crashT: 0,
      recoverT: 0,
      tumbleDir: 1,
      onRamp: null,
      takeoff: 'snow',
      pop: 0,
      rampLaunch: false,
      lateGrab: null,
    },
    time: 0,
    style: 0,
    combo: emptyCombo(),
    usedKickers: new Set(),
    hops: 0,
    crossed: false,
    finishWait: 0,
    finished: false,
  }
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

function crash(sim: Sim, reason: string, events: SimEvent[], tumbleDir = Math.sign(sim.skier.heading) || 1) {
  const s = sim.skier
  if (s.crashT > 0 || s.recoverT > 0) return
  events.push({ type: 'crash', reason, lost: potOf(sim.combo) })
  sim.combo = emptyCombo()
  s.crashT = PHYS.crashDuration
  s.recoverT = 0
  s.tumbleDir = tumbleDir
  s.speed *= PHYS.crashSpeedFactor
  s.turning = 0
  s.airborne = false
  s.onRamp = null
  s.y = 0
  s.vy = 0
  s.spin = s.flip = s.grabTime = 0
  s.grabTimes = noGrabs()
  s.grabbing = null
  s.switchStance = false
  s.pop = 0
  s.lateGrab = null
}

/** How much of its worth a trick pays: a new kicker all of it, a used one nothing, hops less and less. */
function payShare(sim: Sim) {
  if (sim.skier.takeoff === 'kicker') return 1
  if (sim.skier.takeoff === 'usedKicker') return 0
  return SCORE.hopShares[sim.hops] ?? 0
}

/** Adds a clean landing's trick to the combo, if it had one and it pays. */
function scoreLanding(sim: Sim, { name, points }: CleanLanding, events: SimEvent[]) {
  const c = sim.combo
  // The bank timer waits while in the air, for the trick to come. If none did, or it pays nothing, that time counts
  // after all: otherwise plain hops would hold a combo open for as long as you like.
  const share = name === null ? 0 : payShare(sim)
  if (share === 0) c.bankIn -= sim.skier.airTime
  if (name === null) return
  const from = sim.skier.takeoff
  const paid = Math.round(points * share)
  if (share > 0) {
    if (from === 'kicker') {
      c.kickers += 1
      sim.hops = 0
    } else {
      sim.hops += 1
    }
    c.base += paid
    c.tricks.push(name)
    c.bankIn = SCORE.bankDelay
  }
  events.push({ type: 'trick', name, points: paid, share, from, multiplier: multiplier(c), pot: potOf(c) })
}

function crashLateGrab(sim: Sim, events: SimEvent[]) {
  sim.skier.lateGrab = null // also when a skier who just got up can't crash: the landing still doesn't count
  crash(sim, "Didn't let go", events)
}

/** On the snow with a grab still held since touchdown: let go and the landing counts, run out of grace and it's a crash. */
function settleLateGrab(sim: Sim, input: Input, dt: number, events: SimEvent[]) {
  const late = sim.skier.lateGrab
  if (!late) return
  late.left -= dt
  if (heldGrab(input) === null) {
    sim.skier.lateGrab = null
    scoreLanding(sim, late.landing, events)
  } else if (late.left < dt / 2) {
    // half a step of slack, so float rounding can't stretch the grace by a step
    crashLateGrab(sim, events)
  }
}

/**
 * Where the rotation assist is taking an angle once the key is released: far enough into the next
 * `period` and it completes it in the same direction, otherwise it eases back to the last completed one.
 */
export function assistTarget(angle: number, period: number, firstCommit: number, commit: number) {
  const turns = Math.abs(angle) / period
  const done = Math.floor(turns)
  const needed = done === 0 ? firstCommit : commit
  return Math.sign(angle) * (turns - done > needed ? done + 1 : done) * period
}

function settle(angle: number, target: number, dt: number) {
  const step = PHYS.assistRate * dt
  return Math.abs(target - angle) <= step ? target : angle + Math.sign(target - angle) * step
}

/** How fast a full turn is (rad/s): slower at speed, and slower still in a tuck. */
export function turnRateAt(speed: number, tuck: boolean) {
  const fast = clamp((speed - PHYS.turnSlowSpeed) / (PHYS.turnFastSpeed - PHYS.turnSlowSpeed), 0, 1)
  return (PHYS.turnRate + (PHYS.turnRateFast - PHYS.turnRate) * fast) * (tuck ? PHYS.tuckTurn : 1)
}

/** Steers on the snow, easing into the turn the keys ask for. */
function turn(s: Skier, input: Input, dt: number) {
  const full = turnRateAt(s.speed, s.tuck)
  const wanted = (Number(input.right) - Number(input.left)) * full
  const step = (full / PHYS.turnEase) * dt
  s.turning = clamp(wanted, s.turning - step, s.turning + step)
  s.heading += s.turning * dt
  if (Math.abs(s.heading) > PHYS.maxHeading) {
    s.heading = clamp(s.heading, -PHYS.maxHeading, PHYS.maxHeading)
    s.turning = 0
  }
}

function rampUnder(sim: Sim, s: Skier) {
  return sim.course.ramps.find((r) => Math.abs(s.x - r.x) < r.w / 2 && s.z > r.z - r.l / 2 - 0.5 && s.z < r.z + r.l / 2 + 0.5)
}

function launch(s: Skier, vy: number, takeoff: Takeoff) {
  s.airborne = true
  s.turning = 0
  s.takeoff = takeoff
  s.onRamp = null
  s.vy = vy
  s.airTime = 0
  s.pop = 0
  s.rampLaunch = false
  s.spin = s.flip = s.grabTime = s.peakSpin = 0
  s.grabTimes = noGrabs()
}

/**
 * Off the kicker: at the natural end of the ramp (h = where the lip left you), or popped mid-ramp
 * on release (h = the kicker's full height, so letting go early never gives less air than riding off).
 */
function launchOffRamp({ skier: s, usedKickers }: Sim, ramp: Ramp, events: SimEvent[], h = s.y) {
  const { pop } = s
  const takeoff = usedKickers.has(ramp) ? 'usedKicker' : 'kicker'
  usedKickers.add(ramp)
  launch(s, PHYS.rampVy * Math.sqrt(h / 1.3) + s.speed * PHYS.rampSpeedFactor + PHYS.rampPop * pop, takeoff)
  s.rampLaunch = pop === 0
  events.push({ type: 'jump', big: true })
  if (pop > 0) events.push({ type: 'pop' })
}

const CRASH_REASON: Record<Obstacle['kind'], string> = { tree: 'Hugged a tree', rock: 'Hit a rock', pole: 'Hit the lift' }

/**
 * How high the skis are above the snow the obstacle stands on, as drawn: on bumps the skier's own snow can be
 * well above or below it.
 */
const heightOver = ({ skier: s, snow }: Sim, o: Obstacle) => s.y + snow(s.x, s.z) - snow(o.x, o.z)

const NO_INPUT: Input = {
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

export function stepSim(sim: Sim, rawInput: Input, dt: number): SimEvent[] {
  const events: SimEvent[] = []
  if (sim.finished) return events
  const s = sim.skier
  const prevZ = s.z
  // Past the line the controls are off: rotations settle, and the skier brakes to a stop.
  const input = sim.crossed ? NO_INPUT : rawInput
  if (!sim.crossed) sim.time += dt

  settleLateGrab(sim, input, dt, events)

  if (s.recoverT > 0) s.recoverT = Math.max(0, s.recoverT - dt)
  if (s.crashT > 0) {
    // sliding on the snow, slowing down and swinging round to face along the piste
    s.crashT -= dt
    s.speed = Math.max(0, s.speed - 5 * dt)
    const along = offPiste(sim.course, s.x, s.z).lane.heading
    s.heading = along + (s.heading - along) * (1 - Math.min(1, dt * 3))
    if (s.crashT <= 0) {
      s.crashT = 0
      s.heading = along
      s.speed = Math.max(s.speed, 3)
      s.recoverT = PHYS.recoverDuration
    }
  } else if (!s.airborne) {
    s.tuck = input.down
    turn(s, input, dt)

    const turning = input.left || input.right
    const fall = Math.cos(s.heading)
    let a = PHYS.gravityAlongSlope * fall - PHYS.friction
    a -= (input.down ? PHYS.tuckDrag : PHYS.drag) * s.speed * s.speed
    a -= PHYS.sideScrub * Math.abs(Math.sin(s.heading)) * (turning ? 1 : 0.35)
    if (input.down) {
      const bend = Math.min(1, Math.abs(s.turning) / turnRateAt(s.speed, true))
      a += PHYS.tuckBoost * fall * (1 + (PHYS.tuckTurnBoost - 1) * bend)
    }
    if (input.up) a -= PHYS.brake
    if (sim.crossed) a = -SCORE.finishBrake
    s.speed = clamp(s.speed + a * dt, 0, PHYS.maxSpeed)

    // Space: hold to bend the knees and load the pop, release to fire it.
    const ramp = s.onRamp ? rampUnder(sim, s) : undefined
    if (input.jumpHeld) {
      s.pop = clamp(s.pop + PHYS.popChargeRate * dt, 0, 1)
    } else if (s.pop > 0 || input.jump) {
      // released (or a tap too quick to see held): pop with whatever was loaded
      if (ramp) {
        launchOffRamp(sim, ramp, events, ramp.h)
      } else {
        const { pop } = s
        launch(s, PHYS.ollieVy + s.speed * 0.05 + PHYS.olliePop * pop, 'snow')
        events.push({ type: 'jump', big: false })
      }
    }
  } else {
    if (input.jump && s.rampLaunch && s.airTime < PHYS.latePopWindow) {
      // slightly late pop off the lip still counts, a bit weaker
      s.vy += PHYS.rampPop * 0.7
      s.rampLaunch = false
      events.push({ type: 'pop' })
    }
    // In the air: arrows rotate the body, travel direction is locked.
    if (input.left) s.spin -= PHYS.spinRate * dt
    if (input.right) s.spin += PHYS.spinRate * dt
    if (!input.left && !input.right) s.spin = settle(s.spin, assistTarget(s.spin, Math.PI, PHYS.firstSpinCommit, PHYS.spinCommit), dt)
    s.peakSpin = Math.max(s.peakSpin, Math.abs(s.spin))
    if (input.up) s.flip += PHYS.flipRate * dt
    if (input.down) s.flip -= PHYS.flipRate * dt
    if (!input.up && !input.down) s.flip = settle(s.flip, assistTarget(s.flip, Math.PI * 2, PHYS.flipCommit, PHYS.flipCommit), dt)
    s.grabbing = heldGrab(input)
    if (s.grabbing) {
      s.grabTime += dt
      s.grabTimes[s.grabbing] += dt
    }
    s.speed = Math.max(0, s.speed - PHYS.airDrag * s.speed * s.speed * dt)
  }

  s.x += Math.sin(s.heading) * s.speed * dt
  s.z += Math.cos(s.heading) * s.speed * dt

  // Ramps: ride up the wedge, launch off the lip.
  const ramp = rampUnder(sim, s)
  if (!s.airborne && s.crashT <= 0) {
    if (ramp && s.z <= ramp.z + ramp.l / 2) {
      s.onRamp = ramp
      s.y = clamp(((s.z - (ramp.z - ramp.l / 2)) / ramp.l) * ramp.h, 0, ramp.h)
    } else if (s.onRamp) {
      // never released (or never pressed): launch anyway at the natural end of the ramp
      launchOffRamp(sim, s.onRamp, events)
    } else {
      s.y = 0
    }
  }

  // Taking off again doesn't get a held grab out of the last landing.
  if (s.airborne && s.lateGrab) crashLateGrab(sim, events)

  if (s.airborne) {
    s.airTime += dt
    s.vy -= PHYS.gravity * dt
    s.y += s.vy * dt
    if (s.y <= 0) {
      s.y = 0
      s.airborne = false
      const result = judgeLanding(s.spin, s.flip, s.grabTime, s.airTime, s.peakSpin, mainGrab(s.grabTimes))
      if (!result.clean) {
        crash(sim, result.reason, events)
      } else {
        events.push({ type: 'land' })
        if (result.switchStance) s.switchStance = !s.switchStance
        if (s.grabbing) s.lateGrab = { left: PHYS.grabGrace, landing: result }
        else scoreLanding(sim, result, events)
      }
      s.spin = s.flip = s.grabTime = 0
      s.grabTimes = noGrabs()
      s.grabbing = null
    }
  }

  // Obstacles. Ignored while tumbling or recovering.
  if (s.crashT <= 0 && s.recoverT <= 0) {
    for (const o of sim.nearby(s.z)) {
      const dx = s.x - o.x
      const dz = s.z - o.z
      const min = o.r + PHYS.skierRadius
      if (dx * dx + dz * dz < min * min && heightOver(sim, o) < o.h) {
        // bounce off to the side so the slide (and the way down) is clear of the obstacle
        const side = Math.sign(dx) || 1
        crash(sim, CRASH_REASON[o.kind], events, side)
        s.x = o.x + side * (min + 0.6)
        s.heading = offPiste(sim.course, s.x, s.z).lane.heading + side * 0.5
        break
      }
    }
  }

  // Corridor edge: the forest is impassable.
  const { out, lane } = offPiste(sim.course, s.x, s.z)
  if (out > 3) {
    const side = Math.sign(s.x - lane.x)
    s.x = lane.x + side * (lane.half + 3)
    if (s.crashT <= 0 && s.recoverT <= 0) {
      crash(sim, 'Lost in the woods', events, -side)
      s.heading = lane.heading - side * 0.5
    }
  }

  // Gates.
  for (const g of sim.course.gates) {
    if (prevZ < g.z && s.z >= g.z && Math.abs(s.x - g.x) < g.halfWidth) {
      sim.style += SCORE.gate
      events.push({ type: 'gate' })
    }
  }

  // Bank the combo after a stretch of clean riding; a landing still waiting on a late grab isn't clean yet.
  // In the air the timer waits, but once it has run out, taking off in the very step a late grab settles can't put
  // the bank off.
  if (sim.combo.tricks.length > 0 && !s.lateGrab && (!s.airborne || sim.combo.bankIn <= 0)) {
    sim.combo.bankIn -= dt
    if (sim.combo.bankIn <= 0) {
      const points = potOf(sim.combo)
      sim.style += points
      events.push({ type: 'bank', points })
      sim.combo = emptyCombo()
    }
  }

  if (!sim.crossed && s.z >= sim.course.length) {
    sim.crossed = true
    events.push({ type: 'cross' })
  }

  // Results once the skier has landed any trick in progress and come to a stop.
  if (sim.crossed) {
    sim.finishWait += dt
    const stopped = !s.airborne && !s.lateGrab && s.crashT <= 0 && s.speed < 1
    if (stopped || sim.finishWait > SCORE.finishTimeout) {
      if (sim.combo.tricks.length > 0) {
        const points = potOf(sim.combo)
        sim.style += points
        events.push({ type: 'bank', points })
        sim.combo = emptyCombo()
      }
      sim.finished = true
      events.push({ type: 'finish' })
    }
  }

  return events
}

export function timeBonus(time: number, par: number) {
  return Math.max(0, Math.round((par - time) * SCORE.timeBonusPerSecond))
}
