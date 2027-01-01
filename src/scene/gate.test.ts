import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { LOOP } from '../game/config'
import { type Gate, generateCourse, playedCourse } from '../game/course'
import { unpackInput } from '../game/replay'
import { createSim, stepSim } from '../game/sim'
import { gatesGeometry, gateSpots } from './gate'
import { drawnSnowHeight } from './snowMesh'

const course = playedCourse()
const COLORS = {
  gates: { red: '#ff0000', second: '#0000ff' },
  flagWhite: '#ffffff',
  pole: '#000000',
  snow: '#ffff00',
}
const CLOTH = new Set([...Object.values(COLORS.gates), COLORS.flagWhite])

type Corner = { at: THREE.Vector3; color: string }

/** Every corner, and what it is painted with. */
function corners(geometry: THREE.BufferGeometry): Corner[] {
  const [position, color] = [geometry.getAttribute('position'), geometry.getAttribute('color')]
  return Array.from({ length: position.count }, (_, i) => ({
    at: new THREE.Vector3().fromBufferAttribute(position, i),
    color: `#${new THREE.Color().fromBufferAttribute(color, i).getHexString()}`,
  }))
}

const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2
const of = (found: Corner[], color: string) => found.filter((c) => c.color === color)

const gateOnly = (gate: Gate) => corners(gatesGeometry([gate], COLORS))

/** What passing a gate's line at this place across the slope gives. */
function scoresAt(gate: Gate, x: number) {
  const sim = createSim({ ...course, obstacles: [], ramps: [], gates: [gate] })
  Object.assign(sim.skier, { x, z: gate.z - 0.05, speed: 15 })
  return stepSim(sim, unpackInput(0), LOOP.dt).some((e) => e.type === 'gate')
}

describe('gates', () => {
  it('stand with their poles on the ends of the line that scores', () => {
    expect(course.gates.length).toBeGreaterThan(0)
    for (const gate of course.gates) {
      const poles = of(gateOnly(gate), COLORS.pole).map((c) => c.at)
      const middles = [-1, 1].map((side) => {
        const pole = poles.filter((p) => Math.sign(p.x - gate.x) === side)
        // five sides, so its middle is a little off that of its bounds
        expect(Math.abs(middle(pole.map((p) => p.z)) - gate.z)).toBeLessThan(0.01)
        return middle(pole.map((p) => p.x))
      })
      for (const [i, x] of middles.entries()) {
        const side = i === 0 ? -1 : 1
        expect(Math.abs(x - (gate.x + side * gate.halfWidth))).toBeLessThan(0.01)
        expect(scoresAt(gate, x - side * 0.02)).toBe(true)
        expect(scoresAt(gate, x + side * 0.02)).toBe(false)
      }
    }
  })

  it('hang nothing into the opening', () => {
    for (const gate of course.gates)
      for (const { at, color } of gateOnly(gate))
        if (CLOTH.has(color)) expect(Math.abs(at.x - gate.x)).toBeGreaterThan(gate.halfWidth - 0.001)
  })

  it('take their colour from the theme, with a white band', () => {
    for (const gate of course.gates) {
      const cloth = new Set(
        gateOnly(gate)
          .map((c) => c.color)
          .filter((c) => CLOTH.has(c)),
      )
      expect(cloth).toEqual(new Set([COLORS.gates[gate.color], COLORS.flagWhite]))
    }
  })
})

/** A gate's flags stand in the drawn snow: pole and heap reach under it all round, the cloth hangs clear of it. */
function checkFooting(gate: Gate) {
  const found = gateOnly(gate)
  const above = (c: Corner) => c.at.y - drawnSnowHeight(c.at.x, c.at.z)
  for (const spot of gateSpots(gate)) {
    const near = found.filter(({ at }) => Math.hypot(at.x - spot.x, at.z - spot.z) < 1.8)
    const heap = of(near, COLORS.snow)
    const bottom = Math.min(...heap.map((c) => c.at.y))
    for (const c of heap) if (c.at.y < bottom + 0.001) expect(above(c)).toBeLessThan(0)
    expect(Math.min(...of(near, COLORS.pole).map(above))).toBeLessThan(-0.2)
    // it shows above the snow, but doesn't bury the pole
    const top = Math.max(...heap.map(above))
    expect(top).toBeGreaterThan(0.15)
    expect(top).toBeLessThan(0.4)
    for (const c of near) if (CLOTH.has(c.color)) expect(above(c)).toBeGreaterThan(0.3)
  }
}

describe('gate flags', () => {
  it.each([1, 2, 3, 4])('stand in the drawn snow, where course %i puts them', (seed) => {
    // the bumps are those of the course being played: as good a bed for the gates of other courses
    for (const gate of generateCourse(seed).gates) checkFooting(gate)
  })

  /** How many square metres of cloth you see of one flag, looking this way. */
  function seen(looking: THREE.Vector3) {
    // so wide a gate that its other flag stands out of sight
    const geometry = gatesGeometry([{ x: 50, z: 100, halfWidth: 50, color: 'red' }], COLORS)
    const mesh = new THREE.Mesh(geometry)
    const color = geometry.getAttribute('color')
    const centre = new THREE.Vector3(-0.7, drawnSnowHeight(0, 100) + 1.6, 100)
    const right = Math.abs(looking.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(looking).normalize()
    const up = looking.clone().cross(right)
    const step = 0.1
    let area = 0
    for (let u = -1.5; u <= 1.5; u += step) {
      for (let v = -1.5; v <= 1.5; v += step) {
        const from = centre.clone().addScaledVector(right, u).addScaledVector(up, v).addScaledVector(looking, -5)
        const [hit] = new THREE.Raycaster(from, looking).intersectObject(mesh)
        if (hit?.face && CLOTH.has(`#${new THREE.Color().fromBufferAttribute(color, hit.face.a).getHexString()}`)) area += step ** 2
      }
    }
    return area
  }

  // the small flags there used to be: 0.27 m² from behind, 0.02 m² from the side
  it.each([
    ['from behind', [0, 1], 0.9],
    ['diagonally', [1, 1], 0.9],
    ['from one side', [1, 0], 0.35],
    ['from the other side', [-1, 0], 0.35],
  ] as const)('show plenty of cloth %s', (_, [x, z], least) => {
    // as steep as the chase camera looks at a flag 15 m away
    expect(seen(new THREE.Vector3(x, -0.12, z).normalize())).toBeGreaterThan(least)
  })

  it('show even more from above', () => {
    expect(seen(new THREE.Vector3(0, -1, 0))).toBeGreaterThan(1.5)
  })

  it('are lit from above on every side, so the one facing the skier is never left in the dark', () => {
    const normal = gatesGeometry(course.gates, COLORS).getAttribute('normal')
    let lowest = 1
    for (let i = 0; i < normal.count; i++) lowest = Math.min(lowest, normal.getY(i))
    expect(lowest).toBeGreaterThan(0.7)
  })
})
