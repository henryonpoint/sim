"""Renders a spray of modeled leaves flat-on: color with transparency, and a normal map. usage: leafcard.py OUT_PREFIX oak|myrtle|holly"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import numpy as np
out, kind = sys.argv[1:3]; reset(); random.seed({'oak': 3, 'myrtle': 5, 'holly': 8}[kind]); sc = bpy.context.scene
P = {'oak': dict(n=230, L=(.038, .062), w=.4, side=13, cols=['#4f5f2c', '#5d6d33', '#46562a', '#6d7a3e', '#3e4d27']),
     'myrtle': dict(n=74, L=(.06, .1), w=.46, cols=['#5b7436', '#6b8440', '#4e6630', '#7d9450', '#456029']),
     'holly': dict(n=96, L=(.045, .07), w=.5, cols=['#3f5530', '#4a6236', '#374b2b', '#587042', '#2f4226'])}[kind]
leaf_mats = []
def emit(name, c):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission'); o = nt.nodes.new('ShaderNodeOutputMaterial'); a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'c'; nt.links.new(a.outputs[0], e.inputs[0]); nt.links.new(e.outputs[0], o.inputs[0]); return m
colm = emit('col', None)
nm = bpy.data.materials.new('nor'); nm.use_nodes = True; nt = nm.node_tree; nt.nodes.clear()
g = nt.nodes.new('ShaderNodeNewGeometry'); ma = nt.nodes.new('ShaderNodeVectorMath'); ma.operation = 'MULTIPLY_ADD'; ma.inputs[1].default_value = (.5,)*3; ma.inputs[2].default_value = (.5,)*3
e = nt.nodes.new('ShaderNodeEmission'); o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(g.outputs['Normal'], ma.inputs[0]); nt.links.new(ma.outputs[0], e.inputs[0]); nt.links.new(e.outputs[0], o.inputs[0])
def lin(h): return [((int(h[i:i+2], 16)/255+.055)/1.055)**2.4 for i in (1, 3, 5)]
V, F, C = [], [], []
def add_leaf(at, ang, L, w, tilt, roll, c):
    n = 9; b = len(V); M = Matrix.Translation(at) @ Matrix.Rotation(ang, 4, 'Z') @ Matrix.Rotation(tilt, 4, 'Y') @ Matrix.Rotation(roll, 4, 'X')
    for i in range(n+1):
        t = i/n; hw = L*w*.5*math.sin(math.pi*min(1, t**.8*.985+.01))**.75; z = -L*.16*t*t
        for s, k in ((-1, 1.0), (-.5, .97), (0, .0), (.5, .97), (1, 1.0)):
            V.append(M @ Vector((L*t, s*hw, z+abs(s)*hw*.32))); f = 1.28 if s == 0 else (1.0-.16*abs(s)+random.uniform(-.05, .05)); C.append([*(v*f for v in c), 1])
    for i in range(n):
        for j in range(4): a = b+i*5+j; F.append((a, a+5, a+6, a+1))
def twig(a, b, r):
    a, b = Vector(a), Vector(b); d = (b-a); p = Vector((-d.y, d.x, 0)).normalized(); k = len(V)
    for q, rr in ((a, r), (b, r*.5)):
        for s in (-1, 0, 1): V.append(q+p*s*rr+Vector((0, 0, rr*(1-abs(s))))); C.append([.085, .06, .04, 1])
    F.extend([(k, k+1, k+4, k+3), (k+1, k+2, k+5, k+4)])
# A main shoot with side shoots, all inside a 0.5 m square.
shoots = [((-.235, 0, 0), (.2, .02, 0))]; twig(*shoots[0], .004)
S = P.get('side', 7)
for i in range(S):
    t = .12+.84/S*i; s = 1 if i%2 else -1; x = -.235+.435*t; l = .2*(1-.45*t); ang = s*random.uniform(.6, 1.0)
    e = (x+l*math.cos(ang), l*math.sin(ang), random.uniform(-.03, .03)); twig((x, .02*t, 0), e, .0025); shoots.append(((x, .02*t, 0), e))
for i in range(P['n']):
    a, b = shoots[i % len(shoots)]; t = random.uniform(.22, 1.0); q = Vector(a).lerp(Vector(b), t); base = math.atan2(b[1]-a[1], b[0]-a[0]); s = 1 if (i//len(shoots)) % 2 else -1
    add_leaf(q+Vector((0, 0, random.uniform(-.01, .035))), base+s*random.uniform(.15, 1.05)*(1.1-t*.6), random.uniform(*P['L']), P['w'], random.uniform(-.35, .3), random.uniform(-.5, .5), lin(random.choice(P['cols'])))
me = bpy.data.meshes.new('l'); me.from_pydata(V, [], F); ca = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT')
for i, c in enumerate(C): ca.data[i].color = c
ob = obj('l', me, None); me.materials.append(colm); smooth(ob, 60)
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.location = (0, 0, 2); cam.data.type = 'ORTHO'; cam.data.ortho_scale = .52
sc.render.engine = 'CYCLES'; sc.cycles.samples = 16; sc.cycles.device = 'CPU'; sc.render.film_transparent = True; sc.render.resolution_x = sc.render.resolution_y = 512; sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.color_mode = 'RGBA'
sc.render.filepath = out+'-c.png'; bpy.ops.render.render(write_still=True)
me.materials.clear(); me.materials.append(nm); sc.view_settings.view_transform = 'Raw'; sc.render.filepath = out+'-n.png'; bpy.ops.render.render(write_still=True)
