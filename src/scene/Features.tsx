import { useEffect, useMemo } from 'react'

import { type Ramp, useCourse } from '../game/course'
import { terrainHeight } from '../game/terrain'
import { gatesGeometry } from './gate'
import { cablesGeometry, liftGeometry } from './lift'
import { rampGeometry } from './ramp'
import { useTheme } from './theme'
import { useDispose } from './useDispose'

function RampMesh({ ramp }: { ramp: Ramp }) {
  const deck = useTheme((t) => t.deck)
  const deckRim = useTheme((t) => t.deckRim)
  const deckBank = useTheme((t) => t.deckBank)
  const geometry = useMemo(() => rampGeometry(ramp, { deck, deckRim, deckBank }), [ramp, deck, deckRim, deckBank])
  useEffect(
    () => () => {
      geometry.dispose()
    },
    [geometry],
  )
  return (
    <mesh geometry={geometry} position={[ramp.x, terrainHeight(ramp.x, ramp.z), ramp.z]} castShadow receiveShadow>
      <meshStandardMaterial vertexColors flatShading roughness={0.8} />
    </mesh>
  )
}

/**
 * All gates in one mesh. Not in stretches, as the trees are: together they have about as many triangles as 20 trees, so
 * leaving some out would save next to nothing.
 */
function Gates() {
  const course = useCourse()
  const gates = useTheme((t) => t.gates)
  const flagWhite = useTheme((t) => t.flagWhite)
  const pole = useTheme((t) => t.pole)
  const snow = useTheme((t) => t.snow)
  const geometry = useMemo(() => gatesGeometry(course.gates, { gates, flagWhite, pole, snow }), [course, gates, flagWhite, pole, snow])
  useEffect(
    () => () => {
      geometry.dispose()
    },
    [geometry],
  )
  return (
    <mesh name="gates" geometry={geometry} castShadow>
      <meshLambertMaterial vertexColors />
    </mesh>
  )
}

function Chairlift() {
  const course = useCourse()
  const colors = useTheme((t) => t.lift)
  const geometries = useMemo(() => [cablesGeometry(course), liftGeometry(course, colors)] as const, [course, colors])
  useDispose(geometries)
  const [cables, lift] = geometries
  return (
    <>
      <mesh name="cables" geometry={cables}>
        <meshStandardMaterial color={colors.cable} />
      </mesh>
      <mesh name="lift" geometry={lift} castShadow receiveShadow>
        <meshLambertMaterial vertexColors />
      </mesh>
    </>
  )
}

export function Features() {
  const course = useCourse()
  return (
    <>
      {course.ramps.map((r) => (
        <RampMesh key={`${r.x}:${r.z}`} ramp={r} />
      ))}
      <Gates />
      {/* a course without poles has no lift */}
      {course.obstacles.some((o) => o.kind === 'pole') && <Chairlift />}
    </>
  )
}
