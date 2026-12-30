import { extend } from '@react-three/fiber'
import { act } from 'react'
import * as THREE from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { Input } from '../game/sim'
import type { CameraMode, TimeOfDay } from '../game/store'

const mocks = vi.hoisted(() => {
  const media = { matches: false }
  // the real runtime puts a dev handle on `window`, which Node doesn't have
  vi.stubGlobal('window', Object.assign(new EventTarget(), { matchMedia: () => media }))
  vi.stubGlobal('document', new EventTarget())
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  return {
    /** what the system says about reduced motion */
    media,
    /** the keys held in the next step, in place of a keyboard */
    readInput: null as (() => Input) | null,
  }
})
vi.mock(import('../game/audio'), () => ({ initAudio: () => {}, play: () => {}, updateAmbience: () => {}, silence: () => {} }))
vi.mock(import('../game/input'), async (original) => {
  const real = await original()
  return { ...real, readInput: () => (mocks.readInput ?? real.readInput)() }
})

const { default: recorded } = await import('../game/replays/bot-full-run.json')
const { replay, unpackInput } = await import('../game/replay')
const { runtime, startRun } = await import('../game/runtime')
const { sendPhase, useGame } = await import('../game/store')
const { forceSnow } = await import('../game/weather')
const { GameLoop } = await import('./GameLoop')
const { Snowfall } = await import('./Snowfall')
const { createTestRoot } = await import('./testRoot')
const { THEMES } = await import('./theme')
// <Canvas> does this in the game
extend({ Points: THREE.Points })

let root: Awaited<ReturnType<typeof createTestRoot>>
let scene: THREE.Scene
let advance: (time: number) => void
let time = 0

/** Draws `count` frames, 60 per second. */
function frames(count: number) {
  for (let i = 0; i < count; i++) advance((time += 1 / 60))
}

function startWith(snow: boolean) {
  forceSnow(snow)
  act(() => {
    if (useGame.getState().phase === 'playing') sendPhase({ type: 'PAUSE' })
    startRun()
  })
  frames(1)
}

/** The falling snow in the scene, if there is any. */
function flakes() {
  const found = scene.getObjectByName('snowfall')
  if (!found) return null
  if (!(found instanceof THREE.Points && found.material instanceof THREE.ShaderMaterial)) throw new TypeError('snow is drawn as points')
  const geometry: unknown = found.geometry
  if (!(geometry instanceof THREE.BufferGeometry)) throw new TypeError('snow has no geometry')
  return { geometry, uniforms: found.material.uniforms }
}

/** How far the flakes have fallen, in metres. */
function fallen() {
  const drift: unknown = flakes()?.uniforms.drift?.value
  if (!(drift instanceof THREE.Vector3)) throw new TypeError('it is not snowing')
  return -drift.y
}

/** How far they fall in a second. */
function fall() {
  const from = fallen()
  frames(60)
  return fallen() - from
}

const uniform = (name: string): unknown => flakes()?.uniforms[name]?.value

/** Switches the camera and the time of day, and says what the snow is drawn with a second later. */
function pick(camera: CameraMode, timeOfDay: TimeOfDay) {
  act(() => {
    useGame.setState({ camera })
    useGame.getState().setTimeOfDay(timeOfDay)
  })
  frames(60)
  const shade = uniform('shade')
  return { chase: uniform('chase'), shade: shade instanceof THREE.Color && `#${shade.getHexString()}` }
}

beforeEach(async () => {
  mocks.media.matches = false
  mocks.readInput = null
  time = 0
  root = await createTestRoot()
  const store = await act(
    // oxlint-disable-next-line typescript/require-await -- only the async form of `act` flushes R3F's root
    async () =>
      root.render(
        <>
          <Snowfall />
          <GameLoop sun={{ current: null }} />
        </>,
      ),
  )
  ;({ scene, advance } = store.getState())
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  forceSnow(null)
})

it('is one draw call on a run with snow, nothing on one without, and is freed', () => {
  startWith(false)
  expect(flakes()).toBeNull()
  startWith(true)
  const points: THREE.Object3D[] = []
  scene.traverse((o) => {
    if (o instanceof THREE.Points) points.push(o)
  })
  expect(points).toHaveLength(1)
  expect(points[0]?.castShadow).toBe(false)
  const freed = vi.fn<() => void>()
  flakes()?.geometry.addEventListener('dispose', freed)
  startWith(false)
  expect(flakes()).toBeNull()
  expect(freed).toHaveBeenCalled()
})

it('holds still while paused, and keeps falling behind the results', () => {
  startWith(true)
  frames(60)
  const before = fallen()
  expect(before).toBeGreaterThan(1.5)
  act(() => {
    sendPhase({ type: 'PAUSE' })
  })
  frames(60)
  expect(fallen()).toBe(before)
  act(() => {
    sendPhase({ type: 'RESUME' })
    sendPhase({ type: 'FINISH' })
  })
  frames(60)
  expect(fallen()).toBeGreaterThan(before + 1.5)
})

it('falls at about a third of the speed for people who want less motion', () => {
  startWith(true)
  const full = fall()
  // also when the setting changes while it snows
  mocks.media.matches = true
  expect(fall() / full).toBeCloseTo(0.35, 2)
})

it('follows the camera and the time of day while it snows', () => {
  startWith(true)
  expect(pick('chase', 'morning')).toEqual({ chase: 1, shade: THEMES.morning.track })
  expect(pick('classic', 'sunset')).toEqual({ chase: 0, shade: THEMES.sunset.track })
})

it('changes only the looks: the recorded run ends the same, to the point, with and without snow', () => {
  const play = (snow: boolean) => {
    let step = 0
    mocks.readInput = () => unpackInput(recorded.inputs[step++] ?? 0)
    act(() => {
      useGame.setState({ camera: 'classic' })
    })
    startWith(snow)
    act(() => {
      for (let i = 0; i < recorded.inputs.length && useGame.getState().phase === 'playing'; i++) frames(1)
    })
    expect(useGame.getState().phase).toBe('finished')
    expect(flakes() !== null).toBe(snow)
    const { skier, time: clock, style } = runtime.sim
    return { skier, clock, style, inputs: runtime.recording.inputs }
  }
  const dry = play(false)
  const snowy = play(true)
  expect(snowy).toEqual(dry)
  const { sim } = replay({ ...runtime.recording })
  expect([sim.style, sim.time]).toEqual([snowy.style, snowy.clock])
})
