import * as THREE from 'three'

import type { Gate } from '../game/course'
import { Facets, type Point } from './facets'
import { drawnSnowHeight } from './snowMesh'
import type { Theme } from './theme'

type Colors = Pick<Theme, 'gates' | 'flagWhite' | 'pole' | 'snow'>
/** Takes a point near a flag, counted from the snow at the foot of its pole, to its place in the world. */
type Place = (x: number, y: number, z: number) => Point

const FOOT = -0.4 // how deep poles go into the snow (m), so they never float over a dip
const HEAP = { bottom: -0.3, top: 0.26, width: 0.42, topWidth: 0.1 }

/** Gates: two panels hung over a bar like a tent. `length` along the bar, `drop` and `spread` of each panel. */
const TENT = { pole: 2.05, ridge: 2, length: 1.45, drop: 0.82, spread: 0.62, band: [0.36, 0.62] } as const

const LIFT = 1 // how far faces lean up towards the light (see `catchLight`)

/** A sheet of cloth, seen from both sides. */
function cloth(facets: Facets, points: readonly Point[], color: THREE.Color, [x, y, z]: Point) {
  facets.add(points, color, [x, y, z])
  facets.add(points, color, [-x, -y, -z])
}

/** An upright tube with a lid. */
function tube(facets: Facets, place: Place, color: THREE.Color, sides: number, [y0, r0]: [number, number], [y1, r1]: [number, number]) {
  const around = (i: number, r: number, y: number) => {
    const angle = (i / sides) * Math.PI * 2
    return place(Math.cos(angle) * r, y, Math.sin(angle) * r)
  }
  for (let i = 0; i < sides; i++) {
    const out = ((i + 0.5) / sides) * Math.PI * 2
    facets.add([around(i, r0, y0), around(i + 1, r0, y0), around(i + 1, r1, y1), around(i, r1, y1)], color, [
      Math.cos(out),
      0,
      Math.sin(out),
    ])
  }
  facets.add(
    Array.from({ length: sides }, (_, i) => around(i, r1, y1)),
    color,
    [0, 1, 0],
  )
}

/** A pole in a small heap of snow. */
function pole(facets: Facets, place: Place, height: number, { pole: wood, snow }: Colors) {
  tube(facets, place, new THREE.Color(wood), 5, [FOOT, 0.06], [height, 0.06])
  tube(facets, place, new THREE.Color(snow), 6, [HEAP.bottom, HEAP.width], [HEAP.top, HEAP.topWidth])
}

/**
 * A gate's flag, hanging away from the opening (`side`: which way that is). Its ends are closed, or a skier crossing the
 * slope would only see the edges of two sheets.
 */
function gateFlag(facets: Facets, place: Place, side: number, color: string, colors: Colors) {
  pole(facets, place, TENT.pole, colors)
  const [main, white] = [new THREE.Color(color), new THREE.Color(colors.flagWhite)]
  const [top, bottom] = TENT.band
  /** `down` a panel from the bar (0) to its hem (1), on its uphill (-1) or downhill side */
  const at = (x: number, down: number, way: number) => place(x, TENT.ridge - TENT.drop * down, TENT.spread * down * way)
  const inner = 0
  const outer = side * TENT.length
  for (const [from, to, paint] of [
    [0, top, main],
    [top, bottom, white],
    [bottom, 1, main],
  ] as const) {
    for (const way of [-1, 1]) {
      cloth(facets, [at(inner, from, way), at(outer, from, way), at(outer, to, way), at(inner, to, way)], paint, [0, 1, way])
    }
    for (const [x, towards] of [
      [inner, -side],
      [outer, side],
    ] as const) {
      cloth(facets, [at(x, from, -1), at(x, from, 1), at(x, to, 1), at(x, to, -1)], paint, [towards, 0, 0])
    }
  }
}

/** A gate's two flags, their poles on the ends of the line that scores. */
export const gateSpots = ({ x, z, halfWidth }: Gate) => [-1, 1].map((side) => ({ x: x + side * halfWidth, z, side }))

/**
 * Lights cloth and heaps much like the level snow around them, from whichever side they are seen: under a low sun the
 * side facing the skier is often the one in the shade, where red, green and white all turn to the same dark grey.
 */
function catchLight(geometry: THREE.BufferGeometry) {
  const normals = geometry.getAttribute('normal')
  const normal = new THREE.Vector3()
  for (let i = 0; i < normals.count; i++) {
    normal.fromBufferAttribute(normals, i)
    if (normal.y < 0) normal.negate() // the inside of a cloth, lit like its outside
    normal.y += LIFT
    normal.normalize()
    normals.setXYZ(i, normal.x, normal.y, normal.z)
  }
  return geometry
}

/** From the snow at the foot of a pole to the world. */
function standAt({ x, z }: { x: number; z: number }): Place {
  const ground = drawnSnowHeight(x, z)
  return (dx, dy, dz) => [x + dx, ground + dy, z + dz]
}

/** The flags of these gates with their poles, standing in the drawn snow, in world coordinates. */
export function gatesGeometry(gates: readonly Gate[], colors: Colors) {
  const facets = new Facets()
  for (const gate of gates) for (const spot of gateSpots(gate)) gateFlag(facets, standAt(spot), spot.side, colors.gates[gate.color], colors)
  return catchLight(facets.geometry())
}
