import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { COURSE } from '../game/config'
import { generateCourse, type Obstacle } from '../game/course'
import { terrainHeight } from '../game/terrain'
import { hideNearUndersides, PINE_SHAPES, pineGeometry, pineOf } from './pine'
import { drawnSnowHeight } from './snowMesh'

const TREE_BRANCHES = 1.5 // how far a tree at scale 1 may reach: gates are kept clear of that much (src/game/course.ts)

const trees = generateCourse(COURSE.seed).obstacles.filter((o) => o.kind === 'tree')
const reachable = trees.filter((o) => Math.abs(o.x) < COURSE.corridor + 3)

// snow in pure white and wood in pure red, to tell them from the needles
const geometry = pineGeometry({ trees: ['#008000', '#008000', '#008000', '#008000'], treeSnow: '#ffffff', trunk: '#ff0000' })

/** One of the shapes as the graphics card puts it together. */
function shapeGeometry(shape: number) {
  const g = new THREE.BufferGeometry()
  for (const part of ['position', 'color'] as const) {
    const sum = geometry.getAttribute(part).clone()
    const change = geometry.morphAttributes[part]?.[shape - 1]
    if (change) for (let i = 0; i < sum.array.length; i++) sum.array[i] = (sum.array[i] ?? 0) + (change.array[i] ?? 0)
    g.setAttribute(part, sum)
  }
  return g
}

const SHAPES = Array.from({ length: PINE_SHAPES }, (_, shape) => {
  const g = shapeGeometry(shape)
  const [pos, color] = [g.getAttribute('position'), g.getAttribute('color')]
  const corners = Array.from({ length: pos.count }, (__, i) => ({
    at: new THREE.Vector3().fromBufferAttribute(pos, i),
    snow: color.getX(i) > 0.99 && color.getY(i) > 0.99,
    wood: color.getX(i) > 0.99 && color.getY(i) < 0.01,
  }))
  return { shape, mesh: new THREE.Mesh(g), corners }
})

/** Where the corners of a tree on the course are, counted from the snow at its foot. */
function standing(o: Obstacle) {
  const { shape, turn } = pineOf(o)
  return (SHAPES[shape]?.corners ?? []).map(({ at, wood }) => ({ at: at.clone().applyQuaternion(turn).multiplyScalar(o.scale), wood }))
}

describe('pines', () => {
  it('are as high as what you hit, and reach no further than the branches gates are kept clear of', () => {
    const elsewhere = generateCourse(2).obstacles.filter((o) => o.kind === 'tree')
    for (const o of [...trees, ...elsewhere]) {
      const corners = standing(o)
      const where = `tree at x ${o.x}, z ${o.z}`
      expect(Math.abs(o.h - Math.max(...corners.map(({ at }) => at.y))), where).toBeLessThan(0.05)
      expect(Math.max(...corners.map(({ at }) => Math.hypot(at.x, at.z))) / o.scale, where).toBeLessThan(TREE_BRANCHES)
    }
  })

  it('stand in the drawn snow on a trunk well inside the circle you hit, bumps included', () => {
    for (const o of reachable) {
      const ground = terrainHeight(o.x, o.z)
      const wood = standing(o).filter((c) => c.wood)
      expect(Math.max(...wood.map(({ at }) => Math.hypot(at.x, at.z)))).toBeLessThan(o.r)
      for (const { at } of wood) if (at.y < 0) expect(ground + at.y).toBeLessThan(drawnSnowHeight(o.x + at.x, o.z + at.z))
    }
  })

  it('get a shape, a lean and a green of their own, the same on every visit', () => {
    expect(trees.map(pineOf)).toEqual(trees.map(pineOf))
    for (let shape = 0; shape < PINE_SHAPES; shape++) {
      const share = reachable.filter((o) => pineOf(o).shape === shape).length / reachable.length
      expect(Math.abs(share - 1 / PINE_SHAPES), `share of shape ${shape}`).toBeLessThan(0.1)
    }
    const greens = trees.map((o) => pineOf(o).morph.at(-1) ?? 0)
    expect(Math.min(...greens)).toBeLessThan(-0.9)
    expect(Math.max(...greens)).toBeGreaterThan(0.9)
  })

  it('differ in green only on their needles', () => {
    const change = geometry.morphAttributes.color?.at(-1)
    const spare = geometry.morphAttributes.position?.at(-1)
    if (!change || !spare) throw new Error('no change of green')
    expect(spare.array.every((v) => v === 0)).toBe(true)
    for (const { corners } of SHAPES)
      for (const [i, { snow, wood }] of corners.entries()) if (snow || wood) expect(change.getY(i), `corner ${i}`).toBe(0)
  })
})

it('leaves out undersides, and nothing else, next to the camera', () => {
  const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader }
  hideNearUndersides(shader)
  // after the shape is put together, before it goes to the screen
  const at = shader.vertexShader.indexOf('objectNormal.y < -0.05')
  expect(at).toBeGreaterThan(shader.vertexShader.indexOf('#include <morphtarget_vertex>'))
  expect(at).toBeGreaterThan(shader.vertexShader.indexOf('#include <morphnormal_vertex>'))
  expect(at).toBeLessThan(shader.vertexShader.indexOf('#include <project_vertex>'))
  // the faces it means, in every shape: those painted in the dark of an underside
  for (const { mesh, corners } of SHAPES) {
    const color = mesh.geometry.getAttribute('color')
    for (let i = 0; i + 2 < corners.length; i += 3) {
      const [a, b, c] = corners.slice(i, i + 3)
      if (!a || !b || !c) continue
      const face = new THREE.Triangle(a.at, b.at, c.at)
      if (face.getArea() < 1e-6 || a.wood) continue
      const dark = color.getY(i) < 0.12
      expect(face.getNormal(new THREE.Vector3()).y < -0.05, `face ${i / 3}`).toBe(dark)
    }
  }
})

describe.each(SHAPES)('pine shape $shape', ({ mesh, corners }) => {
  /** How much of what shows from this direction is snow: a grid of parallel rays. */
  const snowFrom = (x: number, y: number, z: number) => {
    const to = new THREE.Vector3(-x, -y, -z).normalize()
    const right = new THREE.Vector3(to.z, 0, -to.x)
    if (right.length() < 0.01) right.set(1, 0, 0)
    right.normalize()
    const up = right.clone().cross(to)
    let [snow, all] = [0, 0]
    for (let u = -1.5; u <= 1.5; u += 0.15) {
      for (let v = -2.7; v <= 2.7; v += 0.15) {
        const from = new THREE.Vector3(0, 2.5, 0).addScaledVector(right, u).addScaledVector(up, v).addScaledVector(to, -10)
        const [hit] = new THREE.Raycaster(from, to).intersectObject(mesh)
        if (!hit?.face || hit.point.y < 0) continue
        all++
        if (corners[hit.face.a]?.snow === true) snow++
      }
    }
    return snow / all
  }

  it('carries some snow, and stays mostly green from the side, from the classic camera and from above', () => {
    const sides = [0, 1, 2, 3, 4, 5].map((i) => (i / 6) * Math.PI * 2)
    const views = [
      snowFrom(0, 1, 0),
      ...sides.map((a) => snowFrom(Math.cos(a), 0.1, Math.sin(a))),
      ...sides.map((a) => snowFrom(Math.cos(a) * 24, 58, Math.sin(a) * 24)),
    ]
    expect(views[0]).toBeGreaterThan(0.05)
    expect(Math.max(...views)).toBeLessThan(0.3)
  })

  it('has green tips beyond all its snow, so the outline stays dark against white ground', () => {
    const tips = corners.filter((c) => !c.snow && !c.wood).map((c) => c.at)
    const level = (v: THREE.Vector3) => Math.hypot(v.x, v.z)
    for (const { at, snow } of corners) {
      if (!snow) continue
      const further = tips.some(
        (tip) => level(tip) > level(at) + 0.05 && tip.y < at.y && (tip.x * at.x + tip.z * at.z) / level(tip) / level(at) > 0.9,
      )
      expect(further, `snow at ${at.toArray().join(', ')}`).toBe(true)
    }
  })

  it('has about as many triangles as the others: the largest sets the cost of all', () => {
    let used = 0
    for (let i = 0; i + 2 < corners.length; i += 3) {
      const [a, b, c] = corners.slice(i, i + 3)
      if (a && b && c && new THREE.Triangle(a.at, b.at, c.at).getArea() > 1e-6) used++
    }
    expect(used).toBeGreaterThan((corners.length / 3) * 0.9)
  })
})
