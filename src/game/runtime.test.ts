import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { kickerAt } from '../scene/footing'
import { generateCourse } from './course'
import { courseOf } from './maps'
import { record, replay, unpackInput } from './replay'
import { stepSim } from './sim'
import { sendPhase, useGame } from './store'
import { createTerrain, terrainHeight } from './terrain'

// the real runtime puts a dev handle on `window`, which Node doesn't have
vi.hoisted(() => {
  vi.stubGlobal('window', new EventTarget())
})
vi.mock(import('./audio'), () => ({ initAudio: () => {}, play: () => {}, updateAmbience: () => {}, silence: () => {} }))

const { chooseMap, runtime, startRun, switchCourse } = await import('./runtime')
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

describe('choosing a map', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.runAllTimers()
    vi.useRealTimers()
  })

  it('shows the choice at once and builds the slope a moment later, only the last one picked', () => {
    chooseMap('slalom')
    expect(useGame.getState().map).toBe('slalom')
    expect(runtime.sim.course).toBe(first)
    chooseMap('fall-line')
    chooseMap('slalom')
    vi.runAllTimers()
    expect(runtime.sim.course).toBe(courseOf('slalom'))
  })

  it('starts on the map just picked, however soon', () => {
    chooseMap('fall-line')
    startRun()
    expect(runtime.sim.course.map).toBeUndefined()
    expect(runtime.recording.map).toBeUndefined()
    // and not during a run
    chooseMap('slalom')
    expect(useGame.getState().map).toBe('fall-line')
    vi.runAllTimers()
    expect(runtime.sim.course.map).toBeUndefined()
    sendPhase({ type: 'FINISH' })
    chooseMap('slalom')
    startRun()
    expect(runtime.sim.course.map).toBe('slalom')
    expect(runtime.recording.map).toBe('slalom')
    sendPhase({ type: 'FINISH' })
  })
})

it.each([
  ['slalom', 'slalom'],
  [null, 'fall-line'],
  ['atlantis', 'fall-line'],
] as const)('starts a visit with %s saved as the last map on %s', async (saved, map) => {
  vi.resetModules()
  vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'powder.map' ? saved : null), setItem: () => {} })
  const fresh = await import('./runtime')
  vi.stubGlobal('localStorage', undefined)
  expect(fresh.runtime.sim.course.scoreKey).toBe(courseOf(map).scoreKey)
})
