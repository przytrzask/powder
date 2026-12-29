"""Shared toolkit for the POWDER character scripts (art/skier*.py).

Characters are low poly and flat coloured: every face gets one palette colour (a vertex colour
attribute), so the game renders a whole skier with a single material.

Coordinates are the game's: metres before the in-game SCALE, y up, +z forward (downhill), feet
at the origin. The game animates the parts separately, so each one is its own object with its
origin at the joint it moves around. Every character uses the same parts and joints, so any
model can be dropped in for another (L is the -x side, R the +x side):
  Pelvis          - seat of the pants; origin between the hip joints
  ThighL/R        - upper leg and knee cap; origin at the hip, hangs down -y to the knee
  ShinL/R         - lower leg and pants cuff; origin at the knee, hangs down -y to the ankle
  BootL/R         - origin at the ankle, stays flat on its ski
  Torso           - jacket, backpack, hood; origin at the waist
  Head            - face and headgear; origin at the neck
  UpperArmL/R     - sleeve and elbow; origin at the shoulder, hangs down -y to the elbow
  ForearmL/R      - sleeve, cuff and glove; origin at the elbow, hangs down -y to the grip
  SkiL/R          - centred, runs along z
  PoleL/R         - centred, runs along y, grip at +y
Arms, skis and poles are symmetrical, so left and right share a mesh.
"""

import math
import os

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(HERE, '..', 'public', 'models')

# Joints, matching src/scene/skierRig.ts.
SHOULDER = (0.33, 1.28, 0)
UPPER_ARM = 0.28  # shoulder to elbow
FOREARM = 0.32  # elbow to grip
LEG_X = 0.16  # hip, knee and ankle all sit this far out
ANKLE_Y = 0.2  # inside the boot shaft, hidden by the pants cuff
KNEE_Y = 0.47
HIP_Y = 0.76
WAIST_Y = 0.8  # origin of Torso, inside the top of the pelvis
NECK_Y = 1.44
SKI_AT = (0.16, 0.04, 0.1)
POLE_HALF = 0.53  # grip to the pole's centre (its mesh origin)
ARM_REST = 0.3

# game (y up, +z forward) -> Blender (z up, -y forward); the glTF exporter maps it back
GAME_TO_BLENDER = Matrix.Rotation(math.radians(90), 4, 'X')
UPRIGHT = Matrix.Rotation(math.radians(-90), 4, 'X')  # bmesh cones and spheres run along z


def rgba(hex_color):
    h = hex_color.lstrip('#')
    return tuple(int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)) + (1.0,)


def to_blender(v):
    return GAME_TO_BLENDER @ Vector(v)


class Part:
    """A bmesh built from coloured primitives, in game coordinates."""

    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new('Col')

    def paint(self, faces, color):
        """`color` is a hex string, or a function of a face's centre (game coordinates) returning one."""
        for f in faces:
            c = rgba(color(f.calc_center_median()) if callable(color) else color)
            for loop in f.loops:
                loop[self.col] = c

    def _finish(self, verts, color, matrix):
        bmesh.ops.transform(self.bm, matrix=matrix, verts=verts)
        self.paint({f for v in verts for f in v.link_faces}, color)

    @staticmethod
    def _matrix(center, rot):
        return Matrix.Translation(center) @ Euler(rot).to_matrix().to_4x4()

    def box(self, center, size, color, top=(1, 1), rot=(0, 0, 0)):
        """Axis-aligned box; `top` scales the upper face in x/z for a tapered block."""
        verts = bmesh.ops.create_cube(self.bm, size=1.0)['verts']
        for v in verts:
            if v.co.y > 0:
                v.co.x *= top[0]
                v.co.z *= top[1]
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        self._finish(verts, color, self._matrix(center, rot))

    def cyl(self, center, radius, height, color, segments=6, radius_top=None, scale=(1, 1, 1), rot=(0, 0, 0)):
        """Upright (y) cylinder or frustum."""
        verts = bmesh.ops.create_cone(
            self.bm, cap_ends=True, cap_tris=False, segments=segments,
            radius1=radius, radius2=radius if radius_top is None else radius_top, depth=height,
        )['verts']
        s = Matrix.Diagonal((*scale, 1))
        self._finish(verts, color, self._matrix(center, rot) @ s @ UPRIGHT)

    def sphere(self, center, radius, color, segments=8, rings=6, scale=(1, 1, 1), cut=None, cuts=(), deform=None):
        """Low-poly sphere; `cut=(point, normal)` removes everything behind that plane (`cuts`: several
        planes, e.g. two for a band). `deform(v) -> v` reshapes it, v relative to `center` after `scale`."""
        verts = bmesh.ops.create_uvsphere(self.bm, u_segments=segments, v_segments=rings, radius=radius)['verts']
        s = Matrix.Diagonal((*scale, 1))
        bmesh.ops.transform(self.bm, matrix=Matrix.Translation(center) @ s @ UPRIGHT, verts=verts)
        if deform:
            c = Vector(center)
            for v in verts:
                v.co = c + Vector(deform(v.co - c))
        for point, normal in ([cut] if cut else []) + list(cuts):
            edges = list({e for v in verts for e in v.link_edges})
            faces = list({f for v in verts for f in v.link_faces})
            res = bmesh.ops.bisect_plane(self.bm, geom=verts + edges + faces, plane_co=point, plane_no=normal, clear_inner=True)
            verts = [g for g in res['geom'] if isinstance(g, bmesh.types.BMVert)] + [v for v in verts if v.is_valid]
            verts = list({v for v in verts if v.is_valid})
        self._finish(verts, color, Matrix.Identity(4))

    def loft(self, rings, color, segments=8, power=2.0, caps=True, center=(0, 0, 0), rot=(0, 0, 0)):
        """Tube along y through `rings` of (y, rx, rz) or (y, rx, rz, cx, cz). The cross-section is a
        superellipse (power 2: ellipse, higher: boxier) with a face, not an edge, at the front (+z).
        `color` is a hex string or a function (ring index, segment index, face centre) -> hex, where
        segment 0 is the front face, counting towards +x, and caps get segment index None (face centres
        are in the loft's own frame). `rot` then `center` place the tube, e.g. rot=(0, 0, -pi/2) runs it along +x."""
        bm = self.bm
        e = 2 / power
        rows = []
        for r in rings:
            y, rx, rz = r[:3]
            cx, cz = r[3:5] if len(r) > 3 else (0, 0)
            row = []
            for k in range(segments):
                a = 2 * math.pi * (k + 0.5) / segments
                sx, cz_ = math.sin(a), math.cos(a)
                x = rx * math.copysign(abs(sx) ** e, sx)
                z = rz * math.copysign(abs(cz_) ** e, cz_)
                row.append(bm.verts.new((cx + x, y, cz + z)))
            rows.append(row)

        def paint(face, i, k):
            self.paint([face], color(i, k, face.calc_center_median()) if callable(color) else color)

        for i, (a, b) in enumerate(zip(rows, rows[1:])):
            for k in range(segments):
                # segment k spans vertices k-1..k, so segment 0 is centred on the front
                paint(bm.faces.new((a[k - 1], a[k], b[k], b[k - 1])), i, k)
        if caps:
            paint(bm.faces.new(list(reversed(rows[0]))), 0, None)
            paint(bm.faces.new(rows[-1]), len(rows) - 2, None)
        if center != (0, 0, 0) or rot != (0, 0, 0):
            bmesh.ops.transform(bm, matrix=self._matrix(center, rot), verts=[v for row in rows for v in row])

    def sweep(self, points, sizes, color, up=(0, 1, 0)):
        """Bar with a rectangular section along the path `points`; `sizes[i]` is the (width, height) of
        the section at points[i], height measured along `up` (squared to the path), width across.
        `up` may be a list, one per point, for a path that turns over (a strap across a shoulder)."""
        bm = self.bm
        pts = [Vector(p) for p in points]
        ups = [Vector(u) for u in up] if isinstance(up, list) else [Vector(up)] * len(pts)
        rows = []
        for i, (p, (w, h)) in enumerate(zip(pts, sizes)):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            side = t.cross(ups[i]).normalized()
            hv = side.cross(t).normalized()
            rows.append([bm.verts.new(p + side * (w / 2) * sx + hv * (h / 2) * sy) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        faces = []
        for a, b in zip(rows, rows[1:]):
            for k in range(4):
                j = (k + 1) % 4
                faces.append(bm.faces.new((a[k], a[j], b[j], b[k])))
        faces += [bm.faces.new(list(reversed(rows[0]))), bm.faces.new(rows[-1])]
        self.paint(faces, color)

    def close(self, color):
        """Caps every open edge left by a cut, so the shells are closed and their normals face out."""
        rims = [e for e in self.bm.edges if e.is_boundary]
        self.paint(bmesh.ops.holes_fill(self.bm, edges=rims, sides=0)['faces'], color)

    def mesh(self, name, shift=(0, 0, 0)):
        """`shift` re-origins the part after authoring it in absolute game coordinates, e.g. Torso
        is written in the whole skier's y values but needs its origin at the waist, not the feet."""
        if shift != (0, 0, 0):
            bmesh.ops.translate(self.bm, vec=Vector(shift), verts=self.bm.verts)
        bmesh.ops.transform(self.bm, matrix=GAME_TO_BLENDER, verts=self.bm.verts)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        # the viewport, the preview render and the glTF exporter all read the active colour
        me.color_attributes.active_color_name = 'Col'
        me.color_attributes.render_color_index = 0
        return me


# Rounded parts the characters share: the colours, the cut and a few details change. The builders that
# take a Part add to it; the others return a finished mesh. A `color` may be a function wherever `loft`
# or `Part.paint` takes one.


def shin(s, pants, hem, panel=None):
    """Lower leg of loose ski pants, bunched over the boot. `panel` colours the front below the knee."""
    p = Part()
    x = LEG_X * s

    def color(i, k, c):
        return panel if panel and k in (11, 0, 1) and c.y > 0.4 else pants

    p.loft([(0.255, 0.116, 0.143, x, 0.01), (0.285, 0.118, 0.145, x, 0.01)], hem, segments=12, power=2.4)
    p.loft([(0.28, 0.115, 0.141, x, 0.01), (0.31, 0.119, 0.146, x, 0.01), (0.34, 0.108, 0.133, x, 0.007), (0.37, 0.113, 0.139, x, 0.007),
            (0.405, 0.104, 0.127, x, 0.003), (0.49, 0.1, 0.12, x, 0)], color, segments=12, power=2.4)
    return p.mesh('Shin', shift=(-x, -KNEE_Y, 0))


def thigh(s, pants, panel=None, details=None):
    """Upper leg with a round knee and hip centred on their joints, so the leg folds without opening a
    gap. `details(p, x)` adds pockets and the like."""
    p = Part()
    x = LEG_X * s

    def color(i, k, c):
        return panel if panel and k in (11, 0, 1) and c.y < 0.56 else pants

    p.sphere((x, KNEE_Y, 0.005), 0.112, (lambda c: panel if c.z > 0.055 and abs(c.x - x) < 0.075 else pants) if panel else pants,
             segments=12, rings=8, scale=(0.92, 1, 1.07))
    p.loft([(0.47, 0.102, 0.122, x, 0), (0.55, 0.109, 0.128, x, 0), (0.6, 0.106, 0.123, x, 0), (0.68, 0.113, 0.131, x, 0),
            (HIP_Y, 0.115, 0.132, x, 0)], color, segments=12, power=2.4)
    p.sphere((x, HIP_Y, 0), 0.115, pants, segments=12, rings=8, scale=(1, 1, 1.12))
    if details:
        details(p, x)
    return p.mesh('Thigh', shift=(-x, -HIP_Y, 0))


def pelvis(pants):
    p = Part()
    # tapered at the top, so it stays under the jacket when the hips tip
    p.loft([(0.72, 0.235, 0.136), (0.79, 0.238, 0.138), (0.86, 0.18, 0.09)], pants, segments=12, power=3)
    return p.mesh('Pelvis', shift=(0, -HIP_Y, 0))


def boot(s, shell, shade, dark, tread, buckle, sole=None, heel=None):
    """Buckled ski boot. The pants cuff covers everything above y ~0.28, so the detail sits low. `sole`
    is a stripe round the bottom of the shell, `heel` the colour of the back of the cuff."""
    p = Part()
    x = LEG_X * s
    p.box((x, 0.069, 0.03), (0.15, 0.014, 0.31), tread)
    p.box((x, 0.088, 0.03), (0.16, 0.028, 0.32), sole or dark)
    p.box((x, 0.092, 0.195), (0.12, 0.022, 0.03), dark)  # the lips the binding clamps
    p.box((x, 0.094, -0.14), (0.12, 0.026, 0.03), dark)
    # shell: a rounded toe box rising into the cuff
    p.loft([(0.1, 0.08, 0.15, x, 0.03), (0.15, 0.08, 0.148, x, 0.025), (0.2, 0.078, 0.13, x, 0.005), (0.34, 0.085, 0.118, x, -0.02)],
           shell, segments=12, power=2.6)
    p.loft([(0.1, 0.076, 0.05, x, 0.13), (0.16, 0.07, 0.045, x, 0.125)], shade, segments=10, power=2.6)  # toe cap
    p.box((x, 0.115, -0.12), (0.15, 0.05, 0.06), heel or shade)
    if heel:
        p.loft([(0.14, 0.062, 0.03, x, -0.113), (0.2, 0.066, 0.034, x, -0.112), (0.29, 0.062, 0.03, x, -0.118)], heel, segments=8, power=2.6)
    # buckles across the instep, tilted to follow it
    for y, z, tilt in ((0.165, 0.158, 0.75), (0.24, 0.128, 0.35)):
        bx = x + 0.04 * s
        p.box((bx, y, z), (0.066, 0.032, 0.03), dark, rot=(tilt, 0, 0))
        p.box((bx, y + 0.008, z + 0.016), (0.044, 0.016, 0.012), buckle, rot=(tilt, 0, 0))
        p.box((x - 0.03 * s, y - 0.004, z - 0.004), (0.06, 0.022, 0.022), shade, rot=(tilt, 0, 0))
    p.cyl((x + 0.084 * s, 0.235, -0.035), 0.022, 0.012, buckle, segments=8, rot=(0, 0, math.pi / 2))  # cuff hinge
    return p.mesh('Boot', shift=(-x, -ANKLE_Y, 0))


# Jacket body: (y, half width, half depth), a superellipse of power JACKET_POWER.
JACKET_POWER = 2.8
JACKET_RINGS = [(0.72, 0.262, 0.16), (0.79, 0.264, 0.163), (0.93, 0.26, 0.164), (1.06, 0.264, 0.166), (1.2, 0.272, 0.165),
                (1.26, 0.272, 0.162), (1.32, 0.262, 0.155), (1.37, 0.225, 0.145), (1.41, 0.16, 0.13)]
# Shoulders: (x, centre height, half height, half depth) out from the collar, down over the shoulder
# joint and the top of the sleeve, so the arm can turn under them.
SHOULDER_RINGS = [(0.08, 1.39, 0.05, 0.14), (0.16, 1.372, 0.054, 0.148), (0.23, 1.346, 0.058, 0.146), (0.29, 1.318, 0.06, 0.13),
                  (0.335, 1.298, 0.058, 0.105), (0.365, 1.29, 0.046, 0.08), (0.38, 1.288, 0.022, 0.042)]


def ring_at(rings, y):
    """A loft's ring at height y, between the given ones."""
    for a, b in zip(rings, rings[1:]):
        if a[0] <= y <= b[0] or b[0] <= y <= a[0]:
            t = (y - a[0]) / (b[0] - a[0])
            return (y, *(u + (v - u) * t for u, v in zip(a[1:], b[1:])))
    raise ValueError(y)


def jacket_z(x, y):
    """Front of the jacket at (x, y), so trims sit on the fabric; the back is at minus this."""
    _, rx, rz = ring_at(JACKET_RINGS, y)
    return rz * max(0.0, 1 - abs(x / rx) ** JACKET_POWER) ** (1 / JACKET_POWER)


def quilted(rings, seams, puff):
    """Rings for a quilted loft: drawn in at each seam, puffed out between them. Every fourth step of the
    loft (index % 4 == 0) is the thin seam itself, for a darker colour. `puff` may be a function of y."""
    puff_at = puff if callable(puff) else lambda _: puff

    def at(y, amount):
        grow = amount * puff_at(y)
        y, rx, rz, *rest = ring_at(rings, y)
        return (y, rx + grow, rz + grow, *(rest or (0, 0)))

    out = []
    for a, b in zip(seams, seams[1:]):
        h = b - a
        thin = math.copysign(0.005, h)
        out += [at(a, -0.5), at(a + thin, -0.5), at(a + h * 0.32, 1), at(a + h * 0.72, 1)]
    return out + [at(seams[-1], -0.5)]


def shoulders(p, color, grow=0.0):
    for s in (-1, 1):
        # lofted along x: the loft's own y runs along +x and its x offset is minus the height
        p.loft([(x * s, hh + grow, hd + grow, -y, 0) for x, y, hh, hd in SHOULDER_RINGS], color, segments=12, power=2.2, rot=(0, 0, -math.pi / 2))


def collar(p, color, lining):
    """Funnel collar round the neck, with a rolled lip."""
    p.loft([(1.36, 0.165, 0.15, 0, -0.005), (1.41, 0.155, 0.15, 0, 0.0), (1.448, 0.156, 0.152, 0, 0.006)], color, segments=16, power=2.4)
    p.loft([(1.442, 0.16, 0.156, 0, 0.006), (1.456, 0.158, 0.154, 0, 0.006)], lining, segments=16, power=2.4)


UPPER_SLEEVE = [(0.0, 0.07, 0.072), (-0.1, 0.066, 0.068), (-UPPER_ARM, 0.06, 0.062)]
FORE_SLEEVE = [(0.0, 0.06, 0.062), (-0.2, 0.057, 0.059), (-0.245, 0.062, 0.064)]


def upper_arm(sleeve, seam=None, puff=0.0):
    """Sleeve down to the elbow. Round at both joints, so it stays closed however the arm turns. With a
    `seam` colour the sleeve is quilted, `puff` metres thicker."""
    p = Part()
    p.sphere((0, 0, 0), 0.07 + puff, sleeve, segments=12, rings=8, scale=(1, 1, 1.03))
    if seam:
        p.loft(quilted(UPPER_SLEEVE, (-0.05, -0.165, -UPPER_ARM), puff), lambda i, k, c: seam if i % 4 == 0 else sleeve, segments=12, power=2.2)
    else:
        # a few soft folds, so the sleeve catches light along its length
        p.loft([(0.0, 0.07, 0.072), (-0.09, 0.067, 0.069), (-0.15, 0.069, 0.071), (-0.19, 0.062, 0.064), (-0.235, 0.066, 0.068), (-UPPER_ARM, 0.06, 0.062)],
               sleeve, segments=12, power=2.2)
    p.sphere((0, -UPPER_ARM, 0), 0.0615 + puff * 0.7, sleeve, segments=12, rings=8)
    return p.mesh('UpperArm')


def forearm(sleeve, cuff, glove, panel, strap, seam=None, puff=0.0):
    """Sleeve from the elbow, cuff and glove: `panel` is the padded back of the hand, `strap` the wrist strap."""
    p = Part()
    if seam:
        p.loft(quilted(FORE_SLEEVE, (0.0, -0.12, -0.24), puff), lambda i, k, c: seam if i % 4 == 0 else sleeve, segments=12, power=2.2)
    else:
        p.loft([(0.0, 0.06, 0.062), (-0.05, 0.063, 0.065), (-0.1, 0.057, 0.059), (-0.15, 0.061, 0.063), (-0.2, 0.057, 0.059), (-0.245, 0.062, 0.064)],
               sleeve, segments=12, power=2.2)
    p.loft([(-0.232, 0.064 + puff * 0.5, 0.066 + puff * 0.5), (-0.282, 0.071, 0.073, 0, 0.004)], cuff, segments=12, power=2.2)
    # below the cuff there is only the glove, closed round the grip
    g = -FOREARM
    p.loft([(g + 0.078, 0.055, 0.058, 0, 0.002), (g + 0.018, 0.062, 0.066, 0, 0.006)], strap, segments=10)
    p.loft([(g + 0.03, 0.056, 0.062, 0, 0.01), (g - 0.002, 0.06, 0.068, 0, 0.012), (g - 0.052, 0.058, 0.066, 0, 0.014),
            (g - 0.092, 0.052, 0.06, 0, 0.012), (g - 0.107, 0.04, 0.046, 0, 0.01)],
           lambda i, k, c: panel if k in (3, 9) and i < 3 else glove, segments=12, power=2.6)
    p.loft([(g + 0.013, 0.044, 0.008, 0, 0.074), (g - 0.042, 0.046, 0.008, 0, 0.078)], panel, segments=8, power=3)  # padded back
    p.sweep([(-0.05, g - 0.057, 0.075), (0, g - 0.06, 0.08), (0.05, g - 0.057, 0.075)], [(0.012, 0.014)] * 3, panel)  # knuckles
    p.loft([(-0.0, 0.017, 0.019), (-0.055, 0.016, 0.018), (-0.07, 0.011, 0.012)], glove, segments=8, center=(0, g + 0.018, 0.075), rot=(0.5, 0, 0))  # thumb
    return p.mesh('Forearm')


# Head and headgear.
HEAD = (0, 1.6, 0)
HEAD_R = (0.138, 0.18, 0.16)  # half width, half height, half depth
HELMET = (0, 1.622, -0.012)


def head_shape(p, color, segments=16, rings=12):
    """Face and back of the head: narrower towards the chin, flat in front. `color` as for Part.paint."""
    hx, hy, hz = HEAD_R

    def shape(v):
        x, y, z = v
        if y < 0.15 * hy:
            x *= 1 - 0.24 * min(1, (0.15 - y / hy) / 1.1)
        if z > 0.4 * hz:
            z = hz * (0.4 + (z / hz - 0.4) * 0.72)
        return x, y, z

    p.sphere(HEAD, 1.0, color, segments=segments, rings=rings, scale=HEAD_R, deform=shape)


def helmet(p, shell, trim, vent, size=(0.186, 0.196, 0.208), edge=((0, 1.6, 0), (0, 1, -0.36))):
    """Hard shell cut at the plane `edge` (higher over the goggles than at the nape), with a rolled rim and vents."""
    grown = tuple(r + 0.006 for r in size)
    p.sphere(HELMET, 1.0, shell, segments=24, rings=16, scale=size, cut=edge)
    (_, y, _), (nx, ny, nz) = edge
    p.sphere(HELMET, 1.0, trim, segments=24, rings=16, scale=grown, cuts=(edge, ((0, y + 0.02, 0), (-nx, -ny, -nz))))
    p.close(trim)
    # three rows of vents running front to back over the crown
    for x, angles in ((-0.075, (-0.35, 0.35)), (0, (-0.6, 0, 0.6)), (0.075, (-0.35, 0.35))):
        for a in angles:
            r = math.sqrt(1 - (x / size[0]) ** 2)
            p.box((x, HELMET[1] + size[1] * r * math.cos(a), HELMET[2] + size[2] * r * math.sin(a)), (0.022, 0.006, 0.07), vent,
                  rot=(a, 0, -math.asin(x / size[0]) * 0.9))


def goggles(p, frame, lens, shine, strap, size=(0.186, 0.196, 0.208), y=1.612):
    """Wide goggles wrapped round the face, and their strap round the back of the helmet."""
    band = tuple(r + 0.009 for r in size)
    p.sphere(HELMET, 1.0, strap, segments=24, rings=16, scale=band,
             cuts=(((0, y - 0.004, 0), (0, 1, 0.12)), ((0, y + 0.042, 0), (0, -1, -0.12)), ((0, 0, 0.12), (0, 0, -1))))
    p.close(strap)

    def slab(half_w, half_h, back, front, color, cols=10, rows=3):
        """Rounded shield bent round a cylinder in front of the eyes, notched over the nose."""
        radius, axis = 0.215, -0.025
        grid = {}
        for side, d in ((0, front), (1, back)):
            for i in range(cols + 1):
                u = 2 * i / cols - 1
                h = half_h * max(0.45, (1 - abs(u) ** 3.2) ** (1 / 3.2))
                notch = 0.024 * max(0, 1 - abs(u) / 0.28)
                for j in range(rows + 1):
                    v = -h + notch + (2 * h - notch) * j / rows
                    a = u * half_w / radius
                    grid[side, i, j] = p.bm.verts.new(((radius + d) * math.sin(a), y + v, axis + (radius + d) * math.cos(a)))
        for i in range(cols):
            for j in range(rows):
                f = p.bm.faces.new([grid[0, i, j], grid[0, i + 1, j], grid[0, i + 1, j + 1], grid[0, i, j + 1]])
                p.paint([f], color(i, j) if callable(color) else color)
                f = p.bm.faces.new([grid[1, i, j], grid[1, i, j + 1], grid[1, i + 1, j + 1], grid[1, i + 1, j]])
                p.paint([f], color(i, j) if callable(color) else color)
        edge = [(i, 0) for i in range(cols)] + [(cols, j) for j in range(rows)] + [(i, rows) for i in range(cols, 0, -1)] + [(0, j) for j in range(rows, 0, -1)]
        for a, b in zip(edge, edge[1:] + edge[:1]):
            p.paint([p.bm.faces.new([grid[0, *a], grid[1, *a], grid[1, *b], grid[0, *b]])], color(0, 0) if callable(color) else color)

    slab(0.168, 0.058, -0.06, 0.02, frame)
    slab(0.146, 0.043, 0.0, 0.027, lambda i, j: shine if j == 2 or (j == 1 and i in (6, 7)) else lens)


def pole(shaft, grip, basket, tip):
    """The grip stays in the glove; the basket ends at the ankles, not below the skis."""
    p = Part()
    p.cyl((0, 0.05, 0), 0.016, 0.94, shaft, segments=8)
    p.cyl((0, 0.51, 0), 0.026, 0.12, grip, segments=8, radius_top=0.02)  # short enough to stay inside the glove
    p.cyl((0, -0.35, 0), 0.05, 0.014, basket, segments=10, radius_top=0.036)
    p.cyl((0, -0.44, 0), 0.004, 0.04, tip, radius_top=0.016)
    return p.mesh('Pole')


def ski(base, side, top, binding, heel_accent=None, shovel=0.007):
    """Rounded tip and tail; `shovel` is how much wider (each side) the tip is than the waist; the tail stays narrow, clear of a pole held beside it. `top(z, k)` is the colour of the top sheet at z (-0.9 tail
    to 0.9 tip), k 0, 1 or 2 across it (1 the wide middle strip)."""
    p = Part()
    bm = p.bm
    length, thick, across = 0.9, 0.045, (1, 0.52, -0.52, -1)
    zs = [-0.9, -0.885, -0.86, -0.82, -0.74, -0.6, -0.45, -0.3, -0.1, 0.1, 0.3, 0.45, 0.55, 0.62, 0.68, 0.74, 0.79, 0.83, 0.86, 0.885, 0.9]
    rings = []
    for z in zs:
        a = abs(z)
        w = 0.06 + (shovel if z > 0 else min(shovel, 0.007)) * min(1, a / 0.7) ** 2
        if a > 0.74:
            w *= max(0.3, math.sqrt(1 - ((a - 0.74) / (length - 0.733)) ** 2))
        lift = 0.1 * max(0, (z - 0.58) / 0.32) ** 1.7 if z > 0 else 0.03 * max(0, (a - 0.76) / 0.14) ** 1.5
        t = thick * (0.65 if a > 0.86 else 0.85 if a > 0.74 else 1)
        lo, hi = lift - thick / 2, lift - thick / 2 + t
        rings.append([bm.verts.new((x, y, z)) for x, y in [(-w, lo), (w, lo)] + [(w * c, hi) for c in across]])
    for i, (a, b) in enumerate(zip(rings, rings[1:])):
        z = (zs[i] + zs[i + 1]) / 2
        for j in range(6):
            color = base if j == 0 else top(z, j - 2) if 2 <= j <= 4 else side
            p.paint([bm.faces.new((a[j], a[(j + 1) % 6], b[(j + 1) % 6], b[j]))], color)
    p.paint([bm.faces.new(list(reversed(rings[0]))), bm.faces.new(rings[-1])], side)
    # bindings in front of and behind the boot
    p.box((0, 0.034, 0.12), (0.085, 0.028, 0.11), binding)
    p.box((0, 0.056, 0.112), (0.07, 0.03, 0.06), binding, top=(0.8, 0.6))
    p.box((0, 0.034, -0.25), (0.085, 0.028, 0.12), binding)
    p.box((0, 0.062, -0.255), (0.075, 0.04, 0.075), binding, top=(0.85, 0.7))
    p.box((0, 0.082, -0.285), (0.045, 0.012, 0.07), heel_accent or binding, rot=(0.25, 0, 0))  # heel lever
    return p.mesh('Ski')


def _add(name, mesh, material, location=(0, 0, 0), rot_x=0.0, parent=None):
    if not mesh.materials:
        mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    obj.location = to_blender(location)
    obj.rotation_euler = (rot_x, 0, 0)  # game x == Blender x
    return obj


def _material():
    mat = bpy.data.materials.new('Skier')
    if mat.node_tree is None:  # Blender < 5 creates materials without nodes
        mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    mat.node_tree.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.7
    return mat


def _render_previews(name):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    shading = scene.display.shading
    shading.light = 'STUDIO'
    shading.color_type = 'VERTEX'
    shading.show_shadows = True
    shading.show_cavity = True
    scene.display.shadow_focus = 0.4
    scene.render.resolution_x = 700
    scene.render.resolution_y = 900
    world = bpy.data.worlds.new('Sky')
    world.color = (0.85, 0.9, 0.97)
    scene.world = world

    cam = bpy.data.objects.new('PreviewCamera', bpy.data.cameras.new('PreviewCamera'))
    scene.collection.objects.link(cam)
    cam.data.lens = 70
    scene.camera = cam
    target = Vector((0, 0, 0.9))
    # front = game +z = Blender -y
    for label, pos in (('front', (1.5, -3.6, 1.6)), ('back', (-1.5, 3.6, 1.9))):
        cam.location = pos
        cam.rotation_euler = (target - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(HERE, f'preview-{name}-{label}.png')
        bpy.ops.render.render(write_still=True)


def build_character(name, *, boot, shin, thigh, pelvis, torso, head, upper_arm, forearm, pole, ski):
    """Each argument after `name` is a function returning that part's mesh; `boot`, `shin` and `thigh`
    are called with the side, -1 (left, -x) or 1 (right).

    Writes public/models/<name>.glb, art/<name>.blend and art/preview-<name>-{front,back}.png.
    """
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat = _material()

    # laid out in a rest pose: standing up, arms swung back a little, pole grip in the glove
    pelvis_obj = _add('Pelvis', pelvis(), mat, (0, HIP_Y, 0))
    torso_obj = _add('Torso', torso(), mat, (0, WAIST_Y - HIP_Y, 0), parent=pelvis_obj)
    head_obj = _add('Head', head(), mat, (0, NECK_Y - WAIST_Y, 0), parent=torso_obj)
    parts = [pelvis_obj, torso_obj, head_obj]
    upper_mesh, fore_mesh, pole_mesh, ski_mesh = upper_arm(), forearm(), pole(), ski()
    for side, s in ((-1, 'L'), (1, 'R')):
        thigh_obj = _add(f'Thigh{s}', thigh(side), mat, (LEG_X * side, 0, 0), parent=pelvis_obj)
        shin_obj = _add(f'Shin{s}', shin(side), mat, (0, KNEE_Y - HIP_Y, 0), parent=thigh_obj)
        boot_obj = _add(f'Boot{s}', boot(side), mat, (0, ANKLE_Y - KNEE_Y, 0), parent=shin_obj)
        ski_obj = _add(f'Ski{s}', ski_mesh, mat, (SKI_AT[0] * side - LEG_X * side, SKI_AT[1] - ANKLE_Y, SKI_AT[2]), parent=boot_obj)
        upper_obj = _add(
            f'UpperArm{s}', upper_mesh, mat, (SHOULDER[0] * side, SHOULDER[1] - WAIST_Y, SHOULDER[2]), rot_x=ARM_REST, parent=torso_obj
        )
        fore_obj = _add(f'Forearm{s}', fore_mesh, mat, (0, -UPPER_ARM, 0), rot_x=-ARM_REST, parent=upper_obj)
        tilt = 0.6
        pole_at = (0, -FOREARM - POLE_HALF * math.cos(tilt), -POLE_HALF * math.sin(tilt))
        pole_obj = _add(f'Pole{s}', pole_mesh, mat, pole_at, rot_x=tilt, parent=fore_obj)
        parts += [thigh_obj, shin_obj, boot_obj, ski_obj, upper_obj, fore_obj, pole_obj]

    for obj in parts:
        print(f'[{name}] {obj.name}: {sum(len(p.vertices) - 2 for p in obj.data.polygons)} tris')

    os.makedirs(MODELS, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(MODELS, f'{name}.glb'), export_format='GLB', export_yup=True, export_apply=True,
        export_vertex_color='ACTIVE', export_animations=False, export_cameras=False, export_lights=False,
    )
    _render_previews(name)
    bpy.context.preferences.filepaths.save_version = 0  # no .blend1 backups next to the scripts
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, f'{name}.blend'))
