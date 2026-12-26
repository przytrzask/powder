import { startRun } from '../game/runtime'
import { useGame } from '../game/store'

/**
 * Enter starts a run from the title and results screens, unless a button is focused: then Enter presses
 * that button.
 */
function onKeyDown(e: KeyboardEvent) {
  if (e.code !== 'Enter') return
  const { phase } = useGame.getState()
  if (phase !== 'menu' && phase !== 'finished') return
  if (document.querySelector('button:focus')) return
  startRun()
}

export function attachMenuKeys() {
  window.addEventListener('keydown', onKeyDown)
  return () => {
    window.removeEventListener('keydown', onKeyDown)
  }
}
