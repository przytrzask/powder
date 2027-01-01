import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { attachInput, readInput, resetInput } from './input'
import { useGame } from './store'

let target: EventTarget
let detach: () => void

/** Dispatches a key event and says whether the game captured it (`preventDefault`). */
function key(type: 'keydown' | 'keyup', code: string, repeat = false) {
  const event = Object.assign(new Event(type, { cancelable: true }), { code, repeat })
  target.dispatchEvent(event)
  return event.defaultPrevented
}

beforeEach(() => {
  target = new EventTarget()
  vi.stubGlobal('window', target)
  resetInput()
  useGame.setState({ camera: 'classic' })
  detach = attachInput()
})

afterEach(() => {
  detach()
  vi.unstubAllGlobals()
})

describe('game keys', () => {
  it('are captured during a run', () => {
    useGame.setState({ phase: 'playing' })
    expect(key('keydown', 'Space')).toBe(true)
    expect(key('keydown', 'ArrowLeft')).toBe(true)
    expect(readInput()).toMatchObject({ jump: true, jumpHeld: true, left: true })
    expect(readInput()).toMatchObject({ jump: false, jumpHeld: true })
  })

  it.each(['menu', 'paused', 'finished'] as const)('are left to the browser on the %s screen', (phase) => {
    useGame.setState({ phase })
    expect(key('keydown', 'Space')).toBe(false)
    expect(key('keydown', 'ArrowDown')).toBe(false)
    expect(readInput()).toMatchObject({ jump: false, jumpHeld: false, down: false })
  })
})

/** What the skier is told to do, by name. */
const doing = () => Object.entries(readInput()).flatMap(([name, on]) => (on ? [name] : []))

describe('arrows', () => {
  beforeEach(() => {
    useGame.setState({ phase: 'playing' })
  })

  it.each([
    ['classic', { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }],
    ['chase', { ArrowLeft: 'right', ArrowRight: 'left', ArrowUp: 'down', ArrowDown: 'up' }],
  ] as const)('follow the %s camera', (camera, arrows) => {
    useGame.setState({ camera })
    for (const [code, action] of Object.entries(arrows)) {
      key('keydown', code)
      expect(doing()).toEqual([action])
      key('keyup', code)
      expect(doing()).toEqual([])
    }
  })

  const everyArrow = (['classic', 'chase'] as const).flatMap((camera) =>
    ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].map((code) => [camera, code] as const),
  )
  it.each(everyArrow)('pressed in %s, %s keeps its meaning through camera changes until let go', (camera, code) => {
    useGame.setState({ camera })
    key('keydown', code)
    const before = doing()
    useGame.getState().cycleCamera()
    key('keydown', code, true) // the keyboard repeats it in the new camera
    expect(doing()).toEqual(before)
    useGame.getState().cycleCamera()
    expect(doing()).toEqual(before)
    useGame.getState().cycleCamera()
    key('keyup', code)
    key('keydown', code)
    expect(doing()).not.toEqual(before)
  })

  it('keep one action going while either of two keys for it is held', () => {
    key('keydown', 'ArrowUp')
    useGame.setState({ camera: 'chase' })
    key('keydown', 'ArrowDown')
    expect(doing()).toEqual(['up'])
    key('keyup', 'ArrowUp')
    expect(doing()).toEqual(['up'])
    key('keyup', 'ArrowDown')
    expect(doing()).toEqual([])
  })

  it('take the new meaning on a fresh press, even if the last keyup never came', () => {
    key('keydown', 'ArrowUp')
    useGame.setState({ camera: 'chase' })
    key('keydown', 'ArrowUp')
    expect(doing()).toEqual(['down'])
  })

  it('keep their meaning when the camera changes on the pause screen', () => {
    key('keydown', 'ArrowDown')
    useGame.setState({ phase: 'paused' })
    useGame.setState({ camera: 'chase', phase: 'playing' })
    expect(doing()).toEqual(['down'])
  })
})

describe('resuming', () => {
  it('ignores a Space pressed while paused, even when it is still held', () => {
    useGame.setState({ phase: 'paused' })
    key('keydown', 'Space')
    useGame.setState({ phase: 'playing' })
    expect(key('keydown', 'Space', true)).toBe(true)
    expect(readInput()).toMatchObject({ jump: false, jumpHeld: false })
    key('keyup', 'Space')
    key('keydown', 'Space')
    expect(readInput()).toMatchObject({ jump: true, jumpHeld: true })
  })

  it('forgets a key let go while paused', () => {
    useGame.setState({ phase: 'playing' })
    key('keydown', 'ArrowLeft')
    useGame.setState({ phase: 'paused' })
    key('keyup', 'ArrowLeft')
    useGame.setState({ phase: 'playing' })
    expect(readInput().left).toBe(false)
  })
})
