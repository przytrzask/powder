import { type Course, generateCourse } from './course'
import { slalomCourse } from './slalom'

/** The mountains to choose from. The first one is for new players, and for those who last played when there was just one. */
export type MapId = 'fall-line' | 'slalom'
export const MAPS = [
  { id: 'fall-line', label: 'Fall Line' },
  { id: 'slalom', label: 'Slalom' },
] as const satisfies readonly { id: MapId; label: string }[]

const BUILD: Record<MapId, () => Course> = { 'fall-line': () => generateCourse(), slalom: slalomCourse }
const built = new Map<MapId, Course>()

/** The course of a map, built when it is first asked for. */
export function courseOf(map: MapId) {
  const course = built.get(map) ?? BUILD[map]()
  built.set(map, course)
  return course
}
