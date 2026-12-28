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
export function drawnSnowHeight(x: number, z: number) {
  const column = Math.floor((x + WIDTH / 2) / CELL_X)
  const row = Math.floor((z - START) / CELL_Z)
  const x0 = column * CELL_X - WIDTH / 2
  const z0 = row * CELL_Z + START
  const u = (x - x0) / CELL_X
  const v = (z - z0) / CELL_Z
  // three splits each cell along the diagonal between these two corners
  const right = terrainHeight(x0 + CELL_X, z0)
  const down = terrainHeight(x0, z0 + CELL_Z)
  if (u + v <= 1) {
    const near = terrainHeight(x0, z0)
    return near + (right - near) * u + (down - near) * v
  }
  const far = terrainHeight(x0 + CELL_X, z0 + CELL_Z)
  return far + (down - far) * (1 - u) + (right - far) * (1 - v)
}
