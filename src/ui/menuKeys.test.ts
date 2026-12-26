import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { startRun } from '../game/runtime'
import { useGame } from '../game/store'
import { attachMenuKeys } from './menuKeys'

vi.mock(import('../game/runtime'), () => ({ startRun: vi.fn<() => void>() }))

let target: EventTarget
let focusedButton: object | null
let detach: () => void

function pressEnter() {
  target.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code: 'Enter' }))
}

beforeEach(() => {
  vi.mocked(startRun).mockClear()
  target = new EventTarget()
  focusedButton = null
  vi.stubGlobal('window', target)
  vi.stubGlobal('document', { querySelector: () => focusedButton })
  detach = attachMenuKeys()
})

afterEach(() => {
  detach()
  vi.unstubAllGlobals()
})

describe('Enter', () => {
  it.each(['menu', 'finished'] as const)('starts a run on the %s screen when no button is focused', (phase) => {
    useGame.setState({ phase })
    pressEnter()
    expect(startRun).toHaveBeenCalledOnce()
  })

  it.each(['menu', 'finished'] as const)('is left to the focused button on the %s screen', (phase) => {
    useGame.setState({ phase })
    focusedButton = {}
    pressEnter()
    expect(startRun).not.toHaveBeenCalled()
  })

  it.each(['playing', 'paused'] as const)('does nothing while %s', (phase) => {
    useGame.setState({ phase })
    pressEnter()
    expect(startRun).not.toHaveBeenCalled()
  })
})
