/// <reference types="node" />
import { readFile } from 'node:fs/promises'

import { buildGraph, createRoot, extend } from '@react-three/fiber'
import { act } from 'react'
import type { Mesh, Vector3, WebGLRenderer } from 'three'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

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
const { createPose } = await import('../game/loop')
const { course, runtime } = await import('../game/runtime')
const { createSim } = await import('../game/sim')
const { CHARACTERS, useGame } = await import('../game/store')
const { terrainHeight } = await import('../game/terrain')
const { Skier } = await import('./Skier')

/** The drawn skier: the scene graph of the real component, with nothing rendered to a screen. */
async function drawSkier() {
  const canvas = Object.assign(new EventTarget(), { width: 1, height: 1 })
  const gl = { render: () => {}, setSize: () => {}, setPixelRatio: () => {}, shadowMap: {}, xr: new EventTarget() }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- stand-ins with just what R3F calls when it never draws
  const root = createRoot(canvas as unknown as HTMLCanvasElement)
  await root.configure({
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see above
    gl: gl as unknown as WebGLRenderer,
    frameloop: 'never',
    size: { width: 1, height: 1, top: 0, left: 0 },
  })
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

const lowest = (mesh: Mesh) => Math.min(...points(mesh).map((p) => p.y))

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
const SKI_THICKNESS = 0.045 * 1.7 // art/lowpoly.py, as drawn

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
    Object.assign(runtime.pose, { heading: 0, yaw: 0, flip: 0 })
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
    const snow = terrainHeight(runtime.pose.x, runtime.pose.z)
    for (const i of [0, 1]) {
      expect(shown(part('Ski', i))).toBe(true)
      const base = lowest(part('Ski', i))
      expect(base - snow).toBeGreaterThanOrEqual(0)
      expect(base - snow).toBeLessThan(0.05)
      expect(Math.abs(lowest(part('Boot', i)) - (base + SKI_THICKNESS))).toBeLessThan(0.01)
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
      for (const t of [0, 0.5, 1]) {
        const y = ramp.h * t
        Object.assign(runtime.pose, { x: ramp.x, z: ramp.z + ramp.l * (t - 0.5), y })
        drawn.play(0.05)
        for (const i of [0, 1]) {
          const base = lowest(part('Ski', i)) - (terrainHeight(ramp.x, ramp.z) + y)
          expect(base).toBeGreaterThanOrEqual(0)
          expect(base).toBeLessThan(0.05)
        }
      }
    }
    Object.assign(runtime.pose, createPose())
  })

  /** Turns at full rate for half a second; +1 towards +x. */
  function carve(direction: number, switchStance: boolean) {
    runtime.sim.skier.speed = 14
    drawn.play(0.5, (dt) => {
      runtime.pose.heading += direction * PHYS.turnRate * dt
      runtime.pose.yaw = runtime.pose.heading + (switchStance ? Math.PI : 0)
    })
  }

  it.each([
    ['one way', 1, false],
    ['the other way', -1, false],
    ['riding switch', 1, true],
  ])('stretches the outside leg and bends the inside knee in a carve, %s', (_, direction, switchStance) => {
    Object.assign(runtime.pose, { heading: 0, yaw: switchStance ? Math.PI : 0 })
    drawn.play(0.5)
    carve(direction, switchStance)
    const inside = direction * (switchStance ? -1 : 1) > 0 ? 1 : 0
    const outside = 1 - inside
    expect(legLength(outside)).toBeGreaterThan(legLength(inside) * 1.15)
    expect(kneeBend(outside)).toBeGreaterThan(150)
    expect(kneeBend(inside)).toBeLessThan(120)
    expect(forward(inside)).toBeGreaterThan(forward(outside) + 0.05) // inside foot ahead
    // both skis stay down, on their edges
    const snow = terrainHeight(runtime.pose.x, runtime.pose.z)
    for (const i of [0, 1]) {
      expect(lowest(part('Ski', i)) - snow).toBeGreaterThan(-0.01)
      expect(lowest(part('Ski', i)) - snow).toBeLessThan(0.05)
    }
    expectBootsOnLegsAndSkis()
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
    const ridingAnkles = [0, 1].map((i) => joint(part('Boot', i)).y)
    Object.assign(runtime.sim.skier, { airborne: true, grabbing: grab })
    drawn.play(1)
    expect(gloveToSki(part('Forearm', hand), drawn.parts('Ski'))).toBeLessThan(0.02)
    expect(elbowBend(hand)).toBeGreaterThan(100)
    expect(elbowBend(hand)).toBeLessThan(160)
    // the skier comes down to the skis: they are not lifted to the hand
    for (const [i, riding] of ridingAnkles.entries()) expect(joint(part('Boot', i)).y - riding).toBeLessThan(0.08)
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
})
