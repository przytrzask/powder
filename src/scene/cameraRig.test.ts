import * as THREE from 'three'
import { expect, it } from 'vitest'

import { createPose } from '../game/loop'
import { terrainHeight } from '../game/terrain'
import { createRig, updateRig } from './cameraRig'

it('follows the arc of a jump in chase, not the bumps below it', () => {
  const rig = createRig('chase')
  const camera = new THREE.PerspectiveCamera()
  const pose = { ...createPose(), z: 352, y: 4, ground: terrainHeight(0, 352) }
  updateRig(rig, camera, pose, 'chase', 1 / 60, true)
  const { y } = camera.position
  const snow: number[] = []
  while (pose.z < 400) {
    pose.z += 20 / 60
    snow.push(terrainHeight(pose.x, pose.z))
    updateRig(rig, camera, pose, 'chase', 1 / 60, false)
    expect(camera.position.y).toBeCloseTo(y, 9)
  }
  expect(Math.max(...snow) - Math.min(...snow)).toBeGreaterThan(1)
})
