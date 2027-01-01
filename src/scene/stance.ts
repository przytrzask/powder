import * as THREE from 'three'

import type { Ramp } from '../game/course'
import { ankleRest, bendOf, bootSlope, kickerAt, LEVEL, type Lie, lieOf, type Place, type Surface, surfaceOf } from './footing'
import { ANKLE_Y, LEG_X, type Pose, type Side, SKI_IN_FOOT, type Vec } from './skierRig'

// Fits a pose made for level snow to the snow under the skier: the skis lie along it and the knees soak up the bumps.
// The feet follow the surface exactly, the body follows the feet softly.

const { clamp, damp, smoothstep } = THREE.MathUtils

// Uneven snow would twist the skis apart: each turns only this share of the way from the mean to its own snow...
const OWN_PITCH = 0.5
const MAX_OWN = 0.06 // rad, ...and never further than this
const LEAN = 0.6 // share of a slope the body leans with
const LEAN_ACROSS = 0.15 // sideways it stays nearly upright, with the uphill knee bent
// Most the legs fold to keep a ski out of the snow (body units), on the snow and in the air. Only a grab still held at
// touchdown asks for more: then a ski end dips in until the pose is level again.
const MOST_LIFT = { snow: 0.35, air: 0.15 }
const LEAST_LEG = 0.28 // hips to ankle, folded
const FLEX_RATE = 14 // 1/s: a ski bends and straightens smoothly, however quickly the bumps pass
const LEVEL_TIME = [0.03, 0.35] as const // s before touchdown in which the skis turn to the slope they land on

/** Follows its target exactly, but after a cut glides there from where it was. */
function createGlide(start: number) {
  let last = start
  let offset = 0
  return (target: number, cut: boolean, rate: number, dt: number, least = -Infinity) => {
    offset = Math.max(least, damp(cut ? last - target : offset, 0, rate, dt))
    last = target + offset
    return last
  }
}

const KNEES = {
  rate: 7, // rad/s: bumps passing quicker than this are soaked up, long slopes are not
  damping: 0.8,
  // body units: rough snow bends the knees by `crouch`, and they give and stretch by `swing` around that
  crouch: 0.07,
  swing: 0.11,
  least: -0.2,
  most: 0.05,
}
/** Holds the body steady over feet that go up and down; answers how far the hips move towards (-) or away from the feet. */
function createKnees() {
  let body = 0
  let speed = 0
  let lastFeet: number | null = null
  let size = 0 // of the bumps lately
  return (feet: number, onSnow: boolean, dt: number) => {
    let give = body - (lastFeet ?? feet)
    if (onSnow && lastFeet !== null && dt > 0) {
      const feetSpeed = (feet - lastFeet) / dt
      const steps = Math.ceil(dt * 240)
      const h = dt / steps
      for (let i = 0; i < steps; i++) {
        speed += ((feet - body) * KNEES.rate ** 2 + 2 * KNEES.damping * KNEES.rate * (feetSpeed - speed)) * h
        body += speed * h
      }
      give = body - feet
    } else {
      give = lastFeet === null ? 0 : damp(give, 0, 8, dt)
      body = feet + give
      speed = 0
    }
    lastFeet = feet
    size = damp(size, Math.abs(give) * 1.5, Math.abs(give) > size ? 8 : 1.5, dt)
    // bumps bigger than the legs can take are soaked up in part, evenly: a hard limit would jolt the body
    const share = KNEES.swing / Math.max(KNEES.swing, size)
    return clamp(give * share - KNEES.crouch * Math.min(1, size / KNEES.swing), KNEES.least, KNEES.most)
  }
}

export type Underfoot = Place & {
  airborne: boolean
  /** 1 upright … 0 turned over in a flip, with nothing to line the skis up with */
  upright: number
  /** 0 … 1 a hand holds a ski: turning that to the landing slope could take it out of the arm's reach */
  held: number
  /** seconds until a jump ends, and where */
  landing: { in: number; x: number; z: number } | null
  /** 0 … 1 how hard the snow presses on the skis: a hard carve, a landing */
  load: number
}

const euler = new THREE.Euler()
const turned = new THREE.Quaternion()

/** What each ski lies along now, and how much of that to follow: on the snow all, in the air only close to landing. */
function lies(surface: Surface, at: Underfoot): { left: Lie; right: Lie; share: number } {
  let spot: { x: number; z: number } | null = at
  let share = 1
  if (at.airborne) {
    spot = at.landing
    share = at.landing ? at.upright * (1 - at.held) * (1 - smoothstep(at.landing.in, ...LEVEL_TIME)) : 0
  }
  if (!spot || share <= 0) return { left: LEVEL, right: LEVEL, share: 0 }
  const { x, z } = spot
  const [sin, cos] = [Math.sin(at.yaw) * at.scale, Math.cos(at.yaw) * at.scale]
  const under = (side: number) =>
    lieOf(surface, x + side * cos + SKI_IN_FOOT[2] * sin, z - side * sin + SKI_IN_FOOT[2] * cos, at.yaw, at.scale)
  return { left: under(-LEG_X), right: under(LEG_X), share }
}

const createSki = () => ({ pitch: createGlide(0), ankle: createGlide(ANKLE_Y) })

/** Remembers how the skier stood on the last frame. */
export function createStance() {
  const skis = [createSki(), createSki()] as const
  const rollGlide = createGlide(0)
  const knees = createKnees()
  const body = { pitch: 0, roll: 0, lift: 0 }
  let flex = 0
  let was: { airborne: boolean; ramp: Ramp | null } | null = null

  /** The fitted pose, and how far the skis flex: both alike, and straight in the air. */
  const step = (pose: Pose, at: Underfoot, dt: number): { pose: Pose; flex: number } => {
    const ramp = at.airborne ? null : kickerAt(at.x, at.z)
    const surface = surfaceOf(ramp)
    // taking off, landing or coming onto a kicker from the side changes the surface at once
    const cut = was?.airborne !== at.airborne || was.ramp !== ramp
    was = { airborne: at.airborne, ramp }
    const rate = at.airborne ? 5 : 22

    const { left, right, share } = lies(surface, at)
    flex = damp(flex, at.airborne ? 0 : bendOf(left, right, at.load), FLEX_RATE, dt)
    const pitches = [-Math.atan(bootSlope(left, flex)), -Math.atan(bootSlope(right, flex))] as const
    const mean = (pitches[0] + pitches[1]) / 2
    const roll = rollGlide(Math.atan((left.side + right.side) / 2) * share, cut, rate, dt)

    const fitFoot = (i: Side) => {
      const own = clamp((pitches[i] - mean) * OWN_PITCH, -MAX_OWN, MAX_OWN)
      const [tilt, yaw, edge] = pose.feetTurn[i]
      const turn: Vec = [tilt + skis[i].pitch((mean + own) * share, cut, rate, dt), yaw, edge + roll]
      const [x, y, z] = pose.feet[i]
      let ankle = y
      if (at.upright > 0) {
        const rest = ankleRest(surface, at, pose.feet[i], turned.setFromEuler(euler.set(...turn)), flex)
        ankle = at.airborne ? y + clamp(rest - y, 0, MOST_LIFT.air) * at.upright : Math.min(rest, y + MOST_LIFT.snow)
      }
      // never glides from below: that would be in the snow
      ankle = skis[i].ankle(ankle, cut, 14, dt, 0)
      return { foot: [x, ankle, z] as Vec, turn, lift: ankle - y }
    }
    const feet = [fitFoot(0), fitFoot(1)] as const

    body.lift = damp(body.lift, (feet[0].lift + feet[1].lift) / 2, 25, dt)
    const give = knees(at.y / at.scale + body.lift, !at.airborne, dt)
    const steady = at.airborne ? 4 : 9
    body.pitch = damp(body.pitch, at.airborne ? 0 : mean, steady, dt)
    body.roll = damp(body.roll, at.airborne ? 0 : roll, steady, dt)
    const pitch = body.pitch * LEAN
    const sway = body.roll * LEAN_ACROSS
    const lean = ([x, y, z]: Vec, part: number): Vec => [x + pitch * part, y, z + sway * part]
    const [hipX, hipY, hipZ] = pose.pelvis
    const hips = Math.max(hipY * Math.cos(pitch) + body.lift + give, feet[0].foot[1] + LEAST_LEG, feet[1].foot[1] + LEAST_LEG)
    const [chest, chestYaw, chestRoll] = lean(pose.torsoTurn, 1)
    return {
      flex,
      pose: {
        ...pose,
        feet: [feet[0].foot, feet[1].foot],
        feetTurn: [feet[0].turn, feet[1].turn],
        pelvis: [hipX - hipY * Math.sin(sway), hips, hipZ + hipY * Math.sin(pitch)],
        pelvisTurn: lean(pose.pelvisTurn, 1),
        torsoTurn: [chest + Math.max(0, -give) * 1.6, chestYaw, chestRoll], // folds as the knees give
        headTurn: lean(pose.headTurn, 0.4),
      },
    }
  }
  return { step }
}
