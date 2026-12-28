import * as THREE from 'three'

import { COURSE } from '../game/config'
import { drawnSnowHeight } from './snowMesh'

export const FINISH = {
  width: COURSE.corridor * 2 + 6,
  /** the strip on the snow, along the slope */
  stripDepth: 3,
  // above the chase camera of a skier on the snow, below the lift cable (8.2)
  bannerBottom: 5,
  bannerHeight: 2.4,
  signWidth: 14,
}

const STRIP_CELL = 0.25
// just clear of the snow, so the two don't flicker into each other
const STRIP_LIFT = 0.04

/** The strip painted on the snow, centred on the line where the clock stops. World coordinates. */
export function finishStripGeometry() {
  const { width, stripDepth } = FINISH
  const g = new THREE.PlaneGeometry(width, stripDepth, width / STRIP_CELL, stripDepth / STRIP_CELL)
  g.rotateX(-Math.PI / 2)
  g.translate(0, 0, COURSE.length)
  const pos = g.getAttribute('position')
  for (let i = 0; i < pos.count; i++) pos.setY(i, drawnSnowHeight(pos.getX(i), pos.getZ(i)) + STRIP_LIFT)
  g.computeVertexNormals()
  return g
}

/** An upright sheet at banner height, its front facing uphill towards the skier. */
export function bannerGeometry(width: number) {
  return new THREE.PlaneGeometry(width, FINISH.bannerHeight).rotateY(Math.PI).translate(0, FINISH.bannerBottom + FINISH.bannerHeight / 2, 0)
}

/** Black and white checks, one texel each. */
export function checkerTexture(columns: number, rows: number) {
  const data = new Uint8Array(columns * rows * 4)
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++) data.set((x + y) % 2 ? [0x1d, 0x1f, 0x24, 255] : [255, 255, 255, 255], (y * columns + x) * 4)
  const t = new THREE.DataTexture(data, columns, rows)
  t.colorSpace = THREE.SRGBColorSpace
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}
