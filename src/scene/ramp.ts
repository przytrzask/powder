import * as THREE from 'three'

import type { Ramp } from '../game/course'
import { Facets, type Point } from './facets'
import type { Theme } from './theme'

const RAINBOW = ['#e63946', '#f4a261', '#f6d743', '#6ac46a', '#3a86ff', '#8e5bd6']

const RIM = 0.28 // width of the dark edge along the sides
const LIP = 0.42 // and along the lip
const BOARD = 0.2 // how far the rim reaches down the sides
const BANK = 0.3 // how far the packed snow under it leans out
/** Arrows across the deck: one every so many metres, how thick, and how far they sweep back per metre from the middle. */
const ARROW = { every: 1.6, thick: 0.62, sweep: 0.62 }

type Flat = [x: number, z: number]

/** The part of a convex polygon where a·x + b·z >= c. */
function clip(points: readonly Flat[], a: number, b: number, c: number) {
  const kept: Flat[] = []
  let from = points.at(-1)
  for (const to of points) {
    if (!from) break
    const d0 = a * from[0] + b * from[1] - c
    const d1 = a * to[0] + b * to[1] - c
    if (d0 >= 0 !== d1 >= 0) {
      const t = d0 / (d0 - d1)
      kept.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t])
    }
    if (d1 >= 0) kept.push(to)
    from = to
  }
  return kept
}

/** Splits a convex polygon in two along a·x + b·z = c. */
const split = (points: readonly Flat[], a: number, b: number, c: number) => [clip(points, a, b, c), clip(points, -a, -b, -c)] as const

/**
 * A kicker, rising downhill from the snow (y = 0) to its lip. Centred on the kicker's x and z.
 * Its deck is the slope that is ridden (ramp.test.ts): rim and arrows are colours in it, nothing lies on top.
 */
export function rampGeometry(ramp: Ramp, colors: Pick<Theme, 'deck' | 'deckRim' | 'deckBank'>) {
  const [w, l, h] = [ramp.w / 2, ramp.l / 2, ramp.h]
  const [deck, rim, bank] = [new THREE.Color(colors.deck), new THREE.Color(colors.deckRim), new THREE.Color(colors.deckBank)]
  const facets = new Facets()
  const deckY = (z: number) => (h * (z + l)) / ramp.l
  const onDeck = ([x, z]: Flat): Point => [x, deckY(z), z]

  const arrows = Math.floor((ramp.l - LIP - 0.3) / ARROW.every)
  const pitch = (ramp.l - LIP) / arrows
  // where the arrows cut the deck, by the z of their middle: from, to, from, to...
  const cuts = Array.from({ length: arrows }, (_, i) => -l + pitch * (i + 0.86)).flatMap((tip) => [tip - ARROW.thick, tip])

  const lip: Point[] = []
  for (const side of [-1, 1]) {
    // Straight cuts through the whole half, so that neighbours share their corners and no seam shows a gap.
    const edge = new Set([-l, l])
    let rest: readonly Flat[] = [
      [0, -l],
      [side * w, -l],
      [side * w, l],
      [0, l],
    ]
    const paint = (cell: readonly Flat[], inner: THREE.Color) => {
      const [body, front] = split(cell, 0, -1, LIP - l)
      const [middle, outer] = split(body, -side, 0, RIM - w)
      const [frontMiddle, frontOuter] = split(front, -side, 0, RIM - w)
      facets.add(middle.map(onDeck), inner, [0, 1, 0])
      for (const part of [outer, frontMiddle, frontOuter]) {
        facets.add(part.map(onDeck), rim, [0, 1, 0])
        for (const [x, z] of part) {
          if (x === side * w) edge.add(z)
          if (z === l) lip.push([x, h, l])
        }
      }
    }
    for (const [i, cut] of cuts.entries()) {
      const [above, below] = split(rest, -side * ARROW.sweep, -1, -cut)
      paint(above, i % 2 === 0 ? deck : rim)
      rest = below
    }
    paint(rest, deck)

    // the side: the rim's board, over a bank of packed snow that leans out more the higher it gets
    const boardY = (z: number) => Math.max(0, deckY(z) - BOARD)
    const foot = (z: number): Point => [side * (w + (BANK * boardY(z)) / h), 0, z]
    const along = [...edge].toSorted((a, b) => a - b)
    for (const [i, z] of along.entries()) {
      const before = along[i - 1]
      if (before === undefined) continue
      const [b0, b1]: Point[] = [
        [side * w, boardY(before), before],
        [side * w, boardY(z), z],
      ]
      if (!b0 || !b1) continue
      facets.add([b0, [side * w, deckY(before), before], [side * w, deckY(z), z], b1], rim, [side, 0, 0])
      if (b1[1] > 0) facets.add([b0, b1, foot(z), foot(before)], bank, [side, 0, 0])
    }
    facets.add([[side * w, 0, l], [side * w, boardY(l), l], foot(l)], bank, [0, 0, 1])
  }

  const stripe = h / RAINBOW.length
  for (const [i, color] of RAINBOW.entries()) {
    const y = h - stripe * (i + 1)
    // the first one hangs from the lip, corner by corner
    const upper: Point[] =
      i === 0
        ? lip.toSorted((a, b) => b[0] - a[0])
        : [
            [w, y + stripe, l],
            [-w, y + stripe, l],
          ]
    facets.add([[-w, y, l], [w, y, l], ...upper], new THREE.Color(color), [0, 0, 1])
  }
  return facets.geometry()
}
