import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

import { Overlay } from './Overlay'

// the real one puts a dev handle on `window`, which Node doesn't have
vi.mock(import('../game/runtime'), () => ({ startRun: vi.fn<() => void>() }))

it('tells players to let go of a grab before landing', () => {
  expect(renderToStaticMarkup(<Overlay />)).toContain('let go of a grab before you land')
})

it('tells screen readers which skier and camera are selected', () => {
  const html = renderToStaticMarkup(<Overlay />)
  expect(html).toContain('role="group" aria-label="Skier"')
  expect(html).toContain('role="group" aria-label="Camera"')
  expect(html).toMatch(/aria-pressed="true"[^>]*>Orange</u)
  expect(html).toMatch(/aria-pressed="false"[^>]*>Blue</u)
  expect(html).toMatch(/aria-pressed="true"[^>]*>Classic</u)
})
