"""Second skier: steel-blue quilted jacket with a black hood, black pants, black matte helmet with a
peak, white goggles with an amber lens, grey camo neck gaiter over the face, black boots with red
accents, black skis with red tips. Writes public/models/skier-blue.glb.

    /Applications/Blender.app/Contents/MacOS/Blender -b -P art/skier_blue.py

Shared building blocks, joints and export live in art/lowpoly.py.
"""

import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lowpoly  # noqa: E402
from lowpoly import HEAD, HEAD_R, HELMET, JACKET_POWER, JACKET_RINGS, NECK_Y, WAIST_Y, Part, jacket_z  # noqa: E402

# Palette picked from the reference photo. "Black" is a range of charcoals, lightest on the parts that
# stick out (knees, backs of the hands), so the legs and gloves keep their shape.
JACKET = '#5a84ac'
JACKET_LIGHT = '#6f98be'
JACKET_DARK = '#3f6488'
BLACK = '#242529'
HOOD = '#36373c'
PANTS = '#414247'
PANTS_LIGHT = '#5a5b61'
PANTS_DARK = '#2b2c30'
BOOT = '#34353a'
BOOT_SHADE = '#45464c'
BOOT_DARK = '#1f2023'
BOOT_RED = '#d4302a'
BUCKLE = '#b9bdc3'
SOLE = '#1c1d1f'
GAITER = '#707378'
GAITER_DARK = '#4b4e53'
GAITER_LIGHT = '#9a9da2'
HELMET_SHELL = '#3a3b40'
HELMET_TRIM = '#222327'
HELMET_VENT = '#17181b'
GOGGLE_FRAME = '#eeeeee'
LENS = '#e0782c'
LENS_LIGHT = '#f2b066'
GOGGLE_STRAP = '#d9dadd'
GLOVE = '#36373c'
GLOVE_LIGHT = '#5a5b61'
POLE = '#565960'
GRIP = '#d7d9dc'
BASKET = '#1f2023'
TIP = '#b9bdc3'
SKI_BASE = '#1a1b1e'
SKI_SIDE = '#e8e8ea'
SKI_TOP = '#2e3036'
BINDING = '#1f2024'

PUFF = 0.02  # how far the quilting stands out between its seams
SEAMS = (0.755, 0.865, 0.975, 1.085, 1.195, 1.3)


def puff(y):
    """Flatter towards the hem, which has to clear the legs when the skier folds up."""
    return PUFF * min(1, 0.25 + max(0, y - 0.78) / 0.3)


def quilt_color(i, k, c):
    return JACKET_DARK if i % 4 == 0 else JACKET


def build_torso():
    p = Part()
    # steel-blue jacket down to the hips, quilted, with a dark hem
    p.loft([(0.715, 0.256, 0.155), (0.76, 0.264, 0.163)], JACKET_DARK, segments=16, power=JACKET_POWER)
    p.loft(lowpoly.quilted(JACKET_RINGS, SEAMS, puff), quilt_color, segments=16, power=JACKET_POWER)
    p.loft([lowpoly.ring_at(JACKET_RINGS, y) for y in (1.295, 1.32, 1.37, 1.41)], JACKET_LIGHT, segments=16, power=JACKET_POWER)
    lowpoly.shoulders(p, JACKET_LIGHT, grow=0.016)
    lowpoly.collar(p, JACKET, JACKET_DARK)
    p.sweep([(0, y, jacket_z(0, y) + puff(y) + 0.004) for y in (0.725, 0.9, 1.1, 1.3)] + [(0, 1.38, 0.162), (0, 1.445, 0.166)], [(0.01, 0.026)] * 6, BLACK, up=(0, 0, 1))
    # black strip across the chest, zipped side pockets
    p.sweep([(x, 1.255, jacket_z(x, 1.255) + PUFF + 0.004) for x in (-0.2, -0.1, 0, 0.1, 0.19)], [(0.032, 0.012)] * 5, BLACK, up=(0, 0, 1))
    for s in (-1, 1):
        p.sweep([(x * s, y, jacket_z(x, y) + puff(y) + 0.004) for x, y in ((0.12, 0.98), (0.16, 0.89), (0.18, 0.81))], [(0.014, 0.014)] * 3, JACKET_DARK, up=(0, 0, 1))
    build_hood(p)
    return p.mesh('Torso', shift=(0, -WAIST_Y, 0))


def build_hood(p):
    """Big black hood lying open on the back: a pointed bag with a rolled edge round the neck."""
    def droop(v):
        x, y, z = v
        t = max(0, -y / 0.12)  # tapers to a rounded point towards the bottom
        return x * (1 - 0.45 * t ** 1.5), y, z * (1 - 0.3 * t)

    p.sphere((0, 1.345, -0.195), 1.0, HOOD, segments=16, rings=12, scale=(0.235, 0.12, 0.105), deform=droop)
    rim = [(math.sin(a) * 0.185, 1.41 + 0.015 * math.cos(a), -0.02 - 0.155 * math.cos(a)) for a in (-1.35, -1.1, -0.75, -0.4, 0, 0.4, 0.75, 1.1, 1.35)]
    p.sweep(rim, [(0.01, 0.012), (0.035, 0.04)] + [(0.05, 0.055)] * 5 + [(0.035, 0.04), (0.01, 0.012)], PANTS_LIGHT)
    p.sweep([(0, 1.4, -0.288), (0, 1.345, -0.302), (0, 1.29, -0.28), (0, 1.24, -0.235)], [(0.012, 0.008)] * 4, BLACK, up=(0, 0, -1))  # seam


def camo(c):
    """Blotches a few faces wide."""
    v = math.sin(c.x * 38 + c.y * 17) + math.sin(c.y * 47 - c.x * 13 + 1.3) + math.sin(c.z * 41 + c.y * 23)
    return GAITER_DARK if v < -0.65 else GAITER_LIGHT if v > 0.8 else GAITER


def build_head():
    p = Part()
    # head wrapped in a camo gaiter up to the goggles, down into the collar
    lowpoly.head_shape(p, camo, segments=20, rings=16)
    p.loft([(1.4, 0.105, 0.11), (1.44, 0.108, 0.118, 0, 0.004), (1.475, 0.102, 0.116, 0, 0.008), (1.515, 0.07, 0.085, 0, 0.008)],
           lambda i, k, c: GAITER_DARK if i == 2 else camo(c), segments=16)  # the fold under the chin is in shadow
    y = HEAD[1]
    p.loft([(y - 0.0, 0.016, 0.014, 0, 0.13), (y - 0.045, 0.026, 0.024, 0, 0.142), (y - 0.085, 0.03, 0.016, 0, 0.138)], GAITER, segments=8)  # nose under it
    # full helmet, down over the ears, with a peak over the goggles
    edge = ((0, 1.58, 0), (0, 1, -0.4))
    size = (0.19, 0.2, 0.216)
    lowpoly.helmet(p, HELMET_SHELL, HELMET_TRIM, HELMET_VENT, size=size, edge=edge)
    for s in (-1, 1):
        p.sphere((0.15 * s, 1.545, -0.02), 1.0, HELMET_TRIM, segments=10, rings=8, scale=(0.034, 0.062, 0.062))  # ear pad
    peak = [(math.sin(a) * 0.178, HELMET[1] + 0.066 - 0.012 * abs(math.sin(a)), HELMET[2] + 0.225 * math.cos(a)) for a in (-1, -0.66, -0.33, 0, 0.33, 0.66, 1)]
    p.sweep(peak, [(0.02, 0.014), (0.07, 0.016), (0.09, 0.018), (0.095, 0.018), (0.09, 0.018), (0.07, 0.016), (0.02, 0.014)], HELMET_TRIM)
    lowpoly.goggles(p, GOGGLE_FRAME, LENS, LENS_LIGHT, GOGGLE_STRAP, size=size)
    return p.mesh('Head', shift=(0, -NECK_Y, 0))


def side_zip(s):
    def add(p, x):
        p.box((x + 0.112 * s, 0.63, 0.0), (0.012, 0.2, 0.016), PANTS_DARK)
    return add


def ski_top(z, k):
    if z > 0.7 or z < -0.8 or 0.5 < z < 0.56:
        return BOOT_RED
    return SKI_TOP if k == 1 else SKI_BASE


lowpoly.build_character(
    'skier-blue',
    boot=lambda s: lowpoly.boot(s, BOOT, BOOT_SHADE, BOOT_DARK, SOLE, BUCKLE, sole=BOOT_RED, heel=BOOT_RED),
    shin=lambda s: lowpoly.shin(s, PANTS, PANTS_DARK, panel=PANTS_LIGHT),
    thigh=lambda s: lowpoly.thigh(s, PANTS, panel=PANTS_LIGHT, details=side_zip(s)),
    pelvis=lambda: lowpoly.pelvis(PANTS),
    torso=build_torso,
    head=build_head,
    upper_arm=lambda: lowpoly.upper_arm(JACKET, seam=JACKET_DARK, puff=PUFF * 1.25),
    forearm=lambda: lowpoly.forearm(JACKET, JACKET_DARK, GLOVE, GLOVE_LIGHT, BLACK, seam=JACKET_DARK, puff=PUFF),
    pole=lambda: lowpoly.pole(POLE, GRIP, BASKET, TIP),
    ski=lambda: lowpoly.ski(SKI_BASE, SKI_SIDE, ski_top, BINDING, heel_accent=BOOT_RED, shovel=0.024),
)
