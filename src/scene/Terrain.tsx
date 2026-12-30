import { useMemo } from 'react'

import { shadeSnow } from './snowMaterial'
import { snowGeometry } from './snowMesh'
import { useTheme } from './theme'

export function Terrain() {
  const geometry = useMemo(() => snowGeometry(), [])
  const color = useTheme((t) => t.snow)

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshLambertMaterial color={color} onBeforeCompile={shadeSnow} />
    </mesh>
  )
}
