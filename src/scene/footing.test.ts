import { describe, expect, it } from 'vitest'

import { bendOf, flexAt, LEVEL } from './footing'

/** What a surface that curves this much bends a ski's tip by, in metres as drawn. */
const tip = (left: number, right = left, load = 0) => flexAt(0.9, bendOf({ ...LEVEL, curve: left }, { ...LEVEL, curve: right }, load)) * 1.7

describe('the bend of a ski', () => {
  it('has a fixed limit: 6 cm up in a hollow and 3 cm down over a crest', () => {
    for (const load of [0, 1]) {
      expect(tip(9, 9, load)).toBeCloseTo(0.06, 3)
      expect(tip(-9, -9, load)).toBeCloseTo(-0.03, 3)
    }
  })

  it('takes up only a quarter of a gentle curve, the mean of what both skis lie on', () => {
    expect(tip(0.08)).toBeCloseTo(flexAt(0.9, 0.08) * 1.7 * 0.25, 6)
    expect(tip(0.08, 0)).toBeCloseTo(tip(0.04), 6)
    expect(tip(0)).toBe(0)
  })

  it('bows by 2.5 cm on level snow when pressed hard', () => {
    expect(tip(0, 0, 1)).toBeCloseTo(0.025, 3)
  })
})
