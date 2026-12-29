import type { RootState } from '@react-three/fiber'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'

type Frame = (state: Pick<RootState, 'camera' | 'scene'>, delta: number) => void

const mocks = vi.hoisted(() => {
  // the real runtime puts a dev handle on `window`, which Node doesn't have
  vi.stubGlobal('window', new EventTarget())
  return {
    /** the frame callback GameLoop registers with `useFrame` */
    frame: null as Frame | null,
    /** the last word the wind and carving got: the speed they follow, or 0 once silenced */
    ambience: 0,
    played: [] as string[],
  }
})

vi.mock('@react-three/fiber', () => ({
  useFrame: (frame: Frame) => {
    mocks.frame = frame
  },
}))
vi.mock(import('../game/audio'), () => ({
  initAudio: () => {},
  play: (name) => {
    mocks.played.push(name)
  },
  updateAmbience: (speed) => {
    mocks.ambience = speed
  },
  silence: () => {
    mocks.ambience = 0
  },
}))

const THREE = await import('three')
const { pauseRun } = await import('../game/pause')
const { course, runtime, startRun } = await import('../game/runtime')
const { useGame } = await import('../game/store')
const { GameLoop } = await import('./GameLoop')

const phase = () => useGame.getState().phase
const view = { camera: new THREE.PerspectiveCamera(), scene: new THREE.Scene() }

function runFrames(count: number) {
  for (let i = 0; i < count; i++) mocks.frame?.(view, 1 / 60)
}

/** Puts the skier just before the finish line and plays until the results screen (10 s at most). */
function finishRun() {
  runtime.sim.skier.z = course.length - 1
  for (let i = 0; i < 600 && phase() === 'playing'; i++) runFrames(1)
}

beforeEach(() => {
  mocks.played = []
  mocks.ambience = 0
  renderToStaticMarkup(<GameLoop sun={{ current: null }} />)
  startRun()
  runFrames(30)
})

it('silences the wind and carving when the run finishes, and still plays the finish sound', () => {
  expect(mocks.ambience).toBeGreaterThan(0)
  finishRun()
  expect(phase()).toBe('finished')
  expect(mocks.ambience).toBe(0)
  expect(mocks.played).toContain('finish')
  runFrames(60)
  expect(mocks.ambience).toBe(0)
})

it('brings the wind and carving back on the next run', () => {
  finishRun()
  startRun()
  runFrames(30)
  expect(mocks.ambience).toBeGreaterThan(0)
})

it('keeps the wind and carving silent while paused', () => {
  pauseRun()
  runFrames(60)
  expect(mocks.ambience).toBe(0)
})

it('says when a hop pays less or nothing', () => {
  const { sim } = runtime
  const hopTo = (angle: number) => {
    // a hop about to touch down, `angle` turned
    Object.assign(sim.skier, { airborne: true, takeoff: 'snow', y: 0.01, vy: -1, spin: angle, airTime: 0.8 })
    runFrames(2)
    return useGame.getState().toasts.at(-1)?.sub
  }
  const full = Math.PI * 2
  expect([hopTo(full), hopTo(full), hopTo(full), hopTo(full)]).toEqual([
    '+250',
    '+125 (hop pays 50%)',
    '+63 (hop pays 25%)',
    'no points until a new kicker',
  ])
})
