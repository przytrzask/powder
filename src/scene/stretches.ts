/**
 * `items` in groups of `length` metres of slope, each in its old order. A mesh is drawn whole or not at all, so what
 * covers the whole course is drawn as one mesh per stretch: those out of view, or out of the sun's shadow box, cost nothing.
 */
export function stretches<T extends { z: number }>(items: readonly T[], length: number) {
  const groups = new Map<number, T[]>()
  for (const item of items) {
    const key = Math.floor(item.z / length)
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return [...groups.values()]
}
