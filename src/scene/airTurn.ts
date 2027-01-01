import * as THREE from 'three'

import { PHYS } from '../game/config'
import { assistTarget } from '../game/sim'

// How the body is turned in the air. The sim says how far a jump has spun and flipped. Plain spins and flips are drawn
// just so; a flip with a spin is drawn as a cork, one turn around a leaning axis:
//
//   drawn = turn(axis, -flip) · turn(up, yaw)
//
// The axis stays put in the world while the body twists about itself. Whichever axis it is, this is the sim's own pose
// whenever the flip is a whole number of turns, so takeoff and landing agree with the physics.

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils
const TAU = Math.PI * 2

const LEAN = (52 * Math.PI) / 180 // the axis from vertical: the body lies over by twice that at most
const DECIDE = Math.PI * 0.5 // how far into a flip a spin still makes it a cork
const TIP_RATE = 9 // rad/s the body may turn for the axis to lean over (or back) once the flip is under way
const FREE = 0.05 // rad into a flip up to which the axis hardly shows yet, so it can change at once
const GLIDE = 1.4 // 1 would glide to the landing at one speed; more eases off on the way
const EASE = 12 // 1/s, from the keys' speed to the glide
const TURN_BACK = 60 // 1/s, the same when the turn goes back instead: it shouldn't first go on much further
const UPRIGHT = 0.16 // s before touchdown by which the glide is over...
const EARLY = 0.15 // ...or this share of it, when the keys are let go late
const MEET = 0.4 // s before touchdown in which a flip that won't be finished eases into the sim's pose...
const MEET_RATE = 8 // rad/s, ...at this rate, unless that would be too late
const OPEN = [0.1, 0.35] as const // s before touchdown in which the body opens up, whatever is left of the turn

/** A spin or flip as drawn: with the keys while they are held, then gliding to where it will be at touchdown. */
function createGlide(keyRate: number, period: number, firstCommit: number, commit: number) {
  const g = {
    at: 0,
    /** a key is turning it, and which way */
    held: false,
    way: 0,
    /** where the sim would have it at touchdown if the keys were let go now, and if they stay as they are */
    letGo: 0,
    heldOn: 0,
  }
  const settleSpeed = (keyRate + PHYS.assistRate) / 2 // the sim turns faster than this only while a key is held
  let real = 0
  let speed = 0
  let catchUp = 0
  let early = 0 // s before touchdown the glide will end
  /** `exact`: just as the sim turns, never behind it */
  const step = (now: number, left: number, dt: number, exact: boolean) => {
    const pace = (now - real) / dt
    real = now
    const target = assistTarget(now, period, firstCommit, commit)
    const settling = Math.abs(target - now) < 1e-6 || (Math.abs(pace) < settleSpeed && pace * (target - now) > 0)
    g.held = !settling
    g.way = Math.sign(g.held ? pace : target)
    g.letGo = now + clamp(target - now, -PHYS.assistRate * left, PHYS.assistRate * left)
    g.heldOn = settling ? g.letGo : now + pace * left
    if (g.held || exact) early = Math.min(UPRIGHT, left * EARLY)
    const time = left - early
    if (exact || time <= dt) {
      g.at = exact || g.held ? now : g.letGo
      speed = pace
      catchUp = 0
      return
    }
    const behind = (settling ? g.letGo : now) - g.at
    if (settling) {
      catchUp = 0
      speed = damp(speed, (GLIDE * behind) / time, Math.max(behind * speed < 0 ? TURN_BACK : EASE, 3 / time), dt)
    } else {
      catchUp = damp(catchUp, behind / time, EASE, dt)
      speed = pace + catchUp
    }
    g.at += speed * dt
  }
  const reset = () => {
    g.at = g.way = g.letGo = g.heldOn = real = speed = catchUp = early = 0
    g.held = false
  }
  return Object.assign(g, { step, reset })
}

export type Air = {
  /** where the body faces without the spin */
  home: number
  spin: number
  flip: number
  /** s until touchdown */
  left: number
}

const UP = new THREE.Vector3(0, 1, 0)
const SIDE = new THREE.Vector3(1, 0, 0)
const axis = new THREE.Vector3()
const turn = new THREE.Quaternion()
const from = new THREE.Quaternion()
const to = new THREE.Quaternion()

/** How the sim has the body turned. */
const simPose = (out: THREE.Quaternion, yaw: number, flip: number) =>
  out.setFromAxisAngle(UP, yaw).multiply(turn.setFromAxisAngle(SIDE, -flip))

/** Follows the skier through the air: `step` once per frame up there, `land` on the snow. */
export function createAirTurn() {
  const spin = createGlide(PHYS.spinRate, Math.PI, PHYS.firstSpinCommit, PHYS.spinCommit)
  const flip = createGlide(PHYS.flipRate, TAU, PHYS.flipCommit, PHYS.flipCommit)
  const drawn = {
    /** the whole body's turn in the world */
    pose: new THREE.Quaternion(),
    /** how far it has spun and flipped as drawn */
    spin: 0,
    flip: 0,
    /** 0 a flip … 1 a cork */
    cork: 0,
    /** which way the cork spins */
    sense: 1,
    /** 0 … 1 how far the body folds into the cork */
    fold: 0,
  }
  const toSim = new THREE.Quaternion() // turned on top of the cork to end in the sim's pose
  let mixed = false // the jump has a flip and a spin that both count, so the turn glides
  let turning = false // in a flip, which is its `dip`th
  let dip = 0
  let base = 0 // where the body faced as it began: the axis is level across that, or leans from there
  let asSim = false // it can't come round in time: drawn as the sim has it
  let chosen = false // it is to be a cork
  let twist = 0 // the furthest it has spun: too little for a shifty, and taken back, leaves a plain flip

  const posed = (out: THREE.Quaternion, home: number, cork: number, flipped = flip.at, spun = spin.at) => {
    if (asSim) return simPose(out, home + spun, flipped)
    const way = Math.sign(flipped) || 1
    const lean = lerp(Math.PI / 2, LEAN, cork)
    axis.set(Math.sin(lean), -way * drawn.sense * Math.cos(lean), 0).applyAxisAngle(UP, base)
    // going round a leaning axis turns the body once per flip as well: that counts as part of the spin
    const own = drawn.sense * cork * (Math.abs(flipped) % TAU)
    return out.setFromAxisAngle(axis, -flipped).multiply(turn.setFromAxisAngle(UP, home + spun - own))
  }

  /** At the start of every flip: how it is going to be drawn. The pose is upright then, so nothing of this shows yet. */
  const begin = ({ home, flip: real, left }: Air) => {
    const short = (Math.abs(dip) + 1) * TAU - Math.abs(real) - left * PHYS.flipRate // of a whole flip at touchdown
    const spins = spin.held || spin.letGo !== 0
    asSim = short > PHYS.landFlipTolerance || (short > 0 && !spins)
    // one that only just lands leans the way the sim will have it at touchdown
    base = home
    if (short > 0) base += Math.round(spin.heldOn / Math.PI) * Math.PI
    else if (spin.letGo !== 0) base += spin.at // not for the first touch of a key, which may be taken back
  }

  /** The axis is chosen early in each flip and then stays: a spin added later only twists the body about itself. */
  const lean = ({ home }: Air, into: number, dt: number) => {
    const spins = spin.held || spin.letGo !== 0
    if (into < DECIDE) chosen = spins
    const wanted = chosen && (spins || twist >= PHYS.shiftyMin)
    if (wanted && (drawn.cork === 0 || into < FREE)) drawn.sense = spin.way || drawn.sense
    const apart = posed(from, home, 0).angleTo(posed(to, home, 1))
    drawn.cork = clamp(drawn.cork + ((wanted ? TIP_RATE : -TIP_RATE) * dt) / Math.max(apart, 1e-3), 0, 1)
  }

  /** Before touchdown, turns the body by what the sim's pose will differ from the drawn one there. */
  const meetSim = ({ home, left }: Air, dt: number) => {
    posed(from, home, drawn.cork, flip.letGo, spin.letGo)
    simPose(to, home + spin.letGo, flip.letGo).premultiply(from.invert())
    from.identity().slerp(to, 1 - smoothstep(left, 0, MEET))
    const way = from.angleTo(toSim)
    toSim.rotateTowards(from, left > dt ? Math.max(MEET_RATE * dt, (2 * way * dt) / left) : way)
    drawn.pose.multiply(toSim)
  }

  const step = (air: Air, dt: number) => {
    const both = air.flip !== 0 && air.spin !== 0
    if (dt <= 0 && both) return drawn // paused
    // a brush of the other key, which the sim takes back, leaves a plain flip or spin what it is
    mixed ||= both && spin.letGo !== 0 && flip.letGo !== 0
    spin.step(air.spin, air.left, Math.max(dt, 1e-6), !mixed)
    flip.step(air.flip, air.left, Math.max(dt, 1e-6), !mixed)

    const into = Math.abs(flip.at) % TAU
    const nth = Math.trunc(flip.at / TAU)
    if (Math.abs(air.flip - flip.at) < 1e-3 && Math.min(into, TAU - into) < 1e-3) {
      turning = false
      drawn.cork = 0
    } else if (!turning || nth !== dip) {
      turning = true
      dip = nth
      begin(air)
    }
    twist = Math.max(twist, Math.abs(air.spin))
    lean(air, into, dt)
    posed(drawn.pose, air.home, drawn.cork)
    meetSim(air, dt)

    // folded while lying over, open at both ends; between the two dips of a double it stays folded
    const flips = Math.abs(assistTarget(air.flip, TAU, PHYS.flipCommit, PHYS.flipCommit))
    const between = Math.abs(flip.at) > Math.PI && Math.abs(flip.at) < flips - Math.PI
    drawn.fold = drawn.cork * smoothstep(air.left, ...OPEN) * Math.max(between ? 0.8 : 0, smoothstep(1 - Math.cos(flip.at), 0.15, 1.1))
    drawn.spin = spin.at
    drawn.flip = flip.at
    return drawn
  }

  const land = () => {
    spin.reset()
    flip.reset()
    toSim.identity()
    drawn.spin = drawn.flip = drawn.cork = drawn.fold = twist = 0
    mixed = turning = chosen = asSim = false
  }
  return { step, land }
}
