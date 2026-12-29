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
    play: (seconds: number) => {
      for (const end = time + seconds; time < end; time += 1 / 60) advance(time)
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

/** Where one part sits as seen from another. */
const seenFrom = (from: Mesh, mesh: Mesh) => from.matrixWorld.clone().invert().multiply(mesh.matrixWorld).elements

const lowest = (mesh: Mesh) => Math.min(...points(mesh).map((p) => p.y))

/** Whether a part and everything it hangs from is visible. */
function shown(mesh: Mesh) {
  let visible = true
  mesh.traverseAncestors((o) => {
    visible &&= o.visible
  })
  return visible && mesh.visible
}

/** Metres from the glove to the nearest point of the skis. */
function gloveToSki(arm: Mesh, skis: Mesh[]) {
  const pos = arm.geometry.getAttribute('position')
  const glove = new THREE.Box3()
  for (let i = 0; i < pos.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(pos, i)
    if (p.y < -0.46) glove.expandByPoint(p) // below the cuff there is only the glove, in every model
  }
  const toArm = arm.matrixWorld.clone().invert()
  const scale = arm.getWorldScale(new THREE.Vector3()).x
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

/** which hand each grab uses, by its place in `parts('Arm')` */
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
    drawn.play(1)
  })

  function expectSkisOnSnow() {
    const snow = terrainHeight(runtime.pose.x, runtime.pose.z)
    for (const i of [0, 1]) {
      expect(shown(part('Ski', i))).toBe(true)
      const base = lowest(part('Ski', i))
      expect(base - snow).toBeGreaterThanOrEqual(0)
      expect(base - snow).toBeLessThan(0.05)
      expect(Math.abs(lowest(part('Boots')) - (base + SKI_THICKNESS))).toBeLessThan(0.01)
    }
  }

  it('rides with the skis on the snow and the boots on the skis', () => {
    expectSkisOnSnow()
  })

  it('rides every kicker with the skis on its deck, from entry to lip', () => {
    for (const ramp of course.ramps) {
      for (const t of [0, 0.5, 1]) {
        const y = ramp.h * t
        Object.assign(runtime.pose, { x: ramp.x, z: ramp.z + ramp.l * (t - 0.5), y })
        drawn.play(0.05)
        const base = lowest(part('Ski')) - (terrainHeight(ramp.x, ramp.z) + y)
        expect(base).toBeGreaterThanOrEqual(0)
        expect(base).toBeLessThan(0.05)
      }
    }
    Object.assign(runtime.pose, createPose())
  })

  it.each(GRABS)('keeps the boots on the skis and the glove on the ski in a %s grab', (grab, hand) => {
    const riding = seenFrom(part('Ski'), part('Boots'))
    Object.assign(runtime.sim.skier, { airborne: true, grabbing: grab })
    drawn.play(1)
    for (const [i, value] of seenFrom(part('Ski'), part('Boots')).entries()) expect(value).toBeCloseTo(riding[i] ?? Number.NaN, 5)
    expect(gloveToSki(part('Arm', hand), drawn.parts('Ski'))).toBeLessThan(0.02)

    Object.assign(runtime.sim.skier, { airborne: false, grabbing: null })
    drawn.play(1)
    expectSkisOnSnow()
  })

  it('loses the skis but not the boots when a grab ends in a crash, and gets back up on them', () => {
    Object.assign(runtime.sim.skier, { airborne: true, grabbing: 'mute' })
    drawn.play(1)
    Object.assign(runtime.sim.skier, { airborne: false, grabbing: null, crashT: PHYS.crashDuration / 2 })
    drawn.play(0.1)
    expect(drawn.parts('Ski').some(shown)).toBe(false)
    expect(shown(part('Boots'))).toBe(true)
    // the legs are straight in a crash: the boots' origin is right below the ankle (ANKLE_Y)
    const boots = new THREE.Matrix4().makeTranslation(0, -0.2, 0).elements
    for (const [i, value] of seenFrom(part('Shins'), part('Boots')).entries()) expect(value).toBeCloseTo(boots[i] ?? Number.NaN, 5)

    runtime.sim.skier.crashT = 0
    drawn.play(1)
    expectSkisOnSnow()
  })
})
