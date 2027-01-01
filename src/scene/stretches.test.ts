import { expect, it } from 'vitest'

import { stretches } from './stretches'

it('groups things by where they stand along the slope, above the start too, and keeps every one in its order', () => {
  const at = (...zs: number[]) => zs.map((z) => ({ z }))
  expect(stretches(at(250, 99, -1, 0, 100, -30), 100)).toEqual([at(250), at(99, 0), at(-1, -30), at(100)])
})
