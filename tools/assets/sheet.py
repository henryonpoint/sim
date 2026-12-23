"""Turntable-style review sheet. usage: bpy-python sheet.py OUT.png model.gltf|glb ... (each framed on its own)"""
import bpy, sys, os, math
from mathutils import Vector
out, *paths = sys.argv[1:]
W = int(os.environ.get('SIZE', 300))
sc = bpy.context.scene
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
os.makedirs(out, exist_ok=True)
for p in paths:
    reset(); sc = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=p)
    lo = Vector((1e9,)*3); hi = -lo
    for o in sc.objects:
        if o.type == 'MESH':
            for c in o.bound_box:
                w = o.matrix_world @ Vector(c)
                lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    c = (lo+hi)/2; r = (hi-lo).length/2
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam
    d = Vector((0.65,-1,0.5)).normalized(); cam.location = c + d*r*3.4; cam.rotation_euler = (-d).to_track_quat('-Z','Y').to_euler(); cam.data.angle = math.radians(36)
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.8,0.85,0.9,1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.7
    l = bpy.data.objects.new('s', bpy.data.lights.new('s','SUN')); l.data.energy = 3; l.data.angle = 0.1; l.rotation_euler = (0.7,0.2,0.6); sc.collection.objects.link(l)
    bpy.ops.mesh.primitive_plane_add(size=r*30, location=(c.x,c.y,lo.z))
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.use_denoising = True; sc.render.resolution_x = W; sc.render.resolution_y = W; sc.cycles.device = 'CPU'
    n = os.path.splitext(os.path.basename(p))[0]
    sc.render.filepath = os.path.join(out, n + '.png'); bpy.ops.render.render(write_still=True)
