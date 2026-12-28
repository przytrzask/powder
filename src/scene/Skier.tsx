import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'

import { PHYS } from '../game/config'
import { runtime } from '../game/runtime'
import type { Skier as SkierState } from '../game/sim'
import { CHARACTERS, type CharacterId, useGame } from '../game/store'
import { terrainHeight } from '../game/terrain'
import type { GrabKind } from '../game/tricks'

// Built in Blender by art/skier*.py: one mesh per animated part, origins at the joints,
// flat colours baked into vertex colours so a single material covers the whole skier.
// Every character shares the same parts and joints, so they swap freely.
const modelUrl = (character: CharacterId) => `${import.meta.env.BASE_URL}models/${character}.glb`
const SCALE = 1.7
// The pole's grip sits in the glove (arm frame); the pole hangs from it and swings around it.
const GRIP = [0, -0.508, -0.04] as const
const POLE_HALF = 0.53 // grip to the pole's centre (its mesh origin)
// waist joint: top of Legs, origin of Torso — matches HIP_Y in art/lowpoly.py
const ANKLE_Y = 0.2
const KNEE_Y = 0.47
const HIP_Y = 0.8
const SHOULDER_Y = 1.28 - HIP_Y // shoulder height in the Torso's own (hip-relative) frame

function useSkierModel() {
  const character = useGame((s) => s.character)
  const { nodes } = useGLTF(modelUrl(character))
  // a model missing one of the rig's parts throws here; SkierModelBoundary then draws the fallback skier
  const geometry = (name: string) => {
    const node = nodes[name]
    if (node instanceof THREE.Mesh && node.geometry instanceof THREE.BufferGeometry) return node.geometry
    throw new TypeError(`Skier model "${character}" has no mesh named ${name}`)
  }
  const material = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.7 }), [])
  return {
    boots: geometry('Boots'),
    shins: geometry('Shins'),
    thighs: geometry('Thighs'),
    torso: geometry('Torso'),
    arm: geometry('ArmL'),
    ski: geometry('SkiL'),
    pole: geometry('PoleL'),
    material,
  }
}

const { damp } = THREE.MathUtils
const smooth = (t: number) => THREE.MathUtils.smoothstep(t, 0, 1)
/** Wrap to [-π, π) so rotations always ease the short way round (no unwinding after a 360). */
const wrap = (a: number) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI
/** Damp an angle toward a target along the shortest arc. */
const dampAngle = (current: number, target: number, lambda: number, dt: number) => target + damp(wrap(current - target), 0, lambda, dt)

/** 0 → 1 fall over, hold while sliding, 1 → 0 get back up. */
function lieAmount(p: number) {
  if (p < 0.12) return smooth(p / 0.12)
  if (p > 0.8) return 1 - smooth((p - 0.8) / 0.2)
  return 1
}

/** A stiff, slightly underdamped spring: gets to its target in ~0.08s with a small overshoot. */
type Spring = { x: number; v: number }
const spring = (): Spring => ({ x: 0, v: 0 })
function stepSpring(sp: Spring, target: number, stiffness: number, damping: number, dt: number) {
  const n = Math.ceil(dt * 240) // small substeps keep it stable at low frame rates
  const h = dt / n
  for (let i = 0; i < n; i++) {
    sp.v += ((target - sp.x) * stiffness - sp.v * damping) * h
    sp.x += sp.v * h
  }
  return sp.x
}

// How the joints share a crouch of 1: shins tip forward (knees out over the toes), thighs fold
// back twice as much (hips drop and sit back over the heels), torso leans in to stay balanced.
const SHIN_PER_CROUCH = 0.7
const THIGH_PER_CROUCH = -1.6
const HIP_PER_CROUCH = 1.25
/** how far the torso pitches forward per crouch, once the three joints are added up */
const TORSO_PER_CROUCH = SHIN_PER_CROUCH + THIGH_PER_CROUCH + HIP_PER_CROUCH

const TAKEOFF_TIME = 0.14 // legs snap straight and arms swing up right after the pop
const LANDING_TIME = 0.2 // knees soak up the landing
const PLANT_TIME = 0.38 // a pole plant: reach, tap, swing back
const MAX_INCLINE = 0.55 // rad, leaning into a hard carve

/**
 * One frame's target pose. Arms: x swing (+ back, - forward), out (+ away from the body, - across it),
 * both per side [left (-x), right (+x)]; pole: its tilt from vertical in the torso's frame (+ tips back).
 * twist: upper body yaw against the legs; roll: whole body tipped sideways (grabs read from above).
 */
type Target = {
  crouch: number
  lean: number
  /** a pose the crouch can't make (knees above the hips, for grabs): shin and torso tilt, knee bend */
  legs?: Legs
  armX: [number, number]
  armOut: [number, number]
  pole: [number, number]
  twist: number
  roll: number
  /** skis and boots together, pivoting at the ankle: lift raises them toward the hands */
  ski: { lift: number; x: number; z: number; yaw: number }
}

type Legs = { shin: number; thigh: number; torso: number }

const FLAT_SKIS = { lift: 0, x: 0, z: 0, yaw: 0 }

// Grab poses are solved so the glove lands on the ski (forward kinematics over this rig's joints):
// knees pulled up above the hips, chest fairly upright, skis tweaked (and lifted, boots with them) into the hand.
function grabTarget(kind: GrabKind): Target {
  switch (kind) {
    case 'safety':
      // right hand straight down to the outside edge of the right ski, under the boot; left arm out for style
      return {
        crouch: 1.2,
        lean: 0,
        legs: { shin: 0.9, thigh: -2.7, torso: 0.28 },
        armX: [-0.6, -0.2],
        armOut: [1.2, -0.23],
        pole: [1, 1.2],
        twist: -0.15,
        roll: 0.3,
        ski: { lift: 0.24, x: 0.1, z: -0.3, yaw: 0 },
      }
    case 'mute':
      // left hand across the body to the outside of the right ski, in front of the boot;
      // tips crossed over towards it, right arm flung up and back
      return {
        crouch: 1.2,
        lean: 0,
        legs: { shin: 1.1, thigh: -2.7, torso: 0.67 },
        armX: [-0.58, 0.5],
        armOut: [0.02, 1.35],
        pole: [1.4, 0.7],
        twist: 0.6,
        roll: 0.4,
        ski: { lift: 0.18, x: 0.25, z: -0.4, yaw: -0.8 },
      }
    case 'tail':
      // tails kicked up behind, right hand reaches back to the tail; left arm out front
      return {
        crouch: 1.2,
        lean: 0,
        legs: { shin: 1.2, thigh: -2.7, torso: 0.15 },
        armX: [-0.5, 0.67],
        armOut: [1.3, 0.15],
        pole: [0.9, 0.2],
        twist: 0.6,
        roll: 0.4,
        ski: { lift: 0, x: 0.7, z: -0.3, yaw: 0 },
      }
    default:
      return kind satisfies never
  }
}

/** Hands forward and wide, poles trailing low behind: a relaxed freeride carry. */
function carry(crouch: number, lean: number, armX: number, armOut: number, poleTilt: number, rest: Partial<Target> = {}): Target {
  // pole tilt is wanted relative to the snow, so undo the torso pitch and the arm swing
  const pole = poleTilt - (TORSO_PER_CROUCH * crouch + lean) - armX
  return { crouch, lean, armX: [armX, armX], armOut: [armOut, armOut], pole: [pole, pole], twist: 0, roll: 0, ski: FLAT_SKIS, ...rest }
}

/** Rotation speeds of the body this frame, for animating the spins and flips. */
type Motion = { spinVel: number; flipVel: number; tuck: number }

function poseTarget(s: SkierState, takeoff: number, landing: number, motion: Motion): Target {
  const poleTrail = 1 + 0.35 * Math.min(1, s.speed / 18) // faster → tips drag lower
  if (takeoff > 0) return carry(-0.05, -0.08, -1.1, 0.35, 0.6) // full extension, arms drive up
  if (landing > 0) return carry(1, 0.2, -0.65, 0.5, 1.2)
  if (s.grabbing) return grabTarget(s.grabbing)
  if (!s.airborne && s.pop > 0) {
    // Space held: sink lower as the pop loads, arms wind back ready to swing
    return carry(0.25 + 0.7 * s.pop, -0.1 * s.pop, 0.2 + 0.4 * s.pop, 0.3, 1.25)
  }
  if (s.tuck) return carry(0.85, 0.45, -0.95, 0.05, 1.5) // aero tuck: chest low, fists by the chin, poles tucked under the arms
  if (s.airborne) {
    const { tuck } = motion
    // Flips pull into a tuck (knees to the chest, hands on the shins) and open up again to spot the landing.
    const base = carry(0.45 + 0.75 * tuck, 0.05 + 0.25 * tuck, -0.45 - 0.55 * tuck, 0.5 - 0.6 * tuck, 1.1 - 0.3 * tuck)
    // Spins: the shoulders lead the hips into the rotation, arms a little wider for balance.
    base.twist = THREE.MathUtils.clamp(motion.spinVel * 0.05, -0.45, 0.45)
    return base
  }
  return carry(0.18, 0.04, -0.42, 0.3, poleTrail) // ready stance: knees soft, hands forward
}

/** `restX` is the x rotation at which the piece lies flat (poles are upright cylinders). */
type Loose = { mesh: THREE.Object3D; vel: THREE.Vector3; spin: THREE.Vector3; restX: number }

/** Skis and poles that fly off in a wipeout ("yard sale") and lie in the snow until you get up. */
function launchGear(gear: THREE.Group, loose: Loose[], from: THREE.Vector3, heading: number, speed: number) {
  gear.visible = true
  const fx = Math.sin(heading)
  const fz = Math.cos(heading)
  for (const [i, l] of loose.entries()) {
    const side = i % 2 ? 1 : -1
    l.mesh.position.copy(from)
    l.mesh.position.y += 1
    l.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3)
    l.vel.set(
      fx * speed * 0.7 + side * (2 + Math.random() * 3) * fz,
      4 + Math.random() * 4,
      fz * speed * 0.7 - side * (2 + Math.random() * 3) * fx,
    )
    l.spin.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16)
  }
}

function updateGear(loose: Loose[], dt: number) {
  for (const l of loose) {
    const p = l.mesh.position
    l.vel.y -= 18 * dt
    p.addScaledVector(l.vel, dt)
    const ground = terrainHeight(p.x, p.z) + 0.05
    if (p.y <= ground) {
      // hit the snow: stop bouncing, slide to a halt and settle flat
      p.y = ground
      l.vel.y = Math.abs(l.vel.y) > 3 ? Math.abs(l.vel.y) * 0.25 : 0
      l.vel.x *= 1 - Math.min(1, dt * 4)
      l.vel.z *= 1 - Math.min(1, dt * 4)
      l.spin.multiplyScalar(1 - Math.min(1, dt * 6))
      l.mesh.rotation.x = damp(l.mesh.rotation.x, l.restX, 8, dt)
      l.mesh.rotation.z = damp(l.mesh.rotation.z, 0, 8, dt)
    }
    l.mesh.rotation.x += l.spin.x * dt
    l.mesh.rotation.y += l.spin.y * dt
    l.mesh.rotation.z += l.spin.z * dt
  }
}

type Springs = Record<
  'crouch' | 'lean' | 'armXL' | 'armXR' | 'armOutL' | 'armOutR' | 'poleL' | 'poleR' | 'twist' | 'incline' | 'angulate' | 'tuck' | 'fold',
  Spring
>
const springs = (): Springs => ({
  crouch: spring(),
  lean: spring(),
  armXL: spring(),
  armXR: spring(),
  armOutL: spring(),
  armOutR: spring(),
  poleL: spring(),
  poleR: spring(),
  twist: spring(),
  incline: spring(),
  angulate: spring(),
  tuck: spring(),
  fold: spring(),
})

export function Skier() {
  const model = useSkierModel()
  const root = useRef<THREE.Group>(null!)
  const incline = useRef<THREE.Group>(null!) // banks the whole skier onto the edges, around the feet
  const pivot = useRef<THREE.Group>(null!) // flips/falls rotate around the body's centre
  const body = useRef<THREE.Group>(null!) // hangs the body below the pivot
  const shins = useRef<THREE.Group>(null!) // pivot at the ankle
  const thighs = useRef<THREE.Group>(null!) // pivot at the knee
  const hip = useRef<THREE.Group>(null!) // pivot at the waist, carries torso and arms
  const armL = useRef<THREE.Group>(null!)
  const armR = useRef<THREE.Group>(null!)
  const feet = useRef<THREE.Group>(null!) // skis and boots, pivot at the ankle
  const skis = useRef<THREE.Group>(null!) // just the pair of skis, hidden while they fly off in a crash
  const poles = useRef<THREE.Group[]>([]) // pivot at the grip
  const gear = useRef<THREE.Group>(null!)
  const loose = useRef<Loose[]>([])
  const yaw = useRef(0)
  const crashYaw = useRef(0)
  const wasCrashed = useRef(false)
  const pose = useRef({
    sp: springs(),
    legs: { shin: 0, thigh: 0, torso: 0 },
    takeoff: 0,
    landing: 0,
    plant: [0, 0] as [number, number],
    turnSide: 0,
    calm: 0,
  })
  // last frame's angles, for turn, spin and flip speeds
  const last = useRef({ heading: 0, yaw: 0, flip: 0, turnRate: 0, spinVel: 0, flipVel: 0 })

  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 20)
    const s = runtime.sim.skier
    // where to draw: blended between the last two sim steps (GameLoop updates it first each frame)
    const at = runtime.pose
    const ground = terrainHeight(at.x, at.z)
    const crashed = s.crashT > 0
    const ps = pose.current
    const { sp } = ps

    // how fast the heading, spin and flip are turning (smoothed: frames without a sim step read 0)
    const lt = last.current
    if (dt > 0) {
      lt.turnRate = damp(lt.turnRate, wrap(at.heading - lt.heading) / dt, 12, dt)
      lt.spinVel = damp(lt.spinVel, s.airborne ? wrap(at.yaw - lt.yaw) / dt : 0, 14, dt)
      lt.flipVel = damp(lt.flipVel, s.airborne ? wrap(at.flip - lt.flip) / dt : 0, 14, dt)
    }
    lt.heading = at.heading
    lt.yaw = at.yaw
    lt.flip = at.flip

    if (crashed && !wasCrashed.current) {
      crashYaw.current = 0
      launchGear(gear.current, loose.current, root.current.position, s.heading, Math.max(s.speed, 4))
    }
    if (!crashed && wasCrashed.current) {
      gear.current.visible = false
    }
    wasCrashed.current = crashed
    skis.current.visible = !crashed
    for (const p of poles.current) p.visible = !crashed
    if (gear.current.visible) updateGear(loose.current, dt)

    // blink while invulnerable after getting up
    root.current.visible = s.recoverT <= 0 || Math.floor(s.recoverT * 10) % 2 === 0

    if (crashed) {
      const p = 1 - s.crashT / PHYS.crashDuration
      const lie = lieAmount(p)
      // impact hop, then face-plant and slide spinning like a starfish
      const hop = p < 0.2 ? Math.sin((p / 0.2) * Math.PI) * 0.7 : 0
      root.current.position.set(at.x, ground + hop, at.z)
      crashYaw.current += s.tumbleDir * 10 * (1 - p) ** 2 * dt
      yaw.current = at.heading + crashYaw.current
      root.current.rotation.y = yaw.current
      incline.current.rotation.z = incline.current.position.y = 0
      pivot.current.rotation.set(lie * Math.PI * 0.47, 0, 0)
      pivot.current.position.y = 0.8 - 0.55 * lie
      body.current.position.y = -0.8
      shins.current.rotation.set(0, 0, 0)
      thighs.current.rotation.set(0, 0, 0)
      hip.current.rotation.set(0, 0, 0)
      // the boots stay on in a crash, back under the legs even if it cut a grab short
      feet.current.position.y = ANKLE_Y
      feet.current.rotation.set(0, 0, 0)
      for (const k of Object.values(sp)) k.x = k.v = 0
      ps.takeoff = ps.landing = runtime.takeoff = runtime.landing = 0
      ps.plant = [0, 0]
      armL.current.rotation.set(-0.4 * lie, 0, -1.4 * lie)
      armR.current.rotation.set(-0.4 * lie, 0, 1.4 * lie)
      return
    }

    root.current.position.set(at.x, ground + at.y, at.z)
    yaw.current = s.airborne ? at.yaw : dampAngle(yaw.current, at.yaw, 18, dt)
    root.current.rotation.y = yaw.current
    // +1 riding forwards, -1 switch: flips which local side is the inside of the turn
    const facing = Math.cos(yaw.current - at.heading) >= 0 ? 1 : -1

    // --- Carving: bank into the turn (centripetal lean from speed × turn rate), keep the upper body
    // quieter than the legs (angulation), and turn the shoulders to face down the fall line.
    const grounded = !s.airborne
    const turnRate = grounded ? lt.turnRate : 0
    const bank = grounded ? THREE.MathUtils.clamp(Math.atan2(s.speed * turnRate, 9.8) * 0.8, -MAX_INCLINE, MAX_INCLINE) : 0
    const inclineAngle = stepSpring(sp.incline, bank, 160, 22, dt)
    incline.current.rotation.z = -inclineAngle * facing
    incline.current.position.y = Math.abs(Math.sin(inclineAngle)) * 0.08 // keep the downhill edge out of the snow
    const angulate = stepSpring(sp.angulate, inclineAngle, 120, 20, dt)
    const carveLoad = Math.abs(inclineAngle) / MAX_INCLINE // 0 flat … 1 hard carve

    // Pole plant: starting a turn (or switching direction), the inside hand taps the pole by the boot.
    const side = Math.abs(turnRate) > 0.9 ? Math.sign(turnRate) : 0
    ps.calm = side === 0 ? ps.calm + dt : 0
    if (grounded && !s.tuck && s.speed > 4 && side !== 0 && (side !== ps.turnSide || ps.calm > 0.6)) {
      const inside: 0 | 1 = side * facing > 0 ? 1 : 0
      if (ps.plant[inside] <= 0) ps.plant[inside] = PLANT_TIME
    }
    if (side !== 0) ps.turnSide = side
    ps.plant[0] = Math.max(0, ps.plant[0] - dt)
    ps.plant[1] = Math.max(0, ps.plant[1] - dt)

    // --- Air: tuck while the flip turns over; the body opens up as the rotation slows to land.
    const flipping = THREE.MathUtils.clamp((Math.abs(lt.flipVel) - 2) / 5, 0, 1)
    const tuck = stepSpring(sp.tuck, s.airborne ? flipping : 0, 220, 24, dt)

    if (runtime.takeoff) ps.takeoff = TAKEOFF_TIME
    if (runtime.landing) ps.landing = LANDING_TIME
    runtime.takeoff = runtime.landing = 0
    ps.takeoff = Math.max(0, ps.takeoff - dt)
    ps.landing = Math.max(0, ps.landing - dt)
    const target = poseTarget(s, ps.takeoff, ps.landing, { spinVel: lt.spinVel, flipVel: lt.flipVel, tuck })

    if (grounded && ps.takeoff <= 0 && ps.landing <= 0 && s.pop <= 0) {
      // sink into the carve and rise between turns (unweighting), shoulders square to the fall line
      target.crouch += 0.45 * carveLoad
      target.twist = THREE.MathUtils.clamp(-wrap(yaw.current - (facing > 0 ? 0 : Math.PI)) * 0.45, -0.55, 0.55)
      // inside hand drives forward through the turn, outside hand drops back a little
      const inside: 0 | 1 = side * facing > 0 ? 1 : 0
      if (side !== 0 && !s.tuck) {
        target.armX[inside] -= 0.25 * carveLoad
        const outside = inside === 1 ? 0 : 1
        target.armX[outside] += 0.2 * carveLoad
        target.pole[outside] -= 0.2 * carveLoad
      }
      for (const i of [0, 1] as const) {
        if (ps.plant[i] <= 0) continue
        // reach forward and swing the tip down to the snow beside the boot, then let it trail again
        const reach = Math.sin((1 - ps.plant[i] / PLANT_TIME) * Math.PI)
        target.armX[i] -= 0.45 * reach
        target.armOut[i] -= 0.1 * reach
        const poleDown = 0.15 - (TORSO_PER_CROUCH * target.crouch + target.lean) - target.armX[i]
        target.pole[i] += (poleDown - target.pole[i]) * reach
      }
    }

    // --- Legs: ankle, knee and hip share one crouch so the hips drop over the feet (a real knee
    // bend, not a squash). Springs make the release snap: hold Space and the skier sinks, let go
    // and the legs fire straight with the arms swinging up, then fold into the air stance.
    const snap = ps.takeoff > 0 ? 1400 : 700 // stiffer on the pop so the release is instant
    const crouch = stepSpring(sp.crouch, target.crouch, snap, 2 * 0.62 * Math.sqrt(snap), dt)
    const torsoLean = stepSpring(sp.lean, target.lean, 500, 32, dt)
    // a grab folds the legs past what the crouch can do; blend to that pose and back
    if (target.legs) ps.legs = target.legs
    const fold = stepSpring(sp.fold, target.legs ? 1 : 0, 500, 36, dt)
    const { legs } = ps
    const { lerp } = THREE.MathUtils
    shins.current.rotation.x = lerp(SHIN_PER_CROUCH * Math.max(crouch, -0.05), legs.shin, fold)
    thighs.current.rotation.x = lerp(THIGH_PER_CROUCH * crouch, legs.thigh, fold)
    hip.current.rotation.x = lerp(HIP_PER_CROUCH * crouch + torsoLean, legs.torso - legs.shin - legs.thigh, fold)
    // angulation: knees roll into the turn, hips and chest stay over the outside ski
    shins.current.rotation.z = -angulate * facing * 0.35
    thighs.current.rotation.z = angulate * facing * 0.1
    hip.current.rotation.z = angulate * facing * 0.45
    hip.current.rotation.y = stepSpring(sp.twist, target.twist, 260, 26, dt)

    // Flips rotate around the body's centre, which drops as the knees pull up into a tuck or grab.
    const centre = THREE.MathUtils.lerp(0.8 - 0.22 * THREE.MathUtils.clamp(crouch, 0, 1.2), 0.45, fold)
    pivot.current.position.y = damp(pivot.current.position.y, centre, 12, dt)
    body.current.position.y = -pivot.current.position.y
    pivot.current.rotation.x = s.airborne ? -at.flip : dampAngle(pivot.current.rotation.x, 0, 20, dt)
    pivot.current.rotation.z = damp(pivot.current.rotation.z, target.roll, 10, dt)

    // Skis and the boots in them: tweaked by grabs, flat on the snow otherwise.
    const { ski } = target
    feet.current.position.y = damp(feet.current.position.y, ANKLE_Y + ski.lift, 16, dt)
    feet.current.rotation.x = damp(feet.current.rotation.x, ski.x, 16, dt)
    feet.current.rotation.y = damp(feet.current.rotation.y, ski.yaw, 16, dt)
    feet.current.rotation.z = damp(feet.current.rotation.z, ski.z, 16, dt)

    // Arms and poles.
    const armSnap = ps.takeoff > 0 ? 900 : 450
    const armDamp = 2 * 0.65 * Math.sqrt(armSnap)
    armL.current.rotation.x = stepSpring(sp.armXL, target.armX[0], armSnap, armDamp, dt)
    armR.current.rotation.x = stepSpring(sp.armXR, target.armX[1], armSnap, armDamp, dt)
    armL.current.rotation.z = -stepSpring(sp.armOutL, target.armOut[0], 300, 30, dt)
    armR.current.rotation.z = stepSpring(sp.armOutR, target.armOut[1], 300, 30, dt)
    const [poleL, poleR] = poles.current
    if (poleL && poleR) {
      // poles swing on the wrist a beat behind the arm, tips kept roughly parallel
      poleL.rotation.x = stepSpring(sp.poleL, target.pole[0], 260, 20, dt)
      poleR.rotation.x = stepSpring(sp.poleR, target.pole[1], 260, 20, dt)
      poleL.rotation.z = -armL.current.rotation.z * 0.6
      poleR.rotation.z = -armR.current.rotation.z * 0.6
    }
  })

  const addLoose = (mesh: THREE.Object3D | null) => {
    if (mesh && !loose.current.some((l) => l.mesh === mesh)) {
      const restX: unknown = mesh.userData.restX
      loose.current.push({ mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), restX: typeof restX === 'number' ? restX : 0 })
    }
  }

  return (
    <>
      <group ref={root} scale={SCALE}>
        <group ref={incline}>
          <group ref={pivot} position={[0, 0.8, 0]}>
            <group ref={body} position={[0, -0.8, 0]}>
              {/* the boots and skis are placed from the snow up, so undo the pivot's height */}
              <group ref={feet} position={[0, ANKLE_Y, 0]}>
                <group ref={skis} position={[0, -ANKLE_Y, 0]}>
                  {[-0.16, 0.16].map((x) => (
                    <mesh key={x} name="Ski" geometry={model.ski} material={model.material} position={[x, 0.04, 0.1]} castShadow />
                  ))}
                </group>
                <mesh name="Boots" geometry={model.boots} material={model.material} position={[0, -ANKLE_Y, 0]} castShadow />
              </group>
              <group ref={shins} position={[0, ANKLE_Y, 0]}>
                <mesh name="Shins" geometry={model.shins} material={model.material} castShadow />
                <group ref={thighs} position={[0, KNEE_Y - ANKLE_Y, 0]}>
                  <mesh geometry={model.thighs} material={model.material} castShadow />
                  <group ref={hip} position={[0, HIP_Y - KNEE_Y, 0]}>
                    <mesh geometry={model.torso} material={model.material} castShadow />
                    {[
                      { ref: armL, x: -0.33 },
                      { ref: armR, x: 0.33 },
                    ].map(({ ref, x }, i) => (
                      <group key={x} ref={ref} position={[x, SHOULDER_Y, 0]}>
                        <mesh name="Arm" geometry={model.arm} material={model.material} castShadow />
                        <group
                          ref={(g) => {
                            if (g) poles.current[i] = g
                          }}
                          position={GRIP}
                        >
                          <mesh geometry={model.pole} material={model.material} position={[0, -POLE_HALF, 0]} castShadow />
                        </group>
                      </group>
                    ))}
                  </group>
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>

      {/* loose gear for wipeouts, in world space */}
      <group ref={gear} visible={false}>
        {[0, 1].map((i) => (
          <mesh key={`ski${i}`} ref={addLoose} geometry={model.ski} material={model.material} castShadow scale={SCALE} />
        ))}
        {[0, 1].map((i) => (
          <mesh
            key={`pole${i}`}
            ref={addLoose}
            geometry={model.pole}
            material={model.material}
            userData={{ restX: Math.PI / 2 }}
            castShadow
            scale={SCALE}
          />
        ))}
      </group>
    </>
  )
}

// load every character up front so switching on the title screen is instant
for (const c of CHARACTERS) useGLTF.preload(modelUrl(c.id))
