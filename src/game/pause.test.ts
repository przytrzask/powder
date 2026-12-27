import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Phase, PhaseEvent } from './phases'

const silence = vi.hoisted(() => vi.fn<() => void>())
vi.mock(import('./audio'), async (original) => ({ ...(await original()), silence }))

let win: EventTarget
let doc: EventTarget & { visibilityState: DocumentVisibilityState }
let detach: () => void

/** Attaches auto-pause to a fresh game that has been through `events`. */
async function gameAfter(...events: PhaseEvent['type'][]) {
  vi.resetModules()
  const { sendPhase, useGame } = await import('./store')
  const { attachInput, readInput } = await import('./input')
  const { attachAutoPause } = await import('./pause')
  const detachers = [attachInput(), attachAutoPause()]
  detach = () => {
    for (const off of detachers) off()
  }
  for (const type of events) sendPhase({ type })
  return { phase: () => useGame.getState().phase, sendPhase, readInput }
}

function setVisibility(state: DocumentVisibilityState) {
  doc.visibilityState = state
  doc.dispatchEvent(new Event('visibilitychange'))
}

const press = (code: string) => win.dispatchEvent(Object.assign(new Event('keydown'), { code, repeat: false }))

const leave = {
  'the window loses focus': () => win.dispatchEvent(new Event('blur')),
  'the tab is hidden': () => {
    setVisibility('hidden')
  },
}
const ways = Object.entries(leave)

beforeEach(() => {
  silence.mockClear()
  win = new EventTarget()
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as const })
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', doc)
})

afterEach(() => {
  detach()
  vi.unstubAllGlobals()
})

describe.each(ways)('when %s', (_name, goAway) => {
  it('pauses the run, silences it and lets go of the keys', async () => {
    const game = await gameAfter('START')
    press('ArrowLeft')
    press('Space')
    goAway()
    expect(game.phase()).toBe('paused')
    expect(silence).toHaveBeenCalledOnce()
    expect(game.readInput()).toMatchObject({ left: false, jump: false, jumpHeld: false })
  })

  it('stays paused on return until the player resumes', async () => {
    const game = await gameAfter('START')
    goAway()
    setVisibility('visible')
    win.dispatchEvent(new Event('focus'))
    expect(game.phase()).toBe('paused')
    game.sendPhase({ type: 'RESUME' })
    expect(game.phase()).toBe('playing')
  })

  it('lets go of a key still held from before the run was paused', async () => {
    const game = await gameAfter('START')
    press('ArrowLeft')
    game.sendPhase({ type: 'PAUSE' })
    goAway()
    expect(game.readInput().left).toBe(false)
  })

  it.each<[Phase, PhaseEvent['type'][]]>([
    ['menu', []],
    ['paused', ['START', 'PAUSE']],
    ['finished', ['START', 'FINISH']],
  ])('changes nothing on the %s screen', async (phase, events) => {
    const game = await gameAfter(...events)
    goAway()
    setVisibility('visible')
    expect(game.phase()).toBe(phase)
    expect(silence).not.toHaveBeenCalled()
  })
})
