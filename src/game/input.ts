import type { Input } from './sim'
import { type CameraMode, useGame } from './store'

type Action = Exclude<keyof Input, 'jump'>

/**
 * What each arrow does to the skier (`Input`: left, right, up = brake or backflip, down = tuck or frontflip). Classic
 * looks uphill at the skier. Chase looks downhill from behind, so there all four turn round: ← is still towards screen
 * left, ↑ is away from you (tuck, frontflip) and ↓ towards you (brake, backflip).
 */
export const ARROWS = {
  classic: { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' },
  chase: { ArrowLeft: 'right', ArrowRight: 'left', ArrowUp: 'down', ArrowDown: 'up' },
} as const satisfies Record<CameraMode, Record<string, Action>>

const OTHER_KEYS = { Space: 'jumpHeld', ShiftLeft: 'grab', ShiftRight: 'grab', KeyX: 'mute', KeyZ: 'tail' } as const

const GAME_KEYS: Record<CameraMode, ReadonlyMap<string, Action>> = {
  classic: new Map<string, Action>(Object.entries({ ...ARROWS.classic, ...OTHER_KEYS })),
  chase: new Map<string, Action>(Object.entries({ ...ARROWS.chase, ...OTHER_KEYS })),
}

/** The keys held down and what each one does, settled when it goes down: switching cameras never turns a held key round. */
const held = new Map<string, Action>()
let jumpQueued = false

/** Only a run takes the game keys; on every other screen they belong to the browser (Space presses the focused button). */
function onKeyDown(e: KeyboardEvent) {
  const { phase, camera } = useGame.getState()
  if (phase !== 'playing') return
  const action = GAME_KEYS[camera].get(e.code)
  if (action === undefined) return
  e.preventDefault()
  if (e.code === 'Space') {
    // a repeat may come from a press made while paused, which must not load or fire a jump
    if (e.repeat) return
    jumpQueued = true
  }
  // a held key repeats, which doesn't change its meaning; a fresh press does, also after a keyup that never came
  if (!e.repeat || !held.has(e.code)) held.set(e.code, action)
}

/** Runs on every screen, so a key let go while paused isn't still held after resuming. */
function onKeyUp(e: KeyboardEvent) {
  held.delete(e.code)
}

export function attachInput() {
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  return () => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
  }
}

/**
 * Snapshot of what the held keys do to the skier, whichever camera they were pressed in. The jump tap is consumed once
 * read (`jumpHeld` stays live so a ramp pop can be loaded while Space is held and fired the instant it's released).
 * GameLoop reads it once per fixed sim step, so a tap reaches the first step after the keydown.
 */
export function readInput(): Input {
  const actions = new Set(held.values())
  const input = {
    left: actions.has('left'),
    right: actions.has('right'),
    up: actions.has('up'),
    down: actions.has('down'),
    jump: jumpQueued,
    jumpHeld: actions.has('jumpHeld'),
    grab: actions.has('grab'),
    mute: actions.has('mute'),
    tail: actions.has('tail'),
  }
  jumpQueued = false
  return input
}

/** Forgets every held key and queued jump: at the start of a run, and when the window loses focus (`pause.ts`). */
export function resetInput() {
  held.clear()
  jumpQueued = false
}
