import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'

import { CAMERA } from '../game/config'
import { useGame } from '../game/store'
import { useTheme } from './theme'

const FLAKES = 10_000
/** The air that has flakes in it, in metres; it follows the camera (see the vertex shader). */
const BOX = new THREE.Vector3(64, 34, 64)
/** How far in front of the camera the box is centred. Classic: just above the snow it looks down on. */
const REACH = { classic: 46, chase: 22 }
/** m/s: down, and across the slope with the wind. */
const WIND = new THREE.Vector3(-1.5, -1.9, 0.5)
/** Speed of everything the flakes do for people who asked their system for less motion. */
const REDUCED_PACE = 0.35

/** Flakes spread evenly through one box. `seed`: how fast it falls, how large it is, how early it makes way for the view. */
function flakeGeometry() {
  const position = new Float32Array(FLAKES * 3)
  const seed = new Float32Array(FLAKES * 3)
  for (let i = 0; i < FLAKES; i++) {
    position.set([Math.random() * BOX.x, Math.random() * BOX.y, Math.random() * BOX.z], i * 3)
    seed.set([Math.random(), Math.random(), Math.random()], i * 3)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('seed', new THREE.BufferAttribute(seed, 3))
  return geometry
}

// The flakes hang in the world, not on the camera: the same box repeats every BOX metres, and each flake is drawn at
// its copy nearest to the box's centre. Skiing on brings in new ones at the sides, and one that has fallen out below
// comes back in above; they are faded out at every edge, so none pops up.
const vertexShader = /* glsl */ `
attribute vec3 seed;
uniform vec3 box;
uniform vec3 centre;
uniform vec3 drift;
uniform float time;
uniform float chase; // 0 = classic, 1 = chase
uniform float viewHeight; // both in drawn pixels
uniform float pixelRatio;
varying float vAlpha;
void main() {
  vec3 p = position + drift * (0.75 + 0.5 * seed.x);
  p.xz += 0.35 * vec2(sin(time * 0.9 + seed.y * 40.0), cos(time * 0.7 + seed.x * 40.0));
  vec3 corner = centre - 0.5 * box;
  p = corner + mod(p - corner, box);
  vec4 view = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * view;

  float away = max(-view.z, 0.1);
  float metres = 0.1 + 0.18 * seed.y * seed.y;
  float real = metres * 0.5 * projectionMatrix[1][1] * viewHeight / away;
  // held between a size that can be seen and one that doesn't get in the way: 4 to 6 px in classic, 2 to 9 px in chase
  float smallest = mix(4.0 + 2.0 * seed.y, 2.0, chase) * pixelRatio;
  float largest = mix(6.0, 9.0, chase) * pixelRatio;
  float drawn = clamp(real, smallest, largest);
  gl_PointSize = drawn;

  // drawn larger than it is, a flake is fainter instead
  vAlpha = 0.9 * mix(mix(0.9, 0.6, chase), 1.0, min(1.0, real / drawn));
  // none in the skier's face
  vAlpha *= smoothstep(4.5, 8.0, away);
  // all of them at the edges of the screen, 12% in the middle, where the line ahead is
  vec2 screen = gl_Position.xy / max(gl_Position.w, 0.001);
  float share = mix(0.12, 1.0, smoothstep(0.25, 0.95, length(screen * vec2(1.0, 0.85))));
  vAlpha *= smoothstep(-0.04, 0.04, share - seed.z);
  vec3 edge = abs(p - centre) / (0.5 * box);
  vAlpha *= 1.0 - smoothstep(0.75, 1.0, max(edge.x, edge.z));
  vAlpha *= 1.0 - smoothstep(0.9, 1.0, edge.y);
  // off the screen: nothing to fill
  if (vAlpha < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`

// Plain screen colours without fog or light: from above there is only bright snow behind a flake, and the shaded lower
// left side is what shows it there.
const fragmentShader = /* glsl */ `
uniform vec3 shade;
uniform float chase;
varying float vAlpha;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float r = 2.0 * length(q);
  float side = (1.0 - chase) * smoothstep(-0.1, 0.55, dot(q, vec2(-0.6, 0.8)) + 0.35 * r);
  gl_FragColor = vec4(mix(vec3(1.0), shade, side), vAlpha * (1.0 - smoothstep(0.55, 1.0, r)));
  #include <colorspace_fragment>
}`

/** The material is made here because R3F copies the uniforms it is given, so changing the originals would do nothing. */
function createFlakes() {
  const uniforms = {
    box: { value: BOX },
    centre: { value: new THREE.Vector3() },
    drift: { value: new THREE.Vector3() },
    time: { value: 0 },
    chase: { value: 0 },
    viewHeight: { value: 0 },
    pixelRatio: { value: 1 },
    shade: { value: new THREE.Color() },
  }
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false })
  return { geometry: flakeGeometry(), material, uniforms }
}

const ahead = new THREE.Vector3()

/** One draw call of points, moved by the shader. Holds still while paused; keeps falling behind the results. */
function Flakes() {
  const shade = useTheme((t) => t.track)
  const { geometry, material, uniforms } = useMemo(() => createFlakes(), [])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )
  useLayoutEffect(() => {
    uniforms.shade.value.set(shade)
  }, [shade, uniforms])
  const lessMotion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])

  // the same objects the shader reads; changed every frame through this ref, never through what `useMemo` returned
  const live = useRef(uniforms)

  useFrame(({ camera, gl }, delta) => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return
    if (useGame.getState().phase !== 'paused') {
      const dt = Math.min(delta, 1 / 20) * (lessMotion.matches ? REDUCED_PACE : 1)
      live.current.time.value += dt
      live.current.drift.value.addScaledVector(WIND, dt)
    }
    // the camera widens its view on the way from classic to chase, so it says how far along it is
    const chase = THREE.MathUtils.inverseLerp(CAMERA.classic.fov, CAMERA.chase.fov, camera.fov)
    live.current.chase.value = chase
    live.current.centre.value
      .copy(camera.position)
      .addScaledVector(camera.getWorldDirection(ahead), THREE.MathUtils.lerp(REACH.classic, REACH.chase, chase))
    live.current.viewHeight.value = gl.domElement.height
    live.current.pixelRatio.value = gl.getPixelRatio()
  })

  return <points name="snowfall" geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />
}

/** Snow in the air on the runs that have it. */
export function Snowfall() {
  const snowing = useGame((s) => s.snowing)
  return snowing ? <Flakes /> : null
}
