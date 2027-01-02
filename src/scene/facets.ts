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

/** Takes a point near a thing, counted from the snow at its foot, to its place in the geometry. */
export type Place = (x: number, y: number, z: number) => Point

/** An upright tube with a lid. */
export function tube(
  facets: Facets,
  place: Place,
  color: THREE.Color,
  sides: number,
  [y0, r0]: [number, number],
  [y1, r1]: [number, number],
) {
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

/**
 * Lights things much like the level snow around them, from whichever side they are seen: under a low sun the
 * side facing the skier is often the one in the shade, where its colours turn nearly black and white turns grey.
 * `lean`: how far faces lean up towards the light; the more, the less their sides differ.
 */
export function catchLight(geometry: THREE.BufferGeometry, lean = 1) {
  const normals = geometry.getAttribute('normal')
  const normal = new THREE.Vector3()
  for (let i = 0; i < normals.count; i++) {
    normal.fromBufferAttribute(normals, i)
    if (normal.y < -0.5) normal.negate() // the inside of a cloth and the bottom of a seat, lit like their other side
    normal.y += lean
    normal.normalize()
    normals.setXYZ(i, normal.x, normal.y, normal.z)
  }
  return geometry
}
