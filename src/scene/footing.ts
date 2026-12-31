import * as THREE from 'three'

import { course, type Ramp } from '../game/course'
import { terrainHeight } from '../game/terrain'
import { SKI_IN_FOOT, type Vec } from './skierRig'
import { drawnSnowHeight } from './snowMesh'

// How a ski lies on what it rides: the snow as drawn, or a kicker's deck. "Body units" are metres before the skier's scale.

/** The bottom of a ski as [along, height] from its centre, in body units: the lowest of all skier models. */
const SOLE: [number, number][] = [
  [-0.9, 0.007],
  [-0.82, -0.014],
  ...Array.from({ length: 16 }, (_, i): [number, number] => [-0.74 + (i * 1.36) / 15, -0.0225]),
  [0.68, -0.018],
  [0.74, 0],
  [0.79, 0.012],
  [0.83, 0.028],
  [0.9, 0.07],
]
const EDGES = [-0.066, 0.066]
const CLEAR = 0.0175 // the soles stay this far above the snow, or the drawn triangles would show through
const TIP = 1.8 // m from the boot, as drawn
/** Where the boot stands, along the ski from its centre: the ski flexes away from there. */
const BOOT = -SKI_IN_FOOT[2]
/** How much higher than unflexed a ski is at a point along it. */
export const flexAt = (along: number, flex: number) => flex * (along - BOOT) ** 2

export type Surface = (x: number, z: number) => number

/** The kicker a skier on the ground has under the skis, or under just their tips. */
export const kickerAt = (x: number, z: number): Ramp | null =>
  course.ramps.find((r) => Math.abs(x - r.x) < r.w / 2 && z > r.z - r.l / 2 - TIP && z <= r.z + r.l / 2) ?? null

/** What the skis ride. A kicker's deck runs on past its sides and lip, so half a ski over the edge stays level with the rest. */
export function surfaceOf(ramp: Ramp | null): Surface {
  if (!ramp) return drawnSnowHeight
  const pad = terrainHeight(ramp.x, ramp.z)
  return (x, z) => {
    const up = ((z - ramp.z) / ramp.l + 0.5) * ramp.h
    return up > 0 ? pad + up : drawnSnowHeight(x, z)
  }
}

/** How a surface runs under a ski: up per metre ahead (at the boot) and towards the body's +x, and how much it curves up. */
export type Lie = { slope: number; side: number; flex: number }
export const LEVEL: Lie = { slope: 0, side: 0, flex: 0 }

// a parabola fitted through these points along the ski: wide enough that the edges of the snow's triangles don't show
const POINTS = [-0.8, -0.55, -0.3, 0, 0.3, 0.55, 0.8]
const SUM2 = POINTS.reduce((sum, t) => sum + t ** 2, 0)
const SUM4 = POINTS.reduce((sum, t) => sum + t ** 4, 0)
const MEAN2 = SUM2 / POINTS.length
const ACROSS = 0.35 // m to each side
const FLEX = [-0.1, 0.18] as const // how far a ski gives: down over a crest, up in a hollow

/** The lie of a ski centred at a point, heading `yaw`. */
export function lieOf(surface: Surface, x: number, z: number, yaw: number, scale: number): Lie {
  const [aheadX, aheadZ] = [Math.sin(yaw), Math.cos(yaw)]
  let [sum, slope, curve, side] = [0, 0, 0, 0]
  for (const t of POINTS) {
    const px = x + aheadX * t * scale
    const pz = z + aheadZ * t * scale
    const height = surface(px, pz) / scale
    sum += height
    slope += height * t
    curve += height * t * t
    side += surface(px + aheadZ * ACROSS, pz - aheadX * ACROSS) - surface(px - aheadZ * ACROSS, pz + aheadX * ACROSS)
  }
  const flex = THREE.MathUtils.clamp((curve - sum * MEAN2) / (SUM4 - SUM2 * MEAN2), ...FLEX)
  return { slope: slope / SUM2 + 2 * flex * BOOT, side: side / POINTS.length / (2 * ACROSS), flex }
}

export type Place = { x: number; y: number; z: number; yaw: number; scale: number }

const point = new THREE.Vector3()
/** The height over `at.y`, in body units, at which an ankle has to be for its ski to just rest on the surface. */
export function ankleRest(surface: Surface, at: Place, ankle: Vec, turn: THREE.Quaternion, flex: number) {
  const [sin, cos] = [Math.sin(at.yaw), Math.cos(at.yaw)]
  let rest = -Infinity
  for (const [along, height] of SOLE) {
    for (const edge of EDGES) {
      point.set(edge + SKI_IN_FOOT[0], height + flexAt(along, flex) + SKI_IN_FOOT[1], along + SKI_IN_FOOT[2]).applyQuaternion(turn)
      const x = (ankle[0] + point.x) * at.scale
      const z = (ankle[2] + point.z) * at.scale
      const ground = surface(at.x + x * cos + z * sin, at.z - x * sin + z * cos)
      rest = Math.max(rest, (ground - at.y) / at.scale - point.y)
    }
  }
  return rest + CLEAR
}
