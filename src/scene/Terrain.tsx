import { useMemo } from 'react'

import { snowGeometry } from './snowMesh'
import { useTheme } from './theme'

export function Terrain() {
  const geometry = useMemo(() => snowGeometry(), [])
  const color = useTheme((t) => t.snow)

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial color={color} roughness={0.95} />
    </mesh>
  )
}
