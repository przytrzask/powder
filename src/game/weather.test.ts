import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  // the real runtime puts a dev handle on `window`, which Node doesn't have
  vi.stubGlobal('window', new EventTarget())
})
vi.mock(import('./audio'), () => ({ initAudio: () => {}, play: () => {}, updateAmbience: () => {}, silence: () => {} }))

const { startRun } = await import('./runtime')
const { sendPhase, useGame } = await import('./store')
const { forceSnow, rollSnow, SNOW_CHANCE } = await import('./weather')

/** A fixed stand-in for `Math.random`: Park and Miller's generator. */
function fixedRandom(seed: number) {
  let state = seed
  return () => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647
}

/** Starts a run from the title, the pause or the results screen, and says whether it snows on it. */
function start() {
  startRun()
  return useGame.getState().snowing
}

beforeEach(() => {
  vi.spyOn(Math, 'random').mockImplementation(fixedRandom(7))
})

afterEach(() => {
  vi.restoreAllMocks()
  forceSnow(null)
})

describe('whether it snows', () => {
  it('is one chance in three', () => {
    expect(rollSnow(() => 0)).toBe(true)
    expect(rollSnow(() => SNOW_CHANCE - 0.001)).toBe(true)
    expect(rollSnow(() => SNOW_CHANCE)).toBe(false)
    expect(rollSnow(() => 0.999)).toBe(false)
  })

  it('is decided at every start, restarts and new games alike: about a third of 1500 runs', () => {
    const runs = Array.from({ length: 1500 }, (_, i) => {
      const snow = start()
      sendPhase({ type: i % 2 ? 'PAUSE' : 'FINISH' })
      return snow
    })
    const share = (from: number, to: number) => runs.slice(from, to).filter(Boolean).length / (to - from)
    expect(share(0, 1500)).toBeCloseTo(SNOW_CHANCE, 1)
    expect(share(0, 60)).toBeGreaterThan(0.2)
    expect(share(0, 60)).toBeLessThan(0.47)
  })

  it.each([true, false])('stays the same until the next start (snow: %s)', (snow) => {
    forceSnow(snow)
    expect(start()).toBe(snow)
    // whatever the next roll would say
    forceSnow(!snow)
    const changes: boolean[] = []
    const stop = useGame.subscribe((s) => {
      changes.push(s.snowing)
    })
    startRun() // refused in the middle of a run
    const game = useGame.getState()
    game.cycleCamera()
    game.setTimeOfDay('morning')
    game.setTimeOfDay('sunset')
    sendPhase({ type: 'PAUSE' })
    sendPhase({ type: 'RESUME' })
    game.finish({ time: 90, style: 0, bonus: 0, total: 0 })
    stop()
    expect(changes.length).toBeGreaterThan(5)
    expect(new Set(changes)).toEqual(new Set([snow]))
    expect(start()).toBe(!snow)
    sendPhase({ type: 'PAUSE' })
  })

  it('can be forced on or off for every run, and left to chance again', () => {
    const runs = () =>
      Array.from({ length: 30 }, () => {
        const snow = start()
        sendPhase({ type: 'PAUSE' })
        return snow
      })
    forceSnow(true)
    expect(runs()).not.toContain(false)
    forceSnow(false)
    expect(runs()).not.toContain(true)
    forceSnow(null)
    expect(new Set(runs())).toEqual(new Set([true, false]))
  })
})
