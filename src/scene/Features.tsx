import { useMemo } from 'react'
import * as THREE from 'three'

import { RAMP_RUN_IN, type Gate, type Ramp } from '../game/course'
import { course } from '../game/runtime'
import { terrainHeight } from '../game/terrain'
import { FinishLine } from './FinishLine'
import { rampGeometry } from './ramp'
import { type Theme, useTheme } from './theme'

const RAINBOW = ['#e63946', '#f4a261', '#f6d743', '#6ac46a', '#3a86ff', '#8e5bd6']

function RampMesh({ ramp }: { ramp: Ramp }) {
  const geometry = useMemo(() => rampGeometry(ramp), [ramp])
  const color = useTheme((t) => t.deck)
  const stripe = ramp.h / RAINBOW.length

  return (
    <group position={[ramp.x, terrainHeight(ramp.x, ramp.z), ramp.z]}>
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshStandardMaterial color={color} flatShading roughness={0.8} />
      </mesh>
      {RAINBOW.map((c, i) => (
        <mesh key={c} position={[0, ramp.h - stripe * (i + 0.5), ramp.l / 2 + 0.01]}>
          <planeGeometry args={[ramp.w, stripe]} />
          <meshStandardMaterial color={c} roughness={0.6} />
        </mesh>
      ))}
    </group>
  )
}

// Run-in markers: flag pairs that narrow toward the kicker, pennants streaming downhill.
// Colour tells the size, like piste difficulty: green small, blue medium, black big.
const RUN_IN_PAIRS = 4
function rampColor(h: number, { small, medium, big }: Theme['runIn']) {
  if (h < 1) return small
  if (h < 2) return medium
  return big
}

const pennant = (() => {
  const g = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0, 0.8), new THREE.Vector2(1.5, 0.4)]))
  g.rotateY(-Math.PI / 2) // tip points downhill (+z)
  return g
})()

function RunInFlag({ x, z, side, color }: { x: number; z: number; side: number; color: string }) {
  const pole = useTheme((t) => t.pole)
  return (
    <group position={[x, terrainHeight(x, z), z]}>
      <mesh position={[0, 1.1, 0]} castShadow>
        <cylinderGeometry args={[0.05, 0.05, 2.2, 5]} />
        <meshStandardMaterial color={pole} />
      </mesh>
      {/* rolled outward so the arrow shape reads from the top-down camera */}
      <mesh geometry={pennant} position={[0, 1.4, 0]} rotation={[0, 0, -side * 1.1]} castShadow>
        <meshStandardMaterial color={color} side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}

function RunInFlags({ ramp }: { ramp: Ramp }) {
  const sizes = useTheme((t) => t.runIn)
  const color = rampColor(ramp.h, sizes)
  const start = ramp.z - ramp.l / 2
  const flags = []
  for (let i = 0; i < RUN_IN_PAIRS; i++) {
    const t = i / (RUN_IN_PAIRS - 1) // 0 = nearest the kicker
    const z = start - 2 - t * (RAMP_RUN_IN - 2)
    const half = ramp.w / 2 + 0.4 + t * 3
    for (const side of [-1, 1]) flags.push(<RunInFlag key={`${i}:${side}`} x={ramp.x + side * half} z={z} side={side} color={color} />)
  }
  return <>{flags}</>
}

function Flag({ x, z, color }: { x: number; z: number; color: string }) {
  const pole = useTheme((t) => t.pole)
  return (
    <group position={[x, terrainHeight(x, z), z]}>
      <mesh position={[0, 0.9, 0]} castShadow>
        <cylinderGeometry args={[0.04, 0.04, 1.8, 5]} />
        <meshStandardMaterial color={pole} />
      </mesh>
      <mesh position={[0.3, 1.5, 0]} castShadow>
        <boxGeometry args={[0.6, 0.45, 0.04]} />
        <meshStandardMaterial color={color} />
      </mesh>
    </group>
  )
}

function GateMesh({ gate }: { gate: Gate }) {
  const color = useTheme((t) => t.gates[gate.color])
  return (
    <>
      <Flag x={gate.x - gate.halfWidth} z={gate.z} color={color} />
      <Flag x={gate.x + gate.halfWidth} z={gate.z} color={color} />
    </>
  )
}

function Chairlift() {
  const colors = useTheme((t) => t.lift)
  const poles = course.obstacles.filter((o) => o.kind === 'pole')
  const length = course.length + 200
  const cableY = 8.2
  const chairs = useMemo(() => {
    const list: { x: number; z: number }[] = []
    for (let z = -60; z < course.length + 100; z += 16) {
      list.push({ x: course.liftX - 1.8, z }, { x: course.liftX + 1.8, z: z + 8 })
    }
    return list
  }, [])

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
      {[-1.8, 1.8].map((dx) => (
        <mesh key={dx} position={[course.liftX + dx, cableY, course.length / 2]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.03, 0.03, length, 4]} />
          <meshStandardMaterial color={colors.cable} />
        </mesh>
      ))}
      {chairs.map((c) => (
        <group key={`${c.x}:${c.z}`} position={[c.x, cableY, c.z]}>
          <mesh position={[0, -0.9, 0]}>
            <cylinderGeometry args={[0.03, 0.03, 1.8, 4]} />
            <meshStandardMaterial color={colors.cable} />
          </mesh>
          <mesh position={[0, -1.9, 0]} castShadow>
            <boxGeometry args={[1.3, 0.5, 0.7]} />
            <meshStandardMaterial color={colors.chair} roughness={0.5} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

export function Features() {
  return (
    <>
      {course.ramps.map((r) => (
        <RampMesh key={`${r.x}:${r.z}`} ramp={r} />
      ))}
      {course.ramps.map((r) => (
        <RunInFlags key={`run-in:${r.x}:${r.z}`} ramp={r} />
      ))}
      {course.gates.map((g) => (
        <GateMesh key={`${g.x}:${g.z}`} gate={g} />
      ))}
      <Chairlift />
      <FinishLine />
    </>
  )
}
