import { extend } from '@react-three/fiber'
import { act, type ReactNode } from 'react'
import * as THREE from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { generateCourse, type Obstacle } from '../game/course'

vi.hoisted(() => {
  // the real runtime puts a dev handle on `window`, which Node doesn't have
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})
vi.stubGlobal(
  'document',
  Object.assign(new EventTarget(), { createElement: () => ({ getContext: () => ({ fillRect: () => {}, fillText: () => {} }) }) }),
)
// the whole scene of World.tsx in a root that never draws
vi.mock(import('@react-three/fiber'), async (original) => ({
  ...(await original()),
  Canvas: ({ children }: { children?: ReactNode }) => <>{children}</>,
}))
vi.mock('./Skier', () => ({ Skier: () => null }))

const { runtime, switchCourse } = await import('../game/runtime')
const { createTerrain } = await import('../game/terrain')
const { createTestRoot } = await import('./testRoot')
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
  MeshLambertMaterial: THREE.MeshLambertMaterial,
  MeshStandardMaterial: THREE.MeshStandardMaterial,
  PlaneGeometry: THREE.PlaneGeometry,
  ShaderMaterial: THREE.ShaderMaterial,
})

const first = runtime.sim.course
const second = generateCourse(2)

let root: Awaited<ReturnType<typeof createTestRoot>>
let scene: THREE.Scene
beforeEach(async () => {
  root = await createTestRoot()
  act(() => {
    root.render(<World />)
  })
  ;({ scene } = root.render(<World />).getState())
})
afterEach(() => {
  act(() => {
    root.unmount()
  })
})

const isGeometry = (value: unknown): value is THREE.BufferGeometry => value instanceof THREE.BufferGeometry

/** What is drawn: every mesh with its geometry. */
const meshes = () => {
  const found: { mesh: THREE.Object3D; geometry: THREE.BufferGeometry }[] = []
  scene.traverse((mesh) => {
    const geometry: unknown = mesh instanceof THREE.Mesh ? mesh.geometry : null
    if (isGeometry(geometry)) found.push({ mesh, geometry })
  })
  return found
}

/** Where the trees and rocks stand in the scene, each as x, height of its foot and z, from the start down: as text, which compares fast. */
function standing() {
  const matrix = new THREE.Matrix4()
  return meshes()
    .map(({ mesh }) => mesh)
    .filter((mesh) => mesh instanceof THREE.InstancedMesh)
    .filter((mesh) => mesh.frustumCulled) // the spray of the skis isn't
    .flatMap((mesh) =>
      Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, matrix)
        return new THREE.Vector3().setFromMatrixPosition(matrix).toArray()
      }),
    )
    .toSorted((a, b) => a[2] - b[2] || a[0] - b[0])
    .join(' ')
}

const expected = (obstacles: Obstacle[], snow: (x: number, z: number) => number) =>
  obstacles
    .filter((o) => o.kind !== 'pole')
    .map((o) => [o.x, snow(o.x, o.z), o.z].map(Math.fround))
    .toSorted(([xa = 0, , za = 0], [xb = 0, , zb = 0]) => za - zb || xa - xb)
    .join(' ')

it('builds the scene of another course and frees what it replaces', async () => {
  expect(standing() === expected(first.obstacles, createTerrain(first.ramps)), 'the first course').toBe(true)

  const kept = new Set<THREE.BufferGeometry>()
  const freed = new Set<THREE.BufferGeometry>()
  for (const { geometry } of meshes())
    geometry.addEventListener('dispose', () => {
      freed.add(geometry)
    })
  const old = new Set(meshes().map(({ geometry }) => geometry))
  act(() => {
    switchCourse(second)
  })
  expect(standing() === expected(second.obstacles, createTerrain(second.ramps)), 'the second course').toBe(true)
  for (const { geometry } of meshes()) if (old.has(geometry)) kept.add(geometry)
  // R3F frees things once it has nothing else to do
  await vi.waitFor(() => {
    expect(freed.size + kept.size).toBe(old.size)
  })
  expect(freed.size).toBeGreaterThan(30)
  expect(kept.size).toBeLessThan(10) // the banner, the sky and the spray
}, 20_000) // builds the slope twice, which takes CI seconds

/** How many meshes the lift has: poles with chairs, and cables. */
const lift = () => ['lift', 'cables'].map((name) => scene.getObjectsByProperty('name', name).length)

it('draws no lift on a course without poles, and the lift again on one with poles', () => {
  act(() => {
    switchCourse({ ...second, obstacles: second.obstacles.filter((o) => o.kind !== 'pole') })
  })
  expect(lift()).toEqual([0, 0])
  act(() => {
    switchCourse(second)
  })
  expect(lift()).toEqual([1, 1])
}, 20_000)
