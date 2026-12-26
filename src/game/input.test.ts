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
