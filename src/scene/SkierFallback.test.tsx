import { extend } from '@react-three/fiber'
import { act } from 'react'
import { expect, it, vi } from 'vitest'

vi.hoisted(() => {
  // the real runtime puts a dev handle on `window`, which Node doesn't have
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

const THREE = await import('three')
const { BoxGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial } = THREE
// <Canvas> does this in the game
extend({ BoxGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial })
const { runtime } = await import('../game/runtime')
const { course } = runtime.sim
const { terrainHeight } = await import('../game/terrain')
const { FallbackSkier } = await import('./SkierFallback')
const { drawnSnowHeight } = await import('./snowMesh')
const { createTestRoot } = await import('./testRoot')

it('stands on bumps and kickers with its skis along them', async () => {
  const root = await createTestRoot()
  // oxlint-disable-next-line typescript/require-await -- only the async form of `act` flushes R3F's root
  const store = await act(async () => root.render(<FallbackSkier />))
  const { scene, advance } = store.getState()
  const lowestGap = (surface: (x: number, z: number) => number) => {
    advance(0)
    scene.updateMatrixWorld(true)
    const gaps: number[] = []
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !(o.geometry instanceof THREE.BoxGeometry)) return // the skis are the boxes
      const pos = o.geometry.getAttribute('position')
      for (let i = 0; i < pos.count; i++) {
        const p = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld)
        gaps.push(p.y - surface(p.x, p.z))
      }
    })
    expect(gaps).toHaveLength(48)
    return Math.min(...gaps)
  }
  for (let z = 345; z < 420; z += 1.3) {
    Object.assign(runtime.pose, { x: 0, y: 0, z, ground: terrainHeight(0, z) })
    const gap = lowestGap(drawnSnowHeight)
    expect(gap).toBeGreaterThan(-0.01)
    expect(gap).toBeLessThan(0.25)
  }
  for (const ramp of course.ramps) {
    const pad = terrainHeight(ramp.x, ramp.z)
    Object.assign(runtime.pose, { x: ramp.x, y: ramp.h / 2, z: ramp.z, ground: pad })
    const gap = lowestGap((_, z) => pad + ((z - ramp.z) / ramp.l + 0.5) * ramp.h)
    expect(gap).toBeGreaterThan(0)
    expect(gap).toBeLessThan(0.06)
  }
  act(() => {
    root.unmount()
  })
})
