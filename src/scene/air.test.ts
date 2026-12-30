import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { airUniforms, setAir, skySun } from './air'
import { THEMES } from './theme'

const RAD = Math.PI / 180

describe('fog', () => {
  const fogged = Object.values(THREE.ShaderLib).filter((s) => 'fogColor' in s.uniforms)

  it("takes its colour from the air in every one of three's materials", () => {
    expect(fogged.length).toBeGreaterThan(5)
    expect(THREE.ShaderChunk.fog_pars_fragment.match(/vec3 airAt\(/gu)).toHaveLength(1)
    expect(THREE.ShaderChunk.fog_fragment).toContain('mix( gl_FragColor.rgb, airAt(vFogRay, fogColor), fogFactor )')
    for (const pars of [THREE.ShaderChunk.fog_pars_vertex, THREE.ShaderChunk.fog_pars_fragment])
      expect(pars).toMatch(/centroid varying float vFogDepth;\s+centroid varying vec3 vFogRay;/u)
    expect(THREE.ShaderChunk.fog_vertex).toContain('vFogRay =')
    for (const s of fogged) expect(s.fragmentShader).toContain('#include <fog_fragment>')
  })

  it('changes colour in materials that are already in use', () => {
    // the renderer clones a shader's uniforms for each material
    const inUse = fogged.map((s) => THREE.UniformsUtils.clone(s.uniforms))
    for (const theme of [THEMES.sunset, THEMES.morning]) {
      setAir(theme)
      const { r, g, b } = new THREE.Color(theme.glow).convertLinearToSRGB()
      const sun = skySun(theme).setY(0).normalize()
      for (const uniforms of inUse) {
        expect(uniforms.airGlow?.value).toEqual(new Float32Array([r, g, b]))
        expect(uniforms.airSun?.value).toEqual(new Float32Array([sun.x, sun.z]))
      }
    }
    expect(inUse[0]?.airGlow?.value).toBe(airUniforms.airGlow.value)
  })
})

describe('the painted sun', () => {
  it.each(Object.entries(THEMES))('of %s stands ahead, on the side the light comes from, at its own height', (_name, theme) => {
    const sun = skySun(theme)
    expect(sun.length()).toBeCloseTo(1)
    expect(Math.asin(sun.y) / RAD).toBeCloseTo(theme.skySunHeight)
    expect(Math.abs(Math.atan2(sun.x, sun.z)) / RAD).toBeLessThanOrEqual(47.001)
    expect(Math.sign(sun.x)).toBe(Math.sign(theme.sunOffset[0]))
  })

  it('stays where the light is when that is near enough ahead', () => {
    const sun = skySun({ sunOffset: [-10, 30, 40], skySunHeight: 10 })
    expect(Math.atan2(sun.x, sun.z)).toBeCloseTo(Math.atan2(-10, 40))
  })
})
