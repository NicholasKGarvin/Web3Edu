# The infinity-pencil logo as a 3D model: a hexagonal pencil bent along a lemniscate,
# eraser + metal ferrule at one end, sharpened wood cone + graphite at the other.
import bpy, bmesh, sys, os, math
from mathutils import Vector, Matrix
OUT = os.path.abspath(sys.argv[-1])
bpy.ops.wm.read_factory_settings(use_empty=True)
A = 1.0            # lemniscate size (half width)
R = 0.06           # pencil radius
GAP = 1.45         # radians left open where the tip meets the eraser
def lem(t):
    s, c = math.sin(t), math.cos(t); d = 1 + s * s
    # small z lift so the crossing passes over itself
    return Vector((A * c / d, A * s * c / d, 0.11 * math.sin(t)))
# the curve passes the centre at t = pi/2 and 3pi/2; open it around 3pi/2
t0 = 1.5 * math.pi + GAP / 2; t1 = t0 + 2 * math.pi - GAP
N = 420
pts = [lem(t0 + (t1 - t0) * i / N) for i in range(N + 1)]
# tube with a hexagonal cross-section, parallel-transport frames
SIDES = 6
bm = bmesh.new(); rings = []
T = [(pts[min(i + 1, N)] - pts[max(i - 1, 0)]).normalized() for i in range(N + 1)]
up = Vector((0, 0, 1)); nrm = (up - T[0] * up.dot(T[0])).normalized()
for i, p in enumerate(pts):
    if i:
        nrm = (nrm - T[i] * nrm.dot(T[i])).normalized()
    bin_ = T[i].cross(nrm)
    ring = []
    for k in range(SIDES):
        a = 2 * math.pi * k / SIDES + math.pi / 6
        ring.append(bm.verts.new(p + (nrm * math.cos(a) + bin_ * math.sin(a)) * R))
    rings.append(ring)
for i in range(N):
    for k in range(SIDES):
        bm.faces.new((rings[i][k], rings[i][(k + 1) % SIDES], rings[i + 1][(k + 1) % SIDES], rings[i + 1][k]))
body_me = bpy.data.meshes.new('body'); bm.to_mesh(body_me); bm.free()
def obj(name, me, mat):
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); o.data.materials.append(mat); return o
def mat(name, col, metal=0.0, rough=0.4, emit=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    if emit: b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = 1.0
    return m
gold = mat('lacquer', (1.0, 0.62, 0.16), 0.85, 0.22)
silver = mat('ferrule', (0.86, 0.87, 0.9), 1.0, 0.28)
eraser = mat('eraser', (0.95, 0.42, 0.45), 0.0, 0.55)
wood = mat('wood', (0.86, 0.66, 0.42), 0.0, 0.6)
lead = mat('graphite', (0.08, 0.08, 0.1), 0.6, 0.35)
body = obj('pencil_body', body_me, gold)
for f in body.data.polygons: f.use_smooth = False
def along(o, p, t):
    o.matrix_world = Matrix.Translation(p) @ t.to_track_quat('Z', 'Y').to_matrix().to_4x4()
# tip end (t1): wood cone then graphite point, pointing along +T
tp, tt = pts[-1], T[-1]
bpy.ops.mesh.primitive_cone_add(vertices=SIDES, radius1=R, radius2=R * 0.3, depth=R * 2.6)
cone = bpy.context.active_object; cone.data.materials.append(wood)
along(cone, tp + tt * R * 1.3, tt); cone.rotation_euler.rotate_axis('Z', math.pi / 6) if False else None
bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=R * 0.3, radius2=0.0, depth=R * 0.9)
pt = bpy.context.active_object; pt.data.materials.append(lead)
along(pt, tp + tt * (R * 2.6 + R * 0.45), tt)
# eraser end (t0): ferrule with ridges, then rounded eraser, pointing along -T
ep, et = pts[0], -T[0]
bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=R * 1.04, depth=R * 1.8)
fer = bpy.context.active_object; fer.data.materials.append(silver); along(fer, ep + et * R * 0.9, et)
for k in range(3):
    bpy.ops.mesh.primitive_torus_add(major_radius=R * 1.05, minor_radius=R * 0.07, major_segments=32, minor_segments=8)
    ri = bpy.context.active_object; ri.data.materials.append(silver); along(ri, ep + et * R * (0.35 + k * 0.55), et)
bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=R * 0.98, depth=R * 1.5)
er = bpy.context.active_object; er.data.materials.append(eraser); along(er, ep + et * R * 2.55, et)
bpy.ops.object.modifier_add(type='BEVEL'); er.modifiers['Bevel'].width = R * 0.35; er.modifiers['Bevel'].segments = 4
bpy.ops.object.modifier_apply(modifier='Bevel')
for o in bpy.context.scene.objects:
    if o.type == 'MESH' and o is not body:
        for f in o.data.polygons: f.use_smooth = True
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True)
print('done', OUT)
