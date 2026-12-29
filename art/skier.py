"""The default skier: charcoal hooded jacket, tan cargo pants, tan helmet, blue mirrored goggles,
beard, orange backpack and poles. Writes public/models/skier.glb.

    /Applications/Blender.app/Contents/MacOS/Blender -b -P art/skier.py

Shared building blocks, joints and export live in art/lowpoly.py.
"""

import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lowpoly  # noqa: E402
from lowpoly import HEAD, HEAD_R, JACKET_POWER, JACKET_RINGS, NECK_Y, WAIST_Y, Part, jacket_z  # noqa: E402

# Palette picked from the reference photo. The dark parts step from the jacket to its trims to the
# gloves, and each has a lighter panel, so they don't merge into one black shape.
JACKET = '#4a4a4d'
JACKET_LIGHT = '#606063'
JACKET_DARK = '#28282b'
PANTS = '#c98a42'
PANTS_DARK = '#a96f30'
PANTS_LIGHT = '#d89c55'
BOOT = '#6b7a57'
BOOT_SHADE = '#59674a'
BOOT_DARK = '#3a4230'
BUCKLE = '#b9bdc3'
SOLE = '#1c1d1f'
PACK = '#e5582a'
PACK_LIGHT = '#f06f3e'
PACK_DARK = '#b8421e'
PACK_STRAP = '#7b828b'
SKIN = '#e3ad8b'
SKIN_SHADE = '#d1977a'
BEARD = '#6e4b32'
BEARD_DARK = '#573a26'
MOUTH = '#4a2620'
HELMET = '#caa060'
HELMET_TRIM = '#8f6d3a'
HELMET_VENT = '#5d4625'
GOGGLE_FRAME = '#22252b'
LENS = '#2c79e8'
LENS_LIGHT = '#8fd6ff'
GOGGLE_STRAP = '#2b3a72'
MAT = '#3f5a78'
GLOVE = '#37373a'
GLOVE_ACCENT = '#b99a6b'
POLE = '#ee5a1c'
GRIP = '#1a1b1e'
SKI_TOP = '#f1f1ec'
SKI_EDGE = '#24262b'
BINDING = '#2e3137'


def cargo_pocket(s):
    def add(p, x):
        px = x + 0.107 * s
        p.box((px, 0.6, 0.015), (0.04, 0.15, 0.15), PANTS_DARK, top=(1, 0.95))
        p.box((px + 0.004 * s, 0.68, 0.015), (0.044, 0.035, 0.158), PANTS)
        p.box((px + 0.022 * s, 0.665, 0.015), (0.006, 0.012, 0.03), PANTS_DARK)  # snap
    return add


def jacket_color(i, k, c):
    if c.y < 0.76:
        return JACKET_DARK  # hem
    return JACKET_LIGHT if c.y > 1.2 else JACKET


def build_pack(p):
    """Orange backpack: rounded bag, lid, outside pocket and two grey straps down the back."""
    p.loft([(0.84, 0.14, 0.045, 0, -0.2), (0.865, 0.192, 0.066, 0, -0.212), (0.95, 0.213, 0.08, 0, -0.226), (1.1, 0.217, 0.084, 0, -0.23),
            (1.23, 0.21, 0.08, 0, -0.226), (1.31, 0.2, 0.072, 0, -0.218)], PACK, segments=16, power=3)
    # lid, a little wider than the bag, with a dark edge under it
    p.loft([(1.268, 0.213, 0.085, 0, -0.222), (1.285, 0.215, 0.087, 0, -0.222)], PACK_DARK, segments=16, power=3)
    p.loft([(1.283, 0.218, 0.09, 0, -0.222), (1.33, 0.216, 0.088, 0, -0.22), (1.366, 0.192, 0.072, 0, -0.214), (1.382, 0.14, 0.045, 0, -0.208)],
           PACK_LIGHT, segments=16, power=3)
    # rolled mat strapped across the top: wider than the helmet, it is what the classic camera sees
    p.loft([(-0.28, 0.054, 0.054), (-0.268, 0.068, 0.068), (0.268, 0.068, 0.068), (0.28, 0.054, 0.054)], MAT, segments=10, center=(0, 1.325, -0.278), rot=(0, 0, -math.pi / 2))
    for s in (-1, 1):
        p.loft([(-0.018, 0.073, 0.073), (0.018, 0.073, 0.073)], PACK_STRAP, segments=10, center=(0.118 * s, 1.325, -0.278), rot=(0, 0, -math.pi / 2))
    # outside pocket between the straps
    p.loft([(0.905, 0.058, 0.02, 0, -0.302), (0.925, 0.072, 0.03, 0, -0.306), (1.08, 0.076, 0.034, 0, -0.31), (1.175, 0.07, 0.026, 0, -0.306),
            (1.19, 0.058, 0.014, 0, -0.302)], PACK_LIGHT, segments=10, power=3)
    p.box((0, 1.14, -0.341), (0.115, 0.012, 0.01), PACK_DARK)  # zip
    for s in (-1, 1):
        x = 0.118 * s
        p.sweep([(x, 1.29, -0.29), (x, 1.26, -0.308), (x, 1.2, -0.309), (x, 1.05, -0.317), (x, 0.92, -0.306), (x, 0.86, -0.27)],
                [(0.03, 0.012)] * 6, PACK_STRAP, up=(0, 0, -1))
        p.box((x, 1.215, -0.318), (0.042, 0.034, 0.016), JACKET_DARK)  # buckle
        p.sweep([(0.212 * s, 1.0, -0.2), (0.223 * s, 1.0, -0.232), (0.192 * s, 1.0, -0.297)], [(0.022, 0.012)] * 3, PACK_DARK)  # side strap
    p.sweep([(-0.035, 1.375, -0.2), (-0.03, 1.402, -0.2), (0.03, 1.402, -0.2), (0.035, 1.375, -0.2)], [(0.014, 0.01)] * 4, PACK_STRAP, up=(0, 0, 1))
    # shoulder straps: from under the arms up the chest and over the shoulders to the bag
    for s in (-1, 1):
        chest = [((0.15 - 0.03 * t) * s, 0.95 + 0.36 * t) for t in (0, 0.33, 0.66, 1)]
        path = [(x, y, jacket_z(x, y) + 0.008) for x, y in chest]
        up = [(0, 0, 1)] * len(path)
        for a in (0.35, 0.8, 1.3, 1.85, 2.4):
            path.append((0.12 * s, 1.38 + 0.066 * math.sin(a) ** 0.9, 0.158 * math.copysign(abs(math.cos(a)) ** 0.9, math.cos(a))))
            up.append((0, math.sin(a), math.cos(a)))
        p.sweep(path, [(0.05, 0.014)] + [(0.066, 0.02)] * (len(path) - 1), PACK, up=up)
        x, y = 0.147 * s, 0.965
        p.box((x, y, jacket_z(x, y) + 0.014), (0.045, 0.03, 0.02), PACK_STRAP)  # strap adjuster
    p.sweep([(x, 1.2, jacket_z(x, 1.2) + 0.018) for x in (-0.125, 0, 0.125)], [(0.022, 0.012)] * 3, PACK_STRAP, up=(0, 0, 1))  # sternum strap
    p.box((0, 1.2, jacket_z(0, 1.2) + 0.024), (0.034, 0.03, 0.014), JACKET_DARK)


def build_torso():
    p = Part()
    p.loft(JACKET_RINGS[:1] + [lowpoly.ring_at(JACKET_RINGS, 0.76)] + JACKET_RINGS[1:], jacket_color, segments=16, power=JACKET_POWER)
    zip_pts = [(0, y, jacket_z(0, y) + 0.004) for y in (0.725, 0.9, 1.1, 1.3)]
    p.sweep(zip_pts + [(0, 1.38, 0.158), (0, 1.445, 0.164)], [(0.008, 0.022)] * 6, JACKET_DARK, up=(0, 0, 1))
    for s in (-1, 1):  # pocket flaps
        p.sweep([(x * s, 0.93 - 0.02 * i, jacket_z(x, 0.93) + 0.006) for i, x in enumerate((0.07, 0.13, 0.19))], [(0.035, 0.012)] * 3, JACKET_LIGHT, up=(0, 0, 1))
    lowpoly.shoulders(p, JACKET_LIGHT)
    lowpoly.collar(p, JACKET, JACKET_DARK)
    # hood bunched between the collar and the bag
    p.sphere((0, 1.415, -0.12), 1.0, JACKET, segments=14, rings=8, scale=(0.2, 0.055, 0.08))
    build_pack(p)
    return p.mesh('Torso', shift=(0, -WAIST_Y, 0))


def face_color(c):
    nx, ny, nz = ((c[i] - HEAD[i]) / HEAD_R[i] for i in range(3))
    line = -0.58 + 0.45 * min(1, abs(nx) / 0.85) ** 2  # the beard rises from the mouth to the sideburns
    if nz < 0.05 or ny < line:
        return BEARD_DARK if nz < 0.3 else BEARD
    return SKIN if nz > 0.5 else SKIN_SHADE


def build_head():
    p = Part()
    lowpoly.head_shape(p, face_color)
    y = HEAD[1]
    p.cyl((0, 1.43, -0.01), 0.07, 0.08, SKIN_SHADE, segments=10)  # neck
    p.loft([(y - 0.005, 0.012, 0.012, 0, 0.13), (y - 0.04, 0.018, 0.02, 0, 0.15), (y - 0.07, 0.021, 0.021, 0, 0.152), (y - 0.082, 0.016, 0.012, 0, 0.144)],
           SKIN, segments=8)  # nose
    # full beard: moustache, mouth, and a rounded chin
    p.sweep([(-0.07, y - 0.125, 0.112), (-0.035, y - 0.1, 0.139), (0, y - 0.095, 0.146), (0.035, y - 0.1, 0.139), (0.07, y - 0.125, 0.112)],
            [(0.016, 0.02), (0.018, 0.028), (0.018, 0.028), (0.018, 0.028), (0.016, 0.02)], BEARD_DARK)
    p.sweep([(-0.03, y - 0.121, 0.137), (0, y - 0.12, 0.142), (0.03, y - 0.121, 0.137)], [(0.012, 0.012)] * 3, MOUTH)
    p.sphere((0, y - 0.142, 0.068), 1.0, BEARD, segments=12, rings=8, scale=(0.088, 0.045, 0.076))
    lowpoly.helmet(p, HELMET, HELMET_TRIM, HELMET_VENT)
    lowpoly.goggles(p, GOGGLE_FRAME, LENS, LENS_LIGHT, GOGGLE_STRAP)
    return p.mesh('Head', shift=(0, -NECK_Y, 0))


def ski_top(z, k):
    if 0.55 < z < 0.79 or z < -0.74:
        return PACK
    if k != 1 or z > 0.79:
        return SKI_EDGE
    return SKI_TOP


lowpoly.build_character(
    'skier',
    boot=lambda s: lowpoly.boot(s, BOOT, BOOT_SHADE, BOOT_DARK, SOLE, BUCKLE),
    shin=lambda s: lowpoly.shin(s, PANTS, PANTS_DARK, panel=PANTS_LIGHT),
    thigh=lambda s: lowpoly.thigh(s, PANTS, panel=PANTS_LIGHT, details=cargo_pocket(s)),
    pelvis=lambda: lowpoly.pelvis(PANTS),
    torso=build_torso,
    head=build_head,
    upper_arm=lambda: lowpoly.upper_arm(JACKET),
    forearm=lambda: lowpoly.forearm(JACKET, JACKET_DARK, GLOVE, GLOVE_ACCENT, PACK_STRAP),
    pole=lambda: lowpoly.pole(POLE, GRIP, GRIP, SKI_EDGE),
    ski=lambda: lowpoly.ski(SKI_EDGE, SKI_EDGE, ski_top, BINDING, heel_accent=PACK),
)
