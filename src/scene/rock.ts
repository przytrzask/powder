import * as THREE from 'three'

import { mulberry32, type Obstacle } from '../game/course'
import { Facets, type Point } from './facets'
import type { Theme } from './theme'

// The boulders as drawn, in three shapes. Each is as high as what you crash into (ROCK_HEIGHT in game/course.ts)
// and about as wide as the others; rock.test.ts fails if they stop matching.

const TOP = 0.57
const REACH = 1.05
const FOOT = -0.6 // deep enough in the snow that no rock you can reach stands clear of a dip (rock.test.ts)
/** How much of a rock's top, seen from above, snow may cover. More, and it fades into the white around it. */
const SNOW_SHARE = 0.15

/** A lump of stone: a ball with `cuts` broad faces planed off its sides and one off its top. */
type Lump = { seed: number; cuts: number; top?: number; reach?: number; x?: number; z?: number }
/** `shade` sets the shapes slightly apart in colour. */
const SHAPES: readonly { shade: number; lumps: Lump[] }[] = [
  { shade: 1, lumps: [{ seed: 11, cuts: 5 }] },
  {
    shade: 0.9,
    lumps: [
      { seed: 23, cuts: 4, reach: 0.97 },
      { seed: 37, cuts: 4, top: 0.32, reach: 0.5, x: 0.3, z: 0.56 },
    ],
  },
  { shade: 1.1, lumps: [{ seed: 58, cuts: 6 }] },
]
export const ROCK_SHAPES = SHAPES.length

function lumpFaces({ seed, cuts, top = TOP, reach = REACH, x = 0, z = 0 }: Lump) {
  const rand = mulberry32(seed)
  const planes = Array.from({ length: cuts }, (_, i) => {
    const angle = ((i + rand() * 0.6) / cuts) * Math.PI * 2
    return { normal: new THREE.Vector3(Math.cos(angle), 0.15 + rand() * 0.55, Math.sin(angle)).normalize(), at: 0.7 + rand() * 0.14 }
  })
  planes.push({ normal: new THREE.Vector3((rand() - 0.5) * 0.7, 1, (rand() - 0.5) * 0.7).normalize(), at: 0.62 })

  const pos = new THREE.IcosahedronGeometry(1, 1).getAttribute('position')
  // a corner shared by several faces moves once, so the rock stays closed
  const corners = new Map<string, THREE.Vector3>()
  const points = Array.from({ length: pos.count }, (_, i) => {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i)
    const key = v
      .toArray()
      .map((n) => n.toFixed(3))
      .join(',')
    const known = corners.get(key)
    if (known) return known
    v.multiplyScalar(0.93 + rand() * 0.16)
    for (const { normal, at } of planes) v.addScaledVector(normal, -Math.max(0, v.dot(normal) - at) * 0.94)
    corners.set(key, v)
    return v
  })
  const high = Math.max(...points.map((p) => p.y))
  const wide = Math.max(...points.map((p) => Math.hypot(p.x, p.z)))
  const placed = points.map((p): Point => [
    (p.x / wide) * reach + x,
    p.y > 0 ? (p.y / high) * top : Math.max(FOOT, p.y),
    (p.z / wide) * reach + z,
  ])

  const faces = []
  for (let i = 0; i + 2 < placed.length; i += 3) {
    const corner = placed.slice(i, i + 3)
    const [a, b, c] = corner.map((p) => new THREE.Vector3(...p))
    if (!a || !b || !c || Math.max(a.y, b.y, c.y) <= FOOT) continue // the bottom
    const normal = b.clone().sub(a).cross(c.clone().sub(a))
    const fromAbove = Math.max(0, normal.y / 2)
    normal.normalize()
    faces.push({
      corner,
      normal,
      fromAbove,
      height: (a.y + b.y + c.y) / 3 / TOP,
      // snow lies on the flattest, highest faces, more to one side
      snowiness: normal.y * 1.1 + (a.y + b.y + c.y) * 0.3 + (a.x + b.x + c.x) * 0.12 + rand() * 0.3,
      grey: 0.85 + rand() * 0.65,
    })
  }
  return faces
}

export function rockGeometry(shape: number, colors: Pick<Theme, 'rock' | 'rockSnow'>) {
  const { shade, lumps } = SHAPES[shape % SHAPES.length] ?? { shade: 1, lumps: [] }
  const faces = lumps.flatMap(lumpFaces)

  let left = faces.reduce((sum, f) => sum + f.fromAbove, 0) * SNOW_SHARE
  const snowy = new Set<(typeof faces)[number]>()
  for (const f of faces.toSorted((a, b) => b.snowiness - a.snowiness)) {
    if (f.normal.y < 0.6 || f.fromAbove > left) continue
    left -= f.fromAbove
    snowy.add(f)
  }

  const rock = new THREE.Color(colors.rock)
  const snow = new THREE.Color(colors.rockSnow)
  const facets = new Facets()
  for (const f of faces) {
    // every face a grey of its own, darker towards the snow: without sun, that is what still shows the shape
    const grey = shade * f.grey * (0.76 + 0.28 * Math.max(0, f.height))
    facets.add(f.corner, snowy.has(f) ? snow : rock.clone().multiplyScalar(grey), f.normal.toArray())
  }
  return facets.geometry()
}

/** Which shape stands here: as good as random, but the same on every visit, and without touching the course's own dice. */
export const rockShape = (o: Obstacle) => Math.floor((o.rot / (Math.PI * 2)) * 997) % ROCK_SHAPES

export const rockScale = (o: Obstacle) => new THREE.Vector3(o.scale * 1.2, o.scale, o.scale * 1.1)
