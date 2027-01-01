import * as THREE from 'three'

export type Point = [x: number, y: number, z: number]

/** Collects flat coloured polygons into one geometry, so a thing of several colours is a single draw. */
export class Facets {
  private readonly positions: number[] = []
  private readonly colors: number[] = []

  /** A convex polygon seen from the side `towards` points to. */
  add(points: readonly Point[], color: THREE.Color, towards: Point) {
    const [first, ...rest] = points
    if (!first) return
    const out = new THREE.Vector3(...towards)
    const p = new THREE.Vector3(...first)
    for (const [i, c] of rest.entries()) {
      const b = rest[i - 1]
      if (!b) continue
      const normal = new THREE.Vector3(...b).sub(p).cross(new THREE.Vector3(...c).sub(p))
      this.positions.push(...first, ...(normal.dot(out) < 0 ? [...c, ...b] : [...b, ...c]))
      for (let k = 0; k < 3; k++) this.colors.push(color.r, color.g, color.b)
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
