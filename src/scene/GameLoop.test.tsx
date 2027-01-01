import type { RootState } from '@react-three/fiber'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
const { LOOP, PHYS } = await import('../game/config')
const { pauseRun } = await import('../game/pause')
const { runtime, startRun, trackGround } = await import('../game/runtime')
const { course } = runtime.sim
const { stepSim } = await import('../game/sim')
const { replay, unpackInput } = await import('../game/replay')
const { useGame } = await import('../game/store')
const { terrainHeight } = await import('../game/terrain')
const { GameLoop } = await import('./GameLoop')

const { attachInput, resetInput } = await import('../game/input')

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
  pauseRun() // a run under way can't be started again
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
  expect(runtime.pose.ground).toBe(terrainHeight(0, 0)) // back on the snow at the start
  runFrames(30)
  expect(mocks.ambience).toBeGreaterThan(0)
})

it('keeps the wind and carving silent while paused', () => {
  pauseRun()
  runFrames(60)
  expect(mocks.ambience).toBe(0)
})

it('draws a jump over bumps as one arc, at any frame rate', () => {
  const s = runtime.sim.skier
  Object.assign(s, { x: 0, z: 352, speed: 20, airborne: true, airTime: 0, y: 0.01, vy: 8 })
  const heights: number[] = []
  const delta = 1 / 77
  for (let i = 0; i < 80; i++) {
    mocks.frame?.(view, delta)
    if (!s.airborne) break
    if (i > 1) heights.push(runtime.pose.ground + runtime.pose.y)
  }
  expect(heights.length).toBeGreaterThan(50)
  // down to the snow where it lands
  runFrames(2)
  expect(s.airborne).toBe(false)
  expect(runtime.pose.ground).toBeCloseTo(terrainHeight(s.x, s.z), 1)
  expect(Math.abs((heights.at(-1) ?? 0) - terrainHeight(s.x, s.z))).toBeLessThan(0.5)
  for (let i = 2; i < heights.length; i++) {
    const bend = (heights[i] ?? 0) - 2 * (heights[i - 1] ?? 0) + (heights[i - 2] ?? 0)
    expect(Math.abs(bend + PHYS.gravity * delta ** 2)).toBeLessThan(0.002)
  }
})

it('replans the arc after a late pop', () => {
  const [ramp] = course.ramps
  const { sim } = runtime
  const s = sim.skier
  if (!ramp) throw new Error('no kicker')
  Object.assign(s, { x: ramp.x, z: ramp.z, speed: 15 })
  const step = (jump = false) => {
    trackGround(stepSim(sim, { ...unpackInput(0), jump }, LOOP.dt))
  }
  while (!s.airborne) step()
  const first = runtime.flight?.end ?? 0
  step(true)
  const popped = runtime.flight?.end ?? 0
  expect(popped).toBeGreaterThan(first)
  while (s.airborne) step()
  expect(s.airTime).toBeCloseTo(popped, 9)
})

it.each([
  ['Cork 360', 1, 1],
  ['Cork 360', 1, -1],
  ['Misty 360', -1, 1],
  ['Misty 360', -1, -1],
  ['Double Misty 360', -2, 1],
])('calls a %s the same in the air and once landed (flip %i, spin %i)', (name, flips, spins) => {
  const s = runtime.sim.skier
  // most of the way round: the readout already says what the assist is going to finish
  const turn = { spin: (spins - Math.sign(spins) * 0.1) * Math.PI * 2, flip: (flips - Math.sign(flips) * 0.1) * Math.PI * 2 }
  Object.assign(s, { x: 0, z: 20, speed: 10, airborne: true, takeoff: 'snow', y: 3, vy: 4, airTime: 0, ...turn })
  const shown = new Set<string | null>()
  for (let i = 0; i < 120 && s.airborne; i++) {
    runFrames(1)
    if (s.airborne) shown.add(useGame.getState().air)
  }
  expect([...shown].filter((air) => air !== null)).toEqual([`${name}…`])
  expect(useGame.getState().toasts.at(-1)?.text).toBe(name)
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

const key = (type: 'keydown' | 'keyup', code: string) =>
  window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat: false }))
const hold = (code: string) => {
  key('keydown', code)
  runFrames(12)
  key('keyup', code)
}

const onSnow = () => Object.assign(runtime.sim.skier, { x: 0, z: 20, y: 0, speed: 12, heading: 0, airborne: false, crashT: 0 })
const inAir = () => Object.assign(onSnow(), { airborne: true, takeoff: 'snow', y: 3, vy: 6, spin: 0, flip: 0 })

describe('the arrows in each camera', () => {
  beforeEach(() => attachInput())

  afterEach(() => {
    resetInput()
    useGame.setState({ camera: 'classic' })
  })

  it.each([
    ['classic', 'ArrowUp', 'ArrowDown'],
    ['chase', 'ArrowDown', 'ArrowUp'],
  ] as const)('%s: %s brakes and backflips, %s tucks and frontflips', (camera, back, forward) => {
    useGame.setState({ camera })
    const s = runtime.sim.skier
    onSnow()
    hold(back)
    expect(s.speed).toBeLessThan(11.5)
    expect(s.tuck).toBe(false)
    onSnow()
    hold(forward)
    expect(s.speed).toBeGreaterThan(12)
    expect(s.tuck).toBe(true)
    inAir()
    hold(back)
    expect(s.flip).toBeGreaterThan(1)
    inAir()
    hold(forward)
    expect(s.flip).toBeLessThan(-1)
  })

  it.each([
    ['classic', 'ArrowUp'],
    ['classic', 'ArrowRight'],
    ['chase', 'ArrowDown'],
    ['chase', 'ArrowLeft'],
  ] as const)('pressed in %s, %s held through a camera change mid-air keeps turning the same way', (camera, code) => {
    useGame.setState({ camera })
    const s = inAir()
    const turned = () => s.flip + s.spin
    key('keydown', code)
    runFrames(6)
    const before = turned()
    useGame.getState().cycleCamera()
    runFrames(6)
    expect(Math.sign(turned())).toBe(Math.sign(before))
    expect(Math.abs(turned())).toBeCloseTo(2 * Math.abs(before), 5)
  })

  it('records what the skier does, so a run in chase replays the same', () => {
    useGame.setState({ camera: 'chase' })
    pauseRun() // a run that is under way can't be started again
    startRun()
    for (const code of ['ArrowUp', 'ArrowLeft', 'Space']) {
      key('keydown', code)
      runFrames(20)
      if (code === 'ArrowLeft') useGame.getState().cycleCamera()
      runFrames(5)
      key('keyup', code)
    }
    runFrames(20)
    expect(replay(runtime.recording).sim.skier).toEqual(runtime.sim.skier)
    expect(runtime.recording.inputs).toContain(8) // ↑ in chase is stored as a tuck
  })
})
