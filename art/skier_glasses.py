"""Third skier, more detailed: charcoal ripstop shell with black chest and elbow bands, funnel collar
and hood, khaki cargo pants, dark brown waffle-knit beanie flecked with blue, ginger-brown beard, sand
boots, black pixel-graphic twin tips and off-white wraparound
sport glasses with small smoked oval lenses. Writes public/models/skier-glasses.glb.

    /Applications/Blender.app/Contents/MacOS/Blender -b -P art/skier_glasses.py

Same parts, joints and export as the other skiers (art/lowpoly.py); the extra detail is more,
smaller facets (lofted, rounded parts) rather than more pieces; colours stay solid per region.
"""

import math
import os
import sys

import bmesh

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lowpoly  # noqa: E402
from lowpoly import ANKLE_Y, FOREARM, HIP_Y, KNEE_Y, LEG_X, NECK_Y, UPPER_ARM, WAIST_Y, Part  # noqa: E402

# Jacket and pants palette from the reference photos.
JACKET = '#3b3d42'
BAND = '#141517'
LINING = '#1b1d21'
CORD = '#0e0f11'
PANTS = '#b39a74'
PANTS_DARK = '#8f7a57'
# sand freeride boots: shell, darker buckles and sole, steel buckle bits, black ladders and tread
SHELL = '#d8c59c'
SHELL_SHADE = '#c4b087'
SHELL_DARK = '#a9966f'
BUCKLE = '#b9bdc3'
LADDER = '#1f2023'
TREAD = '#2a2a2c'
GLOVE = '#141518'
GLOVE_PANEL = '#2a2c31'
POLE = '#ee5a1c'
GRIP = '#1a1b1e'
SKI_EDGE = '#24262b'
# black twin tips with a dithered grey pixel graphic, a white tail and two blue dots
SKI_BLACK = '#17181b'
SKI_GREY = '#8d8e8c'
SKI_LIGHT = '#d4d4cf'
SKI_WHITE = '#eeeee9'
SKI_BLUE = '#3f72c8'
BINDING = '#2e3137'
# head
SKIN = '#d99c7e'
SKIN_SHADE = '#c98d70'
LIP = '#b8766a'
MOUTH = '#4a2620'
BEARD = '#8a5634'
BEARD_DARK = '#6c4128'
STUBBLE = '#b47b5b'  # between skin and beard: the soft edge of the trimmed beard
HAIR = '#3b2a20'
# dark brown waffle-knit beanie flecked with thin royal-blue rows, tall cuff, small black tag
BEANIE = '#4a3b30'
BEANIE_DARK = '#33281f'
BEANIE_BLUE = '#3a4796'
BEANIE_TAG = '#111214'
FRAME = '#e9e6dc'
FRAME_SHADE = '#d3cfc3'
LENS = '#2f2b27'
LENS_SHINE = '#5e5953'
FRAME_MARK = '#a8a59c'

HEAD = (0, 1.6, 0.0)
HEAD_R = (0.138, 0.18, 0.16)  # half width, half height, half depth


def build_boot(s):
    """Sand shell boots. The pants cuff covers everything above y ~0.28, so the detail sits low:
    DIN toe and heel lips, two instep buckles with steel bales and black ladders, the cuff hinge rivet."""
    p = Part()
    x = LEG_X * s
    # sole with the toe and heel lips the binding clamps, dark tread under it
    p.box((x, 0.067, 0.03), (0.15, 0.01, 0.31), TREAD)
    p.box((x, 0.087, 0.03), (0.16, 0.03, 0.32), SHELL_DARK)
    p.box((x, 0.092, 0.195), (0.12, 0.022, 0.03), SHELL_DARK)  # toe lip
    p.box((x, 0.094, -0.14), (0.12, 0.026, 0.03), SHELL_DARK)  # heel lip
    # lower shell: rounded toe box rising into the cuff
    p.loft([(0.1, 0.08, 0.15, x, 0.03), (0.15, 0.08, 0.148, x, 0.025), (0.2, 0.078, 0.13, x, 0.005),
            (0.34, 0.085, 0.118, x, -0.02)], SHELL, segments=12, power=2.6)
    p.loft([(0.1, 0.076, 0.05, x, 0.13), (0.16, 0.07, 0.045, x, 0.125)], SHELL_SHADE, segments=10, power=2.6)  # toe cap
    p.box((x, 0.115, -0.12), (0.15, 0.05, 0.06), SHELL_SHADE)  # heel counter
    # instep buckles, angled down the front of the foot
    # (y, z on the shell surface, tilt to follow the instep)
    for y, z, tilt in ((0.165, 0.158, 0.75), (0.24, 0.128, 0.35)):
        bx = x + 0.04 * s  # buckles sit on the outside of the instep
        p.box((bx, y, z), (0.062, 0.03, 0.03), SHELL_DARK, rot=(tilt, 0, 0))  # catch
        p.box((bx, y + 0.003, z + 0.014), (0.04, 0.022, 0.012), LADDER, rot=(tilt, 0, 0))  # ladder
        p.box((bx + 0.004 * s, y + 0.012, z + 0.019), (0.036, 0.007, 0.008), BUCKLE, rot=(tilt, 0, 0))  # steel bale
        p.box((x - 0.03 * s, y - 0.004, z - 0.004), (0.06, 0.022, 0.022), SHELL_SHADE, rot=(tilt, 0, 0))  # strap from the inside
    # cuff hinge rivet on the outside of the ankle
    p.cyl((x + 0.084 * s, 0.235, -0.035), 0.024, 0.012, SHELL_DARK, segments=8, rot=(0, 0, math.pi / 2))
    p.cyl((x + 0.091 * s, 0.235, -0.035), 0.01, 0.006, LADDER, segments=6, rot=(0, 0, math.pi / 2))
    return p.mesh('Boot', shift=(-x, -ANKLE_Y, 0))


def pants_leg(p, x, rings):
    p.loft([(y, rx, rz, x, cz) for y, rx, rz, cz in rings], PANTS, segments=12, power=2.4)


def build_shin(s):
    p = Part()
    x = LEG_X * s
    # baggy cargo pants: wide cuff over the boot, a hem band, lower leg up into the knee
    p.loft([(0.255, 0.118, 0.146, x, 0.01), (0.285, 0.119, 0.147, x, 0.01)], PANTS_DARK, segments=12, power=2.4)
    pants_leg(p, x, [(0.28, 0.116, 0.144, 0.01), (0.36, 0.112, 0.138, 0.008), (0.42, 0.104, 0.126, 0.004), (0.49, 0.1, 0.12, 0.0)])
    return p.mesh('Shin', shift=(-x, -KNEE_Y, 0))


def build_thigh(s):
    p = Part()
    x = LEG_X * s
    p.sphere((x, KNEE_Y, 0.005), 0.112, PANTS, segments=10, rings=6, scale=(0.92, 1, 1.07))
    pants_leg(p, x, [(0.47, 0.102, 0.122, 0.0), (0.56, 0.108, 0.126, 0.0), (0.68, 0.112, 0.13, 0.0), (HIP_Y, 0.115, 0.132, 0.0)])
    p.sphere((x, HIP_Y, 0), 0.115, PANTS, segments=12, rings=6, scale=(1, 1, 1.12))  # round hip, so the leg can fold
    # cargo pocket on the outside of the thigh, flap on top
    px = x + 0.107 * s
    p.box((px, 0.6, 0.015), (0.04, 0.15, 0.15), PANTS_DARK, top=(1, 0.95))
    p.box((px + 0.004 * s, 0.68, 0.015), (0.044, 0.035, 0.158), PANTS)
    p.box((px + 0.022 * s, 0.665, 0.015), (0.006, 0.012, 0.03), PANTS_DARK)  # snap
    return p.mesh('Thigh', shift=(-x, -HIP_Y, 0))


def build_pelvis():
    p = Part()
    # tapered at the top, so it stays under the jacket when the hips tip
    p.loft([(0.72, 0.235, 0.136), (0.79, 0.238, 0.138), (0.86, 0.18, 0.09)], PANTS, segments=12, power=3)
    return p.mesh('Pelvis', shift=(0, -HIP_Y, 0))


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


def face_z(x, y):
    """Front of the face at (x, y): the head sphere with add_face's jaw taper, flat face and chin."""
    hx, hy, hz = HEAD_R
    ny = (y - HEAD[1]) / hy
    taper = 1 - 0.24 * min(1, max(0, 0.15 - ny) / 1.1)
    nx = x / (hx * taper)
    nz = math.sqrt(max(0.0, 1 - nx * nx - ny * ny))
    z = hz * (0.4 + (nz - 0.4) * 0.72) if nz > 0.4 else hz * nz
    if ny < -0.45:
        z += 0.005 * min(1, (-0.45 - ny) / 0.4)
    return HEAD[2] + z


def add_face(p):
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
    # moustache over the upper lip, sitting on the face rather than in front of it
    tache = [(-0.058, -0.118), (-0.03, -0.103), (0, -0.1), (0.03, -0.103), (0.058, -0.118)]
    p.sweep([(x, hy0 + dy, face_z(x, hy0 + dy) + 0.002) for x, dy in tache],
            [(0.01, 0.014), (0.012, 0.02), (0.012, 0.02), (0.012, 0.02), (0.01, 0.014)], BEARD_DARK)
    # mouth: a dark line under the moustache, a fuller lower lip under it, corners tucked into the beard
    mouth = [(-0.032, -0.127), (-0.015, -0.123), (0, -0.122), (0.015, -0.123), (0.032, -0.127)]
    p.sweep([(x, hy0 + dy, face_z(x, hy0 + dy) + 0.003) for x, dy in mouth], [(0.008, 0.007)] * 5, MOUTH, up=(0, 0, 1))
    lip = [(-0.024, -0.136), (0, -0.138), (0.024, -0.136)]
    p.sweep([(x, hy0 + dy, face_z(x, hy0 + dy) + 0.003) for x, dy in lip], [(0.011, 0.007), (0.013, 0.008), (0.011, 0.007)], LIP, up=(0, 0, 1))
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
    """Waffle knit: mostly brown, every third row a broken blue line, the rest staggered light and dark."""
    h = beanie_height(c)
    row = int(h / 0.016)
    k = int((math.atan2(c.x, c.z - HEAD[2]) + math.pi) / (2 * math.pi) * 40)
    if row % 3 == 0:
        return BEANIE_BLUE if (k + row) % 4 == 0 else BEANIE
    return BEANIE_DARK if (k + row) % 2 else BEANIE


def build_beanie(p):
    cx, cy, cz = HEAD
    edge_point, edge_normal = BEANIE_EDGE
    p.sphere((cx, cy + 0.028, cz - 0.008), 1.0, beanie_color, segments=40, rings=24, scale=(0.165, 0.185, 0.18), cut=BEANIE_EDGE,
             deform=lambda v: (v[0], v[1] + 0.012 * max(0, v[1] / 0.185) ** 2, v[2]))
    # tall folded cuff standing proud of the crown
    cuff_top = ((0, edge_point[1] + 0.078, 0), tuple(-n for n in edge_normal))
    p.sphere((cx, cy + 0.028, cz - 0.008), 1.0, beanie_color, segments=40, rings=24, scale=(0.183, 0.2, 0.198), cuts=(BEANIE_EDGE, cuff_top))
    # close the cut rims (the caps hide inside the head) so the shells are closed and their normals face out
    rims = [e for e in p.bm.edges if e.is_boundary]
    p.paint(bmesh.ops.holes_fill(p.bm, edges=rims, sides=0)['faces'], BEANIE_DARK)
    # small woven tag on the wearer's left front of the cuff, on the cuff's surface at tag height
    a, ty = math.radians(42), 1.722
    f = math.sqrt(1 - ((ty - (cy + 0.028)) / 0.2) ** 2)
    p.box((0.183 * f * math.sin(a), ty, cz - 0.008 + 0.198 * f * math.cos(a)), (0.026, 0.03, 0.008), BEANIE_TAG, rot=(0, a, 0))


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
    p.sweep(zip_pts + [(0, 1.38, 0.158), (0, 1.445, 0.164)], [(0.008, 0.022)] * 6, BAND, up=(0, 0, 1))
    # hip pockets: slanted zipped slits below the band
    for s in (-1, 1):
        pts = [(x * s, y, torso_surface_z(x, y) + 0.005) for x, y in ((0.1, 0.99), (0.15, 0.89), (0.18, 0.8))]
        p.sweep(pts, [(0.012, 0.012)] * 3, BAND, up=(0, 0, 1))
    # funnel collar standing up round the neck, hood bunched behind it
    p.loft([(1.36, 0.165, 0.15, 0, -0.005), (1.41, 0.155, 0.15, 0, 0.0), (1.448, 0.156, 0.152, 0, 0.006)], jacket_color, segments=16, power=2.4)
    # rolled lip on top of the collar, so its edge reads as fabric, not a cut
    p.loft([(1.442, 0.16, 0.156, 0, 0.006), (1.456, 0.158, 0.154, 0, 0.006)], LINING, segments=16, power=2.4)
    p.sphere((0, 1.5, -0.13), 1.0, JACKET, segments=12, rings=8, scale=(0.17, 0.12, 0.1))
    p.sphere((0, 1.44, -0.135), 1.0, JACKET, segments=12, rings=6, scale=(0.2, 0.08, 0.1))
    p.sweep([(0, 1.6, -0.17), (0, 1.56, -0.226), (0, 1.5, -0.232), (0, 1.44, -0.218)], [(0.008, 0.006)] * 4, BAND, up=(0, 0, -1))  # hood seam
    # drawcords hanging from the collar
    for s in (-1, 1):
        x = 0.05 * s
        p.sweep([(x, 1.44, 0.16), (x + 0.004 * s, 1.38, 0.162), (x + 0.008 * s, 1.31, torso_surface_z(x, 1.31) + 0.006)],
                [(0.006, 0.006)] * 3, CORD, up=(0, 0, 1))
        p.box((x + 0.008 * s, 1.295, torso_surface_z(x, 1.3) + 0.008), (0.012, 0.03, 0.012), BAND)
    for s in (-1, 1):  # hem drawcord toggles
        x = 0.2 * s
        p.sweep([(x, 0.745, torso_surface_z(x, 0.745) + 0.004), (x + 0.006 * s, 0.7, torso_surface_z(x, 0.745) + 0.008)], [(0.006, 0.006)] * 2, CORD, up=(0, 0, 1))
        p.box((x + 0.007 * s, 0.69, torso_surface_z(x, 0.745) + 0.009), (0.016, 0.026, 0.016), BAND)
    build_yoke(p)
    return p.mesh('Torso', shift=(0, -WAIST_Y, 0))


def build_head():
    p = Part()
    add_face(p)
    build_beanie(p)
    build_glasses(p)
    return p.mesh('Head', shift=(0, -NECK_Y, 0))


# Sleeve, down from the shoulder and from the elbow: (y, half width, half depth, x, z). It tapers to the
# wrist and the cuff flares over the glove. The black band goes round the elbow at the chest band's
# height, so it runs from the end of the upper arm onto the forearm.
UPPER_BAND, FORE_BAND = -0.2, -0.09
UPPER_SLEEVE = [(0.0, 0.069, 0.071, 0, 0), (-0.1, 0.065, 0.067, 0, 0), (UPPER_BAND, 0.061, 0.063, 0, 0), (-UPPER_ARM, 0.059, 0.061, 0, 0)]
FORE_SLEEVE = [(0.0, 0.059, 0.061, 0, 0), (FORE_BAND, 0.057, 0.059, 0, 0), (-0.2, 0.056, 0.058, 0, 0),
               (-0.252, 0.062, 0.064, 0, 0.0), (-0.282, 0.07, 0.072, 0, 0.004)]


def build_upper_arm():
    p = Part()
    # round top centred on the joint: whatever the arm's rotation, the sleeve stays closed under the yoke
    p.sphere((0, 0, 0), 0.069, JACKET, segments=12, rings=8, scale=(1, 1, 1.03))
    p.loft(UPPER_SLEEVE, lambda i, k, c: BAND if c.y < UPPER_BAND + 0.001 else JACKET, segments=12, power=2.2)
    p.sphere((0, -UPPER_ARM, 0), 0.0605, BAND, segments=12, rings=8)  # elbow
    return p.mesh('UpperArm')


def build_forearm():
    p = Part()

    def sleeve(i, k, c):
        if k is None:
            return LINING if c.y < -0.1 else BAND  # inside of the cuff
        return BAND if c.y > FORE_BAND - 0.001 else JACKET

    p.loft(FORE_SLEEVE, sleeve, segments=12, power=2.2)
    # glove round the grip: gauntlet inside the cuff, rounded padded hand, knuckle ridge, thumb
    g = -FOREARM
    p.loft([(g + 0.078, 0.055, 0.058, 0, 0.002), (g + 0.018, 0.062, 0.066, 0, 0.006)], GLOVE, segments=10)
    p.loft([(g + 0.033, 0.056, 0.062, 0, 0.01), (g - 0.002, 0.06, 0.068, 0, 0.012), (g - 0.052, 0.058, 0.066, 0, 0.014),
            (g - 0.092, 0.052, 0.06, 0, 0.012), (g - 0.107, 0.04, 0.046, 0, 0.01)], GLOVE, segments=12, power=2.6)
    p.loft([(g + 0.013, 0.044, 0.008, 0, 0.074), (g - 0.042, 0.046, 0.008, 0, 0.078)], GLOVE_PANEL, segments=8, power=3)  # padded back
    p.sweep([(-0.05, g - 0.057, 0.075), (0, g - 0.06, 0.08), (0.05, g - 0.057, 0.075)], [(0.012, 0.014)] * 3, GLOVE_PANEL, up=(0, 1, 0))  # knuckles
    p.loft([(-0.0, 0.017, 0.019), (-0.055, 0.016, 0.018), (-0.07, 0.011, 0.012)], GLOVE, segments=8, center=(0, g + 0.018, 0.075), rot=(0.5, 0, 0))  # thumb
    return p.mesh('Forearm')


SKI_LEN, SKI_THICK, SKI_COLS = 0.92, 0.045, 5  # half length, thickness, columns across the top graphic


def ski_graphic(u, k, cols):
    """Top colour at u (0 tail .. 1 tip) and column k: black, white tail, two dithered pixel blocks."""
    if u < 0.08:
        return SKI_WHITE
    rnd = ((int(u * 997) * 73856093) ^ (k * 19349663)) % 100  # stable per cell
    for u0, u1 in ((0.1, 0.34), (0.63, 0.79)):  # tail block, tip block
        if u0 <= u <= u1:
            d = (u - u0) / (u1 - u0) + 0.55 * k / (cols - 1)  # the block runs diagonally across the ski
            if 0.25 < d < 1.25:
                if u > 0.6 and k == cols - 1 and 0.7 < u < 0.76:
                    return SKI_BLUE
                return SKI_LIGHT if rnd < 45 else SKI_GREY if rnd < 78 else SKI_BLACK
    return SKI_BLACK


def build_ski():
    """Freestyle twin tip: rounded tip and tail, both kicked up, a little sidecut; the top split into
    columns and short sections so the graphic reads as chunky pixels."""
    p = Part()
    bm = p.bm
    n = 38
    zs = [-SKI_LEN + 2 * SKI_LEN * i / n for i in range(n + 1)]
    rings = []
    for z in zs:
        a = abs(z)
        w = 0.06 + 0.008 * (a / SKI_LEN) ** 2  # sidecut: narrow waist, wider shovels
        if a > 0.8:  # round the ends in plan view
            w *= max(0.25, math.sqrt(max(0.0, 1 - ((a - 0.8) / (SKI_LEN - 0.8 + 0.01)) ** 2)))
        rise = max(0.0, (a - 0.62) / (SKI_LEN - 0.62)) ** 2
        lift = rise * (0.1 if z > 0 else 0.075)  # tip a bit higher than the tail
        t = SKI_THICK * (1 - 0.45 * rise)
        lo, hi = lift - t / 2, lift + t / 2
        pts = [(-w, lo), (w, lo)] + [(w - 2 * w * c / SKI_COLS, hi) for c in range(SKI_COLS + 1)]
        rings.append([bm.verts.new((x, y, z)) for x, y in pts])
    m = len(rings[0])
    for i, (ra, rb) in enumerate(zip(rings, rings[1:])):
        u = (zs[i] + zs[i + 1]) / 2 / (2 * SKI_LEN) + 0.5
        for j in range(m):
            jj = (j + 1) % m
            if j == 0:
                color = SKI_EDGE  # base
            elif 2 <= j < 2 + SKI_COLS:
                color = ski_graphic(u, j - 2, SKI_COLS)
            else:
                color = SKI_BLACK  # sidewalls
            p.paint([bm.faces.new((ra[j], ra[jj], rb[jj], rb[j]))], color)
    p.paint([bm.faces.new(list(reversed(rings[0]))), bm.faces.new(rings[-1])], SKI_BLACK)
    # bindings in front of and behind the boot, same place as the shared ski
    p.box((0, 0.045, 0.11), (0.09, 0.05, 0.07), BINDING)
    p.box((0, 0.05, -0.26), (0.09, 0.06, 0.08), BINDING)
    p.box((0, 0.083, -0.26), (0.092, 0.012, 0.082), SKI_GREY)
    return p.mesh('Ski')


def build_pole():
    """Shorter than the shared pole: the grip stays in the glove (same height above the origin), the
    shaft ends about 15 cm sooner, so the baskets sit at the ankles rather than below the skis."""
    p = Part()
    p.cyl((0, 0.045, 0), 0.016, 0.99, POLE)
    p.cyl((0, 0.53, 0), 0.028, 0.14, GRIP, radius_top=0.025)
    p.cyl((0, -0.35, 0), 0.065, 0.012, GRIP)
    p.cyl((0, -0.43, 0), 0.004, 0.04, SKI_EDGE, radius_top=0.016)
    return p.mesh('Pole')


lowpoly.build_character(
    'skier-glasses',
    boot=build_boot,
    shin=build_shin,
    thigh=build_thigh,
    pelvis=build_pelvis,
    torso=build_torso,
    head=build_head,
    upper_arm=build_upper_arm,
    forearm=build_forearm,
    pole=build_pole,
    ski=build_ski,
)
