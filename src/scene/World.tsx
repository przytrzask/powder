import { Canvas } from '@react-three/fiber'
import { Fragment, Suspense, useRef } from 'react'
import * as THREE from 'three'

import { useCourse } from '../game/course'
import { type TimeOfDay, useGame } from '../game/store'
import { forceSnow } from '../game/weather'
import { Features } from './Features'
import { FinishLine, FinishStrip } from './FinishLine'
import { GameLoop } from './GameLoop'
import { Obstacles } from './Obstacles'
import { Skier } from './Skier'
import { FallbackSkier, SkierModelBoundary } from './SkierFallback'
import { Sky } from './Sky'
import { Snowfall } from './Snowfall'
import { SnowPuffs } from './SnowPuffs'
import { Terrain } from './Terrain'
import { useTheme } from './theme'
import { Tracks } from './Tracks'

// Dev-only: `__powderTheme('morning')` in the console picks the time of day in the middle of a run; 'sunset' goes back.
// `__powderSnow(true)` makes it snow now and on every later run, `false` keeps it dry, `null` leaves the next runs to chance.
if (import.meta.env.DEV) {
  Object.assign(window, {
    __powderTheme: (name: TimeOfDay) => {
      useGame.getState().setTimeOfDay(name)
    },
    __powderSnow: (snow: boolean | null) => {
      forceSnow(snow)
      if (snow !== null) useGame.setState({ snowing: snow })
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
  const { scoreKey } = useCourse()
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
      {/* another course gets a new slope, and everything of the old one is freed */}
      <Fragment key={scoreKey}>
        <Terrain />
        <Obstacles />
        <Features />
        <FinishStrip />
      </Fragment>
      <FinishLine />
      <Tracks />
      <SafeSkier />
      <SnowPuffs />
      <Snowfall />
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
