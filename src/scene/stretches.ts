/**
 * `items` in groups of `length` metres of slope, and if asked of `width` metres across it, left and right of the middle
 * apart; each in its old order. A mesh is drawn whole or not at all, so what covers the whole course is drawn as one mesh
 * per group: those out of view, or out of the sun's shadow box, cost nothing.
 */
export function stretches<T extends { x: number; z: number }>(items: readonly T[], length: number, width = Number.POSITIVE_INFINITY) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = `${Math.floor(item.z / length)}:${width === Number.POSITIVE_INFINITY ? 0 : Math.floor(item.x / width)}`
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return [...groups.values()]
}
