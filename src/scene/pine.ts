import * as THREE from 'three'

import { mulberry32, type Obstacle } from '../game/course'
import { Facets, type Point } from './facets'
import { swap } from './snowMaterial'
import type { Theme } from './theme'

// The pines as drawn, in four shapes. At scale 1 each is as high as what you crash into (TREE_HEIGHT in
// game/course.ts) and reaches no further than the branches that gates are kept clear of (TREE_BRANCHES there);
// pine.test.ts fails if they stop matching.

type Colors = Pick<Theme, 'trees' | 'treeSnow' | 'trunk'>

const TOP = 5
const TRUNK = { foot: -0.45, top: 1.3, bottomRadius: 0.2, topRadius: 0.14, sides: 5 } // deep enough for any dip in the snow
/** How strongly a tree's own green differs from the theme's, at most. */
const GREEN_RANGE = [0.24, 0.17, 0.07] as const

/**
 * `skirt`: height of the lowest tier. `reach`: length of its longest boughs. `slim`: below 1 a tree stays broad further
 * up. `ragged`: how much boughs differ in length. `snow`: how many of them carry some.
 */
type Shape = { seed: number; tiers: number; boughs: number; skirt: number; reach: number; slim: number; ragged: number; snow: number }
const SHAPES: readonly Shape[] = [
  { seed: 414, tiers: 5, boughs: 8, skirt: 0.72, reach: 1.46, slim: 0.9, ragged: 0.2, snow: 0.38 },
  { seed: 13, tiers: 5, boughs: 8, skirt: 0.62, reach: 1.36, slim: 0.75, ragged: 0.22, snow: 0.36 },
  { seed: 328, tiers: 4, boughs: 9, skirt: 0.82, reach: 1.46, slim: 0.95, ragged: 0.2, snow: 0.42 },
  { seed: 128, tiers: 5, boughs: 7, skirt: 0.95, reach: 1.46, slim: 0.8, ragged: 0.3, snow: 0.36 },
]
export const PINE_SHAPES = SHAPES.length

/** How close (m) the camera is to a trunk when it may be inside the tree, or see into it past its near plane. */
const NEAR = 4

const UP: Point = [0, 1, 0]
const DOWN: Point = [0, -1, 0]

const between = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const around = (angle: number, radius: number, y: number): Point => [Math.cos(angle) * radius, y, Math.sin(angle) * radius]

function trunk(facets: Facets, color: THREE.Color) {
  const { foot, top, bottomRadius, topRadius, sides } = TRUNK
  const turn = (Math.PI * 2) / sides
  for (let i = 0; i < sides; i++) {
    const [a, b] = [i * turn, (i + 1) * turn]
    const face = [around(a, bottomRadius, foot), around(b, bottomRadius, foot), around(b, topRadius, top), around(a, topRadius, top)]
    facets.add(face, color, around(a + turn / 2, 1, 0))
  }
}

/** One tree: `needles`, the greens that differ from tree to tree, and the `rest`. */
function pine({ seed, tiers, boughs, skirt, reach, slim, ragged, snow }: Shape, colors: Colors) {
  const rand = mulberry32(seed)
  const needles = new Facets()
  const rest = new Facets()
  trunk(rest, new THREE.Color(colors.trunk))
  const white = new THREE.Color(colors.treeSnow)
  const room = TOP - skirt

  for (let tier = 0; tier < tiers; tier++) {
    const up = tier / tiers
    const last = tier === tiers - 1
    const base = skirt + room * up * 0.97
    // every tier starts well inside the next one, so no trunk shows between them
    const height = last ? TOP - base : (room / tiers) * 2
    const radius = reach * (0.14 + 0.86 * (1 - up) ** slim)
    const count = tier === 0 ? boughs : 7 - Math.ceil(up * 2)

    const green = new THREE.Color(colors.trees[Math.min(3, Math.round(up * 3.6))])
    const shade = (k: number) => green.clone().multiplyScalar(k)
    const [inner, edge, bright, under, core] = [shade(0.75), shade(1), shade(1.3), shade(0.5), shade(0.25)]

    const turn = (Math.PI * 2) / count
    const start = rand() * Math.PI * 2
    const sway = last ? 0 : (rand() - 0.5) * 0.12
    const apex: Point = [sway, base + height, -sway]
    // boughs droop: their tips hang lower than the notches between them, and reach further
    const long: number[] = []
    const tips = Array.from({ length: count }, (_, i) => {
      const angle = start + (i + (rand() - 0.5) * 0.35) * turn
      long[i] = radius * (1 - rand() * ragged)
      return around(angle, long[i], base - height * 0.06 - rand() * 0.16 * radius)
    })
    const notches = Array.from({ length: count }, (_, i) =>
      around(
        start + (i + 0.5) * turn,
        Math.min(long[i] ?? 0, long[(i + 1) % count] ?? 0) * (0.92 - rand() * ragged * 0.5),
        base + height * (0.16 + rand() * 0.06),
      ),
    )

    const hollow: Point = [0, base + height * 0.3, 0]
    for (const [i, tip] of tips.entries()) {
      const sides = [notches.at(i - 1) ?? tip, notches[i] ?? tip] as const
      // most snow on one side of the tree: a few broad loads, not speckles all over
      const loaded = rand() < snow * (last ? 0.4 : 1) * (tip[0] > 0 ? 1.7 : 0.3)
      const bend = between(apex, tip, 0.52)
      bend[1] += height * 0.07
      for (const notch of sides) {
        if (loaded) {
          // snow stops short of the tip, so that the outline stays dark against white ground
          const side = between(notch, tip, 0.42)
          const end = between(bend, tip, 0.72)
          needles.add([apex, notch, bend], [inner, edge, edge], UP)
          needles.add([bend, notch, side], edge, UP)
          rest.add([bend, side, end], white, UP)
          needles.add([end, side, tip], [edge, edge, bright], UP)
        } else needles.add([apex, notch, tip], [inner, edge, bright], UP)
        if (tier === 0) rest.add([hollow, notch, tip], [core, under, under], DOWN)
      }
      // further up only the boughs are closed from below: nobody gets to see more
      if (tier > 0) rest.add([tip, ...sides], [under, core, core], DOWN)
    }
  }
  return { needles: needles.geometry(), rest: rest.geometry() }
}

const corners = (g: THREE.BufferGeometry) => g.getAttribute('position').count
const PARTS = ['position', 'normal', 'color'] as const

/**
 * All four shapes in one geometry, so that one instanced mesh draws any mix of them: the first as it is, the others as
 * morph targets, and as the last target a lighter, warmer green. `pineOf` says how much of each a tree gets.
 */
export function pineGeometry(colors: Colors) {
  const shapes = SHAPES.map((shape) => pine(shape, colors))
  const needles = Math.max(...shapes.map((s) => corners(s.needles)))
  const total = needles + Math.max(...shapes.map((s) => corners(s.rest)))

  const geometry = new THREE.BufferGeometry()
  geometry.morphTargetsRelative = true
  for (const part of PARTS) {
    // three morphs colours only when they have four numbers
    const size = part === 'color' ? 4 : 3
    /** One number per corner and axis. Where a shape has fewer triangles than another, the spare ones shrink to its last corner. */
    const fill = (value: (needle: boolean, corner: number, axis: number) => number) =>
      Float32Array.from({ length: total * size }, (_, i) => {
        const corner = Math.floor(i / size)
        return value(corner < needles, corner < needles ? corner : corner - needles, i % size)
      })
    const [first = new Float32Array(), ...others] = shapes.map((s) =>
      fill((needle, corner, axis) => {
        if (axis === 3) return 1
        const from = (needle ? s.needles : s.rest).getAttribute(part)
        return from.getComponent(Math.min(corner, from.count - 1), axis)
      }),
    )
    const green = new THREE.Color(colors.trees[1]).toArray()
    const lighter = fill((needle, _, axis) => (part === 'color' && needle ? (green[axis] ?? 0) * (GREEN_RANGE[axis] ?? 0) : 0))
    geometry.setAttribute(part, new THREE.BufferAttribute(first, size))
    geometry.morphAttributes[part] = [...others.map((all) => all.map((v, i) => v - (first[i] ?? 0))), lighter].map(
      (array) => new THREE.BufferAttribute(array, size),
    )
  }
  return geometry
}

/**
 * `onBeforeCompile` of the pines' material: leaves out the undersides of a tree next to the camera. The chase camera can
 * pass right through one, and would see them from inside, black across the picture. All other faces look outwards.
 */
export function hideNearUndersides(shader: Pick<THREE.WebGLProgramParametersWithUniforms, 'vertexShader'>) {
  shader.vertexShader = swap(
    shader.vertexShader,
    '#include <project_vertex>',
    `if (objectNormal.y < -0.05 && distance(cameraPosition.xz, instanceMatrix[3].xz) < ${NEAR.toFixed(1)}) transformed = vec3(0.0);
#include <project_vertex>`,
  )
}

/** What tells this tree from the others: as good as random, but the same on every visit, and without touching the course's own dice. */
export function pineOf(o: Obstacle) {
  const rand = mulberry32(Math.floor(o.rot * 1e6))
  const shape = Math.floor(rand() * PINE_SHAPES)
  const leanTo = rand() * Math.PI * 2
  const lean = 0.012 + rand() * 0.05
  const light = rand() * 2 - 1
  return {
    shape,
    turn: new THREE.Quaternion()
      .setFromAxisAngle(new THREE.Vector3(Math.cos(leanTo), 0, Math.sin(leanTo)), lean)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), o.rot)),
    /** how much of each morph target of `pineGeometry` */
    morph: [...Array.from({ length: PINE_SHAPES - 1 }, (_, i) => (i + 1 === shape ? 1 : 0)), light],
  }
}
