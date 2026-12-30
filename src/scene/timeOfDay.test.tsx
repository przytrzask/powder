import type { RootState } from '@react-three/fiber'
import { renderToStaticMarkup } from 'react-dom/server'
import * as THREE from 'three'
import { expect, it, vi } from 'vitest'

import type { Input } from '../game/sim'
import type { TimeOfDay } from '../game/store'

type Frame = (state: Pick<RootState, 'camera' | 'scene'>, delta: number) => void

const mocks = vi.hoisted(() => {
  // the real runtime puts a dev handle on `window`, which Node doesn't have
  vi.stubGlobal('window', new EventTarget())
  return {
    /** the frame callback GameLoop registers with `useFrame` */
    frame: null as Frame | null,
    /** the keys held in the next step, in place of a keyboard */
    readInput: null as (() => Input) | null,
  }
})
vi.mock('@react-three/fiber', () => ({
  useFrame: (frame: Frame) => {
    mocks.frame = frame
  },
}))
vi.mock(import('../game/audio'), () => ({ initAudio: () => {}, play: () => {}, updateAmbience: () => {}, silence: () => {} }))
vi.mock(import('../game/input'), async (original) => ({
  ...(await original()),
  readInput: () => {
    if (!mocks.readInput) throw new Error('no run is being played')
    return mocks.readInput()
  },
}))

const { default: recorded } = await import('../game/replays/bot-full-run.json')
const { unpackInput } = await import('../game/replay')
const { runtime, startRun } = await import('../game/runtime')
const { useGame } = await import('../game/store')
const { GameLoop } = await import('./GameLoop')
const { THEMES, useTheme } = await import('./theme')

/** Plays the recorded run through the game's own loop, at 60 frames per second, to the results screen. */
function play(timeOfDay: TimeOfDay) {
  useGame.getState().setTimeOfDay(timeOfDay)
  let step = 0
  mocks.readInput = () => unpackInput(recorded.inputs[step++] ?? 0)
  const sun = new THREE.DirectionalLight()
  renderToStaticMarkup(<GameLoop sun={{ current: sun }} />)
  startRun()
  const view = { camera: new THREE.PerspectiveCamera(), scene: new THREE.Scene() }
  for (let i = 0; i < recorded.inputs.length && useGame.getState().phase === 'playing'; i++) mocks.frame?.(view, 1 / 60)
  const { skier, time, style } = runtime.sim
  return { sunAt: sun.position.clone().sub(sun.target.position), run: { skier, time, style, results: useGame.getState().results } }
}

it('changes only the looks: the recorded run ends the same, to the point, at sunset and in the morning', () => {
  const sunset = play('sunset')
  expect(useTheme.getState()).toBe(THEMES.sunset)
  expect(useGame.getState().phase).toBe('finished')
  expect(sunset.run.results?.total).toBeGreaterThan(0)
  const morning = play('morning')
  expect(useTheme.getState()).toBe(THEMES.morning)
  expect(morning.sunAt.distanceTo(sunset.sunAt)).toBeGreaterThan(10)
  expect({ ...morning.run.results, best: 0, newBest: true }).toEqual({ ...sunset.run.results, best: 0, newBest: true })
  expect(morning.run.skier).toEqual(sunset.run.skier)
})
