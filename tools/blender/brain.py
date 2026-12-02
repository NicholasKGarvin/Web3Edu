import bpy, bmesh, sys, os, math
from mathutils import Vector, noise
OUT = os.path.abspath(sys.argv[-1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bm = bmesh.new()
bmesh.ops.create_icosphere(bm, subdivisions=int(os.environ.get('SUB','8')), radius=1.0)
bm.verts.ensure_lookup_table()
cav = {}
for v in bm.verts:
    p = v.co.copy()
    x, y, z = p
    # base brain proportions: long front-back (y), wider at the back, flatter underneath
    sx = 0.82 + 0.06 * y
    sz = 0.74 if z > 0 else 0.52
    q = Vector((x * sx, y * 1.08, z * sz))
    # interhemispheric fissure (midline groove on top/front/back)
    fis = math.exp(-(x / 0.035) ** 2) * max(0.0, z + 0.25)
    # temporal lobe bulge
    q.z -= 0.12 * math.exp(-((y + 0.05) / 0.35) ** 2) * math.exp(-((abs(x) - 0.7) / 0.2) ** 2) * (1 if z < 0 else 0)
    # gyri: ridged fractal, sulci deep and thin
    w = noise.noise_vector(p * 1.7 + Vector((1.3, 9.1, 4.4))) * 0.35
    n1 = noise.noise(p * 7.0 + w * 2.4 + Vector((7.1, 3.3, 1.9)))
    n2 = noise.noise(p * 12.0 + w + Vector((2.2, 5.5, 8.8)))
    g1 = min(1.0, abs(n1) / 0.11) ** 0.6
    g2 = min(1.0, abs(n2) / 0.10) ** 0.6
    g = g1 * (0.75 + 0.25 * g2)
    d = 0.05 * g - 0.2 * fis
    q += q.normalized() * d
    # cerebellum: tuck under the back
    if y < -0.55 and z < 0.0:
        q.z -= 0.08 * (-(y + 0.55)) * 2
    v.co = q
    cav[v.index] = g * (1 - min(1, fis * 3))
me = bpy.data.meshes.new('brain'); bm.to_mesh(me); bm.free()
ob = bpy.data.objects.new('brain', me); bpy.context.scene.collection.objects.link(ob)
# bake cavity into vertex color (dark in sulci)
ca = me.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
for i, v in enumerate(me.vertices):
    c = 0.25 + 0.75 * cav[i] ** 0.8
    ca.data[i].color = (c, c, c, 1)
for poly in me.polygons: poly.use_smooth = True
# decimate to keep the glb light
bpy.context.view_layer.objects.active = ob; ob.select_set(True)
mod = ob.modifiers.new('dec', 'DECIMATE'); mod.ratio = float(os.environ.get('DEC','1.0'))
bpy.ops.object.modifier_apply(modifier='dec')
mat = bpy.data.materials.new('brain'); ob.data.materials.append(mat)
print('faces', len(ob.data.polygons))
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_vertex_color='ACTIVE', export_normals=True, export_materials='PLACEHOLDER', export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=10, export_draco_position_quantization=14, export_draco_normal_quantization=10)
print('done', OUT)
