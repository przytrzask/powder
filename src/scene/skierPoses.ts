import * as THREE from 'three'

import type { Skier } from '../game/sim'
import type { GrabKind } from '../game/tricks'
import { ANKLE_Y, type Pair, type Pose, type Side, type Vec } from './skierRig'

// What the skier wants to look like this frame; Skier.tsx springs towards it.

const FEET: Pair<Vec> = [
  [-0.16, ANKLE_Y, 0],
  [0.16, ANKLE_Y, 0],
]
const FLAT: Pair<Vec> = [
  [0, 0, 0],
  [0, 0, 0],
]
const ELBOW: Vec = [0.7, -0.4, -0.7] // out, down and back
const both = <T>(value: T): Pair<T> => [value, value]

type Carry = {
  /** 0 standing … 1.2 knees to the chest; a little below 0 stretches the legs */
  crouch: number
  /** chest pitch on top of what the crouch brings */
  lean: number
  /** both hands from their shoulders: [away from the body, up, forward] */
  hands: Vec
  /** the poles' tilt from vertical (+ trails back) */
  pole: number
}

/** Both feet flat, both hands alike: riding, tucking, jumping, landing. */
function carry({ crouch, lean, hands, pole }: Carry): Pose {
  return {
    // the hips drop and sit back over the heels, the chest leans in to stay balanced
    pelvis: [0, 0.72 - 0.17 * crouch, -0.07 - 0.09 * crouch],
    pelvisTurn: [0.1 + 0.2 * crouch, 0, 0],
    torsoTurn: [0.25 + 0.35 * crouch + lean, 0, 0],
    headTurn: [0.06, 0, 0], // eyes on the slope whatever the chest does
    feet: FEET,
    feetTurn: FLAT,
    hands: both(hands),
    elbows: both(ELBOW),
    poles: both(pole),
  }
}

/** Ready stance: knees soft, elbows bent, hands forward, poles trailing. */
export const READY = carry({ crouch: 0.18, lean: 0.04, hands: [0.1, -0.31, 0.235], pole: 0.85 })

/** Which hand each grab uses and where it holds the right ski, seen from the right ankle. */
export const GRAB_HOLD: Record<GrabKind, { hand: Side; at: Vec }> = {
  safety: { hand: 1, at: [0.128, -0.15, -0.05] }, // outside edge, under the boot
  mute: { hand: 0, at: [0.07, -0.14, 0.32] }, // across the body, in front of the boot
  tail: { hand: 1, at: [0.05, -0.13, -0.62] },
}

// The knees fold under the hips and the chest comes down and over to the hand; the feet stay where the
// skis were, so the skier bends to the skis rather than the skis coming up to the skier.
const GRAB_POSE: Record<GrabKind, Pose> = {
  // same-side hand straight down beside the boot, other arm up for style
  safety: {
    pelvis: [0, 0.53, 0],
    pelvisTurn: [0.1, 0, -0.2],
    torsoTurn: [0.87, -0.12, -0.72],
    headTurn: [0.35, 0.35, -0.2],
    feet: [
      [-0.1, 0.191, 0.16],
      [0.217, 0.229, 0.16],
    ],
    feetTurn: both([0.06, -0.15, 0.19]),
    hands: both([0.5, 0.16, 0.09]),
    elbows: [
      [0.1, -1, -0.4],
      [1, 0.25, -0.5],
    ],
    poles: [0.6, 1.4],
  },
  // far hand across the body, tips crossed over towards it, the other arm flung up and back
  mute: {
    pelvis: [0, 0.51, 0],
    pelvisTurn: [-0.2, 0, 0],
    torsoTurn: [1.29, 0.65, -0.2],
    headTurn: [0.4, 0.45, -0.1],
    feet: [
      [-0.133, 0.2, 0.23],
      [0.167, 0.2, 0.23],
    ],
    feetTurn: both([-0.15, -0.32, -0.05]),
    hands: both([0.44, 0.24, -0.18]),
    elbows: [
      [0.9, 0.1, 0.3],
      [0.1, -1, -0.2],
    ],
    poles: [1.4, 0.6],
  },
  // tails kicked up behind, hand back to the tail, the other arm out in front
  tail: {
    pelvis: [0, 0.57, 0],
    pelvisTurn: [0.13, 0, -0.11],
    torsoTurn: [0.07, 0.55, -0.41],
    headTurn: [0.25, 0.8, -0.1],
    feet: [
      [-0.189, 0.229, -0.1],
      [0.128, 0.184, -0.1],
    ],
    feetTurn: both([0.87, -0.05, -0.13]),
    hands: both([0.42, 0.18, 0.27]),
    elbows: [
      [0.1, -1, -0.1],
      [0.8, 0.2, -0.6],
    ],
    poles: [0.9, 0.3],
  },
}

/** Face down in the snow, arms and legs loose. Body frame: + forward is into the snow. */
export const CRASH_POSE: Pose = {
  pelvis: [0, 0.72, 0],
  pelvisTurn: [0, 0, 0.08],
  torsoTurn: [0.05, 0.1, -0.12],
  headTurn: [-0.25, 0.7, 0.1], // cheek to the snow
  feet: [
    [-0.27, 0.25, -0.07],
    [0.26, 0.36, -0.2],
  ],
  feetTurn: [
    [0.35, -0.3, -0.1],
    [0.8, 0.35, 0.1],
  ],
  hands: [
    [0.42, 0.2, 0.04],
    [0.3, 0.4, 0.04],
  ],
  elbows: [
    [0.3, -1, 0],
    [1, -0.2, 0],
  ],
  poles: [1, 1],
}

/** How the body is turning in the air this frame. */
export type Motion = {
  spinVel: number
  /** 0 … 1 while a flip turns over */
  tuck: number
  /** which way it flips: 1 back, -1 front */
  flipDir: number
}

const { clamp, lerp } = THREE.MathUtils

function airPose(s: Skier, { spinVel, tuck, flipDir }: Motion): Pose {
  // Flips pull into a tuck (knees to the chest, hands on the shins) and open up again to spot the landing.
  // Spins: arms a little wider for balance.
  const wide = 0.08 * clamp(Math.abs(spinVel) / 9, 0, 1)
  const pose = carry({
    crouch: 0.45 + 0.75 * tuck,
    lean: 0.05 + 0.15 * tuck,
    hands: [lerp(0.28 + wide, 0.02, tuck), -0.25 - 0.08 * tuck, 0.25 + 0.05 * tuck],
    pole: 1.1,
  })
  const [chest] = pose.torsoTurn
  // the head goes over first in a flip; on the way down it looks for the landing
  const flipping = flipDir > 0 ? chest - 0.75 : chest + 0.45
  const pitch = lerp(s.vy < 0 ? 0.4 : 0.1, flipping, tuck)
  return {
    ...pose,
    // the shoulders lead the hips into a spin and the head leads the shoulders
    torsoTurn: [chest, clamp(spinVel * 0.05, -0.45, 0.45), 0],
    headTurn: [pitch, clamp(spinVel * 0.12, -1.1, 1.1), 0],
  }
}

/** A grab; if the skier spins as well, the head turns from the ski to lead the spin. */
function grabPose(kind: GrabKind, { spinVel }: Motion): Pose {
  const pose = GRAB_POSE[kind]
  const [pitch, yaw, roll] = pose.headTurn
  const [, chest] = pose.torsoTurn
  const lead = chest + 0.85 * Math.sign(spinVel)
  return { ...pose, headTurn: [pitch, lerp(yaw, lead, clamp(Math.abs(spinVel) / 6, 0, 1)), roll] }
}

/** Seconds left of the moves that play once: legs snapping straight on takeoff, knees soaking up a landing. */
type Moves = { takeoff: number; landing: number }

export function poseTarget(s: Skier, { takeoff, landing }: Moves, motion: Motion): Pose {
  if (takeoff > 0) return carry({ crouch: -0.17, lean: -0.15, hands: [0.2, 0.08, 0.45], pole: 0.6 }) // full extension, arms drive up
  if (landing > 0) return carry({ crouch: 1, lean: 0.05, hands: [0.28, -0.25, 0.3], pole: 1.2 })
  if (s.grabbing) return grabPose(s.grabbing, motion)
  // Space held: sink lower as the pop loads, arms wind back ready to swing
  if (!s.airborne && s.pop > 0) return carry({ crouch: 0.25 + 0.7 * s.pop, lean: 0, hands: [0.15, -0.38, 0.2 - 0.45 * s.pop], pole: 1.25 })
  if (s.tuck) return carry({ crouch: 0.85, lean: 0.4, hands: [-0.12, -0.14, 0.33], pole: 1.5 }) // aero tuck: chest low, fists by the chin
  if (s.airborne) return airPose(s, motion)
  return { ...READY, poles: both(0.85 + 0.3 * Math.min(1, s.speed / 18)) } // tips drag lower the faster it goes
}
