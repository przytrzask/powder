import { type Course, type Gate, type Lane, mulberry32, type Obstacle, obstacle, type Ramp, RAMP_RUN_IN } from './course'

// The map Slalom: a piste drawn by hand that winds left and right down the slope, which still falls straight towards +z.
// Only the trees, rocks and their sizes come from the dice.

const LENGTH = 1400
const SEED = 75
const PAR = 140 // s; following the piste takes about 23 s longer than on the first map, and so does this

/** The middle of the piste and half its width at a height of the slope. It runs straight down at a knot and bends in between. */
type Knot = readonly [z: number, x: number, half: number]

const MAIN: readonly Knot[] = [
  [0, 0, 16],
  [105, 0, 15], //      straight: small kicker
  [185, 36, 14], // 1: a long, easy bend
  [275, -26, 13], // 2: and back
  [385, -26, 14], //    straight: small kicker
  [460, 29, 12.5], // 3
  [517, -22, 10.5], // 4: tight
  [575, 32, 10.5], // 5: tight
  [610, 32, 17.5],
  [755, 32, 17.5], //   wide straight: a medium and a big kicker side by side
  [852, -41, 12.5], // 6: where the piste forks, the long way round
  [950, 26, 13], //     and back
  [970, 26, 16],
  [1065, -36, 16], // 7: a fast sweeper
  [1118, 7, 10.5], // 8: chicane
  [1172, -34, 10.5], // 9
  [1250, 0, 26], //     out into the finish area, as wide as the finish
  [1285, 0, 34],
  [LENGTH, 0, 34], //   big kicker
]
/** The short line of the fork: narrow, nearly straight, with a small kicker. Both ends lie inside the main piste. */
const SHORT: readonly Knot[] = [
  [755, 36, 8],
  [852, 36, 7],
  [950, 32, 7],
]
const FORK = [755, 950] as const

/** The piste at a height of the slope: eased between knots, so it has no corners. */
function laneAt(knots: readonly Knot[], z: number): Lane {
  const next = knots.findIndex((k) => k[0] > z)
  const to = knots.at(next)
  const from = knots[next - 1]
  if (!to || !from) {
    const [, x, half] = (next === 0 ? knots[0] : knots.at(-1)) ?? [0, 0, 0]
    return { x, half, heading: 0 }
  }
  const t = (z - from[0]) / (to[0] - from[0])
  const eased = (1 - Math.cos(Math.PI * t)) / 2
  const slope = ((to[1] - from[1]) * Math.PI * Math.sin(Math.PI * t)) / 2 / (to[0] - from[0])
  return { x: from[1] + (to[1] - from[1]) * eased, half: from[2] + (to[2] - from[2]) * eased, heading: Math.atan(slope) }
}

const main = (z: number) => laneAt(MAIN, z)
const lanes: Course['lanes'] = (z) => (z > FORK[0] && z < FORK[1] ? [main(z), laneAt(SHORT, z)] : [main(z)])

/** How far into the forest a spot is (m), negative on the piste. */
const outside = (x: number, z: number) => Math.min(...lanes(z).map((lane) => Math.abs(x - lane.x) - lane.half))

// How tight a bend is that gets its snow banked up in full (1/m), and how high that is (m).
const TIGHT = 0.045
const BANK = 2.2

const smoothstep = (t: number) => {
  const c = Math.min(1, Math.max(0, t))
  return c * c * (3 - 2 * c)
}

/** Where the snow is piled up at a height of the slope: on the outside of bends, the tighter the higher. */
function bankAt(z: number) {
  const { x, half } = main(z)
  const bend = (Math.tan(main(z + 12).heading) - Math.tan(main(z - 12).heading)) / 24
  // bending towards +x, the outside is at -x
  return { z, x, outward: -Math.sign(bend) / half, height: BANK * Math.min(1, Math.abs(bend) / TIGHT) }
}

/** The snow is built row by row, so the last answer usually fits: without it, building takes a third longer. */
let row = bankAt(0)
function bank(x: number, z: number) {
  if (z !== row.z) row = bankAt(z)
  return row.height * smoothstep(((x - row.x) * row.outward - 0.45) / 0.6)
}

const RAMPS: readonly Ramp[] = [
  { x: 0, z: 50, w: 4, l: 4, h: 0.8 },
  { x: -26, z: 312, w: 4, l: 4, h: 0.8 },
  { x: 25, z: 645, w: 4.5, l: 5, h: 1.3 },
  { x: 38, z: 645, w: 5.5, l: 7, h: 2.2 },
  { x: 36, z: 795, w: 4, l: 4, h: 0.8 },
  { x: 0, z: 1310, w: 5.5, l: 7, h: 2.2 },
]

/** At the widest point of a bend you ride straight down, so a gate there faces you. They stand on the inside, where the fast line is. */
const gate = (z: number, inside: -1 | 1, color: Gate['color']): Gate => {
  const { x, half } = main(z)
  return { x: x + inside * (half - 6), z, halfWidth: 3.2, color }
}
const GATES: readonly Gate[] = [
  gate(185, -1, 'second'),
  gate(275, 1, 'red'),
  gate(460, -1, 'second'),
  gate(517, 1, 'red'),
  gate(575, -1, 'second'),
  gate(740, -1, 'red'),
  gate(852, 1, 'second'),
  gate(1065, 1, 'red'),
  gate(1118, -1, 'second'),
  gate(1172, 1, 'red'),
]

// The lift runs straight and crosses over the piste. Its poles are solid, so they stand in the forest, and beside the last kicker.
const LIFT_X = 16
const LIFT_SPACING = 60
const FINISH_AREA = 1260

const DEPTH = 26 // m of forest beside the piste: what stands further in can't be seen

/** Whether something standing here, `reach` m wide to each side, would be in the way in or out of a gate, or of a kicker's run-in or landing. */
const inTheWay = (x: number, z: number, reach: number) =>
  GATES.some((g) => {
    if (z < g.z - 20 - reach || z > g.z + 14 + reach) return false
    // straight down, and along the piste
    return [g.x, g.x - main(g.z).x + main(z).x].some((line) => Math.abs(x - line) < g.halfWidth + reach)
  }) ||
  RAMPS.some((r) => {
    if (z < r.z - r.l / 2 - RAMP_RUN_IN - 10 - reach || z > r.z + 75 + reach) return false
    // jumps go a little to the side, more so the longer they are
    return Math.abs(x - r.x) < r.w / 2 + 3 + reach + Math.max(0, z - r.z) * 0.1
  })

type Dice = { range: (a: number, b: number) => number; chance: (p: number) => boolean }
const treeOrRock = ({ chance }: Dice, trees: number) => (chance(trees) ? 'tree' : 'rock')
const turn = ({ range }: Dice) => range(0, Math.PI * 2)

function liftPoles() {
  const poles: Obstacle[] = []
  for (let z = 20; z < LENGTH + 40; z += 20) {
    if (z - (poles.at(-1)?.z ?? -LIFT_SPACING) < LIFT_SPACING) continue
    if (z > FINISH_AREA || outside(LIFT_X, z) > 1.5) poles.push({ kind: 'pole', x: LIFT_X, z, r: 0.5, h: 9, scale: 1, rot: 0 })
  }
  return poles
}

/** A few trees and rocks on the piste, towards its sides, with room to pass between them and these poles. */
function onPiste(dice: Dice, poles: readonly Obstacle[]) {
  const found: Obstacle[] = []
  for (let z = 50; z < LENGTH - 10; z += 3) {
    if (!dice.chance(0.1 + (z / LENGTH) * 0.1)) continue
    const kind = treeOrRock(dice, 0.55)
    const scale = kind === 'tree' ? dice.range(0.8, 1.3) : dice.range(0.6, 1.4)
    const { x: middle, half } = main(z)
    const x = middle + (dice.chance(0.5) ? -1 : 1) * dice.range(0.25, 0.85) * half
    const reach = (kind === 'tree' ? 1.5 : 1.1) * scale // branches included
    if (inTheWay(x, z, reach + 1) || [...poles, ...found].some((o) => Math.hypot(o.x - x, o.z - z) < o.r + reach + 5)) continue
    found.push(obstacle(kind, x, z, scale, turn(dice)))
  }
  return found
}

/** A dense first row along the edges, so they show from far off, and behind it about as many trees per m² as on the first map. */
function forest(dice: Dice) {
  const { range } = dice
  const found: Obstacle[] = []
  for (let z = -40; z < LENGTH + 60; z += 1.6) {
    for (let branch = 0; branch < lanes(z).length; branch++) {
      for (const side of [-1, 1]) {
        const at = z + range(-0.8, 0.8)
        const { x: middle, half, heading } = lanes(at)[branch] ?? main(at)
        // the distance to the edge, measured across the way it runs
        const x = middle + side * (half + range(1.2, 3) / Math.cos(heading))
        if (outside(x, at) > 1.1 / Math.cos(heading)) found.push(obstacle('tree', x, at, range(0.9, 1.5), turn(dice)))
      }
    }
    for (let i = 0; i < 12; i++) {
      const at = z + range(-0.8, 0.8)
      const x = range(-98, 98)
      const out = outside(x, at) * Math.cos(main(at).heading)
      if (out < 2 || outside(x, at) > DEPTH || Math.abs(x - LIFT_X) < 3.5) continue
      found.push(obstacle(treeOrRock(dice, 0.88), x, at, range(0.9, 1.6), turn(dice)))
    }
  }
  return found
}

export function slalomCourse(): Course {
  const rand = mulberry32(SEED)
  const dice: Dice = { range: (a, b) => a + rand() * (b - a), chance: (p) => rand() < p }
  const poles = liftPoles()
  const obstacles = [...poles, ...onPiste(dice, poles), ...forest(dice)]

  return {
    map: 'slalom',
    scoreKey: 'slalom',
    seed: SEED,
    par: PAR,
    lanes,
    bank,
    obstacles,
    ramps: [...RAMPS],
    gates: [...GATES],
    liftX: LIFT_X,
    length: LENGTH,
  }
}
