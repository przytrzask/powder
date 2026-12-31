import * as THREE from 'three'

// The skier's skeleton, shared by every model: joints and limb lengths match art/lowpoly.py.
// Poses say where the pelvis, feet, hands and head go; the knees and elbows are worked out here, so
// the boots can't leave the legs and a hand put on a ski stays on it.
// "Body frame": metres before SCALE, y up, +z out of the toes, feet at the origin when standing.
// Pairs are [left (-x), right (+x)].

export const ANKLE_Y = 0.2
export const SKI_IN_FOOT = [0, -0.16, 0.1] as const // the ski's centre, seen from the ankle
const SHIN = 0.27
const THIGH = 0.29
const UPPER_ARM = 0.28
const FOREARM = 0.32 // elbow to grip
export const LEG_X = 0.16
const WAIST = 0.04 // above the hip joints
const NECK = 0.64 // above the waist
const SHOULDER = [0.33, 0.48] as const // out from and above the waist
export const POLE_HALF = 0.53 // grip to the pole's centre (its mesh origin)
const SKI_HALF_WIDTH = 0.065
const SKI_BASE = 0.1825 // ankle to the bottom of the ski
const MAX_STRETCH = 0.995 // a limb never locks dead straight

export const SIDES = [0, 1] as const
export type Side = (typeof SIDES)[number]
export type Vec = readonly [x: number, y: number, z: number]
export type Pair<T> = readonly [left: T, right: T]
const out = (side: Side) => (side === 0 ? -1 : 1)

/** Angles are [pitch (+ forward), yaw (+ towards +x), roll (+ towards -x)], applied yaw-in-pitch like THREE's XYZ. */
export type Pose = {
  pelvis: Vec
  pelvisTurn: Vec
  /** torso and head turn against the body frame, not against what they sit on */
  torsoTurn: Vec
  headTurn: Vec
  /** ankles, and how each boot is turned; the ski goes with it */
  feet: Pair<Vec>
  feetTurn: Pair<Vec>
  /** hands from their shoulder: [away from the body, up, forward], turned with the chest's yaw */
  hands: Pair<Vec>
  /** which way each elbow points: [away from the body, up, forward] */
  elbows: Pair<Vec>
  /** each pole's tilt from vertical (+ tips back) */
  poles: Pair<number>
}

/** A hand holding on to the right ski: `at` is the grip's place seen from the right ankle, `amount` 0 free … 1 on the ski. */
export type Hold = { at: Vec; amount: number }

/** The drawn parts: objects in the body frame, each with its origin at its joint. */
export type Joints = Record<'pelvis' | 'torso' | 'head', THREE.Object3D> &
  Record<'thighs' | 'shins' | 'feet' | 'upperArms' | 'forearms' | 'poles', [THREE.Object3D, THREE.Object3D]>

const euler = new THREE.Euler()
const turn = (object: THREE.Object3D, [x, y, z]: Vec) => object.quaternion.setFromEuler(euler.set(x, y, z))

const basis = new THREE.Matrix4()
const xAxis = new THREE.Vector3()
const yAxis = new THREE.Vector3()
const zAxis = new THREE.Vector3()
/** Hangs a part from `top` so its -y runs to `bottom` and its front (+z) faces `front` as nearly as it can. */
function hang(part: THREE.Object3D, top: THREE.Vector3, bottom: THREE.Vector3, front: THREE.Vector3) {
  yAxis.subVectors(top, bottom).normalize()
  xAxis.crossVectors(yAxis, front).normalize()
  zAxis.crossVectors(xAxis, yAxis)
  part.position.copy(top)
  part.quaternion.setFromRotationMatrix(basis.makeBasis(xAxis, yAxis, zAxis))
}

const along = new THREE.Vector3()
const aim = new THREE.Vector3()
const bend = new THREE.Vector3()
/**
 * Two-bone limb from `from` towards `to`, its middle joint pointing `towards`. Moves `to` in if it's
 * out of reach, writes the joint, and leaves the bend direction (square to the limb) in `bend`.
 */
function reach(from: THREE.Vector3, to: THREE.Vector3, upper: number, lower: number, towards: THREE.Vector3, joint: THREE.Vector3) {
  along.subVectors(to, from)
  const length = Math.min(along.length(), (upper + lower) * MAX_STRETCH)
  along.normalize()
  to.copy(from).addScaledVector(along, length)
  const down = (upper * upper - lower * lower + length * length) / (2 * length)
  bend.copy(towards).addScaledVector(along, -towards.dot(along)).normalize()
  joint
    .copy(from)
    .addScaledVector(along, down)
    .addScaledVector(bend, Math.sqrt(Math.max(0, upper * upper - down * down)))
}

/** Which way an arm ran and its elbow pointed when last drawn. */
export type Elbow = { along: THREE.Vector3; bend: THREE.Vector3 }
export const createElbows = (): Pair<Elbow> => [
  { along: new THREE.Vector3(), bend: new THREE.Vector3() },
  { along: new THREE.Vector3(), bend: new THREE.Vector3() },
]
const ELBOW_RATE = 14 // rad/s
const swing = new THREE.Quaternion()
const across = new THREE.Vector3()
/**
 * Where an elbow should point now, written to `aim`: it swings along with the arm and turns towards
 * `aim` at a limited rate. Aiming alone would flip the elbow over whenever the arm swings past its aim.
 */
function steadyElbow({ along: was, bend: elbow }: Elbow, from: THREE.Vector3, to: THREE.Vector3, dt: number) {
  along.subVectors(to, from).normalize()
  aim.addScaledVector(along, -aim.dot(along)).normalize()
  if (was.lengthSq() > 0) {
    elbow.applyQuaternion(swing.setFromUnitVectors(was, along))
    const angle = Math.atan2(across.crossVectors(elbow, aim).dot(along), elbow.dot(aim))
    elbow.applyAxisAngle(along, THREE.MathUtils.clamp(angle, -ELBOW_RATE * dt, ELBOW_RATE * dt)).normalize()
  } else elbow.copy(aim)
  was.copy(along)
  aim.copy(elbow)
}

const hips = [new THREE.Vector3(), new THREE.Vector3()] as const
const hand = new THREE.Vector3()
const held = new THREE.Vector3()
const shoulder = new THREE.Vector3()
const middle = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)

/** Moves the drawn parts into a pose, `dt` seconds after the last one. */
export function applyPose(joints: Joints, pose: Pose, holds: Pair<Hold>, arms: Pair<Elbow>, dt: number) {
  const { pelvis, torso, head } = joints
  turn(pelvis, pose.pelvisTurn)
  pelvis.position.set(...pose.pelvis)
  for (const i of SIDES) {
    const foot = joints.feet[i]
    foot.position.set(...pose.feet[i])
    turn(foot, pose.feetTurn[i])
  }
  // the feet stay where they are: a pelvis too far from them for the legs comes down instead
  const leg = (THIGH + SHIN) * MAX_STRETCH
  let drop = 0
  for (const i of SIDES) {
    const hip = hips[i]
      .set(LEG_X * out(i), 0, 0)
      .applyQuaternion(pelvis.quaternion)
      .add(pelvis.position)
    const ankle = joints.feet[i].position
    const apart = Math.hypot(hip.x - ankle.x, hip.z - ankle.z)
    drop = Math.max(drop, hip.y - ankle.y - Math.sqrt(Math.max(0, leg * leg - apart * apart)))
  }
  pelvis.position.y -= drop
  for (const i of SIDES) {
    const hip = hips[i]
    hip.y -= drop
    const foot = joints.feet[i]
    aim.set(0, 0, 1).applyQuaternion(foot.quaternion)
    reach(hip, held.copy(foot.position), THIGH, SHIN, aim, middle)
    hang(joints.thighs[i], hip, middle, bend)
    hang(joints.shins[i], middle, held, bend)
  }

  torso.position.set(0, WAIST, 0).applyQuaternion(pelvis.quaternion).add(pelvis.position)
  turn(torso, pose.torsoTurn)
  head.position.set(0, NECK, 0).applyQuaternion(torso.quaternion).add(torso.position)
  turn(head, pose.headTurn)

  const [, chestYaw] = pose.torsoTurn
  for (const i of SIDES) {
    shoulder
      .set(SHOULDER[0] * out(i), SHOULDER[1], 0)
      .applyQuaternion(torso.quaternion)
      .add(torso.position)
    const [away, up, forward] = pose.hands[i]
    hand
      .set(away * out(i), up, forward)
      .applyAxisAngle(UP, chestYaw)
      .add(shoulder)
    const hold = holds[i]
    if (hold.amount > 0) {
      const [, foot] = joints.feet
      held
        .set(...hold.at)
        .applyQuaternion(foot.quaternion)
        .add(foot.position)
      hand.lerp(held, hold.amount)
    }
    const [elbowAway, elbowUp, elbowForward] = pose.elbows[i]
    aim.set(elbowAway * out(i), elbowUp, elbowForward)
    steadyElbow(arms[i], shoulder, hand, dt)
    reach(shoulder, hand, UPPER_ARM, FOREARM, aim, middle)
    bend.negate() // the inside of the elbow is the front of the arm
    hang(joints.upperArms[i], shoulder, middle, bend)
    hang(joints.forearms[i], middle, hand, bend)
    joints.poles[i].position.copy(hand)
    joints.poles[i].rotation.set(pose.poles[i], 0, 0.08 * out(i))
  }
}

const add = (a: Vec, x: number, y: number, z: number): Vec => [a[0] + x, a[1] + y, a[2] + z]

/**
 * Leans a pose into a turn by `angle` (+ towards +x): both skis stay on the snow and roll onto their
 * edges while the hips move inside, which stretches the outside leg and bends the inside knee. The
 * chest and head stay more upright than the legs. `amount` is how hard the carve is, 0 … 1.
 */
export function leanInto(pose: Pose, angle: number, amount: number): Pose {
  const [x, y, z] = pose.pelvis
  const foot = (i: Side): Vec => {
    const inside = out(i) * angle > 0
    // the ski rolls onto its lower edge, then sits back on the snow, inside foot a little ahead
    const rise = SKI_BASE * (Math.cos(angle) - 1) + SKI_HALF_WIDTH * Math.sin(Math.abs(angle))
    return add(pose.feet[i], 0, rise, (inside ? 0.07 : -0.06) * amount)
  }
  const roll = (t: Vec, share: number): Vec => add(t, 0, 0, -angle * share)
  return {
    ...pose,
    pelvis: [x + y * Math.sin(angle) * 0.92, y * Math.cos(angle) - 0.03 * amount, z],
    pelvisTurn: roll(pose.pelvisTurn, 0.95),
    torsoTurn: roll(pose.torsoTurn, 0.3),
    headTurn: roll(pose.headTurn, 0.1),
    feet: [foot(0), foot(1)],
    feetTurn: [roll(pose.feetTurn[0], 1), roll(pose.feetTurn[1], 1)],
  }
}
