import type * as THREE from 'three'

/**
 * How the snow is shaded, instead of three's plain lambert: everything between one colour in the sun and one in the
 * shade, both taken from the scene's own lights, so a theme needs nothing extra. Uses the `relief` of snowMesh.ts.
 */
const vertexPars = /* glsl */ `
attribute float relief;
varying float vRelief;
#include <common>`

const fragmentPars = /* glsl */ `
varying float vRelief;
#include <common>`

// `snowSun` is 1 on level snow whatever the sun's height; the wrap lets light reach a little around a bump.
const lightPars = /* glsl */ `
#include <lights_lambert_pars_fragment>
float snowSun = 0.0;
float snowOpen = 0.0;
void RE_Direct_Snow(const in IncidentLight light, const in vec3 position, const in vec3 facing, const in vec3 viewDir, const in vec3 coatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  const float WRAP = 0.18;
  snowSun = max((dot(facing, light.direction) + WRAP) / (dot(viewMatrix[1].xyz, light.direction) + WRAP), 0.0);
  snowOpen = light.color.g / directionalLights[0].color.g; // 0 in a cast shadow
}
#undef RE_Direct
#define RE_Direct RE_Direct_Snow`

const outgoingLight = /* glsl */ `
vec3 sunColor = directionalLights[0].color;
vec3 snowLit = 1.3 * mix(sunColor / max(sunColor.r, max(sunColor.g, sunColor.b)), vec3(1.0), 0.68);
vec3 snowShade = 0.56 * hemisphereLights[0].skyColor * (0.8 + 0.2 * dot(normal, viewMatrix[1].xyz));
// steepest around level snow (1), so that gentle bumps get a bright and a dark side
float inSun = (0.16 + 0.84 * smoothstep(0.42, 1.45, snowSun)) * snowOpen;
vec3 outgoingLight = diffuseColor.rgb * mix(snowShade, snowLit, inSun);
// hollows a little bluer, so bumps show from straight above too; a faint bright edge along crests
outgoingLight *= mix(vec3(1.0), vec3(0.91, 0.945, 0.985), smoothstep(-0.12, 0.42, -vRelief));
float edge = pow(1.0 - max(dot(normal, normalize(vViewPosition)), 0.0), 3.0);
outgoingLight += 0.1 * sunColor / max(sunColor.r, 1e-3) * edge * smoothstep(0.05, 0.5, vRelief) * inSun;`

/** Swaps one piece of three's shader, and says so if an update of three has moved it. */
function swap(shader: string, from: string, to: string) {
  if (!shader.includes(from)) throw new Error(`The snow shader can't find "${from}" in three's lambert shader`)
  return shader.replace(from, to)
}

/** `onBeforeCompile` of the snow's lambert material. */
export function shadeSnow(shader: Pick<THREE.WebGLProgramParametersWithUniforms, 'vertexShader' | 'fragmentShader'>) {
  shader.vertexShader = swap(shader.vertexShader, '#include <common>', vertexPars)
  shader.vertexShader = swap(shader.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvRelief = relief;')
  shader.fragmentShader = swap(shader.fragmentShader, '#include <common>', fragmentPars)
  shader.fragmentShader = swap(shader.fragmentShader, '#include <lights_lambert_pars_fragment>', lightPars)
  shader.fragmentShader = swap(
    shader.fragmentShader,
    'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
    outgoingLight,
  )
}
