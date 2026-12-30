import { extend } from '@react-three/fiber'
import { act, type ReactNode } from 'react'
import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Theme } from './theme'

vi.hoisted(() => {
  // the real runtime puts a dev handle on `window`, which Node doesn't have
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})
vi.stubGlobal(
  'document',
  Object.assign(new EventTarget(), { createElement: () => ({ getContext: () => ({ fillRect: () => {}, fillText: () => {} }) }) }),
)

// the whole scene of World.tsx in a root that never draws; the skiers bring their own colours
vi.mock(import('@react-three/fiber'), async (original) => ({
  ...(await original()),
  Canvas: ({ children }: { children?: ReactNode }) => <>{children}</>,
}))
vi.mock('./Skier', () => ({ Skier: () => null }))

const { createTestRoot } = await import('./testRoot')
const { setTheme, THEMES } = await import('./theme')
const { World } = await import('./World')
// <Canvas> does this in the game
extend({
  BoxGeometry: THREE.BoxGeometry,
  Color: THREE.Color,
  CylinderGeometry: THREE.CylinderGeometry,
  DirectionalLight: THREE.DirectionalLight,
  Fog: THREE.Fog,
  Group: THREE.Group,
  HemisphereLight: THREE.HemisphereLight,
  InstancedMesh: THREE.InstancedMesh,
  LineBasicMaterial: THREE.LineBasicMaterial,
  LineSegments: THREE.LineSegments,
  Mesh: THREE.Mesh,
  MeshStandardMaterial: THREE.MeshStandardMaterial,
  PlaneGeometry: THREE.PlaneGeometry,
})

/** Colours that are the same in every theme: the finish posts and the rainbow under the kickers. */
const FIXED = ['#3a86ff', '#6ac46a', '#8e5bd6', '#d62839', '#e63946', '#f4a261', '#f6d743']

const hex = (c: THREE.Color) => `#${c.getHexString()}`

/** A theme of nothing but this one colour and this one number. */
const flat = (c: string, n: number): Theme => ({
  snow: c,
  horizon: c,
  sun: c,
  sunIntensity: n,
  sunOffset: [n, n, n],
  skyLight: c,
  groundLight: c,
  skyLightIntensity: n,
  shadowIntensity: n,
  shadowRadius: n,
  trees: [c, c, c, c],
  trunk: c,
  rock: c,
  deck: c,
  gates: { red: c, second: c },
  pole: c,
  runIn: { small: c, medium: c, big: c },
  lift: { pole: c, arm: c, head: c, cable: c, chair: c },
  track: c,
  spray: c,
})

/** The colours a mesh is drawn with: baked into its geometry, or its material's. The checkered finish has a texture instead. */
function colorsOf(o: THREE.Object3D) {
  if (!(o instanceof THREE.Mesh || o instanceof THREE.LineSegments)) return []
  const geometry: unknown = o.geometry
  const material: unknown = o.material
  if (material instanceof THREE.MeshStandardMaterial && material.map) return []
  if (material instanceof THREE.MeshStandardMaterial && material.vertexColors && geometry instanceof THREE.BufferGeometry) {
    const baked: unknown = geometry.getAttribute('color')
    if (!(baked instanceof THREE.BufferAttribute)) throw new TypeError(`${o.type} has no colours baked in`)
    return Array.from({ length: baked.count }, (_, i) => hex(new THREE.Color().fromBufferAttribute(baked, i)))
  }
  if (material instanceof THREE.MeshStandardMaterial || material instanceof THREE.LineBasicMaterial) return [hex(material.color)]
  throw new Error(`${o.type} has a material this test can't read`)
}

let root: Awaited<ReturnType<typeof createTestRoot>>
let scene: THREE.Scene
let advance: (time: number) => void

const swap = (theme: Theme) => {
  act(() => {
    setTheme(theme)
  })
  advance(1)
}

/** Everything in the scene that a theme sets, as plain data. */
function look() {
  const colors = new Set<string>()
  const lights: unknown[] = []
  scene.traverse((o) => {
    for (const c of colorsOf(o)) colors.add(c)
    if (o instanceof THREE.HemisphereLight) lights.push(hex(o.color), hex(o.groundColor), o.intensity)
    if (o instanceof THREE.DirectionalLight) {
      const offset = o.position.clone().sub(o.target.position)
      lights.push(hex(o.color), o.intensity, o.shadow.intensity, o.shadow.radius, ...offset.toArray().map((n) => Math.round(n * 100) / 100))
    }
  })
  const { background, fog } = scene
  const air = [background instanceof THREE.Color && hex(background), fog && hex(fog.color)]
  return { colors: [...colors].toSorted(), lights, air }
}

/** Every tree, rock and snow chunk: which mesh draws it, and where. */
const instances = () =>
  JSON.stringify(scene.children.filter((o) => o instanceof THREE.InstancedMesh).map((mesh) => [mesh.uuid, ...mesh.instanceMatrix.array]))

beforeEach(async () => {
  setTheme(THEMES.today)
  root = await createTestRoot()
  // oxlint-disable-next-line typescript/require-await -- only the async form of `act` flushes R3F's root
  const store = await act(async () => root.render(<World />))
  ;({ scene, advance } = store.getState())
  advance(0)
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
})

describe('the theme', () => {
  it('sets every colour and light in the scene, except the rainbow stripes and the finish banner', () => {
    expect(look().colors).toContain(THEMES.today.trunk)
    swap(flat('#010203', 7))
    expect(look()).toEqual({
      colors: ['#010203', ...FIXED],
      lights: ['#010203', '#010203', 7, '#010203', 7, 7, 7, 7, 7, 7],
      air: ['#010203', '#010203'],
    })
  })

  it('can be swapped in the running scene and back, keeping every tree in its place', () => {
    const before = look()
    const places = instances()
    for (const theme of [THEMES.sunset, THEMES.morning]) {
      swap(theme)
      const { colors, air } = look()
      expect(air).toEqual([theme.horizon, theme.horizon])
      expect(colors).toEqual(expect.arrayContaining([theme.snow, theme.rock, theme.trunk, ...theme.trees]))
      expect(colors).not.toContain(THEMES.today.trunk)
    }
    swap(THEMES.today)
    expect(look()).toEqual(before)
    expect(instances() === places, 'trees and rocks stay where they were').toBe(true)
  })

  it('frees the trees it replaces', () => {
    const trees = scene.children.find((o) => o instanceof THREE.InstancedMesh)
    const geometry: unknown = trees?.geometry
    if (!(geometry instanceof THREE.BufferGeometry)) throw new TypeError('no trees in the scene')
    const freed = vi.fn<() => void>()
    geometry.addEventListener('dispose', freed)
    swap(THEMES.sunset)
    expect(freed).toHaveBeenCalledTimes(1)
  })
})
