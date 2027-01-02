import * as THREE from 'three'

import { COURSE } from '../game/config'
import { terrainHeight } from '../game/terrain'

const WIDTH = COURSE.width + 110
const START = -120
const LENGTH = COURSE.length + 260
const COLUMNS = Math.round(WIDTH / 1.5)
const ROWS = Math.round(LENGTH / 1.5)
const CELL_X = WIDTH / COLUMNS
const CELL_Z = LENGTH / ROWS

// Beyond the slope the snow levels off within the first of these distances (m) and runs on flat to the second, further
// than fog lets anyone see, so its edge never shows against the sky.
const APRON = [12, 450] as const

const STRIP = 66 // rows, ~100 m of slope: how much snow is drawn or left out at a time

// Half the width of the square of snow that counts as "around" a point: a little over half a mogul.
const AROUND = 4 // vertices, ~6 m

/** How far each vertex of the grid stands above the average of the snow around it (m): crests above 0, hollows below. */
function relief(heights: Float32Array) {
  const row = COLUMNS + 1
  // averaging along x, then along z, is the average over the square
  let mean = heights
  for (const { step, size, at } of [
    { step: 1, size: row, at: (i: number) => i % row },
    { step: row, size: ROWS + 1, at: (i: number) => Math.floor(i / row) },
  ]) {
    const from = mean
    mean = from.map((_, i) => {
      let sum = 0
      for (let k = -AROUND; k <= AROUND; k++) sum += from[i + (THREE.MathUtils.clamp(at(i) + k, 0, size - 1) - at(i)) * step] ?? 0
      return sum / (AROUND * 2 + 1)
    })
  }
  return heights.map((h, i) => h - (mean[i] ?? h))
}

/** Joins coarse, flat snow to the outline of the grid, without touching the grid itself. */
function addApron(grid: THREE.BufferGeometry) {
  const row = COLUMNS + 1
  // counter-clockwise from above; `x`, `z`: which way is out
  const outline = [
    ...Array.from({ length: ROWS + 1 }, (_, i) => ({ vertex: i * row, x: -1, z: 0 })),
    ...Array.from({ length: COLUMNS + 1 }, (_, i) => ({ vertex: ROWS * row + i, x: 0, z: 1 })),
    ...Array.from({ length: ROWS + 1 }, (_, i) => ({ vertex: (ROWS - i) * row + COLUMNS, x: 1, z: 0 })),
    ...Array.from({ length: COLUMNS + 1 }, (_, i) => ({ vertex: COLUMNS - i, x: 0, z: -1 })),
  ]
  const pos = grid.getAttribute('position')
  const normal = grid.getAttribute('normal')
  const n = outline.length
  const corners = pos.count + n * (1 + APRON.length)
  // filled in place: this runs on every change of the course, and lists of half a million numbers would hold it up
  const positions = new THREE.BufferAttribute(new Float32Array(corners * 3), 3)
  const normals = new THREE.BufferAttribute(new Float32Array(corners * 3), 3)
  const reliefs = new THREE.BufferAttribute(new Float32Array(corners), 1)
  positions.set(pos.array)
  normals.set(normal.array)
  reliefs.set(relief(Float32Array.from({ length: pos.count }, (_, i) => pos.getY(i))))
  let next = pos.count
  for (const { vertex } of outline) {
    positions.setXYZ(next, pos.getX(vertex), pos.getY(vertex), pos.getZ(vertex))
    normals.setXYZ(next, normal.getX(vertex), normal.getY(vertex), normal.getZ(vertex))
    reliefs.setX(next++, reliefs.getX(vertex))
  }
  for (const distance of APRON)
    for (const { vertex, x, z } of outline) {
      positions.setXYZ(next, pos.getX(vertex) + x * distance, 0, pos.getZ(vertex) + z * distance)
      normals.setXYZ(next++, 0, 1, 0) // its relief is 0
    }
  const gridIndex = grid.getIndex()?.array ?? []
  const index = new Uint32Array(gridIndex.length + APRON.length * n * 6)
  index.set(gridIndex)
  let at = gridIndex.length
  for (let ring = pos.count; ring < pos.count + APRON.length * n; ring += n)
    for (let i = 0; i < n; i++) {
      const [a, b] = [ring + i, ring + ((i + 1) % n)]
      index.set([a, a + n, b, a + n, b + n, b], at)
      at += 6
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', positions)
  g.setAttribute('normal', normals)
  g.setAttribute('relief', reliefs)
  g.setIndex(new THREE.BufferAttribute(index, 1))
  return g
}

/** The snow as drawn: `terrainHeight` sampled every ~1.5 m, flat triangles in between, and an apron around it. `relief` is for its shading. */
export function snowGeometry() {
  const g = new THREE.PlaneGeometry(WIDTH, LENGTH, COLUMNS, ROWS)
  g.rotateX(-Math.PI / 2)
  g.translate(0, 0, START + LENGTH / 2)
  const pos = g.getAttribute('position')
  for (let i = 0; i < pos.count; i++) pos.setY(i, terrainHeight(pos.getX(i), pos.getZ(i)))
  g.computeVertexNormals()
  return addApron(g)
}

/**
 * `snowGeometry` in strips across the slope, so that only those in view are drawn, and the apron on its own. They all
 * use the same corners with the same normals, so there is no seam between them.
 */
export function snowPieces() {
  const { attributes, index } = snowGeometry()
  const { position } = attributes
  if (!index || !position) throw new Error('The snow has no triangles')
  const cut = (from: number, to: number) => {
    const piece = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(attributes)) piece.setAttribute(name, attribute)
    const corners = index.array.slice(from, to)
    piece.setIndex(new THREE.BufferAttribute(corners, 1))
    // what three goes by to leave a piece out; it would measure all the corners, not just the ones used here
    piece.boundingSphere = new THREE.Sphere().setFromPoints(
      Array.from(new Set(corners), (corner) => new THREE.Vector3().fromBufferAttribute(position, corner)),
    )
    return piece
  }
  // the grid's triangles come first, row by row
  const row = COLUMNS * 6
  const strips = Array.from({ length: Math.ceil(ROWS / STRIP) }, (_, i) => cut(i * STRIP * row, Math.min((i + 1) * STRIP, ROWS) * row))
  return [...strips, cut(ROWS * row, index.count)]
}

/**
 * Height of the drawn triangle at a point. It is up to a few centimetres off `terrainHeight` on moguls,
 * enough to bury anything painted flat on the snow.
 */
export function drawnSnowHeight(x: number, z: number, height = terrainHeight) {
  const column = Math.floor((x + WIDTH / 2) / CELL_X)
  const row = Math.floor((z - START) / CELL_Z)
  const x0 = column * CELL_X - WIDTH / 2
  const z0 = row * CELL_Z + START
  const u = (x - x0) / CELL_X
  const v = (z - z0) / CELL_Z
  // three splits each cell along the diagonal between these two corners
  const right = height(x0 + CELL_X, z0)
  const down = height(x0, z0 + CELL_Z)
  if (u + v <= 1) {
    const near = height(x0, z0)
    return near + (right - near) * u + (down - near) * v
  }
  const far = height(x0 + CELL_X, z0 + CELL_Z)
  return far + (down - far) * (1 - u) + (right - far) * (1 - v)
}

/** The drawn triangles around each spot, lying exactly in the snow; `uv` runs from 0 to 1 across the spot's circle. */
export function snowPatches(spots: readonly { x: number; z: number; r: number }[], height = terrainHeight) {
  const position: number[] = []
  const uv: number[] = []
  const heights = new Map<number, number>() // most corners are shared by six triangles
  for (const { x, z, r } of spots) {
    const corner = (column: number, row: number) => {
      const cx = column * CELL_X - WIDTH / 2
      const cz = row * CELL_Z + START
      const key = row * (COLUMNS + 1) + column
      const cy = heights.get(key) ?? height(cx, cz)
      heights.set(key, cy)
      position.push(cx, cy, cz)
      uv.push(0.5 + (cx - x) / r / 2, 0.5 + (cz - z) / r / 2)
    }
    const lastRow = Math.floor((z + r - START) / CELL_Z)
    const lastColumn = Math.floor((x + r + WIDTH / 2) / CELL_X)
    for (let row = Math.floor((z - r - START) / CELL_Z); row <= lastRow; row++) {
      for (let column = Math.floor((x - r + WIDTH / 2) / CELL_X); column <= lastColumn; column++) {
        // the same split as in `drawnSnowHeight`
        corner(column, row)
        corner(column, row + 1)
        corner(column + 1, row)
        corner(column + 1, row)
        corner(column, row + 1)
        corner(column + 1, row + 1)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return g
}
