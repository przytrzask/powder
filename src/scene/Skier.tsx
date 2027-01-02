import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Fragment, type ReactNode, type Ref, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'

import { LOOP, PHYS } from '../game/config'
import { runtime } from '../game/runtime'
import { turnRateAt } from '../game/sim'
import { CHARACTERS, type CharacterId, useGame } from '../game/store'
import { terrainHeight } from '../game/terrain'
import type { GrabKind } from '../game/tricks'
import { createAirTurn } from './airTurn'
import { flexAt, lieOf, surfaceOf } from './footing'
import { CRASH_POSE, GRAB_HOLD, poseTarget, READY } from './skierPoses'
import {
  applyPose,
  createElbows,
  type Hold,
  type Joints,
  leanInto,
  type Pair,
  POLE_HALF,
  type Pose,
  type Side,
  SIDES,
  SKI_IN_FOOT,
  type Vec,
} from './skierRig'
import { createStance } from './stance'

// Built in Blender by art/skier*.py: one mesh per animated part, origins at the joints,
// flat colours baked into vertex colours so a single material covers the whole skier.
// Every character shares the same parts and joints, so they swap freely.
const modelUrl = (character: CharacterId) => `${import.meta.env.BASE_URL}models/${character}.glb`
const SCALE = 1.7

const isGeometry = (g: unknown): g is THREE.BufferGeometry => g instanceof THREE.BufferGeometry

function useSkierModel() {
  const character = useGame((s) => s.character)
  const { nodes } = useGLTF(modelUrl(character))
  // a model missing one of the rig's parts throws here; SkierModelBoundary then draws the fallback skier
  const geometry = (name: string): THREE.BufferGeometry => {
    const node = nodes[name]
    if (node instanceof THREE.Mesh && isGeometry(node.geometry)) return node.geometry
    throw new TypeError(`Skier model "${character}" has no mesh named ${name}`)
  }
  const material = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.7 }), [])
  return {
    pelvis: geometry('Pelvis'),
    torso: geometry('Torso'),
    head: geometry('Head'),
    thighs: [geometry('ThighL'), geometry('ThighR')] as const,
    shins: [geometry('ShinL'), geometry('ShinR')] as const,
    boots: [geometry('BootL'), geometry('BootR')] as const,
    // symmetrical, so one mesh serves both sides
    upperArm: geometry('UpperArmL'),
    forearm: geometry('ForearmL'),
    ski: geometry('SkiL'),
    pole: geometry('PoleL'),
    material,
  }
}

const { damp, lerp, clamp } = THREE.MathUtils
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

const UP = new THREE.Vector3(0, 1, 0)
const LEVEL = new THREE.Quaternion()
const up = new THREE.Vector3()

/** One spring per number of a pose, or of a part of it. */
type Spring = { x: number; v: number }
const spring = (x = 0): Spring => ({ x, v: 0 })
function stepSpring(sp: Spring, target: number, stiffness: number, damping: number, dt: number) {
  const n = Math.ceil(dt * 240) // small substeps keep it stable at low frame rates
  const h = dt / n
  for (let i = 0; i < n; i++) {
    sp.v += ((target - sp.x) * stiffness - sp.v * damping) * h
    sp.x += sp.v * h
  }
  return sp.x
}
type Spring3 = [Spring, Spring, Spring]
const spring3 = ([x, y, z]: Vec): Spring3 => [spring(x), spring(y), spring(z)]
const stepSpring3 = (sp: Spring3, target: Vec, stiffness: number, damping: number, dt: number): Vec => [
  stepSpring(sp[0], target[0], stiffness, damping, dt),
  stepSpring(sp[1], target[1], stiffness, damping, dt),
  stepSpring(sp[2], target[2], stiffness, damping, dt),
]

/** Springs that carry the drawn pose after its target, starting at rest in `start`. */
function createFollower(start: Pose) {
  const pair3 = ([left, right]: Pair<Vec>): [Spring3, Spring3] => [spring3(left), spring3(right)]
  const sp = {
    pelvis: spring3(start.pelvis),
    pelvisTurn: spring3(start.pelvisTurn),
    torsoTurn: spring3(start.torsoTurn),
    headTurn: spring3(start.headTurn),
    feet: pair3(start.feet),
    feetTurn: pair3(start.feetTurn),
    hands: pair3(start.hands),
    elbows: pair3(start.elbows),
    poles: [spring(start.poles[0]), spring(start.poles[1])] as const,
  }
  return {
    /** `snap`: stiffer on the pop, so the legs fire straight and the arms swing up at once. */
    step(target: Pose, snap: boolean, grounded: boolean, dt: number): Pose {
      const legs = snap ? 1400 : 700
      const arms = snap ? 900 : 450
      const skis = grounded ? 2000 : 500
      const legDamping = 2 * 0.62 * Math.sqrt(legs) // a small overshoot, like the arms
      const armDamping = 2 * 0.65 * Math.sqrt(arms)
      const both = (springs: [Spring3, Spring3], to: Pair<Vec>, stiffness: number, damping: number): Pair<Vec> => [
        stepSpring3(springs[0], to[0], stiffness, damping, dt),
        stepSpring3(springs[1], to[1], stiffness, damping, dt),
      ]
      return {
        pelvis: stepSpring3(sp.pelvis, target.pelvis, legs, legDamping, dt),
        pelvisTurn: stepSpring3(sp.pelvisTurn, target.pelvisTurn, legs, legDamping, dt),
        torsoTurn: stepSpring3(sp.torsoTurn, target.torsoTurn, 300, 28, dt),
        // quicker than the shoulders, so the head gets there first
        headTurn: stepSpring3(sp.headTurn, target.headTurn, 500, 40, dt),
        // no overshoot: the skis must not dip into the snow, and on landing they go flat at once
        feet: both(sp.feet, target.feet, skis, 2 * Math.sqrt(skis)),
        feetTurn: both(sp.feetTurn, target.feetTurn, skis, 2 * Math.sqrt(skis)),
        hands: both(sp.hands, target.hands, arms, armDamping),
        elbows: both(sp.elbows, target.elbows, 300, 30),
        // poles swing on the wrist a beat behind the arm
        poles: [stepSpring(sp.poles[0], target.poles[0], 260, 20, dt), stepSpring(sp.poles[1], target.poles[1], 260, 20, dt)],
      }
    },
  }
}

type HandHold = { at: Vec; amount: Spring }
/** Each hand's hold on the ski: takes hold as a grab starts, lets go as it ends. */
function createHolds() {
  const hands: [HandHold, HandHold] = [
    { at: GRAB_HOLD.mute.at, amount: spring() },
    { at: GRAB_HOLD.safety.at, amount: spring() },
  ]
  const step = (side: Side, kind: GrabKind | null, dt: number): Hold => {
    const own = hands[side]
    const grab = kind && GRAB_HOLD[kind].hand === side ? GRAB_HOLD[kind] : null
    if (grab) {
      // straight to a new ski, but slide along it when going from one grab to the next
      const k = own.amount.x < 0.05 ? 1 : 1 - Math.exp(-14 * dt)
      const { at } = own
      own.at = [lerp(at[0], grab.at[0], k), lerp(at[1], grab.at[1], k), lerp(at[2], grab.at[2], k)]
    }
    return { at: own.at, amount: clamp(stepSpring(own.amount, grab ? 1 : 0, 500, 45, dt), 0, 1) }
  }
  return { step: (kind: GrabKind | null, dt: number): Pair<Hold> => [step(0, kind, dt), step(1, kind, dt)] }
}

const TAKEOFF_TIME = 0.14 // legs snap straight and arms swing up right after the pop
const LANDING_TIME = 0.2 // knees soak up the landing
const PLANT_TIME = 0.38 // a pole plant: reach, tap, swing back
const MAX_INCLINE = 0.55 // rad, leaning into a hard carve
const STANDING_HIPS = 0.8

const shift = (v: Vec, x: number, y: number, z: number): Vec => [v[0] + x, v[1] + y, v[2] + z]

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
    l.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3, 'YXZ')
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
      // hit the snow: stop bouncing, slide to a halt and settle along the slope
      p.y = ground
      l.vel.y = Math.abs(l.vel.y) > 3 ? Math.abs(l.vel.y) * 0.25 : 0
      l.vel.x *= 1 - Math.min(1, dt * 4)
      l.vel.z *= 1 - Math.min(1, dt * 4)
      l.spin.multiplyScalar(1 - Math.min(1, dt * 6))
      const { slope, side } = lieOf(surfaceOf(null), p.x, p.z, l.mesh.rotation.y, SCALE)
      l.mesh.rotation.x = damp(l.mesh.rotation.x, l.restX - Math.atan(slope), 8, dt)
      l.mesh.rotation.z = damp(l.mesh.rotation.z, Math.atan(side), 8, dt)
    }
    l.mesh.rotation.x += l.spin.x * dt
    l.mesh.rotation.y += l.spin.y * dt
    l.mesh.rotation.z += l.spin.z * dt
  }
}

const group = () => new THREE.Group()
const groups = (): [THREE.Group, THREE.Group] => [group(), group()]

/** The groups the rig moves; each holds its part's mesh. */
function createJoints(): Joints {
  return {
    pelvis: group(),
    torso: group(),
    head: group(),
    thighs: groups(),
    shins: groups(),
    feet: groups(),
    upperArms: groups(),
    forearms: groups(),
    poles: groups(),
  }
}

/** Bends a ski's tip and tail up (or down) from where the boot stands. */
function flexSki(ski: THREE.BufferGeometry, straight: THREE.BufferGeometry, flex: number) {
  const from = straight.getAttribute('position')
  const to = ski.getAttribute('position')
  for (let i = 0; i < to.count; i++) to.setY(i, from.getY(i) + flexAt(from.getZ(i), flex))
  to.needsUpdate = true
}

const GRIP_TO_POLE = [0, -POLE_HALF, 0] as const

type PartProps = {
  name: string
  geometry: THREE.BufferGeometry
  material: THREE.Material
  /** the mesh's place in the group, when its origin isn't the joint */
  offset?: Vec
  /** the group the rig moves */
  ref: Ref<THREE.Group>
  children?: ReactNode
}
/** One mesh in the group that moves it, with anything it carries. */
function Part({ name, geometry, material, offset = [0, 0, 0], ref, children }: PartProps) {
  return (
    <group ref={ref}>
      <mesh name={name} geometry={geometry} material={material} position={offset} castShadow />
      {children}
    </group>
  )
}

export function Skier() {
  const model = useSkierModel()
  // the skis bend alike, so they share a mesh; the gear that flies off in a crash is the straight one
  const flexing = useMemo(() => model.ski.clone(), [model.ski])
  useEffect(
    () => () => {
      flexing.dispose()
    },
    [flexing],
  )
  const root = useRef<THREE.Group>(null!)
  const pivot = useRef<THREE.Group>(null!) // flips/falls rotate around the body's centre
  const body = useRef<THREE.Group>(null!) // hangs the body below the pivot
  const skis = useRef<THREE.Mesh[]>([]) // hidden while they fly off in a crash
  const parts = useRef(createJoints()) // replaced by the drawn groups as they mount
  const springs = useRef({
    follower: createFollower(READY),
    holds: createHolds(),
    elbows: createElbows(),
    incline: spring(),
    tucked: spring(),
    stance: createStance(),
    airTurn: createAirTurn(),
  })
  const gear = useRef<THREE.Group>(null!)
  const loose = useRef<Loose[]>([])
  const yaw = useRef(0)
  const crashYaw = useRef(0)
  const wasCrashed = useRef(false)
  const moves = useRef({ takeoff: 0, landing: 0, plant: [0, 0] as [number, number], turnSide: 0, calm: 0 })
  // last frame's angles, for turn, spin and flip speeds
  const last = useRef({ heading: 0, yaw: 0, flip: 0, airTime: 0, turnRate: 0, spinVel: 0, flipVel: 0 })

  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 20)
    const s = runtime.sim.skier
    // where to draw: blended between the last two sim steps (GameLoop updates it first each frame)
    const at = runtime.pose
    const crashed = s.crashT > 0
    const ps = moves.current
    const joints = parts.current
    const { follower, holds, elbows, incline, tucked, stance, airTurn } = springs.current

    // How the body is turned in the air. This goes by the sim's time as drawn, so it stops with a paused game.
    const airTime = s.airborne ? s.airTime - (1 - runtime.clock.alpha) * LOOP.dt : 0
    if (!s.airborne || airTime < last.current.airTime) airTurn.land()
    const home = at.heading + (s.switchStance ? Math.PI : 0)
    const air = s.airborne
      ? airTurn.step(
          { home, spin: at.yaw - home, flip: at.flip, left: Math.max(0, (runtime.flight?.end ?? Infinity) - airTime) },
          airTime - last.current.airTime,
        )
      : null
    last.current.airTime = airTime
    const spun = air ? home + air.spin : at.yaw
    const flipped = air ? air.flip : at.flip

    // how fast the heading, spin and flip are turning (smoothed: frames without a sim step read 0)
    const lt = last.current
    if (dt > 0) {
      lt.turnRate = damp(lt.turnRate, wrap(at.heading - lt.heading) / dt, 12, dt)
      lt.spinVel = damp(lt.spinVel, s.airborne ? wrap(spun - lt.yaw) / dt : 0, 14, dt)
      lt.flipVel = damp(lt.flipVel, s.airborne ? wrap(flipped - lt.flip) / dt : 0, 14, dt)
    }
    lt.heading = at.heading
    lt.yaw = spun
    lt.flip = flipped

    if (crashed && !wasCrashed.current) {
      crashYaw.current = 0
      launchGear(gear.current, loose.current, root.current.position, s.heading, Math.max(s.speed, 4))
    }
    if (!crashed && wasCrashed.current) {
      gear.current.visible = false
    }
    wasCrashed.current = crashed
    for (const ski of skis.current) ski.visible = !crashed
    for (const pole of joints.poles) pole.visible = !crashed
    if (gear.current.visible) updateGear(loose.current, dt)

    // blink while invulnerable after getting up
    root.current.visible = s.recoverT <= 0 || Math.floor(s.recoverT * 10) % 2 === 0

    if (crashed) {
      const p = 1 - s.crashT / PHYS.crashDuration
      const lie = lieAmount(p)
      // impact hop, then face-plant and slide spinning like a starfish
      const hop = p < 0.2 ? Math.sin((p / 0.2) * Math.PI) * 0.7 : 0
      root.current.position.set(at.x, at.ground + hop, at.z)
      crashYaw.current += s.tumbleDir * 10 * (1 - p) ** 2 * dt
      yaw.current = at.heading + crashYaw.current
      root.current.rotation.y = yaw.current
      // face down along the slope, whichever way it slides round
      const { slope, side } = lieOf(surfaceOf(null), at.x, at.z, yaw.current, SCALE)
      pivot.current.rotation.set(lie * (Math.PI * 0.47 - Math.atan(slope)), 0, lie * Math.atan(side), 'ZXY')
      pivot.current.position.y = STANDING_HIPS - 0.55 * lie
      body.current.position.y = -STANDING_HIPS
      incline.x = incline.v = tucked.x = tucked.v = 0
      springs.current.stance = createStance() // gets up from level
      ps.takeoff = ps.landing = runtime.takeoff = runtime.landing = 0
      ps.plant = [0, 0]
      // go limp, then gather the arms and legs in again to stand up; the boots stay on
      const limp = p > 0.8 ? poseTarget(s, ps, { spinVel: 0, tuck: 0, flipDir: 0, fold: 0, sense: 1 }) : CRASH_POSE
      applyPose(joints, follower.step(limp, false, true, dt), holds.step(null, dt), elbows, dt)
      return
    }

    root.current.position.set(at.x, at.ground + at.y, at.z)
    yaw.current = s.airborne ? at.yaw : dampAngle(yaw.current, at.yaw, 18, dt)
    root.current.rotation.y = yaw.current
    if (air) pivot.current.quaternion.setFromAxisAngle(UP, -yaw.current).multiply(air.pose)
    else pivot.current.quaternion.slerp(LEVEL, 1 - Math.exp(-20 * dt))
    // +1 riding forwards, -1 switch: flips which local side is the inside of the turn
    const facing = Math.cos(yaw.current - at.heading) >= 0 ? 1 : -1

    // --- Carving: bank into the turn (centripetal lean from speed × turn rate) onto the ski edges,
    // and turn the shoulders to face down the fall line.
    const grounded = !s.airborne
    const turnRate = grounded ? lt.turnRate : 0
    const bank = grounded ? clamp(Math.atan2(s.speed * turnRate, 9.8) * 0.8, -MAX_INCLINE, MAX_INCLINE) : 0
    const lean = stepSpring(incline, bank, 160, 22, dt)
    const carveLoad = Math.min(1, Math.abs(lean) / MAX_INCLINE) // 0 flat … 1 hard carve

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
    const flipping = clamp((Math.abs(lt.flipVel) - 2) / 5, 0, 1)
    const tuck = stepSpring(tucked, s.airborne ? flipping : 0, 220, 24, dt)

    if (runtime.takeoff) ps.takeoff = TAKEOFF_TIME
    if (runtime.landing) ps.landing = LANDING_TIME
    runtime.takeoff = runtime.landing = 0
    ps.takeoff = Math.max(0, ps.takeoff - dt)
    ps.landing = Math.max(0, ps.landing - dt)
    let target = poseTarget(s, ps, {
      spinVel: lt.spinVel,
      tuck: clamp(tuck, 0, 1) * (1 - (air?.cork ?? 0)),
      flipDir: Math.sign(lt.flipVel),
      fold: air?.fold ?? 0,
      sense: air?.sense ?? 1,
    })

    if (grounded) {
      const { torsoTurn, headTurn } = target
      const twist = clamp(-wrap(yaw.current - (facing > 0 ? 0 : Math.PI)) * 0.45, -0.55, 0.55)
      // the head leads: it looks into the turn before the shoulders and skis have come round
      const look = clamp(turnRate / turnRateAt(s.speed, s.tuck), -1, 1) * 0.6 * facing // riding switch: over the inside shoulder
      target = {
        ...target,
        torsoTurn: [torsoTurn[0], torsoTurn[1] + twist, torsoTurn[2]],
        headTurn: [headTurn[0], headTurn[1] + twist * 0.5 + look, headTurn[2]],
      }
    }
    if (grounded && ps.takeoff <= 0 && ps.landing <= 0 && s.pop <= 0) {
      const hands: [Vec, Vec] = [...target.hands]
      const poles: [number, number] = [...target.poles]
      // inside hand drives forward through the turn, outside hand floats out for balance
      const inside: 0 | 1 = side * facing > 0 ? 1 : 0
      if (side !== 0 && !s.tuck) {
        const outside = inside === 1 ? 0 : 1
        hands[inside] = shift(hands[inside], 0.05 * carveLoad, -0.04 * carveLoad, 0.12 * carveLoad)
        hands[outside] = shift(hands[outside], 0.14 * carveLoad, 0.06 * carveLoad, -0.05 * carveLoad)
        poles[outside] -= 0.2 * carveLoad
      }
      for (const i of SIDES) {
        if (ps.plant[i] <= 0) continue
        // reach forward and swing the tip down to the snow beside the boot, then let it trail again
        const reach = Math.sin((1 - ps.plant[i] / PLANT_TIME) * Math.PI)
        hands[i] = shift(hands[i], 0, 0.14 * reach, 0.16 * reach)
        poles[i] = lerp(poles[i], 0.15, reach)
      }
      target = { ...target, hands, poles }
    }

    // Springs make the release snap: hold Space and the skier sinks, let go and the legs fire straight
    // with the arms swinging up, then fold into the air stance.
    const pose = follower.step(target, ps.takeoff > 0, grounded, dt)
    const hands = holds.step(s.grabbing, dt)
    const { flight } = runtime
    const fitted = stance.step(
      leanInto(pose, lean * facing, carveLoad),
      {
        x: at.x,
        z: at.z,
        y: at.ground + at.y,
        yaw: air ? 2 * Math.atan2(air.pose.y, air.pose.w) : yaw.current, // where the skis point, however the body lies over
        scale: SCALE,
        airborne: s.airborne,
        upright: air ? 1 - THREE.MathUtils.smoothstep(up.copy(UP).applyQuaternion(air.pose).angleTo(UP), 0.1, 1) : 1,
        held: Math.max(hands[0].amount, hands[1].amount),
        load: grounded ? Math.max(carveLoad, ps.landing / LANDING_TIME) : 0,
        landing: flight && { in: flight.end - s.airTime, x: flight.x, z: flight.z },
      },
      dt,
    )
    flexSki(flexing, model.ski, fitted.flex)
    applyPose(joints, fitted.pose, hands, elbows, dt)

    // Flips rotate around the body's centre, which drops as the knees pull up into a tuck or grab.
    pivot.current.position.y = damp(pivot.current.position.y, target.pelvis[1] + 0.05, 12, dt)
    body.current.position.y = -pivot.current.position.y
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
        <group ref={pivot} position={[0, STANDING_HIPS, 0]}>
          <group ref={body} position={[0, -STANDING_HIPS, 0]}>
            <Part
              name="Pelvis"
              geometry={model.pelvis}
              material={model.material}
              ref={(g) => {
                if (g) parts.current.pelvis = g
              }}
            />
            <Part
              name="Torso"
              geometry={model.torso}
              material={model.material}
              ref={(g) => {
                if (g) parts.current.torso = g
              }}
            />
            <Part
              name="Head"
              geometry={model.head}
              material={model.material}
              ref={(g) => {
                if (g) parts.current.head = g
              }}
            />
            {SIDES.map((i) => (
              <Fragment key={i}>
                <Part
                  name="Thigh"
                  geometry={model.thighs[i]}
                  material={model.material}
                  ref={(g) => {
                    if (g) parts.current.thighs[i] = g
                  }}
                />
                <Part
                  name="Shin"
                  geometry={model.shins[i]}
                  material={model.material}
                  ref={(g) => {
                    if (g) parts.current.shins[i] = g
                  }}
                />
                <Part
                  name="Boot"
                  geometry={model.boots[i]}
                  material={model.material}
                  ref={(g) => {
                    if (g) parts.current.feet[i] = g
                  }}
                >
                  <mesh
                    ref={(ski) => {
                      if (ski) skis.current[i] = ski
                    }}
                    name="Ski"
                    geometry={flexing}
                    material={model.material}
                    position={SKI_IN_FOOT}
                    castShadow
                  />
                </Part>
                <Part
                  name="UpperArm"
                  geometry={model.upperArm}
                  material={model.material}
                  ref={(g) => {
                    if (g) parts.current.upperArms[i] = g
                  }}
                />
                <Part
                  name="Forearm"
                  geometry={model.forearm}
                  material={model.material}
                  ref={(g) => {
                    if (g) parts.current.forearms[i] = g
                  }}
                />
                <Part
                  name="Pole"
                  geometry={model.pole}
                  material={model.material}
                  offset={GRIP_TO_POLE}
                  ref={(g) => {
                    if (g) parts.current.poles[i] = g
                  }}
                />
              </Fragment>
            ))}
          </group>
        </group>
      </group>

      {/* loose gear for wipeouts, in world space */}
      <group ref={gear} visible={false}>
        {[0, 1].map((i) => (
          <mesh key={`ski${i}`} name="LooseSki" ref={addLoose} geometry={model.ski} material={model.material} castShadow scale={SCALE} />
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
