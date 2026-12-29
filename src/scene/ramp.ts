import * as THREE from 'three'

import type { Ramp } from '../game/course'

/** A kicker's wedge, rising downhill from the snow (y = 0) to its lip. Centred on the kicker's x and z. */
export function rampGeometry(ramp: Ramp) {
  const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(ramp.l, 0), new THREE.Vector2(ramp.l, ramp.h)])
  const g = new THREE.ExtrudeGeometry(shape, { depth: ramp.w, bevelEnabled: false })
  g.rotateY(-Math.PI / 2)
  g.translate(ramp.w / 2, 0, -ramp.l / 2)
  return g
}
