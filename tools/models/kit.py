"""Small modeling kit for Blender (bpy). Everything is in meters. Blender is Z-up; exports become Y-up.
Material names are finish names from src/content/materials.json ("linen", or "linen@#d8cfbf" for a default color),
UVs are meters on the real surface, and baked soft shadowing goes in a vertex color.
"""
import bpy, bmesh, math, random, os
from mathutils import Vector, Matrix, noise

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name):
    m = bpy.data.materials.get(name)
    if not m:
        m = bpy.data.materials.new(name); m.use_nodes = True
        c = name.split('@')[1] if '@' in name else '#b0a898'
        rgb = [int(c[i:i+2], 16)/255 for i in (1, 3, 5)]
        lin = [(v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4) for v in rgb]
        b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*lin, 1)
        b.inputs['Roughness'].default_value = 0.35 if any(k in name for k in ('walnut','brass','steel','ceramic')) else 0.9
        if any(k in name for k in ('brass','steel')): b.inputs['Metallic'].default_value = 1
    return m

def obj(name, me, material):
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    if material: me.materials.append(mat(material))
    return o

def activate(o):
    for x in bpy.context.selected_objects: x.select_set(False)
    o.select_set(True); bpy.context.view_layer.objects.active = o

def apply(o):
    activate(o)
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)

def box_uv(o, along=None):
    """UVs in meters, projected from whichever side each face looks at. along: axis (0,1,2) that wood grain follows."""
    me = o.data; uv = me.uv_layers.active or me.uv_layers.new(name='UVMap')
    off = Vector((random.random()*3, random.random()*3))
    for p in me.polygons:
        n = p.normal; k = max(range(3), key=lambda i: abs(n[i]))
        a, b = [(1, 2), (0, 2), (0, 1)][k]
        if along is not None and b == along: a, b = b, a
        for li in p.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = (v[a] + off.x, v[b] + off.y)

def smooth(o, angle=40):
    activate(o); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))

def block(name, size, at, material, bevel=0.004, seg=2, along=None, rot=None, taper=None):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x*size[0], v.co.y*size[1], v.co.z*size[2]))
        if taper and v.co.z < 0: v.co.x *= taper; v.co.y *= taper
    if bevel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=seg, affect='EDGES', profile=0.5)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = obj(name, me, material); box_uv(o, along)
    M = Matrix.Translation(at) @ (rot.to_matrix().to_4x4() if rot else Matrix())
    me.transform(M); smooth(o); return o

def pad(name, size, at, material, r=0.03, rot=None, seed=0, cells=0.05, crown=0.012, wobble=0.0025):
    """Tight upholstery over a solid frame: rounded, slightly crowned, never perfectly flat."""
    o = block(name, size, (0,0,0), material, 0, 1)
    bm = bmesh.new(); bm.from_mesh(o.data)
    for ax in range(3):
        n = max(3, round(size[ax]/cells))
        for i in range(1, n):
            co = Vector(); no = Vector(); no[ax] = 1; co[ax] = (i/n-.5)*size[ax]
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:]+bm.edges[:]+bm.faces[:], plane_co=co, plane_no=no)
        for e in (-1, 1):
            for k in (0.12, 0.35, 0.65, 1.0):
                co = Vector(); no = Vector(); no[ax] = 1; co[ax] = e*(size[ax]/2-r*k)
                bmesh.ops.bisect_plane(bm, geom=bm.verts[:]+bm.edges[:]+bm.faces[:], plane_co=co, plane_no=no)
    half = Vector(size)/2
    for v in bm.verts:
        inner = Vector([max(-(half[i]-r), min(half[i]-r, v.co[i])) for i in range(3)])
        d = v.co-inner
        if d.length > 1e-6: v.co = inner + d.normalized()*r
        u = [abs(inner[i])/max(half[i]-r, 1e-6) for i in range(3)]
        k = max(range(3), key=lambda i: abs(d[i])) if d.length > 1e-6 else 2
        o2 = [i for i in range(3) if i != k]
        v.co += (d.normalized() if d.length > 1e-6 else Vector((0,0,1))) * (crown*(1-u[o2[0]]**2)*(1-u[o2[1]]**2) + wobble*noise.noise(v.co*7+Vector((seed*5.3,0,0))))
    bm.to_mesh(o.data); bm.free(); box_uv(o)
    o.data.transform(Matrix.Translation(at) @ (rot.to_matrix().to_4x4() if rot else Matrix())); smooth(o, 80); return o

def lathe(name, profile, material, seg=48, at=(0,0,0)):
    """profile: (radius, height) from bottom to top."""
    vs, fs, uvs = [], [], []
    n = len(profile); L = [0]
    for i in range(1, n): L.append(L[-1] + math.dist(profile[i], profile[i-1]))
    rm = max(p[0] for p in profile)
    for j in range(seg+1):
        a = 2*math.pi*j/seg
        for i, (r, h) in enumerate(profile): vs.append((r*math.cos(a), r*math.sin(a), h)); uvs.append((a*rm, L[i]))
    for j in range(seg):
        for i in range(n-1): fs.append((j*n+i, (j+1)*n+i, (j+1)*n+i+1, j*n+i+1))
    me = bpy.data.meshes.new(name); me.from_pydata(vs, [], fs); uv = me.uv_layers.new(name='UVMap')
    for p in me.polygons:
        for li in p.loop_indices: uv.data[li].uv = uvs[me.loops[li].vertex_index]
    me.transform(Matrix.Translation(at)); o = obj(name, me, material)
    activate(o); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35)); return o

def tube(name, pts, r, material, seg=10, closed=False):
    """Round bar along points, with an even twist-free frame."""
    P = [Vector(p) for p in pts]; n = len(P); vs, fs, uvs = [], [], []
    up = Vector((0,0,1)); d0 = (P[1]-P[0]).normalized()
    if abs(d0.dot(up)) > .9: up = Vector((1,0,0))
    nrm = (up - d0*up.dot(d0)).normalized(); L = 0
    m = n + (1 if closed else 0)
    for i in range(m):
        k = i % n
        d = (P[(k+1)%n]-P[k-1]) if closed or 0 < k < n-1 else (P[1]-P[0] if k == 0 else P[-1]-P[-2])
        d.normalize(); nrm = (nrm - d*nrm.dot(d)).normalized(); b = d.cross(nrm)
        if i: L += (P[k]-P[i-1]).length
        for j in range(seg+1):
            a = 2*math.pi*j/seg; vs.append(P[k] + (nrm*math.cos(a) + b*math.sin(a))*r); uvs.append((a*r, L))
    s = seg+1
    for i in range(m-1):
        for j in range(seg): fs.append((i*s+j, i*s+j+1, (i+1)*s+j+1, (i+1)*s+j))
    if not closed: fs += [tuple(range(seg-1, -1, -1)), tuple((n-1)*s+j for j in range(seg))]
    me = bpy.data.meshes.new(name); me.from_pydata(vs, [], fs); uv = me.uv_layers.new(name='UVMap')
    for p in me.polygons:
        for li in p.loop_indices: uv.data[li].uv = uvs[me.loops[li].vertex_index]
    me.validate(); o = obj(name, me, material); smooth(o, 50); return o

def cushion(name, size, material, puff=1.0, cells=0.028, frames=26, seed=0, shrink=-0.0, sag=0.0, bend=0.6, corner=0.03, hold=0.0, piping=0.0):
    """A sewn cover, inflated by a cloth simulation so it puffs and creases like a filled cushion."""
    w, d, h = size
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = Vector((v.co.x*w, v.co.y*d, v.co.z*h))
    def cut(axis, count):
        for i in range(1, count):
            co = Vector((0,0,0)); no = Vector((0,0,0)); no[axis] = 1; co[axis] = (i/count-.5)*size[axis]
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:]+bm.edges[:]+bm.faces[:], plane_co=co, plane_no=no)
    for ax in range(3): cut(ax, max(2, round(size[ax]/cells)))
    # Round the upright corners a little, like a boxed cushion.
    for v in bm.verts:
        cx, cy = w/2-corner, d/2-corner
        dx, dy = abs(v.co.x)-cx, abs(v.co.y)-cy
        if dx > 0 and dy > 0:
            l = math.hypot(dx, dy); m = max(dx, dy)
            v.co.x = math.copysign(cx+dx/l*m, v.co.x); v.co.y = math.copysign(cy+dy/l*m, v.co.y)
    bm.normal_update(); bm.verts.index_update()
    # Seams: edges between a level panel and an upright one.
    rings = []
    for sign in (-1, 1):
        nxt = {}
        for e in bm.edges:
            if len(e.link_faces) == 2 and sorted(abs(f.normal.z) > .7 for f in e.link_faces) == [False, True] and all(v.co.z*sign > 0 for v in e.verts):
                a, b = (v.index for v in e.verts); nxt.setdefault(a, []).append(b); nxt.setdefault(b, []).append(a)
        first = next(iter(nxt)); ring = [first]; prev = None
        while True:
            step = [k for k in nxt[ring[-1]] if k != prev and k != first] if len(ring) > 1 else nxt[first][:1]
            if not step: break
            prev = ring[-1]; ring.append(step[0])
        rings.append(ring)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = obj(name, me, material); box_uv(o)
    if hold:
        g = o.vertex_groups.new(name='seam'); g.add([i for r in rings for i in r], hold, 'REPLACE')
    # Uneven filling gives every cushion its own creases.
    random.seed(seed)
    for v in me.vertices:
        q = v.co*5 + Vector((seed*3.1, 0, 0)); v.co += v.normal*noise.noise(q)*0.006
    activate(o); m = o.modifiers.new('c', 'CLOTH'); s = m.settings
    s.quality = 7; s.mass = 0.35; s.tension_stiffness = s.compression_stiffness = 22; s.shear_stiffness = 14; s.bending_stiffness = bend
    s.use_pressure = True; s.uniform_pressure_force = 5.5*puff; s.shrink_min = shrink; s.effector_weights.gravity = sag; s.air_damping = 3
    if hold: s.vertex_group_mass = 'seam'; s.pin_stiffness = 1.0
    s.tension_damping = s.compression_damping = 12
    sc = bpy.context.scene; sc.frame_start = 1; sc.frame_end = frames
    m.point_cache.frame_end = frames
    for f in range(1, frames+1): sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get(); out = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear(); o.data = out; sc.frame_set(1)
    s = o.modifiers.new('s', 'SMOOTH'); s.factor = 0.35; s.iterations = 2; apply(o); smooth(o, 75)
    if piping:
        ps = [tube(name+'p', [o.data.vertices[i].co.copy() for i in r], piping, material, 7, True) for r in rings]
        o = join(name, [o]+ps)
    return o

def join(name, objs):
    activate(objs[0])
    for o in objs: o.select_set(True)
    bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name; return o

def place(o, at=(0,0,0), rot=(0,0,0), scale=1):
    from mathutils import Euler
    o.data.transform(Matrix.Translation(at) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Scale(scale, 4)); o.data.update(); return o

def tint(o, hexcolor, jitter=0.0):
    """Gives this part its own color without its own material (books, painted details)."""
    c = [int(hexcolor[i:i+2], 16)/255 for i in (1, 3, 5)]; c = [(v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4) for v in c]
    a = o.data.attributes.get('Tint') or o.data.attributes.new('Tint', 'FLOAT_VECTOR', 'POINT')
    k = 1+random.uniform(-jitter, jitter)
    for d in a.data: d.vector = [v*k for v in c]
    return o

def bake_shade(o, distance=0.5, samples=48, floor=True):
    """Soft contact shadow, stored per vertex."""
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = samples
    w = bpy.data.worlds.new('w'); sc.world = w; w.light_settings.distance = distance
    fl = None
    if floor: bpy.ops.mesh.primitive_plane_add(size=12, location=(0,0,-0.002)); fl = bpy.context.object
    if 'Color' not in o.data.color_attributes: o.data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    o.data.color_attributes.active_color = o.data.color_attributes['Color']
    activate(o); sc.render.bake.target = 'VERTEX_COLORS'
    bpy.ops.object.bake(type='AO')
    if fl: bpy.data.objects.remove(fl)
    # Final layout: rgb is the part's own tint, alpha is the soft shadow.
    col = o.data.color_attributes['Color']; tn = o.data.attributes.get('Tint')
    for i, d in enumerate(col.data):
        k = d.color[0]; v = tn.data[i].vector if tn else (0, 0, 0)
        d.color = (*(v if any(v) else (1, 1, 1)), k)

def export(path, objs=None):
    for x in bpy.data.objects: x.select_set(objs is None or x in objs)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_normals=True, export_tangents=False,
        export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_materials='EXPORT', export_animations=False, export_image_format='NONE')
    tri = sum(len(p.vertices)-2 for x in bpy.data.objects if x.select_get() and x.type == 'MESH' for p in x.data.polygons)
    print('MODEL', os.path.basename(path), tri, 'triangles', os.path.getsize(path)>>10, 'KB', flush=True)
