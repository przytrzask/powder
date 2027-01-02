import { initAudio } from './audio'
import { type Course, generateCourse, playedCourse, setPlayedCourse } from './course'
import { type Flight, flightGround, planFlight } from './flight'
import { resetInput } from './input'
import { createClock, createPose, type FixedClock, lerpPose, type Pose, poseOf } from './loop'
import { courseOf, type MapId } from './maps'
import { createRecording, type Recording } from './replay'
import { createSim, type Sim, type SimEvent } from './sim'
import { canSendPhase, sendPhase, useGame } from './store'
import { terrainHeight } from './terrain'

type Runtime = {
  sim: Sim
  /** fixed-step bookkeeping; `clock.alpha` is how far this frame sits between `prev` and the sim */
  clock: FixedClock
  /** the skier at the step before the latest one */
  prev: Pose
  /** the skier as drawn this frame: `prev` blended towards the sim by `clock.alpha` (see `drawPose`) */
  pose: Pose
  /** every step's input since the run started, for replays */
  recording: Recording
  /** the jump being drawn */
  flight: Flight | null
  /** `Pose.ground` of the latest step */
  ground: number
  takeoff: number
  landing: number
}

// the map played last time; the first one is there already
if (useGame.getState().map !== 'fall-line') setPlayedCourse(courseOf(useGame.getState().map))

/** Mutable per-frame state lives outside React; components read it in useFrame. */
export const runtime: Runtime = {
  sim: createSim(playedCourse()),
  clock: createClock(),
  prev: createPose(),
  pose: createPose(),
  recording: createRecording(playedCourse()),
  flight: null,
  ground: terrainHeight(0, 0),
  // one-shot animation cues set by GameLoop on sim events, consumed by Skier.tsx
  takeoff: 0, // left the snow: legs snap straight, arms swing up
  landing: 0, // touched down: knees soak it up
}

const current = createPose()
/** Updates `runtime.pose` for this frame (GameLoop calls it once per frame, after stepping). */
export function drawPose() {
  return lerpPose(runtime.prev, poseOf(runtime.sim.skier, runtime.ground, current), runtime.clock.alpha, runtime.pose)
}

/** After every sim step: works out what the skier is drawn over. */
export function trackGround(events: SimEvent[]) {
  const { sim } = runtime
  const { x, z, airborne, airTime } = sim.skier
  if (!airborne) {
    runtime.flight = null
    runtime.ground = terrainHeight(x, z)
    return
  }
  // a late pop flies on from there, higher
  if (!runtime.flight || events.some((e) => e.type === 'pop'))
    runtime.flight = planFlight(sim, runtime.flight ? flightGround(runtime.flight, airTime) : terrainHeight(x, z))
  runtime.ground = flightGround(runtime.flight, airTime)
}

/** Puts a fresh skier at the start of the course being played. */
function resetRun() {
  const course = playedCourse()
  runtime.sim = createSim(course)
  runtime.clock = createClock()
  trackGround([])
  poseOf(runtime.sim.skier, runtime.ground, runtime.prev)
  poseOf(runtime.sim.skier, runtime.ground, runtime.pose)
  runtime.recording = createRecording(course)
  runtime.takeoff = runtime.landing = 0
}

/** Changes the course, on the screens before and after a run only: during one (paused or not) it does nothing. */
export function switchCourse(course: Course) {
  const { phase } = useGame.getState()
  if (phase === 'playing' || phase === 'paused') return
  setPlayedCourse(course)
  resetRun()
}

let chosen: { map: MapId; timer: ReturnType<typeof setTimeout> } | null = null

function playChosen() {
  if (!chosen) return
  clearTimeout(chosen.timer)
  const { map } = chosen
  chosen = null
  if (playedCourse().scoreKey !== courseOf(map).scoreKey) switchCourse(courseOf(map))
}

/**
 * Picks a map, for this and later visits. Like `switchCourse`, not during a run. The new slope comes a moment later, as
 * building it stops everything for a few frames (a second on a slow device): this way the choice shows first.
 */
export function chooseMap(map: MapId) {
  const { phase, setMap } = useGame.getState()
  if (phase === 'playing' || phase === 'paused') return
  setMap(map)
  if (chosen) clearTimeout(chosen.timer)
  chosen = { map, timer: setTimeout(playChosen, 50) }
}

/** New run from the menu, the pause screen or the results; does nothing mid-run. */
export function startRun() {
  if (!canSendPhase({ type: 'START' })) return
  playChosen()
  initAudio()
  resetInput()
  resetRun()
  useGame.getState().newGame()
  sendPhase({ type: 'START' })
}

/** Dev: download the current (or last) run so it can be checked in under src/game/replays/ and replayed as a test. */
function saveRun(name = `run-${new Date().toISOString().replaceAll(/[:.]/gu, '-')}`) {
  const blob = new Blob([JSON.stringify(runtime.recording)], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = `${name}.json`
  link.click()
  URL.revokeObjectURL(link.href)
  return `${runtime.recording.inputs.length} steps saved as ${link.download}`
}

// Dev-only handle for poking at the sim from the console / test scripts:
// `__powder.sim`, `__powder.recording`, `__powder.saveRun('crash-on-kicker')`, and between runs `__powder.playSeed(2)`.
if (import.meta.env.DEV) {
  const handle = Object.defineProperties(
    {
      runtime,
      saveRun,
      playSeed: (seed: number) => {
        switchCourse(generateCourse(seed))
      },
    },
    {
      sim: { get: () => runtime.sim, enumerable: true },
      recording: { get: () => runtime.recording, enumerable: true },
    },
  )
  Object.assign(window, { __powder: handle })
}
