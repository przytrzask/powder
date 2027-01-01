import { expect, it } from 'vitest'

import { stretches } from './stretches'

it('groups things by where they stand along the slope, above the start too, and keeps every one in its order', () => {
  const at = (...zs: number[]) => zs.map((z) => ({ x: z % 2 ? -5 : 5, z }))
  expect(stretches(at(250, 99, -1, 0, 100, -30), 100)).toEqual([at(250), at(99, 0), at(-1, -30), at(100)])
})

it('splits them across the slope too when asked, at the middle first', () => {
  const at = (...spots: [x: number, z: number][]) => spots.map(([x, z]) => ({ x, z }))
  const items = at([-3, 10], [3, 20], [-90, 30], [120, 40], [0, 50], [-1, 110])
  expect(stretches(items, 100, 100)).toEqual([at([-3, 10], [-90, 30]), at([3, 20], [0, 50]), at([120, 40]), at([-1, 110])])
})
