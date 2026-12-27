import { silence } from './audio'
import { resetInput } from './input'
import { canSendPhase, sendPhase } from './store'

/** Opens the pause screen and fades out the wind and carving. Outside a run it does nothing and returns false. */
export function pauseRun() {
  if (!canSendPhase({ type: 'PAUSE' })) return false
  sendPhase({ type: 'PAUSE' })
  silence()
  return true
}

/** Forgets the held keys on every screen: their keyup goes to another window, so they'd still be held after resuming. */
function onLeave() {
  resetInput()
  pauseRun()
}

function onVisibilityChange() {
  if (document.visibilityState === 'hidden') onLeave()
}

/** Pauses the run when the window loses focus or the tab is hidden. Coming back leaves it paused: the player resumes. */
export function attachAutoPause() {
  window.addEventListener('blur', onLeave)
  // a tab can be hidden without a blur, e.g. when the window wasn't focused
  document.addEventListener('visibilitychange', onVisibilityChange)
  return () => {
    window.removeEventListener('blur', onLeave)
    document.removeEventListener('visibilitychange', onVisibilityChange)
  }
}
