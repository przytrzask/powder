import { afterEach, expect, it, vi } from 'vitest'

import { playedCourse, RAMP_RUN_IN } from '../game/course'
import { terrainHeight } from '../game/terrain'
import { THEMES } from './theme'

const course = playedCourse()

afterEach(() => {
  vi.unstubAllGlobals()
})

it.each(['sunset', 'morning'] as const)('starts in the colours of a saved %s', async (time) => {
  vi.resetModules()
  vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'powder.timeOfDay' ? time : null) })
  const { useTheme } = await import('./theme')
  expect(useTheme.getState()).toEqual(THEMES[time])
})

/** Whether a tree stands between this spot and the sun; trees taken as one cone each. */
function inTreeShade(x: number, z: number, [sunX, sunY, sunZ]: readonly [number, number, number]) {
  const ground = terrainHeight(x, z)
  return course.obstacles.some((o) => {
    if (o.kind !== 'tree' || Math.hypot(o.x - x, o.z - z) > 20) return false
    const foot = terrainHeight(o.x, o.z)
    for (let up = 0; up < 9; up += 0.1) {
      const height = (ground + up - foot) / o.scale
      const radius = height < 0.7 ? 0 : 1.5 * (1 - (height - 0.7) / 4.3)
      if (Math.hypot(x + (sunX / sunY) * up - o.x, z + (sunZ / sunY) * up - o.z) < radius * o.scale) return true
    }
    return false
  })
}

/** The most of a run-in's width that tree shadows take up in front of any kicker. */
function widestShade(sun: readonly [number, number, number]) {
  const across = Array.from({ length: 21 }, (_, i) => i / 20 - 0.5)
  const rows = course.ramps.flatMap((r) =>
    Array.from({ length: RAMP_RUN_IN * 2 + 1 }, (_, i) => {
      const z = r.z - r.l / 2 - i / 2
      return across.filter((t) => inTreeShade(r.x + t * r.w, z, sun)).length / across.length
    }),
  )
  return Math.max(...rows)
}

it('casts no tree shadow at sunset across more than half of a run-in, the most there was before', () => {
  expect(widestShade(THEMES.sunset.sunOffset)).toBeLessThanOrEqual(0.5)
  // the prototype's sun did, at the second kicker
  expect(widestShade([56, 31, 12])).toBeGreaterThan(0.5)
})
