# POWDER character reference

## Coordinates

Game units (metres before the in-game ×1.7), **y up, +z forward** (the direction the skier faces and travels), **feet at the origin**, x = the skier's left/right. `Part` converts to Blender axes itself, so write everything in game coordinates.

## Part API (`art/lowpoly.py`)

```python
p = Part()
p.box(center, size, color, top=(1, 1), rot=(0, 0, 0))   # top = x/z scale of the upper face (taper)
p.cyl(center, radius, height, color, segments=6, radius_top=None, scale=(1, 1, 1), rot=(0, 0, 0))  # upright along y
p.sphere(center, radius, color, segments=8, rings=6, scale=(1, 1, 1), cut=(point, normal), cuts=(), deform=None)  # cut drops geometry behind the plane; then call p.close(color)
p.loft([(y, half_w, half_d, x, z), ...], color, segments=8, power=2.0)  # rounded tube through rings; power 2 ellipse, higher boxier; color may be f(ring, segment, face centre)
p.sweep(points, [(width, height), ...], color, up=(0, 1, 0))  # strap, zip or seam along a path

return p.mesh('Torso', shift=(0, -WAIST_Y, 0))              # build_torso(): jacket, hood, backpack; pivots at the waist
return p.mesh('Head', shift=(0, -NECK_Y, 0))                # build_head(): face, neck and headgear; pivots at the neck

# finished parts: pass colours (s is the side, -1 or 1)
lowpoly.boot(s, shell, shade, dark, tread, buckle, sole=None, heel=None)
lowpoly.shin(s, pants, hem, panel=None)
lowpoly.thigh(s, pants, panel=None, details=None)   # details(p, x) adds pockets
lowpoly.pelvis(pants)
lowpoly.upper_arm(sleeve, seam=None, puff=0)                     # seam + puff: quilted sleeve
lowpoly.forearm(sleeve, cuff, glove, panel, strap, seam=None, puff=0)
lowpoly.pole(shaft, grip, basket, tip)
lowpoly.ski(base, side, top, binding, heel_accent=None, shovel=0.007)  # top(z, k) -> colour; shovel: extra tip width

# shapes to add to your torso or head
lowpoly.JACKET_RINGS, JACKET_POWER, jacket_z(x, y)               # jacket body for p.loft, and its front surface for trims
lowpoly.quilted(rings, seams, puff)                              # rings of a quilted loft
lowpoly.shoulders(p, color, grow=0), collar(p, color, lining)
lowpoly.head_shape(p, color), helmet(p, shell, trim, vent, size, edge), goggles(p, frame, lens, shine, strap, size)

lowpoly.build_character('skier-<name>', boot=..., shin=..., thigh=..., pelvis=..., torso=build_torso, head=build_head,
                        upper_arm=lambda: ..., forearm=lambda: ..., pole=lambda: ..., ski=lambda: ...)
```

Write all of these in absolute game coordinates (feet at the origin); `shift` re-origins each part at its joint, so the table below still applies. Joints: `ANKLE_Y = 0.2` (hidden in the boot by the pants cuff), `KNEE_Y = 0.47`, `HIP_Y = 0.76`, `WAIST_Y = 0.8`, `NECK_Y = 1.44`. The shared legs are round at the knee and hip, so they stay closed when they fold. The head turns on its own: anything on it (helmet, goggles, beard, neck tube) goes in `build_head()`, the collar and hood in `build_torso()`.

Colours are `'#rrggbb'` strings, or a function of the face for `loft` and `sphere`.

## Body landmarks (keep new pieces within these)

| Region | y range | Notes |
|---|---|---|
| Ski top | 0.065 | boot sole starts here |
| Boots | 0.065 – 0.34 | per foot at x = ±0.16, z ≈ −0.12 … 0.18 |
| Pants cuff | 0.255 – 0.44 | covers the boot top, **hides anything on the boot above y ≈ 0.28** |
| Legs (shin + thigh) | 0.38 – 0.82, knee at 0.47 | ±0.16, 0.2 wide; outer surface x ≈ ±0.26 |
| Hips | 0.73 – 0.87 | |
| Jacket | 0.72 – 1.38 | front surface z = +0.15, back z = −0.15, half-width 0.25 (hem) → 0.27 (shoulders) |
| Collar / hood | 1.36 – 1.48 | hood sits behind the neck at z ≈ −0.12 |
| Head | centre (0, 1.58, 0) | radius 0.16, y scale 1.12; face front z ≈ +0.155 |
| Helmet | centre (0, 1.62, −0.01) | radius ≈ 0.2; cut plane tilted so the front edge sits at the goggles (y ≈ 1.63–1.65) |
| Goggles | centre y 1.625 | frame z 0.125 – 0.21, lens just in front, highlight strip on top |

Details on the jacket (zips, strips, pockets) are thin sweeps or boxes at `jacket_z(x, y)` + 0.004–0.008, so they sit just proud of the surface.

Upper arm (origin at the shoulder, hangs down −y): shoulder to −0.08, sleeve to the elbow at −0.28, with a round elbow there. Forearm (origin at the elbow): sleeve to −0.245, cuff to −0.282, glove −0.28 … −0.39 around the grip at −0.32. The shoulder joint is at (±0.33, 1.28, 0) on the body.

## Common problems (check the previews)

| Symptom | Cause / fix |
|---|---|
| All grey in the preview | the colour attribute isn't active; `Part.mesh()` handles it, so use `Part` for every mesh |
| Boot accent missing, or striped (z-fighting) | it's inside the pants cuff; keep boot details below y ≈ 0.28 or on the sole |
| Helmet pokes through the goggle frame, or the strap floats | pass the same `size` to `helmet()` and `goggles()`; raise the helmet's `edge` over the frame |
| Detail flickers on the jacket | it's coplanar with the surface; push it 0.002–0.005 further out |
| Back looks flat in the chase camera | the chase camera mostly shows the back: give it a backpack, a contrasting hood or a seam |
| Skis vanish from the top-down camera | white top on white snow; use dark edges (`top(z, k)` with k 0 and 2) or a dark top |
| A strap or strip stands on edge | the second `sweep` size is measured along `up`: with `up=(0, 0, 1)` it is how far it stands out |
| Too many tris | lower the `segments` / `rings` on spheres and cylinders; boxes are 12 tris each |

## Files a build writes

- `public/models/skier-<name>.glb`: loaded by the game (parts `Pelvis`, `Torso`, `Head` and `Thigh`, `Shin`, `Boot`, `UpperArm`, `Forearm`, `Ski`, `Pole` with `L`/`R`, vertex colours)
- `art/skier-<name>.blend`: for hand edits (re-running the script overwrites them)
- `art/preview-skier-<name>-{front,back}.png`: ignored by git
