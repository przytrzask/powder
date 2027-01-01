import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'

import { type Obstacle, useCourse } from '../game/course'
import { terrainHeight } from '../game/terrain'
import { hideNearUndersides, pineGeometry, pineOf } from './pine'
import { ROCK_SHAPES, rockGeometry, rockScale, rockShape } from './rock'
import { SnowMarks } from './SnowMarks'
import { stretches } from './stretches'
import { useTheme } from './theme'

// How much slope (m) is drawn or left out as one. Trees have the most triangles, so theirs is cut finer, left and right
// of the middle apart. Rocks have few, but each of their shapes is a draw call.
const TREES = { length: 50, width: 100 }
const ROCKS = { length: 250 }

function useStretches(wanted: (o: Obstacle) => boolean, { length, width }: { length: number; width?: number }) {
  const { obstacles } = useCourse()
  return useMemo(() => stretches(obstacles.filter(wanted), length, width), [obstacles, wanted, length, width])
}

const isTree = (o: Obstacle) => o.kind === 'tree'
/** For each shape, whether something is a rock of it. */
const IS_ROCK = Array.from({ length: ROCK_SHAPES }, (_, shape) => (o: Obstacle) => o.kind === 'rock' && rockShape(o) === shape)

/** How an obstacle stands on the snow, and for trees how much of each morph target of their geometry it gets. */
type Stance = { turn: THREE.Quaternion; scale: THREE.Vector3; morph?: number[] }
type InstancesProps = {
  items: Obstacle[]
  geometry: THREE.BufferGeometry
  stance: (o: Obstacle) => Stance
  /** the material. No corners are shared, so the geometry's own normals are flat; `flatShading` would ignore those of morph targets */
  children: ReactNode
}

const UP = new THREE.Vector3(0, 1, 0)
const treeStance = (o: Obstacle): Stance => ({ ...pineOf(o), scale: new THREE.Vector3().setScalar(o.scale) })
const rockStance = (o: Obstacle): Stance => ({ turn: new THREE.Quaternion().setFromAxisAngle(UP, o.rot), scale: rockScale(o) })

/** The trees, or the rocks of one shape, on one stretch of the slope. */
function Instances({ items, geometry, stance, children }: InstancesProps) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const mesh = ref.current!
    const m = new THREE.Matrix4()
    const weights = new THREE.Mesh() // three takes them from a mesh
    for (const [i, o] of items.entries()) {
      const { turn, scale, morph } = stance(o)
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(o.x, terrainHeight(o.x, o.z), o.z), turn, scale))
      if (!morph) continue
      weights.morphTargetInfluences = morph
      mesh.setMorphAt(i, weights)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.morphTexture) mesh.morphTexture.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [items, stance])
  return (
    // as a prop, not in `args`: those rebuild the mesh when they change, and it would lose every tree's place
    <instancedMesh ref={ref} args={[undefined, undefined, items.length]} geometry={geometry} castShadow receiveShadow>
      {children}
    </instancedMesh>
  )
}

function Trees() {
  const groups = useStretches(isTree, TREES)
  const trunk = useTheme((t) => t.trunk)
  const trees = useTheme((t) => t.trees)
  const treeSnow = useTheme((t) => t.treeSnow)
  const geometry = useMemo(() => pineGeometry({ trunk, trees, treeSnow }), [trunk, trees, treeSnow])
  useEffect(
    () => () => {
      geometry.dispose()
    },
    [geometry],
  )
  return groups.map((items) => (
    <Instances key={`${items[0]?.x}:${items[0]?.z}`} items={items} geometry={geometry} stance={treeStance}>
      <meshStandardMaterial vertexColors roughness={0.9} onBeforeCompile={hideNearUndersides} />
    </Instances>
  ))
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
  return groups.map((items) => (
    <Instances key={items[0]?.z} items={items} geometry={geometry} stance={rockStance}>
      <meshStandardMaterial vertexColors roughness={1} />
    </Instances>
  ))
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
