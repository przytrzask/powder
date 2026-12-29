/// <reference types="node" />
import { readFile } from 'node:fs/promises'

import { BufferGeometry, Mesh, MeshStandardMaterial } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { describe, expect, it } from 'vitest'

import { CHARACTERS } from '../game/store'

/** What a whole skier may use, left and right parts counted separately (SPEC.md, Tech). */
const TRIANGLE_BUDGET = 10_000
const isGeometry = (g: unknown): g is BufferGeometry => g instanceof BufferGeometry
const sides = (part: string) => [`${part}L`, `${part}R`]
const PARTS = ['Pelvis', 'Torso', 'Head', ...['Thigh', 'Shin', 'Boot', 'UpperArm', 'Forearm', 'Ski', 'Pole'].flatMap(sides)]

describe.each(CHARACTERS)('$label model', ({ id }) => {
  it('has every part of the rig with its colours, within the triangle budget', async () => {
    const file = await readFile(new URL(`../../public/models/${id}.glb`, import.meta.url))
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '')
    let triangles = 0
    for (const name of PARTS) {
      const part = scene.getObjectByName(name)
      // one mesh and one material each: with more, the part loads as a group, which the game can't draw
      const geometry: unknown = part instanceof Mesh && part.material instanceof MeshStandardMaterial ? part.geometry : null
      if (!isGeometry(geometry)) throw new TypeError(`${id} has no single mesh named ${name}`)
      expect(geometry.hasAttribute('color'), `${name} has vertex colours`).toBe(true)
      triangles += (geometry.index ?? geometry.getAttribute('position')).count / 3
    }
    expect(triangles).toBeLessThanOrEqual(TRIANGLE_BUDGET)
  })
})
