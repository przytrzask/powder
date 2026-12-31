import { create } from 'zustand'

import { type TimeOfDay, useGame } from '../game/store'

/**
 * Every colour and light the scene draws with, except the skiers, the rainbow stripes, the finish banner and the
 * white of falling snow.
 */
export type Theme = {
  snow: string
  /** the far edge of the view and the fog, both warmer (`glow`) towards the sun, so distance melts into the sky */
  horizon: string
  /** the sky overhead, sky and fog around the sun, the mountains near to far, and how high the sun is painted (degrees) */
  skyTop: string
  glow: string
  mountains: [string, string, string]
  skySunHeight: number
  sun: string
  /** not for the snow, whose brightness in the sun is fixed (snowMaterial.ts) */
  sunIntensity: number
  /** from the point looked at towards the sun; downhill is +z, screen left in chase is +x */
  sunOffset: [x: number, y: number, z: number]
  /** what lights the shade: from above, from below (not the snow), how strongly */
  skyLight: string
  groundLight: string
  skyLightIntensity: number
  /** how dark cast shadows are (1 = full) and how blurred their edges */
  shadowIntensity: number
  shadowRadius: number
  /** four tiers, bottom to top */
  trees: [string, string, string, string]
  trunk: string
  rock: string
  rockSnow: string
  /** soft mark on the snow under trees and rocks */
  contact: string
  /** a kicker: the surface, the dark edge and arrows on it, the packed snow at its sides */
  deck: string
  deckRim: string
  deckBank: string
  /** by `Gate['color']` */
  gates: { red: string; second: string }
  /** gate and run-in flag poles */
  pole: string
  /** run-in pennants by kicker size */
  runIn: { small: string; medium: string; big: string }
  lift: { pole: string; arm: string; head: string; cable: string; chair: string }
  /** the groove, and the shaded edge that shows falling snow against the piste in classic */
  track: string
  /** flying snow */
  spray: string
}

/** Colours of things that aren't drawn yet, for pines (#25) and carved tracks. */
type Upcoming = {
  treeSnow: string
  trackEdge: string
}

const RUN_IN = { small: '#3fae4f', medium: '#2f6fdb', big: '#23262d' }
const LIFT_HEAD = '#f2c230'

const sunset: Theme & Upcoming = {
  snow: '#fff0e6',
  horizon: '#efb5a4',
  skyTop: '#4d4a9e',
  glow: '#ffc894',
  mountains: ['#8a6f9f', '#ad86a5', '#d09ea6'],
  skySunHeight: 8.5,
  sun: '#ffb074',
  sunIntensity: 3.6,
  // any less downhill and a tree's shadow lies across the run-in of the second kicker
  sunOffset: [53, 31, 22],
  skyLight: '#9b9ee0',
  groundLight: '#5a5090',
  skyLightIntensity: 1.7,
  shadowIntensity: 0.72,
  shadowRadius: 7,
  // light enough for the dark skier to show in front of them
  trees: ['#36596c', '#3a6075', '#437083', '#4e7d90'],
  treeSnow: '#f3dde0',
  trunk: '#3a2a35',
  rock: '#605374',
  rockSnow: '#f5d8c8',
  contact: '#6a5f9c',
  deck: '#ffd694',
  deckRim: '#3e3254',
  deckBank: '#d2cfe6',
  gates: { red: '#de1a4d', second: '#1a5f9f' },
  pole: '#2b2440',
  runIn: RUN_IN,
  lift: { pole: '#2b2440', arm: '#2b2440', head: LIFT_HEAD, cable: '#2b2440', chair: '#4a4063' },
  track: '#9a8fc4',
  trackEdge: '#fff3e6',
  spray: '#fbeef2',
}

const morning: Theme & Upcoming = {
  snow: '#fbfdff',
  horizon: '#bad8f2',
  skyTop: '#2b78cc',
  glow: '#fff3ea',
  mountains: ['#7fa6cf', '#98bade', '#abcbe9'],
  skySunHeight: 14,
  sun: '#fff0d2',
  sunIntensity: 3.1,
  sunOffset: [46, 31, -30],
  skyLight: '#a8cef5',
  groundLight: '#4b73ad',
  skyLightIntensity: 1.6,
  shadowIntensity: 1,
  shadowRadius: 4,
  trees: ['#17503c', '#1b5e46', '#226b50', '#2b795b'],
  treeSnow: '#f2f8ff',
  trunk: '#4a3226',
  rock: '#6e6761',
  rockSnow: '#eaf3fc',
  contact: '#5a7ba8',
  deck: '#a9cdf0',
  deckRim: '#33425a',
  deckBank: '#d6e3f2',
  gates: { red: '#d61f3c', second: '#1d5fd6' },
  pole: '#22262e',
  runIn: RUN_IN,
  lift: { pole: '#22262e', arm: '#22262e', head: LIFT_HEAD, cable: '#22262e', chair: '#6f5a5e' },
  track: '#7fa3d2',
  trackEdge: '#ffffff',
  spray: '#f3f8ff',
}

export const THEMES = { sunset, morning } satisfies Record<TimeOfDay, Theme>

/** The theme being drawn: the one of the chosen time of day. Read it with this hook, so the scene follows when it changes. */
export const useTheme = create<Theme>(() => THEMES[useGame.getState().timeOfDay])

export function setTheme(theme: Theme) {
  useTheme.setState(theme, true)
}

useGame.subscribe(({ timeOfDay }, previous) => {
  if (timeOfDay !== previous.timeOfDay) setTheme(THEMES[timeOfDay])
})
