import * as THREE from 'three'

import { mulberry32, type Obstacle } from '../game/course'

// The boulder as drawn. Its height is what you crash into (ROCK_HEIGHT in game/course.ts);
// rock.test.ts fails if the two stop matching.

export function rockGeometry() {
  const g = new THREE.IcosahedronGeometry(1, 1)
  const rand = mulberry32(99)
  const pos = g.getAttribute('position')
  // Jitter shared vertices consistently so the mesh stays closed.
  const offsets = new Map<string, number>()
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`
    const k = offsets.get(key) ?? 0.8 + rand() * 0.35
    offsets.set(key, k)
    pos.setXYZ(i, pos.getX(i) * k, Math.max(-0.2, pos.getY(i) * k * 0.65), pos.getZ(i) * k)
  }
  g.computeVertexNormals()
  return g
}

export const rockScale = (o: Obstacle) => new THREE.Vector3(o.scale * 1.2, o.scale, o.scale * 1.1)
