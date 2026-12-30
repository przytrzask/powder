import * as THREE from 'three'
import { expect, it } from 'vitest'

import './air'
import { shadeSnow } from './snowMaterial'

const { lambert } = THREE.ShaderLib
const shaded = () => {
  const shader = { vertexShader: lambert.vertexShader, fragmentShader: lambert.fragmentShader }
  shadeSnow(shader)
  return shader
}

it("puts its own light into three's lambert shader, and leaves shadows and fog to three", () => {
  const { vertexShader, fragmentShader } = shaded()
  expect(vertexShader).toContain('vRelief = relief;')
  // the snow's sunlight has to be defined after lambert's, or lambert's would win
  expect(fragmentShader.indexOf('#define RE_Direct RE_Direct_Snow')).toBeGreaterThan(
    fragmentShader.indexOf('#include <lights_lambert_pars_fragment>'),
  )
  expect(fragmentShader.match(/vec3 outgoingLight =/gu)).toHaveLength(1)
  for (const chunk of ['shadowmap_pars_fragment', 'lights_fragment_begin', 'tonemapping_fragment', 'fog_fragment'])
    expect(fragmentShader).toContain(`#include <${chunk}>`)
})

it('uses names that three still has', () => {
  expect(THREE.ShaderChunk.lights_lambert_pars_fragment).toContain('#define RE_Direct\t')
  expect(THREE.ShaderChunk.lights_pars_begin).toContain('uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];')
  expect(THREE.ShaderChunk.lights_pars_begin).toContain('uniform HemisphereLight hemisphereLights[ NUM_HEMI_LIGHTS ];')
  expect(THREE.ShaderChunk.lights_fragment_begin).toContain('directLight.color *= ( directLight.visible && receiveShadow )')
})

it("fails loudly when three's shader no longer has what it replaces", () => {
  expect(() => {
    shadeSnow({ vertexShader: lambert.vertexShader, fragmentShader: 'void main() {}' })
  }).toThrow(/can't find/u)
})
