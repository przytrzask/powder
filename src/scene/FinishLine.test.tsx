import type { ReactElement, ReactNode } from 'react'
import * as THREE from 'three'
import { expect, it, vi } from 'vitest'

import { COURSE } from '../game/config'

// no renderer here: call the component as a plain function and read the elements it returns
vi.mock(import('react'), async (original) => ({ ...(await original()), useMemo: (make) => make(), useEffect: () => {} }))
vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ fillRect: () => {}, fillText: () => {} }) }) })

const { FinishLine, FinishStrip } = await import('./FinishLine')

type Props = { children?: ReactNode; position?: [number, number, number]; geometry?: THREE.BufferGeometry; fog?: boolean }
type Drawn = { z: number; geometry: THREE.BufferGeometry | undefined; fog: boolean }

const isElement = (node: ReactNode): node is ReactElement<Props> => typeof node === 'object' && node !== null && 'props' in node

/** Every mesh with where it stands on the course and whether fog fades it. */
function meshes(node: ReactNode, z = 0): Drawn[] {
  if (Array.isArray(node)) return node.flatMap((child: ReactNode) => meshes(child, z))
  if (!isElement(node)) return []
  const { children, position, geometry } = node.props
  const at = z + (position?.[2] ?? 0)
  if (node.type !== 'mesh') return meshes(children, at)
  const parts = [children].flat()
  const material = parts.find((part) => isElement(part) && part.type === 'meshStandardMaterial')
  return [{ z: at, geometry, fog: !isElement(material) || material.props.fog !== false }]
}

it('stands the banner, its sign and both posts on the line, clear of the fog', () => {
  const upright = meshes(FinishLine())
  const [strip] = meshes(FinishStrip())
  expect(upright).toHaveLength(4)
  for (const { z, fog } of upright) {
    expect(Math.abs(z - COURSE.length)).toBeLessThan(0.5)
    expect(fog).toBe(false)
  }
  // the strip's geometry already sits on the line
  expect(strip?.z).toBe(0)
  expect(new THREE.Box3().setFromObject(new THREE.Mesh(strip?.geometry)).getCenter(new THREE.Vector3()).z).toBeCloseTo(COURSE.length)
})
