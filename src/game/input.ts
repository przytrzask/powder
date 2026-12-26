import type { Input } from './sim'
import { useGame } from './store'

const held = new Set<string>()
let jumpQueued = false

const GAME_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyX', 'KeyZ'])

/** Only a run takes the game keys; on every other screen they belong to the browser (Space presses the focused button). */
function onKeyDown(e: KeyboardEvent) {
  if (useGame.getState().phase !== 'playing') return
  if (GAME_KEYS.has(e.code)) e.preventDefault()
  if (e.code === 'Space') {
    // a repeat may come from a press made while paused, which must not load or fire a jump
    if (e.repeat) return
    jumpQueued = true
  }
  held.add(e.code)
}

/** Runs on every screen, so a key let go while paused isn't still held after resuming. */
function onKeyUp(e: KeyboardEvent) {
  held.delete(e.code)
}

function onBlur() {
  held.clear()
}

export function attachInput() {
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  return () => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    window.removeEventListener('blur', onBlur)
  }
}

/** Snapshot of the controls; the jump tap is consumed once read (`jumpHeld` stays live so a ramp
 * pop can be loaded while Space is held and fired the instant it's released). GameLoop reads it once
 * per fixed sim step, so a tap reaches the first step after the keydown. */
export function readInput(): Input {
  const input = {
    left: held.has('ArrowLeft'),
    right: held.has('ArrowRight'),
    up: held.has('ArrowUp'),
    down: held.has('ArrowDown'),
    jump: jumpQueued,
    jumpHeld: held.has('Space'),
    grab: held.has('ShiftLeft') || held.has('ShiftRight'),
    mute: held.has('KeyX'),
    tail: held.has('KeyZ'),
  }
  jumpQueued = false
  return input
}

export function resetInput() {
  held.clear()
  jumpQueued = false
}
