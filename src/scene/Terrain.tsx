import { useMemo } from 'react'

import { snowGeometry } from './snowMesh'

export function Terrain() {
  const geometry = useMemo(() => snowGeometry(), [])

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial color="#ffffff" roughness={0.95} />
    </mesh>
  )
}
