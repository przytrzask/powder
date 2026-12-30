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

/** The snow as drawn: `terrainHeight` sampled every ~1.5 m, flat triangles in between. */
export function snowGeometry() {
  const g = new THREE.PlaneGeometry(WIDTH, LENGTH, COLUMNS, ROWS)
  g.rotateX(-Math.PI / 2)
  g.translate(0, 0, START + LENGTH / 2)
  const pos = g.getAttribute('position')
  for (let i = 0; i < pos.count; i++) pos.setY(i, terrainHeight(pos.getX(i), pos.getZ(i)))
  g.computeVertexNormals()
  return g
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
  for (const { x, z, r } of spots) {
    const corner = (column: number, row: number) => {
      const cx = column * CELL_X - WIDTH / 2
      const cz = row * CELL_Z + START
      position.push(cx, height(cx, cz), cz)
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
