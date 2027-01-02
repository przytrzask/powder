import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

import { SCORE } from '../game/config'
import { useGame } from '../game/store'
import { Overlay } from './Overlay'

// the real one puts a dev handle on `window`, which Node doesn't have
vi.mock(import('../game/runtime'), () => ({ startRun: vi.fn<() => void>(), chooseMap: vi.fn<() => void>() }))

it('tells players to let go of a grab before landing', () => {
  expect(renderToStaticMarkup(<Overlay />)).toContain('let go of a grab before you land')
})

it('tells players that kickers raise the multiplier, up to its maximum, and hops fade', () => {
  expect(renderToStaticMarkup(<Overlay />)).toContain(`new kickers raise the combo (up to ×${SCORE.maxMultiplier}), flat-snow tricks fade`)
})

it.each([
  ['classic', 'brake · backflip in air', 'tuck: faster, but wide turns · frontflip in air'],
  ['chase', 'tuck: faster, but wide turns · frontflip in air', 'brake · backflip in air'],
] as const)('lists what the arrows do in the %s camera', (camera, up, down) => {
  // static markup reads the store's initial state
  const initial = useGame.getInitialState()
  const before = initial.camera
  initial.camera = camera
  const html = renderToStaticMarkup(<Overlay />)
  initial.camera = before
  expect(html).toContain(`<kbd>↑</kbd><span>${up}</span>`)
  expect(html).toContain(`<kbd>↓</kbd><span>${down}</span>`)
})

it('tells screen readers which map, skier, camera and time of day are selected', () => {
  const html = renderToStaticMarkup(<Overlay />)
  expect(html).toContain('role="group" aria-label="Map"')
  expect(html).toMatch(/aria-pressed="true"[^>]*>Fall Line</u)
  expect(html).toMatch(/aria-pressed="false"[^>]*>Slalom</u)
  expect(html).toContain('role="group" aria-label="Skier"')
  expect(html).toContain('role="group" aria-label="Camera"')
  expect(html).toMatch(/aria-pressed="true"[^>]*>Orange</u)
  expect(html).toMatch(/aria-pressed="false"[^>]*>Blue</u)
  expect(html).toMatch(/aria-pressed="true"[^>]*>Classic</u)
  expect(html).toContain('role="group" aria-label="Time of day"')
  expect(html).toMatch(/aria-pressed="true"[^>]*>Sunset</u)
  expect(html).toMatch(/aria-pressed="false"[^>]*>Morning</u)
})
