import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { CAMERA, COURSE, PHYS } from '../game/config'
import { createPose } from '../game/loop'
import { createRig, updateRig } from './cameraRig'
import { bannerGeometry, checkerTexture, FINISH, finishStripGeometry } from './finish'
import { drawnSnowHeight, snowGeometry } from './snowMesh'

const VIEW_HEIGHT = 800

/** The chase camera of a skier who came straight down `x` and is now `distance` m before the line. */
function chaseCamera(x: number, distance: number, speed: number = PHYS.maxSpeed) {
  const rig = createRig('chase')
  const camera = new THREE.PerspectiveCamera(CAMERA.chase.fov, 1.6, 1, 260)
  const pose = { ...createPose(), x, z: COURSE.length - distance - 60, ground: 0 }
  updateRig(rig, camera, pose, 'chase', 1 / 60, true)
  while (pose.z < COURSE.length - distance) {
    pose.z = Math.min(COURSE.length - distance, pose.z + speed / 60)
    updateRig(rig, camera, pose, 'chase', 1 / 60, false)
  }
  camera.updateMatrixWorld()
  return camera
}

describe('finish banner', () => {
  const g = bannerGeometry(FINISH.signWidth)

  it('faces uphill, with its text reading left to right for a skier coming down', () => {
    const normal = g.getAttribute('normal')
    expect(normal.getZ(0)).toBeCloseTo(-1)
    // looking downhill, screen left is +x
    const uv = g.getAttribute('uv')
    const pos = g.getAttribute('position')
    for (let i = 0; i < pos.count; i++) expect(uv.getX(i)).toBe(pos.getX(i) > 0 ? 0 : 1)
  })

  it.each([
    [100, 12],
    [50, 20],
    [15, 60],
  ])('is tall on screen in the chase camera %i m out', (distance, pixels) => {
    const camera = chaseCamera(0, distance)
    const screenY = (y: number) => (new THREE.Vector3(0, y, COURSE.length).project(camera).y * VIEW_HEIGHT) / 2
    const top = screenY(FINISH.bannerBottom + FINISH.bannerHeight)
    expect(top - screenY(FINISH.bannerBottom)).toBeGreaterThan(pixels)
    expect(top).toBeLessThan(VIEW_HEIGHT / 2)
  })

  it('hangs above the chase camera of a skier crossing on the snow', () => {
    for (const speed of [6, 12, PHYS.maxSpeed])
      for (let x = -COURSE.corridor - 3; x <= COURSE.corridor + 3; x++)
        expect(chaseCamera(x, -CAMERA.chase.back, speed).position.y).toBeLessThan(FINISH.bannerBottom)
  })
})

describe('finish strip', () => {
  const g = finishStripGeometry()

  it('is centred on the line and reaches across the course', () => {
    const { min, max } = new THREE.Box3().setFromObject(new THREE.Mesh(g))
    expect((min.z + max.z) / 2).toBeCloseTo(COURSE.length)
    expect(max.z - min.z).toBeCloseTo(FINISH.stripDepth)
    expect(min.x).toBeLessThan(-COURSE.corridor)
    expect(max.x).toBeGreaterThan(COURSE.corridor)
  })

  it('lies on the snow as drawn, never buried and never floating', () => {
    const snow = new THREE.Mesh(snowGeometry())
    const pos = g.getAttribute('position')
    const ray = new THREE.Raycaster()
    const down = new THREE.Vector3(0, -1, 0)
    for (let i = 0; i < pos.count; i += 53) {
      const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)]
      ray.set(new THREE.Vector3(x, 50, z), down)
      const ground = ray.intersectObject(snow)[0]?.point.y ?? Number.NaN
      expect(drawnSnowHeight(x, z)).toBeCloseTo(ground, 3)
      expect(y - ground).toBeGreaterThan(0)
      expect(y - ground).toBeLessThan(0.1)
    }
  })
})

it('alternates black and white checks', () => {
  const { data } = checkerTexture(4, 3).image
  const dark = (x: number, y: number) => data?.[(y * 4 + x) * 4] === 0x1d
  for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++) expect(dark(x, y)).toBe((x + y) % 2 === 1)
})
