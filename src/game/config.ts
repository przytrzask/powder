// World units are metres. Downhill is +z, x is across the slope.
// `length` and `width` are also the size of the drawn snow and the place of the finish, so every course has to fit them.
export const COURSE = {
  seed: 1,
  length: 1400,
  width: 90,
  // half-width of the skiable corridor; beyond this the forest is dense
  corridor: 34,
}

// The sim runs at a fixed rate whatever the display does, so the same input always gives the same run
// (and a recorded run replays exactly). Frames draw the skier blended between the last two steps.
export const LOOP = {
  dt: 1 / 120, // s per sim step, the rate the sim tests use
  // longest frame fed to the sim; a longer one (tab switch, GC pause) plays in slow motion instead of catching up
  maxFrame: 1 / 20,
  maxSteps: 8, // per frame, so a slow device never spirals into ever more catch-up steps
}

export const PHYS = {
  gravityAlongSlope: 4.4, // slope acceleration when pointing straight downhill
  gravity: 17, // vertical, while airborne (floaty on purpose)
  // Quadratic air drag. On the snow it sets the top speed: about 68 km/h standing, 90 tucked (`TOP_SPEED`).
  drag: 0.0106,
  tuckDrag: 0.0101,
  airDrag: 0.004, // while airborne
  tuckBoost: 2.5, // extra push of a tuck, when riding straight
  tuckTurnBoost: -0.4, // share of that push left in a full turn: below 0, turning in a tuck slows you down
  friction: 0.6,
  brake: 9,
  sideScrub: 1.5, // speed lost when carving across the fall line
  maxHeading: Math.PI * 0.48,
  // Turning gets slower with speed, so arcs get much wider: `turnRate` (rad/s) up to `turnSlowSpeed` (m/s), from there
  // evenly down to `turnRateFast` at `turnFastSpeed`.
  turnRate: 2.4,
  turnRateFast: 1.5,
  turnSlowSpeed: 7,
  turnFastSpeed: 25,
  tuckTurn: 0.6, // share of that rate left in a tuck
  turnEase: 0.18, // seconds a turn takes to build up in full, and to end
  headingReturn: 0, // no auto-straightening
  ollieVy: 7, // a quick tap on flat snow
  olliePop: 4, // extra for a fully loaded ollie (Space held, then released)
  rampVy: 12, // launch speed off a medium (1.3m) ramp; scales with sqrt(ramp height)
  // extra launch speed from a pop: hold Space on the ramp to load it, release to fire it
  rampPop: 5,
  popChargeRate: 2.4, // 1/s; ~0.4s of holding maxes the pop out
  latePopWindow: 0.12, // seconds after leaving the lip a pop still counts
  rampSpeedFactor: 0.12,
  spinRate: Math.PI * 3, // rad/s
  flipRate: Math.PI * 2.8,
  // when no rotation key is held, the body eases toward the nearest landable angle
  assistRate: Math.PI * 2.2,
  // fraction of the next rotation after which the assist completes it instead of easing back.
  // The first half-spin needs more commitment so a ~90° twist swings back as a shifty.
  firstSpinCommit: 0.6,
  spinCommit: 0.33,
  flipCommit: 0.33,
  shiftyMin: (55 * Math.PI) / 180,
  landSpinTolerance: (60 * Math.PI) / 180,
  landFlipTolerance: (75 * Math.PI) / 180,
  grabGrace: 0.1, // seconds after touchdown in which letting go of a grab still lands clean
  crashDuration: 1.6,
  crashSpeedFactor: 0.3,
  // after getting up you can't crash into things for a moment (the skier blinks)
  recoverDuration: 1.5,
  skierRadius: 0.45,
  maxSpeed: 30, // m/s, only a safety limit: drag keeps riders below it
}

/** As fast as it gets on the snow (m/s): straight down in a tuck, when drag eats up all the pull. */
export const TOP_SPEED = Math.sqrt((PHYS.gravityAlongSlope - PHYS.friction + PHYS.tuckBoost) / PHYS.tuckDrag)

export const SCORE = {
  per180: 100,
  perFlip: 400,
  corkBonus: 1.3,
  shifty: 150,
  grabPerSecond: 250,
  minGrab: 0.15,
  gate: 50,
  bankDelay: 2.5,
  // the multiplier is the number of kickers in the combo, up to this
  maxMultiplier: 8,
  // What a trick off flat snow (a hop) pays: the first since the last new kicker in full, then less and less.
  // After the last share hops pay nothing and don't keep the combo alive, however long or slowly you hop.
  hopShares: [1, 0.5, 0.25],
  finishBrake: 7, // auto-brake in the run-out after the finish line
  finishTimeout: 6, // results appear at the latest this long after crossing
  timeBonusPerSecond: 60, // for each second faster than the course's par
}

export const CAMERA = {
  // classic: near top-down, skier in the upper third, downhill = screen bottom
  classic: { offset: [0, 58, 24], lookAhead: 7, fov: 38, fog: [150, 400] },
  // chase: third person behind the skier, turns with the heading (not with spins/flips)
  chase: { back: 8, up: 3.6, lookAhead: 9, airLift: 0.85, fov: 62, fog: [45, 170], yawRate: 5 },
  blendRate: 2.5, // switching between modes, 1/s
} as const
