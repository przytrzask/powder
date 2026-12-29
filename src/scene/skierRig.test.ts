import * as THREE from 'three'
import { expect, it } from 'vitest'

import { READY } from './skierPoses'
import { ANKLE_Y, applyPose, createElbows, type Joints } from './skierRig'

const group = () => new THREE.Group()
const groups = (): [THREE.Group, THREE.Group] => [group(), group()]

it('brings the hips down to the feet when a pose puts them out of reach', () => {
  const joints: Joints = {
    pelvis: group(),
    torso: group(),
    head: group(),
    thighs: groups(),
    shins: groups(),
    feet: groups(),
    upperArms: groups(),
    forearms: groups(),
    poles: groups(),
  }
  const free = { at: [0, 0, 0], amount: 0 } as const
  applyPose(joints, { ...READY, pelvis: [0, 1.2, 0] }, [free, free], createElbows(), 1 / 60)
  for (const i of [0, 1] as const) {
    expect(joints.feet[i].position.y).toBe(ANKLE_Y)
    const ankle = new THREE.Vector3(0, -0.27, 0).applyQuaternion(joints.shins[i].quaternion).add(joints.shins[i].position)
    expect(ankle.distanceTo(joints.feet[i].position)).toBeLessThan(0.001)
    // and the legs still hang from the hips
    const hip = new THREE.Vector3(i === 0 ? -0.16 : 0.16, 0, 0).applyQuaternion(joints.pelvis.quaternion).add(joints.pelvis.position)
    expect(hip.distanceTo(joints.thighs[i].position)).toBeLessThan(0.001)
    expect(joints.thighs[i].position.distanceTo(joints.feet[i].position)).toBeGreaterThan(0.5) // legs stretched, not folded
  }
})
