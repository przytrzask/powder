# POWDER — MVP spec

A top-down freestyle ski game in 3D (inspired by https://x.com/almonk/status/2102444573016699297).

## Tech

- Vite + React + TypeScript
- three.js via React Three Fiber (+ drei), zustand for UI state
- All art is procedural low-poly geometry built in code, except the skiers: low-poly models built by Blender scripts (`art/skier*.py` → `public/models/*.glb`, shared rig in `art/lowpoly.py`), one mesh per animated part (pelvis, torso, head, and left/right thigh, shin, boot, upper arm, forearm, ski, pole), flat vertex colours, at most 10,000 triangles per skier (left and right parts counted separately; checked by `src/scene/skierModels.test.ts`); poses place the pelvis, feet, hands and head, and `src/scene/skierRig.ts` works out the knees and elbows
- Audio: short samples synthesized at startup with Web Audio (swappable for real .wav files later)

## Look

- Camera modes (C / title & pause screens, remembered in localStorage):
  - Classic: near top-down with slight tilt, narrow FOV; skier in upper third of screen, downhill = screen bottom
  - Chase: third person behind the skier, follows the heading (not spins/flips) and the arc of a jump, under a sky with mountains; fog hides the map edge; ←/→ stay screen-relative, ↑/↓ swap (see Controls)
- Snow with mogul bumps under a low sun, with long soft shadows. It has its own shading (`src/scene/snowMaterial.ts`): in the sun it is bright and slightly warm, never pure white; its shade takes the colour of the sky and stays light enough for dark rocks and trees to stand out in it. The change between the two is steepest around level snow, so gentle bumps show, hollows are slightly bluer and crests have a faint bright edge. Both colours come from the scene's lights, so the snow follows the theme: the sun gives its colour and direction, the sky light its colour and strength. How strong the sun is and what light comes from below only change other things
- Each kicker stands on a level pad that blends into the bumps around it, so it sits in the snow and the skier rides on its deck
- All scene colours and lights come from one theme (`src/scene/theme.ts`), except the skiers, the rainbow stripes, the finish banner and the white of falling snow. There is one per time of day, and it changes only the looks: the same inputs give the same run and score in both. In `pnpm dev`, `__powderTheme('morning')` in the browser console switches in the middle of a run
- Time of day (title screen, remembered in localStorage; new players and those without a usable saved value get Sunset):
  - Sunset: a peach sun low to the side, violet shade, a purple sky that turns apricot at the horizon, a blue forest light enough for the darkest skier to show in front of it. Trees shade about 6% of the piste, and their shadows stay off the kickers' run-ins but for the tips
  - Morning: a pale yellow sun, blue shade, a clear blue sky, a green forest
- Sky (`src/scene/Sky.tsx`, chase only: classic never sees it): a gradient from the horizon to the sky colour, a sun with a glow, a few flat clouds, and three rings of faceted peaks about 3–5°, 5–9° and 7–12° high, near to far. They are about 40% lower straight downhill, where the next gates appear, and fade into the horizon at their feet. The sun is painted lower and further ahead than the light is (at most 47° to the side), or the camera would rarely see it
- Fog takes the horizon's colour and warms towards the sun, the same for every object (`src/scene/air.ts` changes three's fog shader), and the snow runs on flat past the map as far as fog lets anyone see. So snow, fog, mountains and sky meet without a line. Fog is mixed after tone mapping, in screen colours, and the sky is written the same way
- Snowfall (`src/scene/Snowfall.tsx`) on one run in three. Chance decides at every start, restarts included, and it stays that way until the next one. Only the looks change: fog and view distance stay the same, and so does the run
  - 10,000 flakes in one draw call, falling and drifting with the wind through the air round the camera, none closer than 4.5 m. In the middle of the screen, where the line ahead is, only 12% are drawn
  - Chase: white, 2–9 px wide; they show best against the sky and the forest. Classic: 4–6 px, with one side shaded in the colour of the ski tracks, or they would vanish over the bright snow
  - Holds still while paused, keeps falling behind the results; the title screen has none. With reduced motion set in the system, flakes fall at about a third of the speed
  - In `pnpm dev`, `__powderSnow(true)` in the browser console makes it snow now and on every later run, `false` keeps it dry, `null` leaves it to chance again
- Chairlift (`src/scene/lift.ts`, it doesn't move): chairs with a seat, a back and a bar, in a pale, muted colour close to the sky and the snow, lit from above on every side, so that gates and kickers draw the eye first; bright red is kept for what you play with. A yellow pad with a dark band stands round the foot of each pole, as thick as the circle you hit. The cables run from pole to pole over the wheels' underside, so the lift follows the slope's rolls
- Low-poly pines in four shapes (`src/scene/pine.ts`): four or five ragged, drooping tiers with darker undersides, snow on about a third of the boughs. Snow stops short of the tips, so the outline stays dark against white ground, and the needles stay most of what shows from every side and from above. Each tree has its own shape, small lean and slightly different green, fixed by the turn the course gives it, without drawing new random numbers from the course. Every shape is 5 m high at scale 1, as high as what you hit, and reaches at most 1.5 m, the room that gates are kept clear of
- All pines share one geometry: the shapes are morph targets, so one draw call shows any mix of them. The largest shape sets the cost of each tree, 165 triangles. Within 4 m of the camera a tree is drawn without its undersides, which would fill the picture when the chase camera passes through it
- Gates: a flag at each end of the line that scores, hung away from the opening. Each is a small tent, 1.45 m wide, in the gate's colour with a white band across, closed at its ends, so it is broad from above, from behind and from the side. Its pole stands in a small heap of snow. Cloth and heap are lit from above on every side, or the one facing the skier would be nearly black at sunset
- Nothing marks the way to a kicker or its size: as in a snowpark, the kicker itself is what you look for
- Only what is in view is drawn, and only what is near enough to throw a shadow there is drawn into the shadows: snow goes in stretches of about 100 m of slope (`snowPieces` in `src/scene/snowMesh.ts`), trees in pieces of 50 m by 35 m across (`src/scene/Obstacles.tsx`), rocks in 250 m. What has few triangles but many pieces is one mesh for the whole course: all gates, the lift's poles with its chairs, its cables. A run starts with about 100 draw calls in chase, shadows and skier included. At 1280×800 a frame has at most about 0.67 million triangles, in hard turns in chase (`src/scene/theme.test.tsx` checks a straight run without the skier, which has fewer)
- Dark faceted boulders in three shapes, equally high and about equally wide, with snow on at most a fifth of their top, so they stand out from the snow they lie in: at least 3:1 in typical contrast, in both cameras
- Kickers: a coloured deck with a dark rim along both sides and the lip and arrows that point over it, all painted in the slope that is ridden; packed snow at the sides, rainbow stripes under the lip
- A soft dark mark on the snow under trees and rocks, made of the drawn snow's own triangles
- Finish: a checkered strip on the snow where the clock stops, under an upright checkered banner with a red FINISH sign facing uphill. Fog doesn't fade the banner, so the chase camera sees it from well over 100 m
- Carved ski tracks left behind the skier
- Skier motion: freeride carry (knees soft, elbows bent, hands forward, poles trailing low); carves with the outside leg long, the inside knee bent, both skis edged on the snow and the shoulders kept down the fall line, inside pole plant at the start of each turn; the head looks into turns and spins ahead of the shoulders; plain flips pull into a tuck and open up to land; each grab is its own pose, folding down to the skis with a bent elbow and the hand on the ski
- Corks (a flip with a spin, backwards or forwards) are drawn as one turn around a leaning axis, not as a flip with a spin added (`src/scene/airTurn.ts`). This only changes the drawing: physics, scoring and the camera don't know about it, and plain spins, flips and shifties are drawn just as the physics turns them
  - The axis stays put in the world, 52° from vertical, so the skier lies over by 104° at most and the head doesn't pass straight under the feet. It is chosen in the first quarter of each flip: a spin that starts later only turns the body about itself, so that flip still goes straight over. The lean counts as part of the spin, so a Cork 720 turns twice in all. A brush of the second key that the physics takes back, too short even for a shifty, leaves a plain flip or spin
  - While a key is held the skier turns with the physics. Once it is let go, the rest of that turn slows down and glides until about 0.16 s before touchdown, instead of finishing early at a fixed speed. It never starts slower to save some for later, as the skier would then have to speed up
  - At touchdown the body is always turned as the physics has it. What a flip lands short of level is eased in over the last 0.4 s; a flip that starts too late to come round is drawn as the physics turns it
  - The body folds at the hips with the knees softly bent and the skis crossed, left over right, one hand low and the other arm out, the head turned into the spin. In a grab the free ski crosses over the held one. Between the two dips of a double it stays folded, and it opens up to land
- The skier follows the snow. This only changes the drawing: the physics treats the slope as flat, so the same inputs give the same run
  - Skis lie along the snow as drawn, or the kicker's deck, each at its own height but nearly parallel. They are stiff: both bend alike and smoothly, by a quarter of the snow's curve, and never more than 6 cm up (in a hollow) or 3 cm down (over a crest) at the tips (Glasses' longer skis: 6.2 cm). Where the snow curves more, a ski stands on its high points and bridges the hollow, so there can be a gap under the boot for a moment, but it doesn't sink in. A hard carve or a landing bows the skis by up to 2.5 cm more, within the same limit; in the air they are straight. Off a crest or a lip their ends stand free
  - The body leans with 60% of a slope and stays nearly upright across it, with the uphill knee bent. The knees soak up bumps: small ones hardly move the hips, those higher than the legs can take only in part
  - A jump is one arc from where it leaves the snow to where and when the physics lands it, not a copy of the bumps below (`src/game/flight.ts` plays the physics ahead to find the end). It is drawn higher where it would cut into a crest, or into a rock or tree that the physics clears. In the air the skis level out, then turn to the slope they land on. Up to 10 cm of snow on the way is left to the knees, which lift the skis over it. Landing a flip short of level, landing on top of a kicker or still holding a grab at touchdown dips the skis into the snow for a moment
  - In a crash the body and the loose gear lie along the slope
- HUD: dark glass card top-right — YOUR RUN timer, distance (m), speed (km/h), style (pts)
- Trick, combo and air messages lie straight on the scene, with a soft white glow round the letters so they read on snow, forest and skier

## Controls (desktop keyboard only)

| Key                      | On ground         | In air             |
| ------------------------ | ----------------- | ------------------ |
| ← / →                    | turn              | spin               |
| ↑ in Classic, ↓ in Chase | brake (slow down) | flip (backflip)    |
| ↓ in Classic, ↑ in Chase | tuck (speed up)   | flip (frontflip)   |
| Space                    | jump              | —                  |
| Shift                    | —                 | Safety grab (hold) |
| X                        | —                 | Mute grab (hold)   |
| Z                        | —                 | Tail grab (hold)   |
| Enter                    | start / restart   |                    |
| C                        | switch camera     |                    |
| Esc                      | pause             |                    |

The arrows follow the camera (`ARROWS` in `src/game/input.ts`). In Chase you stand behind the skier, so ↑ is away from you (tuck, frontflip) and ↓ towards you (brake, backflip), on the snow and in the air alike: tucking into a kicker goes into a frontflip in both cameras. ←/→ steer towards that side of the screen. A key's meaning is settled when it goes down and kept until it is let go, so switching cameras never turns a held turn, spin or flip round. Recordings store the meaning (`Input`), not the key. The controls legend on the title screen shows the chosen camera's keys.

In menus, Tab moves between buttons and Space or Enter presses the focused one. Enter starts a run on the title and results screens when no button is focused; picking an option with the mouse doesn't focus it. When the window is shorter than a menu's card, the card scrolls: wheel, touch, arrow keys, Space (when no button is focused), or Tab to a button.

Losing window focus or hiding the tab pauses a run; coming back leaves it paused until the player resumes.

(Grab is Shift, not Cmd: macOS suppresses keyup events while Cmd is held, and Cmd combos hit browser shortcuts.)

## Rules

- Two maps, both 1400 m downhill from start → finish line, chosen on the title and results screens:
  - **Fall Line**: seeded (`generateCourse`), a straight piste 68 m wide with 14 kickers and 12 gates. Par time 117 s
  - **Slalom** (`src/game/slalom.ts`): drawn by hand, a piste that winds left and right in nine bends, up to 56° off straight down, while the slope still falls straight down. About 1600 m along its middle, par time 140 s. Nobody gets down without steering, and nobody has to brake
    - 21–35 m wide straight across the slope, narrowest in the tight bends (12 m across the way it runs there), and as wide as Fall Line in the finish area. The forest follows its edges, with a dense first row; the snow is banked up outside bends (drawn only). Trees and rocks on the piste are few
    - At 755 m it forks for 200 m: the short line is narrow and straight with a small kicker, the long way a wide bend with a gate
    - Six kickers, all on straights with room to land: small at 50, 312 and 795 m, a medium and a big one side by side at 645 m, a big one before the finish. Ten gates, most on the inside of a bend's widest point
    - The lift crosses over the piste; its poles stand in the forest, and in the finish area
- A course (`Course` in `src/game/course.ts`) holds its piste edges, obstacles, kickers, gates, par time and the key of its best score. `switchCourse` (`src/game/runtime.ts`) changes it between runs, scenery included, without a reload. In `pnpm dev`, `__powder.playSeed(2)` in the browser console plays another seed, on the title and results screens
- The clock stops at the line; the skier brakes to a stop in the run-out, and any trick still in the air counts before results show
- **Speed is earned.** Air drag sets the top speed, about 68 km/h standing and 90 in a tuck, and the last stretch of it takes time: a tuck from the start is at about 74 km/h after 4 s and close to 90 after 10. All numbers are in `PHYS` in `src/game/config.ts`; its speed cap is only a safety limit
  - Turning at speed takes a much wider arc: about 2 m in radius at 20 km/h, 10 at 68 standing, 28 at 90 in a tuck. Turns build up and end over 0.18 s. A tuck gives its extra push only when riding straight; in a full turn it slows the skier a little
  - Crossing the slope costs speed, as less of it pulls the skier on
  - In the air drag is lower than on the snow, so jumps are as long as their speed makes them
- Kickers in three sizes (0.8 / 1.3 / 2.2 m) — air time grows with height. Space on a kicker pops (stronger near the lip, small grace window just after); Space elsewhere is a small ollie
- Tricks: spins (per 180°), flips (per 360°), Corks (backflip + spin) and Mistys (frontflip + spin; the same points as a Cork), shifty (~90° twist and back, no spin), grabs (per held time; Safety, Mute and Tail Grab, named after the one held longest, Mute worth the most), Big Air (over 0.9 s of air with nothing else, a few points). Must land with skis roughly aligned with travel direction, upright, and not grabbing — otherwise it's a crash. A grab still held at touchdown has 0.1 s to be let go: the trick then counts as it was at touchdown, otherwise (or on taking off again still holding) it's a "Didn't let go" crash
- Clean landings add tricks to a **combo pot**, which banks into Style after ~2.5 s of clean riding. The pot is the tricks' points times the multiplier: the number of kickers in the combo, at least ×1 and at most ×8
- **Each kicker counts once per run**: its first jump uses it up, however it ends; landed with a trick, it pays in full and raises the multiplier. Later jumps off the same kicker pay nothing
- **Hops** (tricks off flat snow) don't raise the multiplier, and fade: the first pays in full, the second half, the third a quarter, further ones nothing. Landing a trick off a new kicker makes hops fresh again; banking or crashing doesn't. The bank timer waits during a jump, but a jump without a paying trick doesn't keep the combo alive: its air time counts as clean riding on landing. So hops link kickers, but hopping alone never adds up to a run, standing still included. The landing message says when a hop pays less or nothing
- **Crash** (hit tree/rock/lift pole, or bad landing): lose the unbanked pot, tumble briefly, speed cut heavily → next trick is harder. The skier gets up facing along the piste. Trees, rocks and lift poles block only as high as they are drawn: skis above the top of a rock clear it, bumps in the snow included
- Passing between gate flags: small style bonus. No tree, rock or lift pole stands in a gate, in the 15 m before it or in the 10 m after it. Nor in the landing straight off a kicker, for the longest jump at top speed and 12 m more
- Finish: final score = style + time bonus (60 points for every second faster than the map's par time)

## Screens

- Title: POWDER, New game button, map picker (remembered in localStorage; new players and those without a usable saved value get Fall Line), skier picker (one per model in `public/models`, remembered in localStorage), camera picker, time of day picker, controls legend
- In run: HUD, trick/combo popup, pause overlay
- Results: time, style, time bonus, total, best (localStorage, per course and version of the scoring rules), New game, map picker

## After MVP (not now)

Yeti, NPC skiers/snowboarders/dogs, moving chairlift, mobile/touch, endless mode.
