import { expect, it, vi } from 'vitest'

import { kickerAt } from '../scene/footing'
import { generateCourse } from './course'
import { record, replay, unpackInput } from './replay'
import { stepSim } from './sim'
import { sendPhase } from './store'
import { createTerrain, terrainHeight } from './terrain'

// the real runtime puts a dev handle on `window`, which Node doesn't have
vi.hoisted(() => {
  vi.stubGlobal('window', new EventTarget())
})
vi.mock(import('./audio'), () => ({ initAudio: () => {}, play: () => {}, updateAmbience: () => {}, silence: () => {} }))

const { runtime, startRun, switchCourse } = await import('./runtime')
const first = runtime.sim.course
const second = generateCourse(2)

it('puts the skier, the snow and the kickers of the new course in play', () => {
  const ramp = second.ramps.find((r) => !kickerAt(r.x, r.z))
  if (!ramp) throw new Error('no kicker')
  switchCourse(second)
  expect(runtime.sim.course).toBe(second)
  expect(runtime.pose).toMatchObject({ x: 0, z: 0, ground: terrainHeight(0, 0) })
  expect(terrainHeight(ramp.x + 1, ramp.z)).toBe(createTerrain(second.ramps)(ramp.x, ramp.z)) // on its level pad
  expect(kickerAt(ramp.x, ramp.z)).toBe(ramp)

  // the recording knows the course it was made on
  startRun()
  for (let i = 0; i < 2000; i++) {
    const keys = unpackInput(i % 500 < 100 ? 1 : 8)
    record(runtime.recording, keys)
    stepSim(runtime.sim, keys, runtime.recording.dt)
  }
  expect(replay(runtime.recording).sim.skier).toEqual(runtime.sim.skier)

  // and the course stays until the run is over
  switchCourse(first)
  expect(runtime.sim.course).toBe(second)
  sendPhase({ type: 'PAUSE' })
  switchCourse(first)
  expect(runtime.sim.course).toBe(second)
  sendPhase({ type: 'RESUME' })
  sendPhase({ type: 'FINISH' })
  switchCourse(first)
  expect(runtime.sim.course).toBe(first)
})
