"""Third skier, more detailed: charcoal ripstop shell with black chest and forearm bands, funnel collar
and hood, khaki cargo pants, rust patterned beanie, ginger-brown beard and off-white wraparound
sport glasses with small smoked oval lenses. Writes public/models/skier-glasses.glb.

    /Applications/Blender.app/Contents/MacOS/Blender -b -P art/skier_glasses.py

Same parts, joints and export as the other skiers (art/lowpoly.py); the extra detail is more,
smaller facets (lofted, rounded parts) rather than more pieces; colours stay solid per region.
"""

import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lowpoly  # noqa: E402
from lowpoly import ANKLE_Y, HIP_Y, KNEE_Y, Part  # noqa: E402

# Jacket and pants palette from the reference photos.
JACKET = '#3b3d42'
BAND = '#141517'
LINING = '#1b1d21'
CORD = '#0e0f11'
MARK = '#ecebe4'
PANTS = '#b39a74'
PANTS_DARK = '#8f7a57'
BOOT = '#5d6a4c'
BOOT_DARK = '#3a4230'
BUCKLE = '#b9bdc3'
SOLE = '#1c1d1f'
GLOVE = '#141518'
GLOVE_PANEL = '#2a2c31'
POLE = '#ee5a1c'
GRIP = '#1a1b1e'
SKI_TOP = '#f1f1ec'
SKI_EDGE = '#24262b'
BINDING = '#2e3137'
# head
SKIN = '#d99c7e'
SKIN_SHADE = '#c98d70'
LIP = '#b8766a'
BEARD = '#8a5634'
BEARD_DARK = '#6c4128'
STUBBLE = '#b47b5b'  # between skin and beard: the soft edge of the trimmed beard
HAIR = '#3b2a20'
BEANIE = '#a5452f'
BEANIE_CREAM = '#dccbb0'
BEANIE_NAVY = '#2b2f3c'
FRAME = '#e9e6dc'
FRAME_SHADE = '#d3cfc3'
LENS = '#2f2b27'
LENS_SHINE = '#5e5953'
FRAME_MARK = '#a8a59c'

HEAD = (0, 1.6, 0.0)
HEAD_R = (0.138, 0.18, 0.16)  # half width, half height, half depth


def build_boots():
    p = Part()
    for s in (-1, 1):
        x = 0.16 * s
        p.box((x, 0.085, 0.03), (0.17, 0.04, 0.33), SOLE)
        p.box((x, 0.135, 0.07), (0.165, 0.07, 0.2), BOOT, top=(0.95, 0.85))  # toe box
        p.loft([(0.105, 0.083, 0.15, x, 0.0), (0.2, 0.08, 0.13, x, -0.01), (0.34, 0.088, 0.12, x, -0.02)], BOOT, segments=10, power=3)
        p.box((x, 0.115, -0.13), (0.15, 0.06, 0.05), BOOT_DARK)  # heel
        p.loft([(0.3, 0.092, 0.124, x, -0.02), (0.345, 0.093, 0.126, x, -0.02)], BOOT_DARK, segments=10, power=3)  # power strap
        for y, z in ((0.17, 0.09), (0.25, 0.05)):
            p.box((x + 0.084 * s, y, z), (0.014, 0.025, 0.07), BUCKLE)
            p.box((x + 0.08 * s, y, z - 0.05), (0.01, 0.03, 0.04), BOOT_DARK)
    return p.mesh('Boots')


def pants_leg(p, x, rings):
    p.loft([(y, rx, rz, x, cz) for y, rx, rz, cz in rings], PANTS, segments=12, power=2.4)


def build_shins():
    p = Part()
    for s in (-1, 1):
        x = 0.16 * s
        # baggy cargo pants: wide cuff over the boot, a hem band, lower leg up into the knee
        p.loft([(0.255, 0.118, 0.146, x, 0.01), (0.285, 0.119, 0.147, x, 0.01)], PANTS_DARK, segments=12, power=2.4)
        pants_leg(p, x, [(0.28, 0.116, 0.144, 0.01), (0.36, 0.112, 0.138, 0.008), (0.42, 0.104, 0.126, 0.004), (0.49, 0.1, 0.12, 0.0)])
    return p.mesh('Shins', shift=(0, -ANKLE_Y, 0))


def build_thighs():
    p = Part()
    for s in (-1, 1):
        x = 0.16 * s
        p.sphere((x, KNEE_Y, 0.005), 0.112, PANTS, segments=10, rings=6, scale=(0.92, 1, 1.07))
        pants_leg(p, x, [(0.47, 0.102, 0.122, 0.0), (0.56, 0.108, 0.126, 0.0), (0.68, 0.112, 0.13, 0.0), (0.8, 0.115, 0.132, 0.0)])
        # cargo pocket on the outside of the thigh, flap on top
        px = x + 0.107 * s
        p.box((px, 0.6, 0.015), (0.04, 0.15, 0.15), PANTS_DARK, top=(1, 0.95))
        p.box((px + 0.004 * s, 0.68, 0.015), (0.044, 0.035, 0.158), PANTS)
        p.box((px + 0.022 * s, 0.665, 0.015), (0.006, 0.012, 0.03), PANTS_DARK)  # snap
    p.loft([(0.72, 0.235, 0.136), (0.8, 0.24, 0.14), (0.87, 0.238, 0.138)], PANTS, segments=12, power=3)
    return p.mesh('Thighs', shift=(0, -KNEE_Y, 0))


# Torso: (y, half width, half depth). The black band runs between the BAND_Y rings.
TORSO_POWER = 2.8
TORSO = [(0.72, 0.262, 0.16), (0.79, 0.264, 0.163), (0.86, 0.262, 0.164), (0.93, 0.26, 0.164), (1.0, 0.261, 0.165),
         (1.06, 0.264, 0.166), (1.1, 0.266, 0.166), (1.14, 0.268, 0.166), (1.2, 0.272, 0.165), (1.26, 0.272, 0.162),
         (1.32, 0.262, 0.155), (1.37, 0.225, 0.145), (1.41, 0.16, 0.13)]
BAND_Y = (1.0, 1.14)


def torso_surface_z(x, y):
    """Front of the jacket at (x, y), from the torso rings, so trims sit on the fabric."""
    for (y0, rx0, rz0), (y1, rx1, rz1) in zip(TORSO, TORSO[1:]):
        if y0 <= y <= y1:
            t = (y - y0) / (y1 - y0)
            rx, rz = rx0 + (rx1 - rx0) * t, rz0 + (rz1 - rz0) * t
            return rz * max(0.0, 1 - abs(x / rx) ** TORSO_POWER) ** (1 / TORSO_POWER)
    raise ValueError(y)


def jacket_color(i, k, c):
    if BAND_Y[0] - 0.001 < c.y < BAND_Y[1] + 0.001:
        return BAND
    if k is None:
        return LINING if c.y > 1.3 else JACKET
    return JACKET


def build_head(p):
    hx, hy, hz = HEAD_R

    def norm(v):
        return v[0] / hx, v[1] / hy, v[2] / hz

    def shape(v):
        x, y, z = v
        nx, ny, nz = norm(v)
        if ny < 0.15:  # jaw narrows towards the chin
            x *= 1 - 0.24 * min(1, (0.15 - ny) / 1.1)
        if nz > 0.4:  # flatter face
            z = hz * (0.4 + (nz - 0.4) * 0.72)
        if ny < -0.45 and nz > -0.3:  # short beard: the chin carries a little volume forward
            z += 0.005 * min(1, (-0.45 - ny) / 0.4)
        if nz < -0.2:  # longer back of the head
            z *= 1.05
        return x, y, z

    def face_color(c):
        nx, ny, nz = norm((c.x - HEAD[0], c.y - HEAD[1], c.z - HEAD[2]))
        if abs(nx) < 0.2 and -0.78 < ny < -0.66 and nz > 0.6:  # lower lip under the moustache
            return LIP
        if nz < -0.05 or (nz < 0.3 and ny > 0.25):
            return HAIR  # short at the sides, under the beanie
        # short trimmed beard hugging the jaw: `line` is the beard line, low on the cheek, rising at the
        # sides into the sideburns and dipping round the mouth to a slightly fuller chin. The funnel
        # collar hides the jaw itself, so the visible beard is the band between the nose and the collar.
        ax = abs(nx) / (1 - 0.24 * min(1, max(0, 0.15 - ny) / 1.1))  # undo the jaw taper
        line = -0.55 + 0.22 * min(1, ax / 0.7) + 0.5 * max(0, ax - 0.7) / 0.3
        if nz < 0.25:
            line = max(line, -0.2)  # down the sides of the jaw, behind the cheeks
        if ny < line - 0.12 or (ny < -0.62 and nz < 0.45):
            return BEARD_DARK if nz < 0.1 and ny < -0.6 else BEARD  # darker only under the jaw
        if ny < line:
            return STUBBLE
        return SKIN if nz > 0.55 else SKIN_SHADE

    p.sphere(HEAD, 1.0, face_color, segments=26, rings=20, scale=HEAD_R, deform=shape)
    hy0 = HEAD[1]
    # nose: a wedge, narrow at the bridge
    p.loft([(hy0 + 0.012, 0.011, 0.012, 0, 0.13), (hy0 - 0.025, 0.014, 0.016, 0, 0.142), (hy0 - 0.06, 0.019, 0.019, 0, 0.15),
            (hy0 - 0.078, 0.016, 0.013, 0, 0.146)], SKIN, segments=8)
    # moustache over the upper lip, a little darker than the beard
    p.sweep([(-0.062, hy0 - 0.115, 0.13), (-0.03, hy0 - 0.1, 0.162), (0, hy0 - 0.098, 0.168), (0.03, hy0 - 0.1, 0.162), (0.062, hy0 - 0.115, 0.13)],
            [(0.018, 0.016), (0.022, 0.024), (0.022, 0.024), (0.022, 0.024), (0.018, 0.016)], BEARD_DARK)
    for s in (-1, 1):
        p.sphere((0.136 * s, hy0 - 0.025, -0.012), 0.032, SKIN_SHADE, segments=8, rings=6, scale=(0.4, 1.25, 0.75))  # ear
        # eyebrows over the frame
        p.sweep([(0.024 * s, hy0 + 0.035, 0.158), (0.065 * s, hy0 + 0.045, 0.15), (0.1 * s, hy0 + 0.038, 0.13)],
                [(0.014, 0.014), (0.014, 0.016), (0.012, 0.01)], HAIR)
    p.cyl((0, 1.43, -0.01), 0.07, 0.08, SKIN_SHADE, segments=8)  # neck


# Beanie edge: a plane, higher over the brow than at the nape.
BEANIE_EDGE = ((0, 1.64, 0), (0, 1, -0.38))


def beanie_height(c):
    (px, py, pz), (nx, ny, nz) = BEANIE_EDGE
    return (c.y - py) * ny + (c.z - pz) * nz


def beanie_color(c):
    h = beanie_height(c)
    k = int((math.atan2(c.x, c.z - HEAD[2]) + math.pi) / (2 * math.pi) * 20)
    if 0.055 <= h < 0.085:  # knit pattern band
        return BEANIE_CREAM if k % 2 else BEANIE_NAVY
    return BEANIE


def build_beanie(p):
    cx, cy, cz = HEAD
    edge_point, edge_normal = BEANIE_EDGE
    p.sphere((cx, cy + 0.028, cz - 0.008), 1.0, beanie_color, segments=20, rings=12, scale=(0.165, 0.185, 0.18), cut=BEANIE_EDGE,
             deform=lambda v: (v[0], v[1] + 0.01 * max(0, v[1] / 0.185) ** 2, v[2]))
    # the cuff stands a little proud of the crown
    cuff_top = ((0, edge_point[1] + 0.05, 0), tuple(-n for n in edge_normal))
    p.sphere((cx, cy + 0.028, cz - 0.008), 1.0, beanie_color, segments=20, rings=12, scale=(0.176, 0.197, 0.19), cuts=(BEANIE_EDGE, cuff_top))


# Glasses: the front wraps round a vertical cylinder in front of the eyes.
GLASSES_Y = HEAD[1] + 0.004
WRAP_R, WRAP_Z = 0.24, -0.07
LENS_U, LENS_A, LENS_B, LENS_TILT = 0.062, 0.049, 0.025, 0.12  # centre, half width, half height, outer end up
RIM_DEPTH = 0.012


def wrap(u, v, d):
    a = u / WRAP_R
    r = WRAP_R + d
    return (r * math.sin(a), GLASSES_Y + v, WRAP_Z + r * math.cos(a))


def oval(side, phi, grow_u, grow_v):
    """Point on a lens oval (flat u, v), tilted so the outer end sits higher."""
    a, b = LENS_A + grow_u, LENS_B + grow_v
    eu, ev = a * math.cos(phi), b * math.sin(phi)
    t = LENS_TILT * side
    return LENS_U * side + eu * math.cos(t) - ev * math.sin(t), eu * math.sin(t) + ev * math.cos(t)


def build_glasses(p):
    bm = p.bm
    n = 24
    for s in (-1, 1):
        # rim: a closed ring of quads, thicker towards the hinge
        rows = []
        for i in range(n):
            phi = 2 * math.pi * i / n
            out = max(0.0, math.cos(phi) * s)  # 1 at the outer end of this lens
            iu, iv = oval(s, phi, 0, 0)
            ou, ov = oval(s, phi, 0.005 + 0.013 * out ** 2, 0.0048 + 0.004 * out)
            rows.append([bm.verts.new(wrap(u, v, d)) for u, v, d in (
                (iu, iv, RIM_DEPTH + 0.0035), (ou, ov, RIM_DEPTH + 0.0025), (ou, ov, RIM_DEPTH - 0.0035), (iu, iv, RIM_DEPTH - 0.0025))])
        faces = []
        for i in range(n):
            a, b = rows[i], rows[(i + 1) % n]
            for k in range(4):
                j = (k + 1) % 4
                faces.append(bm.faces.new((a[k], a[j], b[j], b[k])))
        p.paint(faces, lambda c: FRAME if c.y > GLASSES_Y - 0.012 else FRAME_SHADE)
        # lens: a thin, slightly domed disc of smoked plastic with a soft shine top-outer
        front = [bm.verts.new(wrap(*oval(s, 2 * math.pi * i / n, 0.001, 0.001), RIM_DEPTH + 0.001)) for i in range(n)]
        back = [bm.verts.new(wrap(*oval(s, 2 * math.pi * i / n, 0.001, 0.001), RIM_DEPTH - 0.002)) for i in range(n)]
        cf = bm.verts.new(wrap(LENS_U * s, 0, RIM_DEPTH + 0.0015))
        cb = bm.verts.new(wrap(LENS_U * s, 0, RIM_DEPTH - 0.003))
        faces = []
        for i in range(n):
            j = (i + 1) % n
            faces += [bm.faces.new((cf, front[i], front[j])), bm.faces.new((cb, back[j], back[i])),
                      bm.faces.new((front[i], back[i], back[j], front[j]))]
        shine = {(s * 2 + i) % n for i in (1, 2, 3, 4)} if s > 0 else {(n // 2 - 2 - i) % n for i in (1, 2, 3, 4)}
        for i, f in enumerate(faces):
            p.paint([f], LENS_SHINE if i % 3 == 0 and i // 3 in shine else LENS)
        # temple: thick at the hinge, wrapping round to behind the ear
        hu, hv = oval(s, 0, 0.02, 0)
        p.sweep([wrap(hu, hv + 0.006, RIM_DEPTH - 0.002), (0.146 * s, GLASSES_Y + 0.004, 0.1), (0.158 * s, GLASSES_Y, 0.03),
                 (0.16 * s, GLASSES_Y - 0.008, -0.05), (0.15 * s, GLASSES_Y - 0.03, -0.11)],
                [(0.014, 0.024), (0.013, 0.022), (0.012, 0.02), (0.011, 0.016), (0.01, 0.014)], FRAME)
        p.sphere((0.155 * s, GLASSES_Y + 0.003, 0.085), 0.009, FRAME_MARK, segments=6, rings=4, scale=(0.5, 0.55, 1.4))  # small oval mark
    # bridge over the nose
    p.sweep([wrap(u, v, RIM_DEPTH) for u, v in ((-0.018, 0.012), (-0.007, 0.015), (0.007, 0.015), (0.018, 0.012))],
            [(0.01, 0.009)] * 4, FRAME)


# Shoulder yoke: (x, centre height, half height, half depth) out from the collar. It slopes from the
# neck down over the shoulder joint and covers the top of the sleeve, so the arm can turn under it.
YOKE = [(0.08, 1.39, 0.05, 0.14), (0.16, 1.372, 0.054, 0.148), (0.23, 1.346, 0.058, 0.146), (0.29, 1.318, 0.06, 0.13),
        (0.335, 1.298, 0.058, 0.105), (0.365, 1.29, 0.046, 0.08), (0.38, 1.288, 0.022, 0.042)]


def build_yoke(p):
    for s in (-1, 1):
        # lofted along x: the loft's own y runs along +x and its x offset is minus the height
        p.loft([(x * s, hh, hd, -y, 0) for x, y, hh, hd in YOKE], JACKET, segments=12, power=2.2, rot=(0, 0, -math.pi / 2))


def build_torso():
    p = Part()
    # charcoal ripstop shell, a little boxy, black band across the chest
    p.loft(TORSO, jacket_color, segments=16, power=TORSO_POWER)
    # centre zip, from the hem up the funnel collar
    zip_pts = [(0, y, torso_surface_z(0, y) + 0.004) for y in (0.725, 0.9, 1.1, 1.3)]
    p.sweep(zip_pts + [(0, 1.38, 0.158), (0, 1.47, 0.162)], [(0.008, 0.022)] * 6, BAND, up=(0, 0, 1))
    # hip pockets: slanted zipped slits below the band
    for s in (-1, 1):
        pts = [(x * s, y, torso_surface_z(x, y) + 0.005) for x, y in ((0.1, 0.99), (0.15, 0.89), (0.18, 0.8))]
        p.sweep(pts, [(0.012, 0.012)] * 3, BAND, up=(0, 0, 1))
    # funnel collar standing up round the neck, hood bunched behind it
    p.loft([(1.36, 0.165, 0.15, 0, -0.005), (1.42, 0.15, 0.148, 0, 0.0), (1.475, 0.148, 0.146, 0, 0.004)], jacket_color, segments=16, power=2.4)
    p.sphere((0, 1.5, -0.13), 1.0, JACKET, segments=12, rings=8, scale=(0.17, 0.12, 0.1))
    p.sphere((0, 1.44, -0.135), 1.0, JACKET, segments=12, rings=6, scale=(0.2, 0.08, 0.1))
    # drawcords hanging from the collar
    for s in (-1, 1):
        x = 0.05 * s
        p.sweep([(x, 1.45, 0.155), (x + 0.004 * s, 1.38, 0.162), (x + 0.008 * s, 1.31, torso_surface_z(x, 1.31) + 0.006)],
                [(0.006, 0.006)] * 3, CORD, up=(0, 0, 1))
        p.box((x + 0.008 * s, 1.295, torso_surface_z(x, 1.3) + 0.008), (0.012, 0.03, 0.012), BAND)
    build_yoke(p)
    build_head(p)
    build_beanie(p)
    build_glasses(p)
    return p.mesh('Torso', shift=(0, -HIP_Y, 0))


# Arm, down from the shoulder joint: (y, half width, half depth, x, z). The sleeve tapers to the wrist,
# the elbow sits a little back so the forearm comes forward, and the cuff flares over the glove.
# The black band goes round the forearm at the chest band's height.
ARM_BAND = (-0.31, -0.17)
SLEEVE = [(0.0, 0.069, 0.071, 0, 0), (-0.08, 0.066, 0.068, 0, -0.008), (ARM_BAND[1], 0.061, 0.063, 0, -0.018),
          (-0.24, 0.059, 0.061, 0, -0.024), (ARM_BAND[0], 0.057, 0.059, 0, -0.018), (-0.39, 0.056, 0.058, 0, -0.006),
          (-0.44, 0.062, 0.064, 0, 0.0), (-0.47, 0.07, 0.072, 0, 0.004)]


def build_arm():
    p = Part()

    def sleeve(i, k, c):
        if k is None:
            return LINING if c.y < -0.4 else JACKET  # inside of the cuff
        if ARM_BAND[0] - 0.001 < c.y < ARM_BAND[1] + 0.001:
            return BAND
        return JACKET

    # round top centred on the joint: whatever the arm's rotation, the sleeve stays closed under the yoke
    p.sphere((0, 0, 0), 0.069, JACKET, segments=12, rings=8, scale=(1, 1, 1.03))
    p.loft(SLEEVE, sleeve, segments=12, power=2.2)
    # plain white oval mark on the outside of the band (the right-hand arm wears it on the outside)
    mx, mz = 0.0615, -0.03
    for i in range(12):
        a0, a1 = 2 * math.pi * i / 12, 2 * math.pi * (i + 1) / 12
        pts = [(mx, -0.24 + 0.038 * math.sin(a), mz + 0.05 * math.cos(a)) for a in (a0, a1)]
        p.sweep(pts, [(0.005, 0.007)] * 2, MARK, up=(1, 0, 0))
    p.sweep([(mx + 0.001, -0.26, mz - 0.045), (mx + 0.001, -0.242, mz), (mx + 0.001, -0.214, mz + 0.05)], [(0.005, 0.007)] * 3, MARK, up=(1, 0, 0))
    # glove: gauntlet inside the cuff, padded back, thumb wrapped round the grip
    p.loft([(-0.43, 0.055, 0.058, 0, 0.002), (-0.49, 0.062, 0.066, 0, 0.006)], GLOVE, segments=10)
    p.box((0, -0.53, 0.012), (0.115, 0.11, 0.125), GLOVE, top=(1.05, 1.05))
    p.box((0, -0.59, 0.012), (0.105, 0.035, 0.115), GLOVE, top=(1.08, 1.05))
    p.box((0, -0.53, 0.07), (0.085, 0.08, 0.012), GLOVE_PANEL)
    p.box((0, -0.5, 0.082), (0.042, 0.06, 0.04), GLOVE, rot=(0.4, 0, 0))  # thumb
    return p.mesh('Arm')


lowpoly.build_character(
    'skier-glasses',
    boots=build_boots,
    shins=build_shins,
    thighs=build_thighs,
    torso=build_torso,
    arm=build_arm,
    pole=lambda: lowpoly.pole(POLE, GRIP, GRIP, SKI_EDGE),
    ski=lambda: lowpoly.ski(SKI_EDGE, SKI_EDGE, SKI_EDGE, SKI_TOP, BINDING),
)
