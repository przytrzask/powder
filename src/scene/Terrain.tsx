import { useMemo } from 'react'

import { shadeSnow } from './snowMaterial'
import { snowPieces } from './snowMesh'
import { useTheme } from './theme'
import { useDispose } from './useDispose'

export function Terrain() {
  const pieces = useMemo(() => snowPieces(), [])
  useDispose(pieces)
  const color = useTheme((t) => t.snow)

  return (
    <>
      {pieces.map((geometry) => (
        <mesh key={geometry.uuid} geometry={geometry} receiveShadow>
          <meshLambertMaterial color={color} onBeforeCompile={shadeSnow} />
        </mesh>
      ))}
    </>
  )
}
