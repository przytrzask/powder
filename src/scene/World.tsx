import { Canvas } from '@react-three/fiber'
import { Suspense, useRef } from 'react'
import * as THREE from 'three'

import { useGame } from '../game/store'
import { Features } from './Features'
import { GameLoop } from './GameLoop'
import { Obstacles } from './Obstacles'
import { Skier } from './Skier'
import { FallbackSkier, SkierModelBoundary } from './SkierFallback'
import { Sky } from './Sky'
import { SnowPuffs } from './SnowPuffs'
import { Terrain } from './Terrain'
import { setTheme, THEMES, useTheme } from './theme'
import { Tracks } from './Tracks'

// Dev-only: `__powderTheme('sunset')` in the console recolours the running scene; 'morning' goes back.
if (import.meta.env.DEV) {
  Object.assign(window, {
    __powderTheme: (name: keyof typeof THEMES) => {
      setTheme(THEMES[name])
    },
  })
}

/** The skier model, or a primitive stand-in if it fails to load; retried when another skier is picked. */
function SafeSkier() {
  const character = useGame((s) => s.character)
  return (
    <SkierModelBoundary key={character} fallback={<FallbackSkier />}>
      <Suspense fallback={null}>
        <Skier />
      </Suspense>
    </SkierModelBoundary>
  )
}

function Scene() {
  const sun = useRef<THREE.DirectionalLight>(null)
  const theme = useTheme()
  return (
    <>
      <color attach="background" args={[theme.horizon]} />
      {/* distances are driven per camera mode in GameLoop */}
      <fog attach="fog" args={[theme.horizon, 150, 400]} />
      <hemisphereLight color={theme.skyLight} groundColor={theme.groundLight} intensity={theme.skyLightIntensity} />
      <directionalLight
        ref={sun}
        intensity={theme.sunIntensity}
        color={theme.sun}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-radius={theme.shadowRadius}
        shadow-intensity={theme.shadowIntensity}
        shadow-camera-left={-65}
        shadow-camera-right={65}
        shadow-camera-top={65}
        shadow-camera-bottom={-65}
        shadow-camera-near={1}
        shadow-camera-far={180}
      />
      <Sky />
      <Terrain />
      <Obstacles />
      <Features />
      <Tracks />
      <SafeSkier />
      <SnowPuffs />
      <GameLoop sun={sun} />
    </>
  )
}

export function World() {
  return (
    <Canvas
      shadows={{ type: THREE.PCFShadowMap }}
      dpr={[1, 2]}
      camera={{ fov: 38, near: 1, far: 260 }}
      gl={{ antialias: true, toneMapping: THREE.NeutralToneMapping }}
    >
      <Scene />
    </Canvas>
  )
}
