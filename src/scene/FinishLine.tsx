import { useMemo } from 'react'
import * as THREE from 'three'

import { COURSE } from '../game/config'
import { bannerGeometry, checkerTexture, FINISH, finishStripGeometry } from './finish'

const POST_TOP = FINISH.bannerBottom + FINISH.bannerHeight
const POST_FOOT = -1 // sunk, so the posts never float over a dip

function signTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = Math.round((canvas.width * FINISH.bannerHeight) / FINISH.signWidth)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#d62839'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#ffffff'
  ctx.font = `900 ${canvas.height * 0.82}px system-ui, sans-serif`
  ctx.letterSpacing = '24px'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('FINISH', canvas.width / 2, canvas.height * 0.54)
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/**
 * An upright banner to see coming in the chase camera, and a checkered strip on the snow where the clock stops
 * (what the classic camera sees). The banner ignores the fog, which would half hide it 100 m out.
 */
export function FinishLine() {
  const strip = useMemo(() => finishStripGeometry(), [])
  const banner = useMemo(() => bannerGeometry(FINISH.width), [])
  const sign = useMemo(() => bannerGeometry(FINISH.signWidth), [])
  const stripChecks = useMemo(() => checkerTexture(FINISH.width, FINISH.stripDepth), [])
  const bannerChecks = useMemo(() => checkerTexture(62, 2), [])
  const signMap = useMemo(() => signTexture(), [])

  return (
    <>
      <mesh geometry={strip} receiveShadow>
        <meshStandardMaterial map={stripChecks} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
      </mesh>
      <group position={[0, 0, COURSE.length]}>
        <mesh geometry={banner} castShadow>
          <meshStandardMaterial map={bannerChecks} side={THREE.DoubleSide} fog={false} />
        </mesh>
        <mesh geometry={sign} position={[0, 0, -0.12]}>
          <meshStandardMaterial map={signMap} fog={false} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * (FINISH.width / 2), (POST_TOP + POST_FOOT) / 2, 0]} castShadow>
            <boxGeometry args={[0.6, POST_TOP - POST_FOOT, 0.6]} />
            <meshStandardMaterial color="#d62839" fog={false} />
          </mesh>
        ))}
      </group>
    </>
  )
}
