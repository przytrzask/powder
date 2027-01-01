import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import type { Course, Obstacle } from '../game/course'
import { terrainHeight } from '../game/terrain'
import { Facets, type Place, type Point, tube } from './facets'
import type { Theme } from './theme'

type Colors = Theme['lift']

const CABLE = { y: 8.2, aside: 1.8, radius: 0.03, beyond: 100 } // `beyond`: how far it runs on past the start and the finish (m)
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

/** One chair, counted from the cable it hangs on, its riders looking down the slope (+z). */
export function chairGeometry(colors: Colors) {
  const facets = new Facets()
  const [frame, cloth] = [new THREE.Color(colors.pole), new THREE.Color(colors.chair)]
  box(facets, [0, -0.72, -0.3], [0.07, 1.5, 0.07], frame, 'y') // hangs from the cable, behind the back
  box(facets, [0, -1.44, -0.34], [1.5, 0.07, 0.07], frame, 'x')
  box(facets, [0, -2.05, 0.08], [1.5, 0.12, 0.56], cloth)
  facets.add(backRest(-0.18), cloth, [0, 0, 1])
  facets.add(backRest(-0.2), cloth, [0, 0, -1])
  // the bar across the riders' laps and the arms that hold it
  box(facets, [0, -1.62, 0.42], [1.5, 0.06, 0.06], frame, 'x')
  for (const side of [-0.72, 0.72]) box(facets, [side, -1.6, 0.06], [0.05, 0.05, 0.72], frame, 'z')
  return facets.geometry()
}

const asIs: Place = (x, y, z) => [x, y, z]

/** One pole with its arm and, round its foot, the pad: the part skiers hit. In world coordinates. */
export function poleGeometry({ x, z, r, h }: Obstacle, colors: Colors) {
  const facets = new Facets()
  const [steel, arm, pad] = [new THREE.Color(colors.pole), new THREE.Color(colors.arm), new THREE.Color(colors.pad)]
  tube(facets, asIs, steel, 7, [PAD.height, 0.25], [h, 0.18])
  box(facets, [0, h - 0.4, 0], [4.2, 0.25, 0.35], arm)
  for (const side of [-1, 1]) box(facets, [side * CABLE.aside, CABLE.y + 0.1, 0], [0.16, 0.2, 1.3], arm) // the wheels the cables run on
  tube(facets, asIs, pad, 8, [FOOT, r], [PAD.height, r])
  tube(facets, asIs, steel, 8, [PAD.band[0], r + 0.015], [PAD.band[1], r + 0.015])
  return facets.geometry().translate(x, terrainHeight(x, z), z)
}

/** Where the chairs hang: in turn on the cable that runs down the slope and on the one that runs back up. */
export const chairSpots = ({ liftX, length }: Pick<Course, 'liftX' | 'length'>) => {
  const spots: { x: number; z: number; uphill: boolean }[] = []
  for (let z = -60; z < length + CABLE.beyond; z += CHAIR_EVERY)
    spots.push({ x: liftX - CABLE.aside, z, uphill: false }, { x: liftX + CABLE.aside, z: z + CHAIR_EVERY / 2, uphill: true })
  return spots
}

/** All poles and chairs of a lift in one geometry: together they have about as many triangles as 70 trees. */
export function liftGeometry(course: Pick<Course, 'liftX' | 'length' | 'obstacles'>, colors: Colors) {
  const down = chairGeometry(colors)
  const up = down.clone().rotateY(Math.PI)
  return mergeGeometries([
    ...chairSpots(course).map(({ x, z, uphill }) => (uphill ? up : down).clone().translate(x, CABLE.y, z)),
    ...course.obstacles.filter((o) => o.kind === 'pole').map((o) => poleGeometry(o, colors)),
  ])
}

/** Both cables. A geometry of their own, as they throw no shadow. */
export const cablesGeometry = ({ liftX, length }: Pick<Course, 'liftX' | 'length'>) =>
  mergeGeometries(
    [-CABLE.aside, CABLE.aside].map((aside) =>
      new THREE.CylinderGeometry(CABLE.radius, CABLE.radius, length + 2 * CABLE.beyond, 4)
        .rotateX(Math.PI / 2)
        .translate(liftX + aside, CABLE.y, length / 2),
    ),
  )
