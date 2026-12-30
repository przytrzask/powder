import type { ReactNode } from 'react'

/** Browsers scroll the focused element with the arrow keys, so a new screen takes focus. */
function takeFocus(el: HTMLDivElement | null) {
  el?.focus()
}

/** A card over the game (title, pause, results). It scrolls when the window is shorter than the card. */
export function Screen({ children }: { children: ReactNode }) {
  return (
    // -1: focusable from code but no Tab stop, so Tab still goes to the first button and Enter still starts a run
    <div className="screen" tabIndex={-1} ref={takeFocus}>
      <div className="card panel">{children}</div>
    </div>
  )
}
