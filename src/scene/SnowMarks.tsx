import { useMemo } from 'react'
import * as THREE from 'three'

import { COURSE } from '../game/config'
import { course } from '../game/runtime'
import { snowPatches } from './snowMesh'
import { useTheme } from './theme'

/** White, solid in the middle and fading out to nothing at the edge. */
const softDisc = (() => {
  const size = 64
  const data = new Uint8Array(size * size * 4).fill(255)
  for (let i = 0; i < size * size; i++) {
    const fromCentre = Math.hypot((i % size) - (size - 1) / 2, Math.floor(i / size) - (size - 1) / 2) / (size / 2 - 1)
    data[i * 4 + 3] = 255 * (1 - THREE.MathUtils.smoothstep(fromCentre, 0.3, 1))
  }
  const texture = new THREE.DataTexture(data, size, size)
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
})()

/** Soft dark rounds where the trees and rocks you can reach meet the snow, so they stand in it and not on it. */
export function SnowMarks() {
  const color = useTheme((t) => t.contact)
  const geometry = useMemo(
    () =>
      snowPatches(
        course.obstacles
          .filter((o) => o.kind !== 'pole' && Math.abs(o.x) < COURSE.corridor + 4)
          .map((o) => ({ x: o.x, z: o.z, r: (o.kind === 'tree' ? 1.75 : 1.95) * o.scale })),
      ),
    [],
  )
  return (
    // under the ski tracks, which are see-through too
    <mesh geometry={geometry} renderOrder={-1}>
      <meshBasicMaterial
        map={softDisc}
        color={color}
        opacity={0.5}
        transparent
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-1}
      />
    </mesh>
  )
}
