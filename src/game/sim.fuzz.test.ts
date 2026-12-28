import { expect, it } from 'vitest'

import { COURSE, LOOP, PHYS } from './config'
import { generateCourse, mulberry32 } from './course'
import { unpackInput } from './replay'
import { createSim, heldGrab, stepSim } from './sim'

/** Keys held together (a packed `Input`, see replay.ts) for a number of sim steps. */
type Chunk = { keys: number; steps: number }

const SEEDS = 20
const CHUNKS = 50
const CHUNK_STEPS = 40
const course = generateCourse(COURSE.seed)
const graceSteps = Math.round(PHYS.grabGrace / LOOP.dt)

/**
 * Plays the chunks and returns how a landing got away with a held grab, or null. Judged from the input and
 * the events alone, not from the sim's own grace bookkeeping.
 */
function heldGrabLanding(chunks: Chunk[]): string | null {
  const sim = createSim(course)
  /** steps a grab has stayed held since touchdown; null when no landing is in question */
  let held: number | null = null
  for (const { keys, steps } of chunks) {
    const input = unpackInput(keys)
    for (let i = 0; i < steps; i++) {
      const events = stepSim(sim, input, LOOP.dt)
      // past the line the controls are off, so held keys count as let go
      if (sim.crossed) return null
      const has = (type: string) => events.some((e) => e.type === type)
      if (heldGrab(input) === null || has('crash')) {
        held = null
      } else {
        if (has('trick')) return 'a trick was paid while a grab was held'
        if (held !== null) held++
        if (has('land')) held = 0
        // a skier who just got up can't crash
        if (sim.skier.recoverT > 0) held = null
        if (held !== null) {
          if (sim.skier.airborne) return 'took off again without letting go'
          if (held >= graceSteps) return 'still riding with a grab held past the grace period'
        }
      }
    }
  }
  return null
}

/** Makes a failing input smaller while it keeps failing: fewer chunks, then fewer keys, then fewer steps. */
function shorten(failing: Chunk[]): Chunk[] {
  let best = failing
  const tryOut = (candidate: Chunk[]) => {
    if (heldGrabLanding(candidate) === null) return false
    best = candidate
    return true
  }
  for (let shrunk = true; shrunk;) {
    shrunk = false
    for (let size = best.length; size >= 1; size = Math.floor(size / 2)) {
      for (let at = best.length - size; at >= 0; at--) if (tryOut(best.toSpliced(at, size))) shrunk = true
    }
    for (let at = 0; at < best.length; at++) {
      for (let bit = 1; bit < 512; bit *= 2) {
        const chunk = best[at]
        if (chunk && Math.floor(chunk.keys / bit) % 2 === 1 && tryOut(best.with(at, { ...chunk, keys: chunk.keys - bit }))) shrunk = true
      }
      for (let cut = CHUNK_STEPS; cut >= 1; cut = Math.floor(cut / 2)) {
        const chunk = best[at]
        if (chunk && chunk.steps > cut && tryOut(best.with(at, { ...chunk, steps: chunk.steps - cut }))) shrunk = true
      }
    }
  }
  return best
}

/** `Shift+up 12, idle 3` style, to copy into a test. */
function describeChunks(chunks: Chunk[]) {
  const name = ({ keys }: Chunk) =>
    Object.entries(unpackInput(keys))
      .filter(([, down]) => down)
      .map(([key]) => key)
      .join('+') || 'idle'
  return chunks.map((c) => `${name(c)} for ${c.steps}`).join(', ')
}

it('random input never lands clean with a grab still held', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const random = mulberry32(seed)
    const chunks = Array.from({ length: CHUNKS }, () => ({ keys: Math.floor(random() * 512), steps: CHUNK_STEPS }))
    if (heldGrabLanding(chunks) !== null) {
      const small = shorten(chunks)
      expect.fail(`seed ${seed}: ${heldGrabLanding(small)}\nshortest input found (steps): ${describeChunks(small)}`)
    }
  }
})
