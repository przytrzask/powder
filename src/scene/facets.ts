import * as THREE from 'three'

export type Point = [x: number, y: number, z: number]

/** Collects flat coloured polygons into one geometry, so a thing of several colours is a single draw. */
export class Facets {
  private readonly positions: number[] = []
  private readonly colors: number[] = []

  /** A convex polygon seen from the side `towards` points to. `color`: one for all of it, or one per corner. */
  add(points: readonly Point[], color: THREE.Color | readonly THREE.Color[], towards: Point) {
    const [first, ...rest] = points
    if (!first) return
    const out = new THREE.Vector3(...towards)
    const p = new THREE.Vector3(...first)
    for (const [i, c] of rest.entries()) {
      const b = rest[i - 1]
      if (!b) continue
      const normal = new THREE.Vector3(...b).sub(p).cross(new THREE.Vector3(...c).sub(p))
      const turned = normal.dot(out) < 0
      this.positions.push(...first, ...(turned ? [...c, ...b] : [...b, ...c]))
      for (const corner of turned ? [0, i + 1, i] : [0, i, i + 1]) {
        const paint = color instanceof THREE.Color ? color : color[corner]
        if (!paint) throw new Error(`corner ${corner} has no colour`)
        this.colors.push(paint.r, paint.g, paint.b)
      }
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3))
    g.computeVertexNormals()
    return g
  }
}
