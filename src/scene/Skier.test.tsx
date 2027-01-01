/// <reference types="node" />
import { readFile } from 'node:fs/promises'

import { buildGraph, extend } from '@react-three/fiber'
import { act } from 'react'
import type { Mesh, Vector3 } from 'three'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Pose } from '../game/loop'
import type { Input } from '../game/sim'
import type { GrabKind } from '../game/tricks'

const models = vi.hoisted(() => {
  // the real runtime puts a dev handle on `window`, which Node doesn't have
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  return new Map<string, unknown>()
})

// the skiers as shipped in public/models, read from disk below instead of over the network
vi.mock('@react-three/drei', () => ({
  useGLTF: Object.assign((url: string) => models.get(url), { preload: () => {} }),
}))

const THREE = await import('three')
extend({ Group: THREE.Group, Mesh: THREE.Mesh }) // <Canvas> does this in the game
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
const { PHYS } = await import('../game/config')
const { createPose, poseOf } = await import('../game/loop')
const { drawPose, runtime, trackGround } = await import('../game/runtime')
const { course } = runtime.sim
const { createSim, stepSim } = await import('../game/sim')
const { CHARACTERS, useGame } = await import('../game/store')
const { terrainHeight } = await import('../game/terrain')
const { drawnSnowHeight } = await import('./snowMesh')
const { Skier } = await import('./Skier')
const { createTestRoot } = await import('./testRoot')

/** The drawn skier: the scene graph of the real component, with nothing rendered to a screen. */
async function drawSkier() {
  const root = await createTestRoot()
  // oxlint-disable-next-line typescript/require-await -- only the async form of `act` flushes R3F's root
  const store = await act(async () => root.render(<Skier />))
  const { scene, advance } = store.getState()
  let time = 0
  return {
    unmount: () => {
      act(() => {
        root.unmount()
      })
    },
    /** `eachFrame` runs before every frame, for motion the sim would make */
    play: (seconds: number, eachFrame?: (dt: number) => void, dt = 1 / 60) => {
      for (const end = time + seconds; time < end; time += dt) {
        eachFrame?.(dt)
        advance(time)
      }
      scene.updateMatrixWorld(true)
    },
    /** by the names Skier.tsx gives them, left (-x) before right */
    parts: (name: string) => scene.getObjectsByProperty('name', name).filter((o): o is Mesh => 'isMesh' in o),
  }
}

/** World positions of a part's vertices. */
function points(mesh: Mesh) {
  const pos = mesh.geometry.getAttribute('position')
  return Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld))
}

/** Where a part's joint is: every limb's mesh has its origin there. */
const joint = (mesh: Mesh) => new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld)

/** Degrees between two limb parts at the joint they share; 180 is straight. */
const bendAt = (from: Vector3, middle: Vector3, to: Vector3) =>
  THREE.MathUtils.radToDeg(from.clone().sub(middle).angleTo(to.clone().sub(middle)))

/** Which way a part faces across the slope (+ towards +x), as an angle. */
function facing(mesh: Mesh) {
  const front = new THREE.Vector3(0, 0, 1).transformDirection(mesh.matrixWorld)
  return Math.atan2(front.x, front.z)
}

/** Puts the skier on the snow somewhere. */
const place = (over: Partial<Pose>) => {
  Object.assign(runtime.pose, over)
  runtime.pose.ground = terrainHeight(runtime.pose.x, runtime.pose.z)
}

/** How much the snow rises per metre down the middle of the course. */
const slopeAt = (z: number) => (terrainHeight(0, z + 1) - terrainHeight(0, z - 1)) / 2

/** The same towards +x, on a line across the moguls. */
const across = (x: number) => terrainHeight(x + 0.5, 360) - terrainHeight(x - 0.5, 360)

/** The steepest uphill and downhill spots on a line down the moguls. */
const moguls = Array.from({ length: 150 }, (_, i) => 345 + i / 2)
const [rising = 0] = moguls.toSorted((a, b) => slopeAt(b) - slopeAt(a))
const [steepest = 0] = moguls.toSorted((a, b) => slopeAt(a) - slopeAt(b))

/** Puts the skier in the air, `left` s before landing at `z`. */
function aboutToLand(left: number, z: number) {
  runtime.flight = { start: 0, end: 1, from: 0, to: 0, rise: 0, x: 0, z }
  Object.assign(runtime.sim.skier, { airborne: true, airTime: 1 - left })
  place({ x: 0, z, y: left * 9 })
}

type Surface = (x: number, z: number) => number
/** Metres from the surface up to a ski's sole: the nearest and the furthest point of it, and under the boot. */
function soleGaps(ski: Mesh, surface: Surface = drawnSnowHeight) {
  const straight = ski.geometry.getAttribute('position')
  const world = points(ski)
  const gaps = world.map((p) => p.y - surface(p.x, p.z))
  const near = (from: number, to: number) => gaps.filter((_, i) => straight.getZ(i) > from && straight.getZ(i) < to)
  return {
    least: Math.min(...gaps),
    most: Math.max(Math.min(...near(-0.8, -0.55)), Math.min(...near(0.55, 0.65))),
    boot: Math.min(...near(-0.2, 0.15)),
  }
}
/** How a ski points up (+) or down, as an angle. */
const pitch = (ski: Mesh) => Math.asin(new THREE.Vector3(0, 0, 1).transformDirection(ski.matrixWorld).y)

/** Whether a part and everything it hangs from is visible. */
function shown(mesh: Mesh) {
  let visible = true
  mesh.traverseAncestors((o) => {
    visible &&= o.visible
  })
  return visible && mesh.visible
}

const CUFF_Y = -0.285
/** Metres from the glove to the nearest point of the skis. */
function gloveToSki(forearm: Mesh, skis: Mesh[]) {
  const pos = forearm.geometry.getAttribute('position')
  const glove = new THREE.Box3()
  for (let i = 0; i < pos.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(pos, i)
    if (p.y < CUFF_Y) glove.expandByPoint(p) // below the cuff there is only the glove, in every model
  }
  glove.max.y = CUFF_Y
  const toArm = forearm.matrixWorld.clone().invert()
  const scale = forearm.getWorldScale(new THREE.Vector3()).x
  let nearest = Infinity
  const check = (p: Vector3) => {
    nearest = Math.min(nearest, glove.distanceToPoint(p) * scale)
  }
  for (const ski of skis) {
    // skis are long thin triangles, so walk each one's surface rather than only its corners
    const corners = points(ski).map((p) => p.applyMatrix4(toArm))
    const index = ski.geometry.getIndex()
    const corner = (i: number) => corners[index ? index.getX(i) : i]
    for (let t = 0; t < (index?.count ?? corners.length); t += 3) {
      const [a, b, c] = [corner(t), corner(t + 1), corner(t + 2)]
      if (!a || !b || !c) continue
      for (let u = 0; u <= 1; u += 0.05) {
        for (let v = 0; u + v <= 1; v += 0.05)
          check(
            a
              .clone()
              .multiplyScalar(1 - u - v)
              .addScaledVector(b, u)
              .addScaledVector(c, v),
          )
      }
    }
  }
  return nearest
}

/** which hand each grab uses, by its place in `parts('Forearm')` */
const GRABS: [grab: GrabKind, hand: 0 | 1][] = [
  ['safety', 1],
  ['mute', 0],
  ['tail', 1],
]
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
const SKI_THICKNESS = 0.045 // art/lowpoly.py
const BOOT_HEIGHT = 0.1375 // ankle to the boot's sole

describe.each(CHARACTERS)('$label skier', ({ id }) => {
  let drawn: Awaited<ReturnType<typeof drawSkier>>
  const part = (name: string, i = 0) => {
    const mesh = drawn.parts(name)[i]
    if (!mesh) throw new Error(`no ${name} ${i} drawn`)
    return mesh
  }

  beforeAll(async () => {
    const file = await readFile(new URL(`../../public/models/${id}.glb`, import.meta.url))
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '')
    models.set(`/models/${id}.glb`, buildGraph(scene))
    useGame.setState({ character: id })
    drawn = await drawSkier()
  })
  afterAll(() => {
    drawn.unmount()
  })
  beforeEach(() => {
    runtime.sim = createSim(course)
    runtime.flight = null
    place(createPose())
    drawn.play(1)
  })

  /** hip, knee and ankle, in the world */
  const leg = (i: number) => [joint(part('Thigh', i)), joint(part('Shin', i)), joint(part('Boot', i))] as const
  const kneeBend = (i: number) => bendAt(...leg(i))
  /** how far a boot is in front of the hips */
  const forward = (i: number) => part('Pelvis').worldToLocal(joint(part('Boot', i))).z
  const legLength = (i: number) => {
    const [hip, , ankle] = leg(i)
    return hip.distanceTo(ankle)
  }
  /** the grip: art/lowpoly.py puts it FOREARM below the elbow */
  const elbowBend = (i: number) =>
    bendAt(
      joint(part('UpperArm', i)),
      joint(part('Forearm', i)),
      new THREE.Vector3(0, -0.32, 0).applyMatrix4(part('Forearm', i).matrixWorld),
    )

  function expectBootsOnLegsAndSkis() {
    for (const i of [0, 1]) {
      // the shin hangs from the knee, and its ankle end is where the boot turns
      const ankle = new THREE.Vector3(0, -0.27, 0).applyMatrix4(part('Shin', i).matrixWorld)
      expect(ankle.distanceTo(joint(part('Boot', i)))).toBeLessThan(0.001)
      const ski = part('Boot', i).worldToLocal(joint(part('Ski', i)))
      expect(ski.distanceTo(new THREE.Vector3(0, -0.16, 0.1))).toBeLessThan(0.001)
    }
  }

  function expectSkisOnSnow() {
    for (const i of [0, 1]) {
      expect(shown(part('Ski', i))).toBe(true)
      const { least } = soleGaps(part('Ski', i))
      expect(least).toBeGreaterThan(0)
      expect(least).toBeLessThan(0.06)
      // the boot stands on the ski: its sole is the ski's thickness above the ski's
      const boot = part('Ski', i).worldToLocal(joint(part('Boot', i))).y - BOOT_HEIGHT
      expect(Math.abs(boot - SKI_THICKNESS / 2)).toBeLessThan(0.01)
    }
    expectBootsOnLegsAndSkis()
  }

  it('rides with soft knees and elbows, the skis on the snow and the boots on the skis', () => {
    expectSkisOnSnow()
    for (const i of [0, 1]) {
      expect(kneeBend(i)).toBeLessThan(150)
      expect(elbowBend(i)).toBeLessThan(130)
    }
  })

  it('rides every kicker with the skis on its deck, from entry to lip', () => {
    for (const ramp of course.ramps) {
      const pad = terrainHeight(ramp.x, ramp.z)
      // the skis overhang the lip in line with the deck
      const deck: Surface = (x, z) => Math.max(pad + ((z - ramp.z) / ramp.l + 0.5) * ramp.h, z < ramp.z ? drawnSnowHeight(x, z) : -Infinity)
      // from where the tips reach it
      for (let z = -ramp.l / 2 - 2; z <= ramp.l / 2; z += 0.25) {
        place({ x: ramp.x, z: ramp.z + z, y: Math.max(0, (z / ramp.l + 0.5) * ramp.h) })
        drawn.play(0.05)
        const allOnDeck = z > -ramp.l / 2 + 1.75
        for (const i of [0, 1]) {
          const { least, most, boot } = soleGaps(part('Ski', i), deck)
          expect(least).toBeGreaterThan(0)
          // a stiff ski spans the bend at the foot of the kicker, on its tip and tail
          expect(least).toBeLessThan(allOnDeck ? 0.05 : 0.11)
          expect(boot).toBeLessThan(allOnDeck ? 0.05 : 0.32)
          if (allOnDeck) expect(most).toBeLessThan(0.05)
        }
      }
      place({ y: 0 })
    }
  })

  /** Rides straight down at full speed, `each` after every frame. */
  function ride(x: number, from: number, to: number, switchStance: boolean, each: () => void) {
    runtime.sim.skier.speed = PHYS.maxSpeed
    place({ x, z: from, heading: 0, yaw: switchStance ? Math.PI : 0 })
    drawn.play(0.5)
    while (runtime.pose.z < to) {
      drawn.play(1 / 60, (dt) => {
        place({ z: runtime.pose.z + PHYS.maxSpeed * dt })
      })
      each()
    }
  }

  it.each([false, true])('rides moguls at full speed with both skis along the snow (switch: %s)', (switchStance) => {
    ride(0, 345, 420, switchStance, () => {
      const skis = drawn.parts('Ski')
      for (const ski of skis) {
        const { least, most } = soleGaps(ski)
        expect(least).toBeGreaterThan(0)
        expect(least).toBeLessThan(0.11)
        expect(most).toBeLessThan(0.45) // ends standing free over a crest; level skis stood up to 1 m clear
      }
      expect(Math.abs(pitch(part('Ski', 0)) - pitch(part('Ski', 1)))).toBeLessThan(0.13)
      expectBootsOnLegsAndSkis()
    })
  })

  /** How far the tips are bent up, in metres as drawn. */
  const tipBend = () => {
    const from = part('LooseSki').geometry.getAttribute('position') // the straight one
    const to = part('Ski').geometry.getAttribute('position')
    let tip = 0
    for (let i = 0; i < from.count; i++) if (from.getZ(i) > from.getZ(tip)) tip = i
    return (to.getY(tip) - from.getY(tip)) * part('Ski').getWorldScale(new THREE.Vector3()).y
  }

  it.each([
    ['moguls', 0, 345, 420],
    ['the foot of a big kicker', 10.6, 455, 478],
  ])('keeps the skis stiff at full speed over %s: they bend little, and smoothly', (_, x, from, to) => {
    const ramp = course.ramps.find((r) => Math.abs(r.x - x) < r.w / 2 && r.z > from && r.z < to)
    let last: number | null = null
    let most = 0
    ride(x, from, to, false, () => {
      const { z } = runtime.pose
      runtime.pose.y = ramp ? Math.max(0, ((z - ramp.z) / ramp.l + 0.5) * ramp.h) : 0
      const now = tipBend()
      expect(now).toBeLessThan(0.064)
      expect(now).toBeGreaterThan(-0.032)
      if (last !== null) expect(Math.abs(now - last)).toBeLessThan(0.02)
      last = now
      most = Math.max(most, now)
    })
    expect(most).toBeGreaterThan(0.02)
  })

  it('soaks up bumps with the knees, so the body is thrown about less than the feet', () => {
    const jolts = { hips: 0, feet: 0 }
    const track = { hips: [] as number[], feet: [] as number[] }
    ride(0, 345, 420, false, () => {
      track.hips.push(joint(part('Pelvis')).y)
      track.feet.push((joint(part('Boot', 0)).y + joint(part('Boot', 1)).y) / 2)
      for (const name of ['hips', 'feet'] as const) {
        const [a, b, c] = track[name].slice(-3)
        if (a !== undefined && b !== undefined && c !== undefined) jolts[name] += (a - 2 * b + c) ** 2
      }
    })
    expect(jolts.hips).toBeLessThan(jolts.feet * 0.7)
  })

  it('leans back up a kicker and forward down a bump', () => {
    const lean = () => {
      const hips = joint(part('Pelvis')).z
      return hips - (joint(part('Boot', 0)).z + joint(part('Boot', 1)).z) / 2
    }
    const level = lean()
    const ramp = course.ramps.find((r) => r.h > 2)
    if (!ramp) throw new Error('no big kicker')
    place({ x: ramp.x, z: ramp.z, y: ramp.h / 2 })
    drawn.play(1)
    expect(lean()).toBeLessThan(level - 0.1)
    expect(lean()).toBeGreaterThan(level - 0.3) // not all the way: standing square to the deck would be 0.4
    expect(pitch(part('Ski'))).toBeCloseTo(Math.atan(ramp.h / ramp.l), 2)
  })

  it('rolls the skis with a slope that runs across, one boot higher than the other', () => {
    const spots = Array.from({ length: 80 }, (_, i) => i / 4 - 10)
    for (const x of [spots.toSorted((a, b) => across(a) - across(b))[0] ?? 0, spots.toSorted((a, b) => across(b) - across(a))[0] ?? 0]) {
      expect(Math.abs(across(x))).toBeGreaterThan(0.25)
      place({ x, z: 360 })
      drawn.play(1)
      for (const ski of drawn.parts('Ski')) {
        const right = new THREE.Vector3(1, 0, 0).transformDirection(ski.matrixWorld)
        expect(Math.abs(right.y - Math.sin(Math.atan(across(x))))).toBeLessThan(0.1)
      }
      // the body stays nearly upright
      const spine = joint(part('Head')).sub(joint(part('Pelvis')))
      expect(Math.abs(spine.x / spine.y)).toBeLessThan(0.09)
      expect(Math.sign(joint(part('Boot', 1)).y - joint(part('Boot', 0)).y)).toBe(Math.sign(across(x)))
      expectSkisOnSnow()
    }
  })

  it('turns the skis to the slope just before landing on it', () => {
    aboutToLand(0.6, steepest)
    drawn.play(1)
    expect(Math.abs(pitch(part('Ski')))).toBeLessThan(0.02)
    aboutToLand(0.02, steepest)
    drawn.play(0.1)
    expect(slopeAt(steepest)).toBeLessThan(-0.3)
    expect(pitch(part('Ski'))).toBeLessThan(-0.25)
  })

  it('eases the skis onto the landing slope when a flip levels out only just before', () => {
    aboutToLand(0.2, steepest)
    runtime.pose.flip = 1.4
    drawn.play(0.5)
    let last = pitch(part('Ski')) - runtime.pose.flip
    for (let left = 0.2; left > 0.03; left -= 1 / 60) {
      drawn.play(1 / 60, (dt) => {
        runtime.pose.flip = Math.max(0, runtime.pose.flip - PHYS.flipRate * dt)
        aboutToLand(left, steepest)
      })
      const now = pitch(part('Ski')) - runtime.pose.flip // against the body
      expect(Math.abs(now - last)).toBeLessThan(0.16)
      last = now
    }
    expect(last).toBeLessThan(-0.2)
  })

  it.each(GRABS)('keeps the hand on the ski in a %s grab held down to rising snow', (grab, hand) => {
    aboutToLand(0.05, rising)
    Object.assign(runtime.sim.skier, { grabbing: grab })
    drawn.play(1)
    expect(gloveToSki(part('Forearm', hand), drawn.parts('Ski'))).toBeLessThan(0.02)
  })

  it('flies over moguls in one arc, off the snow until it lands with the skis on it', () => {
    const sim = createSim(course)
    runtime.sim = sim
    Object.assign(sim.skier, { x: 0, z: 352, speed: PHYS.maxSpeed })
    trackGround([])
    poseOf(sim.skier, runtime.ground, runtime.prev)
    runtime.clock.alpha = 1
    const keys = { left: false, right: false, up: false, down: false, jumpHeld: false, grab: false, mute: false, tail: false }
    const heights: number[] = []
    for (let i = 0; i < 260 && (i < 60 || sim.skier.airborne || heights.length === 0); i++) {
      poseOf(sim.skier, runtime.ground, runtime.prev)
      trackGround(stepSim(sim, { ...keys, jump: i === 50 }, 1 / 120))
      drawPose()
      drawn.play(1 / 120, undefined, 1 / 120)
      for (const ski of drawn.parts('Ski')) expect(soleGaps(ski).least).toBeGreaterThan(0)
      if (sim.skier.airborne) heights.push(runtime.pose.ground + runtime.pose.y)
    }
    expect(heights.length).toBeGreaterThan(60)
    for (let i = 2; i < heights.length; i++) {
      const [a = 0, b = 0, c = 0] = heights.slice(i - 2, i + 1)
      expect((a - 2 * b + c) * 120 ** 2).toBeCloseTo(-PHYS.gravity, 3)
    }
    expect(sim.skier.airborne).toBe(false)
    drawn.play(0.3)
    expectSkisOnSnow()
  })

  /** Turns at full rate for half a second; +1 towards +x. */
  function carve(direction: number, switchStance: boolean) {
    runtime.sim.skier.speed = 14
    drawn.play(0.5, (dt) => {
      runtime.pose.heading += direction * PHYS.turnRate * dt
      runtime.pose.yaw = runtime.pose.heading + (switchStance ? Math.PI : 0)
    })
  }

  it('bows the skis a little in a hard carve and a landing, and has them straight in the air', () => {
    const [ramp] = course.ramps
    if (!ramp) throw new Error('no kicker')
    const level = { x: ramp.x + ramp.w / 2 + 1, z: ramp.z, heading: 0, yaw: 0 }
    place(level)
    drawn.play(2)
    expect(Math.abs(tipBend())).toBeLessThan(0.01)
    carve(1, false)
    expect(tipBend()).toBeGreaterThan(0.015)

    runtime.pose.y = 3
    place(level)
    runtime.sim.skier.airborne = true
    drawn.play(0.4)
    expect(Math.abs(tipBend())).toBeLessThan(0.001)
    // also just before landing in a hollow
    aboutToLand(0.01, rising)
    drawn.play(0.1)
    expect(Math.abs(tipBend())).toBeLessThan(0.001)

    Object.assign(runtime.sim.skier, { airborne: false })
    place({ ...level, y: 0 })
    runtime.landing = 1
    drawn.play(0.1)
    expect(tipBend()).toBeGreaterThan(0.008)
  })

  it.each([
    ['one way', 1, false],
    ['the other way', -1, false],
    ['riding switch', 1, true],
  ])('stretches the outside leg and bends the inside knee in a carve, %s', (_, direction, switchStance) => {
    // where the snow is level, on a kicker's pad
    const [ramp] = course.ramps
    if (!ramp) throw new Error('no kicker')
    place({ x: ramp.x + ramp.w / 2 + 1, z: ramp.z, heading: 0, yaw: switchStance ? Math.PI : 0 })
    drawn.play(3)
    carve(direction, switchStance)
    const inside = direction * (switchStance ? -1 : 1) > 0 ? 1 : 0
    const outside = 1 - inside
    expect(legLength(outside)).toBeGreaterThan(legLength(inside) * 1.15)
    expect(kneeBend(outside)).toBeGreaterThan(150)
    expect(kneeBend(inside)).toBeLessThan(120)
    expect(forward(inside)).toBeGreaterThan(forward(outside) + 0.05) // inside foot ahead
    // both skis stay down, on their edges
    for (const i of [0, 1]) {
      const { least } = soleGaps(part('Ski', i))
      expect(least).toBeGreaterThan(0)
      expect(least).toBeLessThan(0.05)
    }
    expectBootsOnLegsAndSkis()
  })

  it.each([1, -1])('carves across bumps with the skis on the snow (%i)', (direction) => {
    place({ x: 23, z: 772 })
    drawn.play(0.5)
    runtime.sim.skier.speed = 14
    drawn.play(0.6, (dt) => {
      const { heading, x, z } = runtime.pose
      const next = heading + direction * PHYS.turnRate * dt
      place({ heading: next, yaw: next, x: x + Math.sin(next) * 14 * dt, z: z + Math.cos(next) * 14 * dt })
    })
    expectSkisOnSnow()
  })

  it.each([1, -1])('looks into a turn ahead of the shoulders and skis (%i)', (direction) => {
    drawn.play(0.5)
    runtime.sim.skier.speed = 14
    let first: string | undefined
    for (let frame = 0; frame < 18; frame++) {
      drawn.play(1 / 60, (dt) => {
        runtime.pose.heading += direction * PHYS.turnRate * dt
        runtime.pose.yaw = runtime.pose.heading
      })
      first ??= ['Ski', 'Torso', 'Head'].find((name) => facing(part(name)) * direction > 0.15)
    }
    expect(first).toBe('Head')
    expect((facing(part('Head')) - facing(part('Torso'))) * direction).toBeGreaterThan(0.3)
  })

  it.each([1, -1])('leads a spin with the head, then the shoulders (%i)', (direction) => {
    Object.assign(runtime.sim.skier, { airborne: true })
    drawn.play(0.3)
    drawn.play(0.25, (dt) => {
      runtime.pose.yaw += direction * PHYS.spinRate * dt
    })
    const ahead = (name: string) =>
      THREE.MathUtils.euclideanModulo((facing(part(name)) - runtime.pose.yaw) * direction + Math.PI, Math.PI * 2) - Math.PI
    expect(ahead('Torso')).toBeGreaterThan(0.2)
    expect(ahead('Head')).toBeGreaterThan(ahead('Torso') + 0.3)
  })

  it.each([1, -1])('looks over the inside shoulder in a turn riding switch (%i)', (direction) => {
    Object.assign(runtime.pose, { heading: 0, yaw: Math.PI })
    drawn.play(0.5)
    carve(direction, true)
    // facing uphill, the inside of the turn is on the other side of the body
    const body = runtime.pose.yaw
    const turned = (name: string) => THREE.MathUtils.euclideanModulo(facing(part(name)) - body + Math.PI, Math.PI * 2) - Math.PI
    expect((turned('Head') - turned('Torso')) * -direction).toBeGreaterThan(0.2)
  })

  it.each(GRABS.flatMap(([grab]) => [1, -1].map((direction) => [grab, direction] as const)))(
    'leads a spin with the head in a %s grab (%i)',
    (grab, direction) => {
      Object.assign(runtime.sim.skier, { airborne: true, grabbing: grab })
      drawn.play(0.5)
      drawn.play(0.4, (dt) => {
        runtime.pose.yaw += direction * PHYS.spinRate * dt
      })
      const lead = THREE.MathUtils.euclideanModulo(facing(part('Head')) - facing(part('Torso')) + Math.PI, Math.PI * 2) - Math.PI
      expect(lead * direction).toBeGreaterThan(0.2)
    },
  )

  it.each([
    ['safety', 'mute'],
    ['mute', 'safety'],
    ['mute', 'tail'],
    ['tail', 'mute'],
  ])('swings the elbows without a jump from a %s to a %s grab', (from, to) => {
    Object.assign(runtime.sim.skier, { airborne: true, grabbing: from })
    drawn.play(1)
    Object.assign(runtime.sim.skier, { grabbing: to })
    for (let frame = 0; frame < 60; frame++) {
      const before = [0, 1].map((i) => joint(part('Forearm', i)))
      drawn.play(1 / 120, undefined, 1 / 120)
      for (const [i, elbow] of before.entries()) expect(joint(part('Forearm', i)).distanceTo(elbow)).toBeLessThan(0.3) // a fast swing; a flip is over 0.6
    }
  })

  it.each(GRABS)('reaches down to the ski with a bent elbow in a %s grab', (grab, hand) => {
    const [ramp] = course.ramps
    if (!ramp) throw new Error('no kicker')
    // level snow; then well above it
    place({ x: ramp.x + ramp.w / 2 + 1, z: ramp.z })
    drawn.play(3)
    const ridingAnkles = [0, 1].map((i) => joint(part('Boot', i)).y)
    Object.assign(runtime.sim.skier, { airborne: true, grabbing: grab })
    place({ y: 5 })
    drawn.play(1)
    expect(gloveToSki(part('Forearm', hand), drawn.parts('Ski'))).toBeLessThan(0.02)
    expect(elbowBend(hand)).toBeGreaterThan(100)
    expect(elbowBend(hand)).toBeLessThan(160)
    // the skier comes down to the skis: they are not lifted to the hand
    for (const [i, riding] of ridingAnkles.entries()) expect(joint(part('Boot', i)).y - runtime.pose.y - riding).toBeLessThan(0.08)
    expectBootsOnLegsAndSkis()
    // what shows of the boots, below the pants cuff, stays clear of the thighs
    for (const i of [0, 1]) {
      const thigh = part('Thigh', i)
      const thighBox = new THREE.Box3().setFromPoints(points(thigh).map((p) => thigh.worldToLocal(p)))
      thighBox.min.x = Math.max(thighBox.min.x, -0.105) // without the cargo pocket
      thighBox.max.x = Math.min(thighBox.max.x, 0.105)
      const toThigh = thigh.matrixWorld.clone().invert().multiply(part('Boot', i).matrixWorld)
      const pos = part('Boot', i).geometry.getAttribute('position')
      for (let v = 0; v < pos.count; v++) {
        const p = new THREE.Vector3().fromBufferAttribute(pos, v)
        if (p.y < 0.09) expect(thighBox.containsPoint(p.applyMatrix4(toThigh))).toBe(false)
      }
    }

    Object.assign(runtime.sim.skier, { airborne: false, grabbing: null })
    place({ y: 0 })
    drawn.play(1)
    expectSkisOnSnow()
  })

  it('keeps the boots on the legs and skis on every frame between grabs, spins, landings and jumps', () => {
    const { skier } = runtime.sim
    const steps = [
      { airborne: true, grabbing: 'safety' },
      { grabbing: 'tail' },
      { grabbing: 'mute' },
      { airborne: false, grabbing: null, landing: 1 },
      { pop: 1 },
      { pop: 0, airborne: true, takeoff: 1 },
    ] as const
    for (const { ...step } of steps) {
      if ('landing' in step) runtime.landing = step.landing
      if ('takeoff' in step) runtime.takeoff = step.takeoff
      Object.assign(skier, step)
      for (let frame = 0; frame < 15; frame++) {
        drawn.play(1 / 60)
        expectBootsOnLegsAndSkis()
      }
    }
  })

  /** Jumps off a big kicker through the real sim: `keys` by seconds in the air, `each` after every frame up there. */
  function fly(keys: (airTime: number) => Partial<Input>, each: () => void, switchStance = false) {
    const ramp = course.ramps.find((r) => r.h > 2)
    if (!ramp) throw new Error('no big kicker')
    const sim = createSim(course)
    runtime.sim = sim
    runtime.clock.alpha = 1
    Object.assign(sim.skier, { x: ramp.x, z: ramp.z + ramp.l / 2 - 1, speed: 16, pop: 0.6, onRamp: ramp, switchStance })
    trackGround([])
    for (let frame = 0; frame < 200 && (frame < 20 || sim.skier.airborne); frame++) {
      for (let i = 0; i < 2; i++) {
        poseOf(sim.skier, runtime.ground, runtime.prev)
        const pressed = sim.skier.airborne ? keys(sim.skier.airTime) : {}
        trackGround(stepSim(sim, { ...NO_KEYS, ...pressed }, 1 / 120))
      }
      drawPose()
      drawn.play(1 / 60)
      if (sim.skier.airborne) each()
    }
    expect(sim.skier.airborne).toBe(false)
    expect(sim.skier.crashT).toBe(0)
  }

  /** Whether the skis pass through each other. */
  function skisCollide() {
    const [a, b] = [part('Ski', 0), part('Ski', 1)]
    const p = new THREE.Vector3()
    for (let along = -0.85; along <= 0.85; along += 0.03) {
      for (const edge of [-0.06, 0, 0.06]) {
        b.worldToLocal(p.set(edge, 0, along).applyMatrix4(a.matrixWorld))
        if (Math.abs(p.x) < 0.065 && Math.abs(p.y) < SKI_THICKNESS && Math.abs(p.z) < 0.85) return true
      }
    }
    return false
  }
  /** Radians between the way the two skis point. */
  const skisApart = () => {
    const [a, b] = [0, 1].map((i) => new THREE.Vector3(0, 0, 1).transformDirection(part('Ski', i).matrixWorld))
    return a && b ? a.angleTo(b) : 0
  }

  /** Degrees the body lies over, from the boots to the head. */
  const lying = () => {
    const boots = joint(part('Boot', 0)).lerp(joint(part('Boot', 1)), 0.5)
    return THREE.MathUtils.radToDeg(
      joint(part('Head'))
        .sub(boots)
        .angleTo(new THREE.Vector3(0, 1, 0)),
    )
  }
  /** How far down the hill the skis point, 1 … -1 back up it. */
  const downhill = () => new THREE.Vector3(0, 0, 1).transformDirection(part('Ski').matrixWorld).z

  it.each([
    [false, 1],
    [true, -1],
  ])('lies over in a cork, head never straight down, and lands the way it set off (switch: %s)', (switchStance, way) => {
    const seen = { most: 0, skis: 0, lying: 0 }
    const watch = () => {
      seen.most = Math.max(seen.most, lying())
      seen.skis = Math.max(seen.skis, skisApart())
      seen.lying = lying()
    }
    fly((t) => ({ up: t < 0.45, left: t < 0.75 }), watch, switchStance)
    expect(seen.most).toBeGreaterThan(80)
    expect(seen.most).toBeLessThan(135)
    expect(seen.lying).toBeLessThan(15)
    expect(downhill() * way).toBeGreaterThan(0.9)

    // a plain backflip right after it goes straight over, skis side by side
    Object.assign(seen, { most: 0, skis: 0 })
    fly((t) => ({ up: t < 0.45 }), watch, switchStance)
    expect(seen.most).toBeGreaterThan(165)
    expect(seen.skis).toBeLessThan(0.13) // on the kicker and bumps each has a little of its own
    expect(downhill() * way).toBeGreaterThan(0.9)
  })

  const grip = (hand: number) => gloveToSki(part('Forearm', hand), drawn.parts('Ski'))

  it.each((['up', 'down'] as const).flatMap((flip) => (['left', 'right'] as const).map((spin) => [flip, spin] as const)))(
    'crosses the skis in a cork without them touching, with and without grabs (%s and %s)',
    (flip, spin) => {
      const grabs = [
        [null, 1],
        ['grab', 1],
        ['mute', 0],
        ['tail', 1],
      ] as const
      for (const [grab, hand] of grabs) {
        const seen = { crossed: 0, held: 0 }
        fly(
          (t) => ({ [flip]: t < 0.45, [spin]: t < 1.15, ...(grab && { [grab]: t > 0.3 && t < 1.6 }) }),
          () => {
            seen.crossed = Math.max(seen.crossed, skisApart())
            expect(skisCollide()).toBe(false)
            seen.held = runtime.sim.skier.grabbing ? seen.held + 1 : 0
            // a quarter of a second to get there, then the hand stays on
            if (seen.held > 15 && seen.held % 6 === 0) expect(grip(hand)).toBeLessThan(0.02)
          },
        )
        expect(seen.crossed).toBeGreaterThan(0.35)
        expect(part('Ski', 0).getWorldDirection(new THREE.Vector3()).z).toBeGreaterThan(0.9) // down the hill again
      }
    },
  )

  it('keeps the skis apart when a grab comes late in a cork, or changes', () => {
    for (const [first, then] of [
      ['mute', 'tail'],
      ['tail', 'grab'],
      ['grab', 'mute'],
    ] as const) {
      for (const from of [0, 0.5, 0.9]) {
        fly(
          (t) => ({ up: t < 1, left: t < 1, [first]: t >= from && t < from + 0.4, [then]: t >= from + 0.4 && t < from + 0.7 }),
          () => {
            expect(skisCollide()).toBe(false)
          },
        )
      }
    }
  })

  it('loses the skis but not the boots when a grab ends in a crash, and gets back up on them', () => {
    Object.assign(runtime.sim.skier, { airborne: true, grabbing: 'mute' })
    drawn.play(1)
    Object.assign(runtime.sim.skier, { airborne: false, grabbing: null, crashT: PHYS.crashDuration / 2 })
    drawn.play(0.1)
    expect(drawn.parts('Ski').some(shown)).toBe(false)
    expect(drawn.parts('Boot').every(shown)).toBe(true)
    expectBootsOnLegsAndSkis()

    runtime.sim.skier.crashT = 0
    drawn.play(1)
    expectSkisOnSnow()
  })

  it('lies along the slope in a crash', () => {
    place({ x: 0, z: steepest })
    Object.assign(runtime.sim.skier, { crashT: PHYS.crashDuration / 2, tumbleDir: 0 })
    drawn.play(0.2)
    const spine = joint(part('Head')).sub(joint(part('Pelvis')))
    expect(slopeAt(steepest)).toBeLessThan(-0.3)
    expect(spine.y / Math.hypot(spine.x, spine.z)).toBeLessThan(-0.1)
    // across it, one shoulder is lower: to the side the snow drops
    for (const heading of [Math.PI / 2, -Math.PI / 2]) {
      Object.assign(runtime.pose, { heading, yaw: heading })
      runtime.sim.skier.crashT = 0
      drawn.play(0.1)
      runtime.sim.skier.crashT = PHYS.crashDuration / 2
      drawn.play(0.2)
      const [left, right] = [joint(part('UpperArm', 0)), joint(part('UpperArm', 1))]
      const [low, high] = left.y < right.y ? [left, right] : [right, left]
      expect(high.y - low.y).toBeGreaterThan(0.1)
      expect(low.z).toBeGreaterThan(high.z)
    }
    // and so do the skis that flew off
    drawn.play(6)
    for (const ski of drawn.parts('LooseSki')) {
      const up = new THREE.Vector3(0, 1, 0).transformDirection(ski.matrixWorld)
      const { x, z } = joint(ski)
      const [ex, ez] = [terrainHeight(x + 1, z) - terrainHeight(x - 1, z), terrainHeight(x, z + 1) - terrainHeight(x, z - 1)]
      expect(up.dot(new THREE.Vector3(-ex, 2, -ez).normalize())).toBeGreaterThan(0.985)
    }
  })
})
