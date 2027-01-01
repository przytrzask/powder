import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import { type Course, type Ramp, useCourse } from '../game/course'
import { terrainHeight } from '../game/terrain'
import { gatesGeometry } from './gate'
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

const CABLE_Y = 8.2

/** The lift's chairs, and the cables with the hangers on them: two meshes, as they are too many for one each. */
function liftGeometry(course: Course) {
  const hangers = [-1.8, 1.8].map((dx) =>
    new THREE.CylinderGeometry(0.03, 0.03, course.length + 200, 4)
      .rotateX(Math.PI / 2)
      .translate(course.liftX + dx, CABLE_Y, course.length / 2),
  )
  const chairs: THREE.BufferGeometry[] = []
  for (let row = -60; row < course.length + 100; row += 16) {
    for (const [x, z] of [
      [course.liftX - 1.8, row],
      [course.liftX + 1.8, row + 8],
    ] as const) {
      hangers.push(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 4).translate(x, CABLE_Y - 0.9, z))
      chairs.push(new THREE.BoxGeometry(1.3, 0.5, 0.7).translate(x, CABLE_Y - 1.9, z))
    }
  }
  return [mergeGeometries(hangers), mergeGeometries(chairs)] as const
}

function Chairlift() {
  const course = useCourse()
  const colors = useTheme((t) => t.lift)
  const poles = course.obstacles.filter((o) => o.kind === 'pole')
  const geometries = useMemo(() => liftGeometry(course), [course])
  useDispose(geometries)
  const [cables, chairs] = geometries

  return (
    <group>
      {poles.map((p) => (
        <group key={p.z} position={[p.x, terrainHeight(p.x, p.z), p.z]}>
          <mesh position={[0, 4.5, 0]} castShadow>
            <cylinderGeometry args={[0.18, 0.25, 9, 8]} />
            <meshStandardMaterial color={colors.pole} metalness={0.3} roughness={0.5} />
          </mesh>
          <mesh position={[0, 8.6, 0]} castShadow>
            <boxGeometry args={[4.2, 0.25, 0.35]} />
            <meshStandardMaterial color={colors.arm} />
          </mesh>
          <mesh position={[0, 7.4, 0]} castShadow>
            <boxGeometry args={[0.5, 0.9, 0.5]} />
            <meshStandardMaterial color={colors.head} />
          </mesh>
        </group>
      ))}
      <mesh name="cables" geometry={cables}>
        <meshStandardMaterial color={colors.cable} />
      </mesh>
      <mesh name="chairs" geometry={chairs} castShadow>
        <meshStandardMaterial color={colors.chair} roughness={0.5} />
      </mesh>
    </group>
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
      <Chairlift />
    </>
  )
}
