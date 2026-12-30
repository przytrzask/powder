import * as THREE from 'three'

import type { Theme } from './theme'

const RAD = Math.PI / 180
// The light comes from the side or from behind; painted there, the chase camera would rarely see the sun.
const SUN_MAX_SIDE = 47 * RAD

/** Where the sun is painted: on the light's side, but lower and further ahead than the light really is. */
export function skySun({ sunOffset: [x, , z], skySunHeight }: Pick<Theme, 'sunOffset' | 'skySunHeight'>) {
  const side = THREE.MathUtils.clamp(Math.atan2(x, z), -SUN_MAX_SIDE, SUN_MAX_SIDE)
  return new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - skySunHeight * RAD, side)
}

/** A colour as written on screen. Fog is mixed after tone mapping, so sky, mountains and fog only match in these values. */
export const display = (hex: string) => new THREE.Color(hex).convertLinearToSRGB()

/**
 * Uniforms every fogged material and the sky read. Typed arrays on purpose: three copies a shader's uniforms for each
 * material, but passes these on by reference, so `setAir` reaches all of them at once.
 */
export const airUniforms = {
  airGlow: { value: new Float32Array(3) },
  /** level direction towards the painted sun (x, z) */
  airSun: { value: new Float32Array(2) },
}

/** Tints the air of the whole scene; its base colour is the scene's fog colour. */
export function setAir(theme: Pick<Theme, 'glow' | 'sunOffset' | 'skySunHeight'>) {
  const { r, g, b } = display(theme.glow)
  airUniforms.airGlow.value.set([r, g, b])
  const sun = skySun(theme)
  const level = Math.hypot(sun.x, sun.z)
  airUniforms.airSun.value.set([sun.x / level, sun.z / level])
}

/** `airAt(ray, horizon)`: the air far away in a direction, warmer towards the sun whatever the height, so sky and fog meet. */
export const AIR_GLSL = /* glsl */ `
uniform vec3 airGlow;
uniform vec2 airSun;
vec3 airAt(vec3 ray, vec3 horizon) {
  float towards = max(dot(normalize(ray.xz + 1e-5), airSun), 0.0);
  return mix(horizon, airGlow, 0.6 * pow(towards, 6.0));
}
`

/** Makes three's own fog take its colour from `airAt`. Has to run before the first material compiles, so on import. */
function tintFog() {
  const chunk = THREE.ShaderChunk
  if (chunk.fog_pars_fragment.includes('airAt')) return
  // `centroid`: at the edge of a long, flat triangle a pixel's middle can lie outside it, where depth and ray are far off
  // and the pixel would sparkle against the sky.
  const varyings = 'centroid varying float vFogDepth;\n\tcentroid varying vec3 vFogRay;'
  chunk.fog_pars_vertex = chunk.fog_pars_vertex.replace('varying float vFogDepth;', varyings)
  chunk.fog_pars_fragment = `${chunk.fog_pars_fragment.replace('varying float vFogDepth;', varyings)}\n#ifdef USE_FOG\n${AIR_GLSL}\n#endif\n`
  // a vector times the view rotation is the inverse rotation: from view space back to world directions
  chunk.fog_vertex += '\n#ifdef USE_FOG\n\tvFogRay = mvPosition.xyz * mat3(viewMatrix);\n#endif\n'
  chunk.fog_fragment = chunk.fog_fragment.replace('fogColor, fogFactor', 'airAt(vFogRay, fogColor), fogFactor')
  for (const shader of Object.values(THREE.ShaderLib)) if ('fogColor' in shader.uniforms) Object.assign(shader.uniforms, airUniforms)
}
tintFog()
// Materials in use keep the shader and the uniforms they started with, so an edit here in dev needs a new page.
import.meta.hot?.accept(() => {
  window.location.reload()
})
