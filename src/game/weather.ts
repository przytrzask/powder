/** Share of runs on which it snows: seen within a few runs, and still special. */
export const SNOW_CHANCE = 1 / 3

let forced: boolean | null = null

/** Dev: every run from now on has snow (`true`) or none (`false`); `null` leaves it to chance again. */
export function forceSnow(snow: boolean | null) {
  forced = snow
}

/**
 * Whether it snows on the run that starts now. Looks only: the course and the sim never see it, and it draws from
 * `Math.random`, never from the course's seeded numbers, so a recorded run replays the same either way.
 */
export const rollSnow = (random: () => number = Math.random) => forced ?? random() < SNOW_CHANCE
