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

const { course } = await import('../game/course')
const { ROCK_SHAPES } = await import('./rock')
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
  MeshBasicMaterial: THREE.MeshBasicMaterial,
  MeshStandardMaterial: THREE.MeshStandardMaterial,
  PlaneGeometry: THREE.PlaneGeometry,
})

/** Colours that are the same in every theme: the finish posts and the rainbow under the kickers. */
const FIXED = ['#3a86ff', '#6ac46a', '#8e5bd6', '#d62839', '#e63946', '#f4a261', '#f6d743']

/** A theme with a colour and a number of its own for every field, so nothing can read the wrong one unnoticed. */
const DISTINCT: Theme = {
  snow: '#000001',
  trees: ['#000002', '#000003', '#000004', '#000005'],
  trunk: '#000006',
  // the only red: rocks are drawn in shades of it
  rock: '#ff0000',
  deck: '#000008',
  gates: { red: '#000009', second: '#000010' },
  pole: '#000011',
  runIn: { small: '#000012', medium: '#000013', big: '#000014' },
  lift: { pole: '#000015', arm: '#000016', head: '#000017', cable: '#000018', chair: '#000019' },
  track: '#000020',
  spray: '#000021',
  horizon: '#000022',
  sun: '#000023',
  sunIntensity: 1,
  sunOffset: [2, 3, 4],
  skyLight: '#000024',
  groundLight: '#000025',
  skyLightIntensity: 5,
  shadowIntensity: 6,
  shadowRadius: 7,
  rockSnow: '#000026',
  contact: '#000027',
  deckRim: '#000028',
  deckBank: '#000029',
}
/** What the meshes of `DISTINCT` are drawn with: everything but the air and lights, 22 to 25. */
const MESH_COLORS = Array.from({ length: 29 }, (_, i) => i + 1)
  .filter((n) => n !== 7 && (n < 22 || n > 25))
  .map((n) => `#${String(n).padStart(6, '0')}`)

const hex = (c: THREE.Color) => (c.r > 0 && c.g === 0 && c.b === 0 ? DISTINCT.rock : `#${c.getHexString()}`)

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
  if (
    material instanceof THREE.MeshStandardMaterial ||
    material instanceof THREE.MeshBasicMaterial ||
    material instanceof THREE.LineBasicMaterial
  )
    return [hex(material.color)]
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
    swap(DISTINCT)
    expect(look()).toEqual({
      colors: [...MESH_COLORS, ...FIXED, DISTINCT.rock],
      lights: ['#000024', '#000025', 5, '#000023', 1, 6, 7, 2, 3, 4],
      air: ['#000022', '#000022'],
    })
  })

  it('can be swapped in the running scene and back, keeping every tree in its place', () => {
    const before = look()
    const places = instances()
    for (const theme of [THEMES.sunset, THEMES.morning]) {
      swap(theme)
      const { colors, air } = look()
      expect(air).toEqual([theme.horizon, theme.horizon])
      expect(colors).toEqual(
        expect.arrayContaining([
          theme.snow,
          theme.rockSnow,
          theme.contact,
          theme.deck,
          theme.deckRim,
          theme.deckBank,
          theme.trunk,
          ...theme.trees,
        ]),
      )
      expect(colors).not.toContain(THEMES.today.trunk)
    }
    swap(THEMES.today)
    expect(look()).toEqual(before)
    expect(instances() === places, 'trees and rocks stay where they were').toBe(true)
  })

  it('frees the trees, rocks and kickers it replaces', () => {
    // those with colours baked in
    const old: string[] = []
    const freed: string[] = []
    scene.traverse((o) => {
      const geometry: unknown = o instanceof THREE.Mesh ? o.geometry : null
      if (!(geometry instanceof THREE.BufferGeometry && geometry.hasAttribute('color'))) return
      const { uuid } = geometry
      old.push(uuid)
      geometry.addEventListener('dispose', () => {
        freed.push(uuid)
      })
    })
    expect(old.length).toBe(1 + ROCK_SHAPES + course.ramps.length)
    swap(THEMES.sunset)
    expect(freed.toSorted()).toEqual(old.toSorted())
  })
})
