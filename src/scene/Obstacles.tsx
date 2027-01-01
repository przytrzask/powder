import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import { type Obstacle, useCourse } from '../game/course'
import { terrainHeight } from '../game/terrain'
import { ROCK_SHAPES, rockGeometry, rockScale, rockShape } from './rock'
import { SnowMarks } from './SnowMarks'
import { stretches } from './stretches'
import { type Theme, useTheme } from './theme'

function colored(g: THREE.BufferGeometry, color: string) {
  const c = new THREE.Color(color)
  const g2 = g.index ? g.toNonIndexed() : g
  const colors = new Float32Array(g2.getAttribute('position').count * 3)
  for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i)
  g2.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  g2.deleteAttribute('uv')
  return g2
}

function treeGeometry(trunk: string, [c0, c1, c2, c3]: Theme['trees']) {
  const parts = [colored(new THREE.CylinderGeometry(0.15, 0.2, 1, 6).translate(0, 0.5, 0), trunk)]
  const tiers = [
    { r: 1.5, h: 2.2, y: 0.7, c: c0 },
    { r: 1.15, h: 1.9, y: 1.8, c: c1 },
    { r: 0.8, h: 1.6, y: 2.8, c: c2 },
    { r: 0.45, h: 1.1, y: 3.7, c: c3 },
  ]
  for (const t of tiers) parts.push(colored(new THREE.ConeGeometry(t.r, t.h, 8).translate(0, t.y + t.h / 2, 0), t.c))
  const g = mergeGeometries(parts)
  g.computeVertexNormals()
  return g
}

const treeScale = (o: Obstacle) => new THREE.Vector3(o.scale, o.scale * 1.05, o.scale)

// Lengths of slope (m) that are drawn or left out as one. Rocks have few triangles, but each of their shapes is a draw call.
const TREES = 100
const ROCKS = 250

function useStretches(wanted: (o: Obstacle) => boolean, length: number) {
  const { obstacles } = useCourse()
  return useMemo(() => stretches(obstacles.filter(wanted), length), [obstacles, wanted, length])
}

const isTree = (o: Obstacle) => o.kind === 'tree'
/** For each shape, whether something is a rock of it. */
const IS_ROCK = Array.from({ length: ROCK_SHAPES }, (_, shape) => (o: Obstacle) => o.kind === 'rock' && rockShape(o) === shape)

type InstancesProps = { items: Obstacle[]; geometry: THREE.BufferGeometry; scaleFor: (o: Obstacle) => THREE.Vector3; roughness: number }

/** The trees, or the rocks of one shape, on one stretch of the slope. */
function Instances({ items, geometry, scaleFor, roughness }: InstancesProps) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const mesh = ref.current!
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    for (const [i, o] of items.entries()) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), o.rot)
      m.compose(new THREE.Vector3(o.x, terrainHeight(o.x, o.z), o.z), q, scaleFor(o))
      mesh.setMatrixAt(i, m)
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [items, scaleFor])
  return (
    // as a prop, not in `args`: those rebuild the mesh when they change, and it would lose every tree's place
    <instancedMesh ref={ref} args={[undefined, undefined, items.length]} geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial vertexColors flatShading roughness={roughness} />
    </instancedMesh>
  )
}

function Trees() {
  const groups = useStretches(isTree, TREES)
  const trunk = useTheme((t) => t.trunk)
  const trees = useTheme((t) => t.trees)
  const geometry = useMemo(() => treeGeometry(trunk, trees), [trunk, trees])
  useEffect(
    () => () => {
      geometry.dispose()
    },
    [geometry],
  )
  return groups.map((items) => <Instances key={items[0]?.z} items={items} geometry={geometry} scaleFor={treeScale} roughness={0.9} />)
}

/** The rocks of one shape. */
function Rocks({ shape, isRock }: { shape: number; isRock: (o: Obstacle) => boolean }) {
  const groups = useStretches(isRock, ROCKS)
  const rock = useTheme((t) => t.rock)
  const rockSnow = useTheme((t) => t.rockSnow)
  const geometry = useMemo(() => rockGeometry(shape, { rock, rockSnow }), [shape, rock, rockSnow])
  useEffect(
    () => () => {
      geometry.dispose()
    },
    [geometry],
  )
  return groups.map((items) => <Instances key={items[0]?.z} items={items} geometry={geometry} scaleFor={rockScale} roughness={1} />)
}

export function Obstacles() {
  return (
    <>
      <Trees />
      {IS_ROCK.map((isRock, shape) => (
        <Rocks key={shape} shape={shape} isRock={isRock} />
      ))}
      <SnowMarks />
    </>
  )
}
