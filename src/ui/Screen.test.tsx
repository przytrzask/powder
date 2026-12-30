import { readFileSync } from 'node:fs'

import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

import { Screen } from './Screen'

const css = readFileSync(new URL('overlay.css', import.meta.url), 'utf-8')

/** The declarations of the first rule for exactly `selector`. */
const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split('}')[0]

it('can hold focus for the arrow keys without being a Tab stop', () => {
  expect(renderToStaticMarkup(<Screen>card</Screen>)).toContain('class="screen" tabindex="-1"')
})

it('takes focus when it appears', () => {
  const focus = vi.fn<() => void>()
  const screen: ReactElement<{ ref: (el: { focus: () => void }) => void }> = Screen({ children: null })
  screen.props.ref({ focus })
  expect(focus).toHaveBeenCalledOnce()
})

// Node has no layout, so these only guard the rules that make a tall card reachable and a narrow one fit
it('scrolls a card taller than the window', () => {
  expect(rule('.screen')).toContain('overflow-y: auto')
})

it('never makes the card wider than the window', () => {
  expect(rule('.panel')).toContain('box-sizing: border-box')
  expect(rule('.panel')).toContain('min-width: min(402px, 100%)')
})
