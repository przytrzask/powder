import { create } from 'zustand'

import { COURSE, PHYS, TOP_SPEED } from './config'
import type { MapId } from './maps'

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d_2b_79_f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

export type Obstacle = { kind: 'tree' | 'rock' | 'pole'; x: number; z: number; r: number; h: number; scale: number; rot: number }
export type Ramp = { x: number; z: number; w: number; l: number; h: number }
export type Gate = { x: number; z: number; halfWidth: number; color: 'red' | 'second' }
/** A strip of piste where it crosses one height of the slope: its middle, from there to its edges, and which way it runs (0 = straight down). */
export type Lane = { x: number; half: number; heading: number }
export type Course = {
  /** the map it is, if it is one players can choose (`maps.ts`); otherwise its seed is enough to build it again */
  map?: MapId
  /** what its best score is saved under, so different for every course; raise the version in `store.ts` when the rules change */
  scoreKey: string
  seed: number
  /** seconds; each second faster is worth `SCORE.timeBonusPerSecond` */
  par: number
  /** the piste at a height of the slope, more than one where it forks: beyond its edges is the forest */
  lanes: (z: number) => readonly [Lane, ...Lane[]]
  /** snow piled up on top of the bumps (m), such as the banked outside of bends */
  bank?: (x: number, z: number) => number
  obstacles: Obstacle[]
  ramps: Ramp[]
  gates: Gate[]
  liftX: number
  length: number
}

const LIFT_X = -22
type RampSize = Pick<Ramp, 'w' | 'l' | 'h'>
// small / medium / big kickers: height drives launch speed and so air time
const RAMP_SIZES: readonly [RampSize, ...RampSize[]] = [
  { w: 4, l: 4, h: 0.8 },
  { w: 4.5, l: 5, h: 1.3 },
  { w: 5.5, l: 7, h: 2.2 },
]
const LIFT_SPACING = 60
// length of the approach in front of each kicker
export const RAMP_RUN_IN = 15
const LANDING_RUN_OUT = 12 // m kept clear after the longest landing straight off a kicker: about half a second at top speed
// Snow kept clear before and after each gate's line: as long an approach as a kicker's run-in, and room to turn away
// after the gate.
const GATE_APPROACH = RAMP_RUN_IN
const GATE_EXIT = 10

// Heights at scale 1, matching the drawn models (src/scene): an obstacle blocks you up to what you see.
const TREE_HEIGHT = 5
const ROCK_HEIGHT = 0.57
const TREE_BRANCHES = 1.5 // radius of the lowest ones, which reach out over the trunk circle you crash into
const heightOf = (kind: 'tree' | 'rock', scale: number) => (kind === 'tree' ? TREE_HEIGHT : ROCK_HEIGHT) * scale

/** A tree or rock as solid as it is drawn. */
export const obstacle = (kind: 'tree' | 'rock', x: number, z: number, scale: number, rot: number): Obstacle => ({
  kind,
  x,
  z,
  r: (kind === 'tree' ? 0.7 : 1.1) * scale,
  h: heightOf(kind, scale),
  scale,
  rot,
})

/**
 * Whether an obstacle stands in a gate's opening, or in the way in or out of it: near enough for a skier there to
 * hit it, or with branches hanging in past a flag.
 */
function blocksGate(o: Obstacle, g: Gate) {
  const reach = o.r + PHYS.skierRadius
  const sideReach = o.kind === 'tree' ? Math.max(reach, TREE_BRANCHES * o.scale) : reach
  return Math.abs(o.x - g.x) < g.halfWidth + sideReach && o.z > g.z - GATE_APPROACH - reach && o.z < g.z + GATE_EXIT + reach
}

/** How far a fully popped jump goes off a kicker this high, at top speed. */
export function longestJump(h: number) {
  const up = PHYS.rampVy * Math.sqrt(h / 1.3) + TOP_SPEED * PHYS.rampSpeedFactor + PHYS.rampPop
  const air = (up + Math.sqrt(up ** 2 + 2 * PHYS.gravity * h)) / PHYS.gravity
  return Math.log(1 + PHYS.airDrag * TOP_SPEED * air) / PHYS.airDrag
}

/** Whether an obstacle stands where a jump straight off a kicker lands, or rides out. */
const blocksLanding = (o: Obstacle, r: Ramp) =>
  Math.abs(o.x - r.x) < r.w / 2 + o.r + PHYS.skierRadius && o.z > r.z && o.z < r.z + r.l / 2 + longestJump(r.h) + LANDING_RUN_OUT + o.r

export function generateCourse(seed = COURSE.seed): Course {
  const rand = mulberry32(seed)
  const range = (a: number, b: number) => a + rand() * (b - a)
  const obstacles: Obstacle[] = []
  const ramps: Ramp[] = []
  const gates: Gate[] = []
  const { length, width, corridor } = COURSE

  const clearOf = (x: number, z: number, d: number) =>
    obstacles.every((o) => (o.x - x) ** 2 + (o.z - z) ** 2 > (o.r + d) ** 2) &&
    // keep the run-in and the landing zone of every ramp clear
    ramps.every((r) => Math.abs(r.x - x) > r.w / 2 + d + 3 || z < r.z - r.l / 2 - RAMP_RUN_IN - 3 || z > r.z + 20 + r.h * 12)

  // Features along the fall line: alternate ramps and gate pairs.
  for (let z = 60; z < length - 60; z += range(38, 55)) {
    const x = range(-corridor + 10, corridor - 10)
    if (rand() < 0.5) {
      const size = RAMP_SIZES[Math.floor(rand() * RAMP_SIZES.length)] ?? RAMP_SIZES[0]
      ramps.push({ x, z, ...size })
      z += size.h * 8 // bigger kickers need a longer landing
    } else gates.push({ x, z, halfWidth: 3.2, color: rand() < 0.5 ? 'red' : 'second' })
  }

  // Chairlift poles (decorative line on the left, poles are solid).
  for (let z = 20; z < length; z += LIFT_SPACING) {
    obstacles.push({ kind: 'pole', x: LIFT_X, z, r: 0.5, h: 9, scale: 1, rot: 0 })
  }

  const keepLiftClear = (x: number) => Math.abs(x - LIFT_X) > 3.5

  // Scattered obstacles in the corridor, denser further down.
  for (let z = -30; z < length - 10; z += 2) {
    const density = 0.12 + (z / length) * 0.18
    if (rand() > density) continue
    const x = range(-corridor, corridor)
    if (z < 25 && Math.abs(x) < 12) continue // clear start area
    const kind = rand() < 0.62 ? 'tree' : 'rock'
    const scale = kind === 'tree' ? range(0.8, 1.35) : range(0.6, 1.5)
    const r = kind === 'tree' ? 0.7 * scale : 1.1 * scale
    if (!keepLiftClear(x) || !clearOf(x, z, r + 2.5)) continue
    obstacles.push({ kind, x, z, r, h: heightOf(kind, scale), scale, rot: rand() * Math.PI * 2 })
  }

  // Tree clusters: small groves that give the slope some shape.
  for (let i = 0; i < 26; i++) {
    const cx = range(-corridor, corridor)
    const cz = range(40, length - 20)
    const n = 3 + Math.floor(rand() * 5)
    for (let j = 0; j < n; j++) {
      const x = cx + range(-5, 5)
      const z = cz + range(-5, 5)
      const kind = rand() < 0.75 ? 'tree' : 'rock'
      const scale = range(0.8, 1.4)
      const r = kind === 'tree' ? 0.7 * scale : 1.1 * scale
      if (!keepLiftClear(x) || !clearOf(x, z, r + 1)) continue
      obstacles.push({ kind, x, z, r, h: heightOf(kind, scale), scale, rot: rand() * Math.PI * 2 })
    }
  }

  // Dense forest on both edges.
  for (let z = -40; z < length + 60; z += 1.6) {
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const x = side * range(corridor + 1, width / 2 + 25)
        const scale = range(0.9, 1.6)
        const kind = rand() < 0.85 ? 'tree' : 'rock'
        obstacles.push({ kind, x, z: z + range(-0.8, 0.8), r: 0.7 * scale, h: heightOf(kind, scale), scale, rot: rand() * Math.PI * 2 })
      }
    }
  }

  // Clear the gates and the long landings last. Skipping these spots while scattering would draw other random numbers
  // from there on and reshuffle the rest of the course; this way only what stands in the way goes
  // (on other seeds that can be a lift pole; the cable just spans the gap).
  const inTheWay = (o: Obstacle) => gates.some((g) => blocksGate(o, g)) || ramps.some((r) => blocksLanding(o, r))

  const lanes = [{ x: 0, half: corridor, heading: 0 }] as const
  return {
    // the first course has always been saved under its length
    scoreKey: seed === COURSE.seed ? String(length) : `seed-${seed}`,
    seed,
    par: length / 12,
    lanes: () => lanes,
    obstacles: obstacles.filter((o) => !inTheWay(o)),
    ramps,
    gates,
    liftX: LIFT_X,
    length,
  }
}

/** How far outside the piste a spot is (m, negative on it), and the strip of piste nearest to it. */
export function offPiste({ lanes }: Pick<Course, 'lanes'>, x: number, z: number) {
  const across = lanes(z)
  let [lane] = across
  let out = Infinity
  for (const other of across) {
    const there = Math.abs(x - other.x) - other.half
    if (there < out) [lane, out] = [other, there]
  }
  return { out, lane }
}

const usePlayed = create(() => ({ course: generateCourse() }))

/** The course being played. Ask again each time: it can change between runs (`switchCourse` in `runtime.ts`). */
export const playedCourse = () => usePlayed.getState().course

/** The course being played, for components: they render again when it changes. */
export const useCourse = () => usePlayed((s) => s.course)

/** Only the course and its snow: `switchCourse` is what puts the skier on it. */
export const setPlayedCourse = (course: Course) => {
  usePlayed.setState({ course })
}

/** Spatial index: obstacles bucketed by 10m of z so collision checks stay cheap. */
export function bucketObstacles(course: Pick<Course, 'obstacles' | 'lanes'>) {
  const buckets = new Map<number, Obstacle[]>()
  for (const o of course.obstacles) {
    if (o.kind === 'tree' && offPiste(course, o.x, o.z).out > 4) continue // edge forest handled by clamp
    const key = Math.floor(o.z / 10)
    const bucket = buckets.get(key)
    if (bucket) bucket.push(o)
    else buckets.set(key, [o])
  }
  return (z: number) => [
    ...(buckets.get(Math.floor(z / 10) - 1) ?? []),
    ...(buckets.get(Math.floor(z / 10)) ?? []),
    ...(buckets.get(Math.floor(z / 10) + 1) ?? []),
  ]
}
