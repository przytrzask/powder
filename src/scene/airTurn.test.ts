import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { LOOP, PHYS } from '../game/config'
import { playedCourse } from '../game/course'
import { createSim, type Input, stepSim } from '../game/sim'
import { judgeLanding } from '../game/tricks'
import { createAirTurn } from './airTurn'

const DEG = 180 / Math.PI
const UP = new THREE.Vector3(0, 1, 0)
const SIDE = new THREE.Vector3(1, 0, 0)

/** One key held from `from` to `to` s after takeoff. */
type Press = { key: 'left' | 'right' | 'up' | 'down'; from?: number; to: number }
const IDLE: Input = {
  left: false,
  right: false,
  up: false,
  down: false,
  jump: false,
  jumpHeld: false,
  grab: false,
  mute: false,
  tail: false,
}

/** How the sim has the body turned. */
const simPose = (spin: number, flip: number) =>
  new THREE.Quaternion().setFromAxisAngle(UP, spin).multiply(new THREE.Quaternion().setFromAxisAngle(SIDE, -flip))

/** Plays a jump of `air` seconds through the real sim and draws it at `fps`. */
function jump(presses: Press[], air: number, fps = 60) {
  const sim = createSim(playedCourse())
  Object.assign(sim.skier, { airborne: true, y: 1000 }) // high up: the jump is cut off after `air`
  const turn = createAirTurn()
  const perFrame = 1 / LOOP.dt / fps
  const frames = Math.round(air * fps)
  const turns: number[] = [] // degrees per second, frame by frame
  const leans: number[] = [] // degrees between the body and upright
  const strays: number[] = [] // degrees between the drawn pose and the sim's
  let last = new THREE.Quaternion()
  let peak = 0
  for (let frame = 1; frame <= frames; frame++) {
    for (let i = 0; i < perFrame; i++) {
      const t = ((frame - 1) * perFrame + i) * LOOP.dt
      const keys = { ...IDLE }
      for (const { key, from = 0, to } of presses) if (t >= from - 1e-9 && t < to - 1e-9) keys[key] = true
      stepSim(sim, keys, LOOP.dt)
      peak = Math.max(peak, Math.abs(sim.skier.spin))
    }
    const { spin, flip } = sim.skier
    const pose = turn.step({ home: 0, spin, flip, left: (frames - frame) / fps }, 1 / fps).pose.clone()
    turns.push(pose.angleTo(last) * DEG * fps)
    leans.push(UP.clone().applyQuaternion(pose).angleTo(UP) * DEG)
    strays.push(pose.angleTo(simPose(spin, flip)) * DEG)
    last = pose
  }
  const landing = judgeLanding(sim.skier.spin, sim.skier.flip, 0, air, peak)
  return { turns, leans, strays, name: landing.clean ? (landing.name ?? '') : null }
}

/** Repeatable random numbers, 0 … 1. */
function numbers(seed: number) {
  let s = seed
  return () => {
    s = (s * 16_807) % 2_147_483_647
    return s / 2_147_483_647
  }
}

/** Jumps as people press them, not always well: keys late, let go early, late or never, and some turned round on the way. */
function anyJumps(count: number) {
  const random = numbers(11)
  return Array.from({ length: count }, () => {
    const [spin, back] = random() < 0.5 ? (['left', 'right'] as const) : (['right', 'left'] as const)
    const flip = random() < 0.5 ? 'up' : 'down'
    const spinFrom = random() < 0.5 ? 0 : random() * 0.5
    const flipFrom = random() < 0.5 ? 0 : random() * 0.5
    const spinTo = spinFrom + random() * 1.6
    const presses: Press[] = [
      { key: flip, from: flipFrom, to: flipFrom + random() * 1.6 },
      { key: spin, from: spinFrom, to: spinTo },
    ]
    if (random() < 0.3) presses.push({ key: back, from: spinTo, to: spinTo + 0.3 })
    return jump(presses, 0.82 + random() * 1.75) // the shortest hop to the biggest kicker
  }).filter(({ name }) => name !== null)
}

const CORKS = [
  ['Cork 360', 0.45, 0.6, 1.9],
  ['Cork 540', 0.45, 0.85, 1.9],
  ['Cork 720', 0.45, 1.15, 1.9],
  ['Double Cork 720', 1.1, 1.15, 2.3],
] as const
const WAYS = (['up', 'down'] as const).flatMap((flip) => (['left', 'right'] as const).map((spin) => [flip, spin] as const))

describe.each(WAYS)('corks with %s and %s', (flip, spin) => {
  it.each(CORKS)('lies over in a %s, never straight upside down', (name, flipTo, spinTo, air) => {
    const { leans, ...jumped } = jump(
      [
        { key: flip, to: flipTo },
        { key: spin, to: spinTo },
      ],
      air,
    )
    expect(jumped.name).toBe(flip === 'down' ? name.replace('Cork', 'Misty') : name)
    expect(Math.max(...leans)).toBeGreaterThan(95)
    expect(Math.max(...leans)).toBeLessThan(105)
  })

  it.each(CORKS)('turns a %s with the keys, then eases out and is upright just before landing', (_, flipTo, spinTo, air) => {
    const { turns, leans } = jump(
      [
        { key: flip, to: flipTo },
        { key: spin, to: spinTo },
      ],
      air,
    )
    const freed = turns.slice(Math.ceil(Math.max(flipTo, spinTo) * 60))
    expect(Math.min(...turns.slice(1, Math.floor(Math.min(flipTo, spinTo) * 60)))).toBeGreaterThan(450)
    for (const [i, now] of freed.entries()) if (i > 0) expect(now).toBeLessThan((freed[i - 1] ?? 0) + 6)
    // it takes the time there is, where the sim is done at full speed
    expect(freed.slice(0, -12).every((v) => v > 5)).toBe(true)
    expect(leans.at(-8)).toBeLessThan(20)
    expect(leans.at(-1)).toBeLessThan(1)
  })

  it('still makes it a cork if the spin comes a moment after the flip', () => {
    const { leans } = jump(
      [
        { key: flip, to: 0.5 },
        { key: spin, from: 0.12, to: 1 },
      ],
      1.9,
    )
    expect(Math.max(...leans)).toBeLessThan(115)
  })
})

it.each([
  ['a backflip', [{ key: 'up', to: 0.4 }]],
  ['a double frontflip', [{ key: 'down', to: 1 }]],
  ['a 720', [{ key: 'right', to: 1.1 }]],
  ['a shifty', [{ key: 'left', to: 0.15 }]],
  ['a flip that is given up', [{ key: 'up', to: 0.15 }]],
] satisfies [string, Press[]][])('draws %s just as the physics has it', (_, presses) => {
  for (const air of [1, 1.6, 2.3]) expect(Math.max(...jump(presses, air).strays)).toBeLessThan(0.01)
})

it.each([
  ['left', 'up'],
  ['down', 'right'],
] as const)('leaves a trick plain if the %s key was only brushed along with the %s key', (brushed, key) => {
  for (const from of [0, 0.05, 0.1, 0.15, 0.2]) {
    for (const held of [0.05, 0.1]) {
      const { strays, turns } = jump(
        [
          { key: brushed, from, to: from + held },
          { key, to: 0.6 },
        ],
        1.6,
      )
      expect(Math.max(...strays.slice(Math.round((from + held + 0.3) * 60)))).toBeLessThan(0.01)
      expect(Math.max(...turns) / 60).toBeLessThan(22)
    }
  }
})

it('has the skier as the physics does at every clean touchdown, and never snaps on the way', () => {
  const jumps = anyJumps(2500)
  expect(jumps.length).toBeGreaterThan(1200)
  for (const { strays } of jumps) expect(strays.at(-1)).toBeLessThan(0.1)
  // degrees in a frame: the sim itself turns by up to 12.3
  const most = jumps.map(({ turns }) => Math.max(...turns) / 60)
  expect(Math.max(...most)).toBeLessThan(45)
  expect(most.filter((turn) => turn > 25).length / most.length).toBeLessThan(0.003)
  expect(most.filter((turn) => turn > 20).length / most.length).toBeLessThan(0.02)
})

it('hardly ever speeds up in a cork, whenever the keys are let go', () => {
  const holds = [0.2, 0.3, 0.4, 0.5, 0.7, 0.9, 1.1, 1.3, 1.6, 3]
  let corks = 0
  let faster = 0
  for (const air of [1.3, 1.7, 2.17, 2.5]) {
    for (const flipTo of holds) {
      for (const spinTo of holds) {
        for (const late of [0, 0.1]) {
          const { turns, name } = jump(
            [
              { key: 'up', to: flipTo },
              { key: 'right', from: late, to: spinTo },
            ],
            air,
          )
          if (name === null || !name.includes('Cork')) continue
          corks++
          // mean speed of every sixth of a second, against the slowest before
          let slowest = Infinity
          let gain = 1
          for (let i = 10; i < turns.length; i += 10) {
            const part = turns.slice(i, i + 10)
            const mean = part.reduce((sum, v) => sum + v, 0) / part.length
            if (mean < 60) continue
            gain = Math.max(gain, mean / slowest)
            slowest = Math.min(slowest, mean)
          }
          if (gain > 1.25) faster++
        }
      }
    }
  }
  expect(corks).toBeGreaterThan(400)
  expect(faster / corks).toBeLessThan(0.11)
})

it('draws the same at any frame rate', () => {
  const presses: Press[] = [
    { key: 'up', to: 0.5 },
    { key: 'left', to: 1 },
  ]
  const at = (fps: number) => jump(presses, 2, fps).leans.filter((_, i) => (i + 1) % (fps / 10) === 0)
  const usual = at(60)
  for (const fps of [30, 120]) for (const [i, lean] of at(fps).entries()) expect(Math.abs(lean - (usual[i] ?? 0))).toBeLessThan(8)
})

it('holds still while the game is paused, and starts afresh with the next jump', () => {
  const turn = createAirTurn()
  const air = { home: 0, spin: 1, flip: 1, left: 1 }
  const half = turn.step(air, 1 / 60).pose.clone()
  for (let i = 0; i < 30; i++) turn.step(air, 0)
  expect(turn.step(air, 0).pose.angleTo(half)).toBe(0)
  turn.land()
  expect(turn.step({ home: 2, spin: 0, flip: 0.1, left: 1 }, 1 / 60).pose.angleTo(simPose(2, 0.1))).toBeLessThan(1e-6)
  expect(PHYS.flipRate).toBeGreaterThan(PHYS.assistRate) // how a held key is told from the assist
  expect(PHYS.spinRate).toBeGreaterThan(PHYS.assistRate)
})
