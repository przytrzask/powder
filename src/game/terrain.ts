import { type Course, playedCourse, type Ramp } from './course'

// Visual snow surface: gentle rolls plus mogul fields, groomed flat under the kickers. Physics treats
// the slope as flat, and everything that sits on the snow adds this height so nothing floats or sinks.
// The one exception is clearing an obstacle, which compares heights with the bumps included, so it goes
// by what you see.

const hash = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43_758.5453
  return s - Math.floor(s)
}

function valueNoise(x: number, z: number) {
  const xi = Math.floor(x)
  const zi = Math.floor(z)
  const xf = x - xi
  const zf = z - zi
  const u = xf * xf * (3 - 2 * xf)
  const v = zf * zf * (3 - 2 * zf)
  const a = hash(xi, zi)
  const b = hash(xi + 1, zi)
  const c = hash(xi, zi + 1)
  const d = hash(xi + 1, zi + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

function naturalHeight(x: number, z: number) {
  const rolls = (valueNoise(x * 0.06, z * 0.05) - 0.5) * 3
  const mask = Math.min(1, Math.max(0, valueNoise(x * 0.03 + 40, z * 0.025) - 0.4) * 3)
  const moguls = mask * Math.sin(x * 0.7 + Math.sin(z * 0.1) * 2) * Math.sin(z * 0.6) * 0.9
  return rolls + moguls
}

// Flat snow around a kicker's footprint. More than a cell of the drawn snow mesh (~1.5 m), so that every
// triangle touching the kicker is flat.
const PAD_MARGIN = 2
// From there the pad eases back into the bumps, over long enough that it is about as steep as the moguls at worst.
const PAD_BLEND = 7

/**
 * The snow of a course with these kickers and this much piled up (`Course.bank`). Each one stands on a level pad at the height of the snow under its
 * centre, so its deck, a straight wedge, rises from the same height the skier is drawn from.
 */
export function createTerrain(ramps: readonly Ramp[], bank?: Course['bank']) {
  const natural = (x: number, z: number) => naturalHeight(x, z) + (bank ? bank(x, z) : 0)
  const pads = ramps.map((r) => ({ x: r.x, z: r.z, halfW: r.w / 2 + PAD_MARGIN, halfL: r.l / 2 + PAD_MARGIN, y: natural(r.x, r.z) }))
  return (x: number, z: number) => {
    let height = natural(x, z)
    for (const pad of pads) {
      const outX = Math.max(0, Math.abs(x - pad.x) - pad.halfW)
      const outZ = Math.max(0, Math.abs(z - pad.z) - pad.halfL)
      if (outX >= PAD_BLEND || outZ >= PAD_BLEND) continue
      const t = Math.min(1, Math.hypot(outX, outZ) / PAD_BLEND)
      height = pad.y + (height - pad.y) * t * t * (3 - 2 * t)
    }
    return height
  }
}

let played = { course: playedCourse(), height: createTerrain(playedCourse().ramps, playedCourse().bank) }

/** The snow of the course being played. */
export function terrainHeight(x: number, z: number) {
  const course = playedCourse()
  if (course !== played.course) played = { course, height: createTerrain(course.ramps, course.bank) }
  return played.height(x, z)
}
