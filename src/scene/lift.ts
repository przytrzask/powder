import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import type { Course, Obstacle } from '../game/course'
import { terrainHeight } from '../game/terrain'
import { catchLight, Facets, type Place, type Point, tube } from './facets'
import type { Theme } from './theme'

type Colors = Theme['lift']

const CABLE = { high: 8.2, aside: 1.8, radius: 0.03, beyond: 100 } // `high`: over the snow at a pole; `beyond`: how far it runs on past the start and the finish (m)
const CHAIR_EVERY = 16 // on each cable
const FOOT = -0.4 // how deep poles and pads go into the snow (m), so they never float over a dip
/** The yellow pad is as thick as the circle you hit (`r` of the pole). */
const PAD = { height: 1.9, band: [0.8, 1.2] } as const

/** A box. `rod`: a thin one along this axis, whose ends nobody sees. */
function box(facets: Facets, [x, y, z]: Point, [w, h, d]: Point, color: THREE.Color, rod?: 'x' | 'y' | 'z') {
  const at = (sx: number, sy: number, sz: number): Point => [x + (sx * w) / 2, y + (sy * h) / 2, z + (sz * d) / 2]
  for (const s of [-1, 1]) {
    if (rod !== 'x') facets.add([at(s, -1, -1), at(s, 1, -1), at(s, 1, 1), at(s, -1, 1)], color, [s, 0, 0])
    if (rod !== 'y') facets.add([at(-1, s, -1), at(1, s, -1), at(1, s, 1), at(-1, s, 1)], color, [0, s, 0])
    if (rod !== 'z') facets.add([at(-1, -1, s), at(1, -1, s), at(1, 1, s), at(-1, 1, s)], color, [0, 0, s])
  }
}

/** The sheet behind a chair's riders, `z` its lower edge. */
const backRest = (z: number): Point[] => [
  [-0.75, -2, z],
  [0.75, -2, z],
  [0.75, -1.42, z - 0.14],
  [-0.75, -1.42, z - 0.14],
]

/**
 * One chair, counted from the cable it hangs on, its riders looking down the slope (+z). Pale and lit from every side: a
 * dark shape against the sky draws the eye before gates and kickers do.
 */
export function chairGeometry(colors: Colors) {
  const facets = new Facets()
  const [frame, cloth] = [new THREE.Color(colors.chair).multiplyScalar(0.6), new THREE.Color(colors.chair)]
  box(facets, [0, -0.7, -0.32], [0.07, 1.46, 0.07], frame, 'y') // hangs from the cable, behind the back
  box(facets, [0, -2.05, 0.08], [1.5, 0.12, 0.56], cloth)
  facets.add(backRest(-0.18), cloth, [0, 0, 1])
  facets.add(backRest(-0.2), cloth, [0, 0, -1])
  // the bar across the riders' laps and the arms that hold it
  box(facets, [0, -1.62, 0.42], [1.5, 0.06, 0.06], frame, 'x')
  for (const side of [-0.72, 0.72]) box(facets, [side, -1.6, 0.06], [0.05, 0.05, 0.72], frame, 'z')
  return catchLight(facets.geometry(), 3)
}

const asIs: Place = (x, y, z) => [x, y, z]

/** One pole with its arm and, round its foot, the pad: the part skiers hit. In world coordinates. */
export function poleGeometry({ x, z, r, h }: Obstacle, colors: Colors) {
  const facets = new Facets()
  const [steel, arm, pad] = [new THREE.Color(colors.pole), new THREE.Color(colors.arm), new THREE.Color(colors.pad)]
  tube(facets, asIs, steel, 7, [PAD.height, 0.25], [h, 0.18])
  box(facets, [0, h - 0.4, 0], [4.2, 0.25, 0.35], arm)
  for (const side of [-1, 1]) box(facets, [side * CABLE.aside, CABLE.high + 0.15, 0], [0.16, 0.25, 1.3], arm) // the wheels that hold the cables
  tube(facets, asIs, pad, 8, [FOOT, r], [PAD.height, r])
  tube(facets, asIs, steel, 8, [PAD.band[0], r + 0.015], [PAD.band[1], r + 0.015])
  return catchLight(facets.geometry()).translate(x, terrainHeight(x, z), z)
}

type Line = Pick<Course, 'liftX' | 'length' | 'obstacles'>

/** The corners of the cables, seen from the side: straight from pole to pole, and level beyond the first and the last. */
function cableLine({ length, obstacles }: Line) {
  const held = obstacles
    .filter((o) => o.kind === 'pole')
    .map(({ x, z }) => ({ y: terrainHeight(x, z) + CABLE.high, z }))
    .toSorted((a, b) => a.z - b.z)
  const [first = { y: CABLE.high, z: 0 }] = held
  const last = held.at(-1) ?? first
  return [{ y: first.y, z: -CABLE.beyond }, ...held, { y: last.y, z: length + CABLE.beyond }]
}

/** Where the chairs hang: in turn on the cable that runs down the slope and on the one that runs back up. */
export function chairSpots(course: Line) {
  const line = cableLine(course)
  const spots: { x: number; y: number; z: number; uphill: boolean }[] = []
  for (let i = 0; i * (CHAIR_EVERY / 2) < course.length + CABLE.beyond + 60; i++) {
    const z = i * (CHAIR_EVERY / 2) - 60
    const next = line.findIndex((corner) => corner.z >= z)
    const [a, b] = [line[next - 1], line[next]]
    if (!a || !b) continue
    const uphill = i % 2 === 1
    spots.push({
      x: course.liftX + (uphill ? CABLE.aside : -CABLE.aside),
      y: THREE.MathUtils.mapLinear(z, a.z, b.z, a.y, b.y),
      z,
      uphill,
    })
  }
  return spots
}

/** All poles and chairs of a lift in one geometry: together they have about as many triangles as 70 pines. */
export function liftGeometry(course: Line, colors: Colors) {
  const down = chairGeometry(colors)
  const up = down.clone().rotateY(Math.PI)
  return mergeGeometries([
    ...chairSpots(course).map(({ x, y, z, uphill }) => (uphill ? up : down).clone().translate(x, y, z)),
    ...course.obstacles.filter((o) => o.kind === 'pole').map((o) => poleGeometry(o, colors)),
  ])
}

/** Both cables. A geometry of their own, as they throw no shadow. */
export function cablesGeometry(course: Line) {
  const line = cableLine(course)
  return mergeGeometries(
    [-CABLE.aside, CABLE.aside].flatMap((aside) =>
      line.slice(1).map((to, i) => {
        const from = line[i] ?? to
        const [rise, run] = [to.y - from.y, to.z - from.z]
        return new THREE.CylinderGeometry(CABLE.radius, CABLE.radius, Math.hypot(rise, run), 4, 1, true)
          .rotateX(Math.PI / 2 - Math.atan2(rise, run))
          .translate(course.liftX + aside, (from.y + to.y) / 2, (from.z + to.z) / 2)
      }),
    ),
  )
}
