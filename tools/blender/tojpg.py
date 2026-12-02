import bpy, sys, os
src, dst, exp = os.path.abspath(sys.argv[-3]), os.path.abspath(sys.argv[-2]), float(sys.argv[-1])
bpy.ops.wm.read_factory_settings(use_empty=True)
img = bpy.data.images.load(src)
sc = bpy.context.scene
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = exp
sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 88
img.save_render(dst, scene=sc)
