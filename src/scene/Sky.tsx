import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'

import { AIR_GLSL, airUniforms, display, setAir, skySun } from './air'
import { skyShapes } from './skyShapes'
import { useTheme } from './theme'

// Turns with the camera but never moves, and lies on the far plane: only pixels nothing else covers are filled.
const vertexShader = /* glsl */ `
varying vec3 vRay;
#ifdef USE_COLOR
varying vec3 vPaint;
#endif
void main() {
  vRay = position;
  #ifdef USE_COLOR
  vPaint = color;
  #endif
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position.z = gl_Position.w * 0.99999;
}`

const domeShader = /* glsl */ `
varying vec3 vRay;
uniform vec3 horizon;
uniform vec3 skyTop;
uniform vec3 sunDirection;
${AIR_GLSL}
void main() {
  vec3 ray = normalize(vRay);
  float height = pow(clamp(ray.y / 0.62, 0.0, 1.0), 0.72);
  float sun = max(dot(ray, sunDirection), 0.0);
  vec3 c = mix(airAt(ray, horizon), skyTop, smoothstep(0.0, 1.0, height) * (1.0 - 0.55 * pow(sun, 10.0)));
  // the halo stops at the horizon, behind the mountains: below it lies snow in plain fog
  float above = smoothstep(0.0, 0.015, ray.y);
  c += above * airGlow * (1.0 - c) * (0.4 * pow(sun, 22.0) + 0.55 * pow(sun, 400.0));
  c = mix(c, vec3(1.0, 1.0, 0.985), smoothstep(0.99960, 0.99968, sun));
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0; // hides banding
  gl_FragColor = vec4(c, 1.0);
}`

// Mountains stand in the same air as the fog: their feet are pure horizon.
const shapesShader = /* glsl */ `
varying vec3 vRay;
varying vec3 vPaint;
uniform vec3 horizon;
${AIR_GLSL}
void main() {
  vec3 ray = normalize(vRay);
  gl_FragColor = vec4(mix(airAt(ray, horizon), vPaint, 0.94 * smoothstep(0.012, 0.12, ray.y)), 1.0);
}`

/** Below this the camera looks so far down that only snow is in view (classic: -0.92, chase: about -0.16). */
const SKY_IN_VIEW = -0.8

const look = new THREE.Vector3()

/** Sky, sun, clouds and mountains behind everything, in the theme's colours: two draw calls, none in classic. */
export function Sky() {
  const theme = useTheme()
  const group = useRef<THREE.Group>(null!)
  const dome = useMemo(() => new THREE.IcosahedronGeometry(1, 2), [])
  const shapes = useMemo(() => skyShapes(theme), [theme])
  useEffect(
    () => () => {
      shapes.dispose()
    },
    [shapes],
  )
  const uniforms = useMemo(
    () => ({
      ...airUniforms,
      horizon: { value: new THREE.Color() },
      skyTop: { value: new THREE.Color() },
      sunDirection: { value: new THREE.Vector3() },
    }),
    [],
  )
  useLayoutEffect(() => {
    setAir(theme)
    uniforms.horizon.value.copy(display(theme.horizon))
    uniforms.skyTop.value.copy(display(theme.skyTop))
    uniforms.sunDirection.value.copy(skySun(theme))
  }, [theme, uniforms])

  useFrame(({ camera }) => {
    group.current.visible = camera.getWorldDirection(look).y > SKY_IN_VIEW
  })

  return (
    <group ref={group} name="sky">
      <mesh geometry={dome} frustumCulled={false} renderOrder={1}>
        <shaderMaterial
          uniforms={uniforms}
          vertexShader={vertexShader}
          fragmentShader={domeShader}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>
      <mesh name="mountains" geometry={shapes} frustumCulled={false} renderOrder={2}>
        <shaderMaterial
          uniforms={uniforms}
          vertexShader={vertexShader}
          fragmentShader={shapesShader}
          vertexColors
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
    </group>
  )
}
