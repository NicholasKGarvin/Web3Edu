import bpy, sys, math
import os
W = int(sys.argv[-3]); S = int(sys.argv[-2]); OUT = os.path.abspath(sys.argv[-1])
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = S
sc.cycles.use_denoising = True
sc.render.resolution_x = W; sc.render.resolution_y = W // 2
sc.cycles.volume_step_rate = 4.0; sc.cycles.volume_max_steps = 256
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
# camera at origin, equirect
cd = bpy.data.cameras.new('c'); cd.type = 'PANO'; cd.panorama_type = 'EQUIRECTANGULAR'
cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam
cam.rotation_euler = (math.pi/2, 0, 0)
# world: faint tiny stars
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
nt = w.node_tree; n = nt.nodes; l = nt.links; n.clear()
out = n.new('ShaderNodeOutputWorld'); bg = n.new('ShaderNodeBackground')
vor = n.new('ShaderNodeTexVoronoi'); vor.inputs['Scale'].default_value = 400; vor.feature = 'F1'
tc = n.new('ShaderNodeTexCoord')
l.new(tc.outputs['Generated'] if False else tc.outputs['Normal'] if False else tc.outputs['Object'], vor.inputs['Vector']) if False else None
geo = n.new('ShaderNodeNewGeometry')
l.new(geo.outputs['Incoming'], vor.inputs['Vector'])
mr = n.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.0; mr.inputs['From Max'].default_value = 0.06; mr.inputs['To Min'].default_value = 1.0; mr.inputs['To Max'].default_value = 0.0
l.new(vor.outputs['Distance'], mr.inputs['Value'])
# random brightness per cell
pw = n.new('ShaderNodeMath'); pw.operation = 'POWER'; pw.inputs[1].default_value = 6.0
l.new(mr.outputs['Result'], pw.inputs[0])
rnd = n.new('ShaderNodeMath'); rnd.operation = 'MULTIPLY'
sep = n.new('ShaderNodeSeparateColor'); l.new(vor.outputs['Color'], sep.inputs['Color'])
p2 = n.new('ShaderNodeMath'); p2.operation = 'POWER'; p2.inputs[1].default_value = 5.0; l.new(sep.outputs[0], p2.inputs[0])
l.new(pw.outputs[0], rnd.inputs[0]); l.new(p2.outputs[0], rnd.inputs[1])
st = n.new('ShaderNodeMath'); st.operation = 'MULTIPLY'; st.inputs[1].default_value = 30.0; l.new(rnd.outputs[0], st.inputs[0])
bg.inputs['Strength'].default_value = 0.0; bg.inputs['Color'].default_value = (0.85, 0.9, 1, 1)
l.new(bg.outputs[0], out.inputs['Surface'])
# volume domain: big sphere, emission + absorption driven by noise
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=60)
dom = bpy.context.active_object
m = bpy.data.materials.new('neb'); m.use_nodes = True; dom.data.materials.append(m)
nt = m.node_tree; n = nt.nodes; l = nt.links; n.clear()
o = n.new('ShaderNodeOutputMaterial'); pv = n.new('ShaderNodeVolumePrincipled')
tc = n.new('ShaderNodeTexCoord')
mp = n.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (0.022, 0.022, 0.05)
l.new(tc.outputs['Object'], mp.inputs['Vector'])
# warp
wn = n.new('ShaderNodeTexNoise'); wn.inputs['Scale'].default_value = 1.4; wn.inputs['Detail'].default_value = 4
l.new(mp.outputs[0], wn.inputs['Vector'])
mix = n.new('ShaderNodeMix'); mix.data_type = 'VECTOR'; mix.inputs['Factor'].default_value = 0.55
l.new(mp.outputs[0], mix.inputs[4]); l.new(wn.outputs['Color'], mix.inputs[5])
dn = n.new('ShaderNodeTexNoise'); dn.inputs['Scale'].default_value = 3.0; dn.inputs['Detail'].default_value = 15; dn.inputs['Roughness'].default_value = 0.62
l.new(mix.outputs[1], dn.inputs['Vector'])
cr = n.new('ShaderNodeValToRGB'); cr.color_ramp.elements[0].position = 0.56; cr.color_ramp.elements[1].position = 0.9
l.new(dn.outputs['Fac'], cr.inputs['Fac'])
# keep nebula concentrated near galactic plane (z small) with falloff
grad = n.new('ShaderNodeSeparateXYZ'); l.new(tc.outputs['Object'], grad.inputs[0])
ab = n.new('ShaderNodeMath'); ab.operation = 'ABSOLUTE'; l.new(grad.outputs[2], ab.inputs[0])
fall = n.new('ShaderNodeMapRange'); fall.inputs['From Min'].default_value = 0; fall.inputs['From Max'].default_value = 28; fall.inputs['To Min'].default_value = 1; fall.inputs['To Max'].default_value = 0.0
l.new(ab.outputs[0], fall.inputs['Value'])
den = n.new('ShaderNodeMath'); den.operation = 'MULTIPLY'; l.new(cr.outputs['Color'], den.inputs[0]); l.new(fall.outputs['Result'], den.inputs[1])
d2 = n.new('ShaderNodeMath'); d2.operation = 'MULTIPLY'; d2.inputs[1].default_value = 0.12; l.new(den.outputs[0], d2.inputs[0])
l.new(d2.outputs[0], pv.inputs['Density'])
# emission color: hue noise across a palette (deep blue, violet, magenta, teal, warm gold)
hn = n.new('ShaderNodeTexNoise'); hn.inputs['Scale'].default_value = 0.7; hn.inputs['Detail'].default_value = 2
l.new(mp.outputs[0], hn.inputs['Vector'])
pal = n.new('ShaderNodeValToRGB'); e = pal.color_ramp.elements
e[0].position = 0.30; e[0].color = (0.05, 0.12, 0.55, 1)
e[1].position = 0.70; e[1].color = (0.75, 0.18, 0.45, 1)
x = e.new(0.45); x.color = (0.32, 0.1, 0.7, 1)
x = e.new(0.58); x.color = (0.08, 0.45, 0.6, 1)
x = e.new(0.82); x.color = (1.0, 0.55, 0.2, 1)
l.new(hn.outputs['Fac'], pal.inputs['Fac'])
l.new(pal.outputs['Color'], pv.inputs['Emission Color'])
es = n.new('ShaderNodeMath'); es.operation = 'MULTIPLY'; es.inputs[1].default_value = 0.06; l.new(den.outputs[0], es.inputs[0])
l.new(es.outputs[0], pv.inputs['Emission Strength'])
pv.inputs['Color'].default_value = (0.35, 0.3, 0.45, 1)
pv.inputs['Absorption Color'].default_value = (0.02, 0.01, 0.0, 1)
l.new(pv.outputs[0], o.inputs['Volume'])
sc.render.image_settings.file_format = 'OPEN_EXR' if OUT.endswith('.exr') else 'PNG'
if OUT.endswith('.exr'): sc.render.image_settings.color_depth = '16'
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print('done', OUT)
