import { extend } from '@react-three/fiber'
import { act, type ReactNode } from 'react'
import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CameraMode, TimeOfDay } from '../game/store'
import type { Theme } from './theme'

vi.hoisted(() => {
  // the real runtime puts a dev handle on `window`, which Node doesn't have
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})
vi.stubGlobal(
  'document',
  Object.assign(new EventTarget(), { createElement: () => ({ getContext: () => ({ fillRect: () => {}, fillText: () => {} }) }) }),
)

// the whole scene of World.tsx in a root that never draws; the skiers bring their own colours
vi.mock(import('@react-three/fiber'), async (original) => ({
  ...(await original()),
  Canvas: ({ children }: { children?: ReactNode }) => <>{children}</>,
}))
vi.mock('./Skier', () => ({ Skier: () => null }))

const { poseOf } = await import('../game/loop')
const { runtime, trackGround } = await import('../game/runtime')
const { useGame } = await import('../game/store')
const { course } = await import('../game/course')
const { ROCK_SHAPES } = await import('./rock')
const { createTestRoot } = await import('./testRoot')
const { setTheme, THEMES, useTheme } = await import('./theme')
const { World } = await import('./World')
// <Canvas> does this in the game
extend({
  BoxGeometry: THREE.BoxGeometry,
  Color: THREE.Color,
  CylinderGeometry: THREE.CylinderGeometry,
  DirectionalLight: THREE.DirectionalLight,
  Fog: THREE.Fog,
  Group: THREE.Group,
  HemisphereLight: THREE.HemisphereLight,
  InstancedMesh: THREE.InstancedMesh,
  LineBasicMaterial: THREE.LineBasicMaterial,
  LineSegments: THREE.LineSegments,
  Mesh: THREE.Mesh,
  MeshBasicMaterial: THREE.MeshBasicMaterial,
  MeshLambertMaterial: THREE.MeshLambertMaterial,
  MeshStandardMaterial: THREE.MeshStandardMaterial,
  PlaneGeometry: THREE.PlaneGeometry,
  ShaderMaterial: THREE.ShaderMaterial,
})

/** Colours that are the same in every theme: the finish posts and the rainbow under the kickers. */
const FIXED = ['#3a86ff', '#6ac46a', '#8e5bd6', '#d62839', '#e63946', '#f4a261', '#f6d743']

/** A theme with a colour and a number of its own for every field, so nothing can read the wrong one unnoticed. */
const DISTINCT: Theme = {
  snow: '#000001',
  // the only ones like these: trees are drawn in shades of them
  trees: ['#00ff00', '#00ffff', '#ff00ff', '#ffff00'],
  treeSnow: '#000012',
  trunk: '#000006',
  // the only red: rocks are drawn in shades of it
  rock: '#ff0000',
  deck: '#000008',
  gates: { red: '#000009', second: '#000010' },
  flagWhite: '#000035',
  pole: '#000011',
  lift: { pole: '#000015', arm: '#000016', head: '#000017', cable: '#000018', chair: '#000019' },
  track: '#000020',
  spray: '#000021',
  horizon: '#000022',
  skyTop: '#000030',
  glow: '#000031',
  mountains: ['#000032', '#000033', '#000034'],
  skySunHeight: 20,
  sun: '#000023',
  sunIntensity: 1,
  sunOffset: [2, 3, 4],
  skyLight: '#000024',
  groundLight: '#000025',
  skyLightIntensity: 5,
  shadowIntensity: 6,
  shadowRadius: 7,
  rockSnow: '#000026',
  contact: '#000027',
  deckRim: '#000028',
  deckBank: '#000029',
}
/** What the meshes of `DISTINCT` are drawn with: everything but the air and lights, 22 to 25, the sky, 30 to 34, and what has shades; 13 and 14 are free. */
const MESH_COLORS = Array.from({ length: 35 }, (_, i) => i + 1)
  .filter((n) => (n < 2 || n > 5) && n !== 7 && n !== 13 && n !== 14 && (n < 22 || n > 25) && (n < 30 || n > 34))
  .map((n) => `#${String(n).padStart(6, '0')}`)

/** A colour as in the theme, where a shade of a colour that has shades counts as that colour. */
function hex(c: THREE.Color) {
  const most = Math.max(c.r, c.g, c.b)
  const full = most > 0 && `#${new THREE.Color(...c.toArray().map((n) => Math.round((n / most) * 1000) / 1000)).getHexString()}`
  return [DISTINCT.rock, ...DISTINCT.trees].find((shaded) => shaded === full) ?? `#${c.getHexString()}`
}

/** The colours a mesh is drawn with: baked into its geometry, or its material's. The checkered finish has a texture instead. */
function colorsOf(o: THREE.Object3D) {
  if (!(o instanceof THREE.Mesh || o instanceof THREE.LineSegments) || o.material instanceof THREE.ShaderMaterial) return []
  const geometry: unknown = o.geometry
  const material: unknown = o.material
  if (material instanceof THREE.MeshStandardMaterial && material.map) return []
  const painted = (material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshLambertMaterial) && material.vertexColors
  if (painted && geometry instanceof THREE.BufferGeometry) {
    const baked: unknown = geometry.getAttribute('color')
    if (!(baked instanceof THREE.BufferAttribute)) throw new TypeError(`${o.type} has no colours baked in`)
    return Array.from({ length: baked.count }, (_, i) => hex(new THREE.Color().fromBufferAttribute(baked, i)))
  }
  if (
    material instanceof THREE.MeshStandardMaterial ||
    material instanceof THREE.MeshBasicMaterial ||
    material instanceof THREE.MeshLambertMaterial ||
    material instanceof THREE.LineBasicMaterial
  )
    return [hex(material.color)]
  throw new Error(`${o.type} has a material this test can't read`)
}

/** The sky's colours: what its shaders get. Mountains and clouds are baked into a mesh, see skyShapes.test.ts. */
function skyColors(o: THREE.Object3D) {
  const material: unknown = o instanceof THREE.Mesh ? o.material : null
  if (!(material instanceof THREE.ShaderMaterial)) return []
  return ['horizon', 'skyTop', 'airGlow'].map((name) => {
    const value: unknown = material.uniforms[name]?.value
    const color = value instanceof Float32Array ? new THREE.Color().fromArray(value) : value
    // display values, as written on screen
    return color instanceof THREE.Color ? hex(color.clone().convertSRGBToLinear()) : `${name} is missing`
  })
}

let root: Awaited<ReturnType<typeof createTestRoot>>
let scene: THREE.Scene
let advance: (time: number) => void

const swap = (theme: Theme) => {
  act(() => {
    setTheme(theme)
  })
  advance(1)
}

const pickTime = (timeOfDay: TimeOfDay) => {
  act(() => {
    useGame.getState().setTimeOfDay(timeOfDay)
  })
  advance(1)
}

/** Everything in the scene that a theme sets, as plain data. */
function look() {
  const colors = new Set<string>()
  const lights: unknown[] = []
  const sky: string[] = []
  scene.traverse((o) => {
    for (const c of colorsOf(o)) colors.add(c)
    sky.push(...skyColors(o))
    if (o instanceof THREE.HemisphereLight) lights.push(hex(o.color), hex(o.groundColor), o.intensity)
    if (o instanceof THREE.DirectionalLight) {
      const offset = o.position.clone().sub(o.target.position)
      lights.push(hex(o.color), o.intensity, o.shadow.intensity, o.shadow.radius, ...offset.toArray().map((n) => Math.round(n * 100) / 100))
    }
  })
  const { background, fog } = scene
  const air = [background instanceof THREE.Color && hex(background), fog && hex(fog.color)]
  return { colors: [...colors].toSorted(), lights, air, sky }
}

/** Every tree, rock and snow chunk: which mesh draws it, and where. */
const instances = () =>
  JSON.stringify(scene.children.filter((o) => o instanceof THREE.InstancedMesh).map((mesh) => [mesh.uuid, ...mesh.instanceMatrix.array]))

beforeEach(async () => {
  setTheme(THEMES.morning)
  root = await createTestRoot()
  // oxlint-disable-next-line typescript/require-await -- only the async form of `act` flushes R3F's root
  const store = await act(async () => root.render(<World />))
  ;({ scene, advance } = store.getState())
  advance(0)
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
})

describe('the theme', () => {
  it.each(Object.entries(THEMES))('%s casts shadows less than twice as long as a tree is high', (_name, { sunOffset: [x, y, z] }) => {
    expect(Math.hypot(x, z) / y).toBeLessThan(1.9)
  })

  it('starts as sunset', () => {
    expect(useTheme.getInitialState()).toBe(THEMES.sunset)
  })

  it('follows the time of day in the running scene, and nothing else', () => {
    // `beforeEach` leaves the scene in the morning's colours
    pickTime('morning')
    pickTime('sunset')
    const sunset = look()
    expect(sunset.air).toEqual([THEMES.sunset.horizon, THEMES.sunset.horizon])
    pickTime('morning')
    expect(look().air).toEqual([THEMES.morning.horizon, THEMES.morning.horizon])
    pickTime('sunset')
    expect(look()).toEqual(sunset)
    // the HUD updates the game's store 20 times a second
    const theme = useTheme.getState()
    act(() => {
      useGame.setState({ hud: { time: 1, distance: 2, speed: 3, style: 4 } })
    })
    expect(useTheme.getState()).toBe(theme)
  })

  it('sets every colour and light in the scene, except the rainbow stripes and the finish banner', () => {
    expect(look().colors).toContain(THEMES.morning.trunk)
    swap(DISTINCT)
    expect(look()).toEqual({
      colors: [...MESH_COLORS, ...FIXED, DISTINCT.rock, ...DISTINCT.trees].toSorted(),
      lights: ['#000024', '#000025', 5, '#000023', 1, 6, 7, 2, 3, 4],
      air: ['#000022', '#000022'],
      // the dome, then clouds and mountains
      sky: ['#000022', '#000030', '#000031', '#000022', '#000030', '#000031'],
    })
  })

  it('can be swapped in the running scene and back, keeping every tree in its place', () => {
    const before = look()
    const places = instances()
    for (const theme of [DISTINCT, THEMES.sunset]) {
      swap(theme)
      const { colors, air, sky } = look()
      expect(air).toEqual([theme.horizon, theme.horizon])
      expect(sky.slice(0, 3)).toEqual([theme.horizon, theme.skyTop, theme.glow])
      expect(colors).toEqual(
        expect.arrayContaining([
          theme.snow,
          theme.rockSnow,
          theme.contact,
          theme.deck,
          theme.deckRim,
          theme.deckBank,
          theme.trunk,
          theme.treeSnow,
          ...theme.trees,
        ]),
      )
      expect(colors).not.toContain(THEMES.morning.trunk)
    }
    swap(THEMES.morning)
    expect(look()).toEqual(before)
    expect(instances() === places, 'trees and rocks stay where they were').toBe(true)
  })

  it('frees the trees, rocks, kickers, flags and mountains it replaces', () => {
    // those with colours baked in
    const old = new Set<string>()
    const freed: string[] = []
    scene.traverse((o) => {
      const geometry: unknown = o instanceof THREE.Mesh ? o.geometry : null
      if (!(geometry instanceof THREE.BufferGeometry && geometry.hasAttribute('color'))) return
      const { uuid } = geometry
      if (old.has(uuid)) return // one for all stretches of the slope
      old.add(uuid)
      geometry.addEventListener('dispose', () => {
        freed.push(uuid)
      })
    })
    expect(old.size).toBe(1 + ROCK_SHAPES + course.ramps.length + 2)
    swap(THEMES.sunset)
    expect(freed.toSorted()).toEqual([...old].toSorted())
  })
})

/** What a mesh found in the scene is made of: three types it as anything. */
function partsOf(mesh: { type: string; geometry: unknown }) {
  const geometry = mesh.geometry instanceof THREE.BufferGeometry ? mesh.geometry : null
  const position: unknown = geometry?.getAttribute('position')
  const index: unknown = geometry?.getIndex()
  if (!(position instanceof THREE.BufferAttribute)) throw new TypeError(`${mesh.type} has no corners`)
  const corners = index instanceof THREE.BufferAttribute ? index.count : position.count
  const shapes = (geometry?.morphAttributes.position ?? []).filter((shape) => shape instanceof THREE.BufferAttribute)
  return { position, shapes, triangles: (corners / 3) * (mesh instanceof THREE.InstancedMesh ? mesh.count : 1) }
}

const byPlace = ([xa = 0, za = 0]: number[], [xb = 0, zb = 0]: number[]) => za - zb || xa - xb

/** The scene through this camera at 1280×800: `draws` gives every mesh once for each time it is drawn now, into the shadows too. */
function watch(mode: CameraMode) {
  act(() => {
    useGame.setState({ camera: mode })
  })
  const { camera } = root.render(<World />).getState()
  if (!(camera instanceof THREE.PerspectiveCamera)) throw new TypeError('no perspective camera')
  // as in World.tsx
  Object.assign(camera, { near: 1, far: 260, aspect: 1.6 })
  camera.updateProjectionMatrix()
  const sun = scene.children.find((o) => o instanceof THREE.DirectionalLight)
  if (!sun) throw new Error('no sun')
  const seen = new THREE.Frustum()
  let time = 1
  const draws = () => {
    advance((time += 0.05))
    scene.updateMatrixWorld()
    camera.updateMatrixWorld()
    sun.shadow.updateMatrices(sun)
    seen.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const meshes: { type: string; name: string; geometry: unknown }[] = []
    scene.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh)) return
      if (!o.frustumCulled || seen.intersectsObject(o)) meshes.push(o)
      if (o.castShadow && sun.shadow.getFrustum().intersectsObject(o)) meshes.push(o)
    })
    return meshes
  }
  for (let i = 0; i < 60; i++) advance((time += 0.05)) // the camera glides over
  return draws
}

/** Where each part of a merged mesh is, uphill first. Each has `size` corners; `from`: how many to skip. */
function pieces(name: string, size: number, from = 0) {
  const mesh = scene.getObjectByName(name)
  if (!(mesh instanceof THREE.Mesh)) throw new TypeError(`no ${name}`)
  const { position } = partsOf(mesh)
  return Array.from({ length: (position.count - from) / size }, (_, i) => {
    const box = new THREE.Box3()
    for (let k = 0; k < size; k++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(position, from + i * size + k))
    return box
  }).toSorted((a, b) => a.min.z - b.min.z)
}

describe('what is drawn', () => {
  it('has every tree and rock once, inside the bounds that decide whether it is drawn', () => {
    const drawn: number[][] = []
    const matrix = new THREE.Matrix4()
    const corner = new THREE.Vector3()
    for (const mesh of scene.children) {
      // the puffs of snow are always drawn
      if (!(mesh instanceof THREE.InstancedMesh) || !mesh.frustumCulled) continue
      const { position: pos, shapes } = partsOf(mesh)
      const weights = Object.assign(new THREE.Mesh(), { morphTargetInfluences: shapes.map(() => 0) })
      const moved = new THREE.Vector3()
      const { center, radius } = mesh.boundingSphere ?? new THREE.Sphere()
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix)
        if (shapes.length > 0) mesh.getMorphAt(i, weights)
        const own = shapes.filter((_, shape) => weights.morphTargetInfluences[shape] === 1)
        for (let k = 0; k < pos.count; k++) {
          corner.fromBufferAttribute(pos, k)
          for (const shape of own) corner.add(moved.fromBufferAttribute(shape, k))
          corner.applyMatrix4(matrix)
          if (corner.distanceTo(center) > radius + 0.001) throw new Error(`instance ${i} reaches out of its mesh's bounds`)
        }
        corner.setFromMatrixPosition(matrix)
        drawn.push([corner.x, corner.z, new THREE.Vector3().setFromMatrixScale(matrix).y])
      }
    }
    // places are rounded as the graphics card gets them
    const standing = course.obstacles.filter((o) => o.kind !== 'pole').map((o) => [Math.fround(o.x), Math.fround(o.z), o.scale])
    expect(drawn).toHaveLength(standing.length)
    drawn.sort(byPlace)
    for (const [i, [x, z, height = 0]] of standing.toSorted(byPlace).entries()) {
      expect(drawn[i]?.slice(0, 2)).toEqual([x, z])
      expect(drawn[i]?.[2]).toBeCloseTo(height, 4)
    }
  })

  it('starts a run with few draw calls in chase, all gates in one of them', () => {
    const draws = watch('chase')()
    expect(scene.getObjectsByProperty('name', 'gates')).toHaveLength(1)
    expect(draws.some((o) => o.name === 'gates')).toBe(true)
    expect(scene.getObjectByName('gates')?.castShadow).toBe(true)
    // the skier, left out here, takes some 30 more; there were 150 more with a mesh for every pole, flag and chair
    expect(draws.length).toBeGreaterThan(40)
    expect(draws.length).toBeLessThan(80)
  })

  it('hangs a chair every 8 m of the lift, each from a cable', () => {
    const tube = new THREE.CylinderGeometry(1, 1, 1, 4).getAttribute('position').count
    const chairs = pieces('chairs', 24)
    const hangers = pieces('cables', tube, tube * 2) // the two cables come first
    const cables = pieces('cables', tube).filter((box) => box.max.z - box.min.z > course.length)
    expect(cables).toHaveLength(2)
    expect(chairs.length).toBeGreaterThan(course.length / 8)
    expect(hangers).toHaveLength(chairs.length)
    for (const [i, chair] of chairs.entries()) {
      const middle = chair.getCenter(new THREE.Vector3())
      expect(middle.z).toBeCloseTo(-60 + i * 8, 3)
      expect(middle.x).toBeCloseTo(course.liftX + (i % 2 ? 1.8 : -1.8), 3)
      const hanger = hangers[i] ?? new THREE.Box3()
      expect(hanger.intersectsBox(chair)).toBe(true)
      expect(cables.some((cable) => hanger.intersectsBox(cable))).toBe(true)
    }
  })

  // a little above what it takes now, so drawing the whole slope's trees or snow again fails; turns take up to 0.66 million
  it.each([
    ['chase', 480_000],
    ['classic', 350_000],
  ] as const)('stays under the limit of triangles in %s straight down the slope, shadows included', (mode, limit) => {
    const draws = watch(mode)
    let most = 0
    for (let z = 0; z <= course.length; z += 25) {
      runtime.sim.skier.z = z
      trackGround([]) // as GameLoop does after every step
      poseOf(runtime.sim.skier, runtime.ground, runtime.prev)
      most = Math.max(
        most,
        draws().reduce((total, o) => total + partsOf(o).triangles, 0),
      )
    }
    expect(most).toBeGreaterThan(100_000)
    expect(most).toBeLessThan(limit)
  })
})

describe('the sky', () => {
  it('is drawn in chase only: classic never sees it', () => {
    const inView = (camera: CameraMode) => {
      act(() => {
        useGame.setState({ camera })
      })
      for (let i = 0; i < 60; i++) advance((time += 0.05))
      const sky = scene.getObjectByName('sky')
      return sky?.visible
    }
    let time = 1
    expect(inView('classic')).toBe(false)
    expect(inView('chase')).toBe(true)
    expect(inView('classic')).toBe(false)
  })

  it('costs two draw calls and casts no shadow', () => {
    const drawn: THREE.Object3D[] = []
    scene.getObjectByName('sky')?.traverse((o) => {
      if (o instanceof THREE.Mesh) drawn.push(o)
    })
    expect(drawn).toHaveLength(2)
    expect(drawn.some((o) => o.castShadow)).toBe(false)
  })
})
