"""Shared set-up for the Yuletide Ball's rendered pieces (the letter, the wand, the books, the uniform).

Each piece has its own script in this folder that builds its scene from nothing and saves a .blend:

    blender -b --factory-startup -P blender/<piece>.py -- --preview /path/to/preview.png [--frame N]
    blender -b --factory-startup -P blender/<piece>.py -- --save blender/out/<piece>.blend

Everything is made in code (no downloaded textures or models), so it can be rebuilt and changed.
All pieces share this lighting and these render settings so they look like one game:
  - Cycles, transparent background (the game's 3D castle shows behind them), 30 frames a second
  - a warm candle-coloured key light from the upper left, a cool moonlight rim from behind on the right
    (the castle scene is lit by moonlight from the left, so the cool light matches its sky), a soft fill
  - AgX colour, motion blur, denoising
"""
import bpy, bmesh, math, sys, os, json
from mathutils import Vector, Euler, Matrix

FPS = 30
HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = {  # converted to meshes before saving, so the render machine needs no fonts
    'serif': '/System/Library/Fonts/Supplemental/Baskerville.ttc',
    'didot': '/System/Library/Fonts/Supplemental/Didot.ttc',
    'caps': '/System/Library/Fonts/Supplemental/Copperplate.ttc',
}

# ---------- command line ----------
def args():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    out = {}
    i = 0
    while i < len(a):
        k = a[i].lstrip('-')
        if i + 1 < len(a) and not a[i + 1].startswith('--'):
            out[k] = a[i + 1]; i += 2
        else:
            out[k] = True; i += 1
    return out

# ---------- scene ----------
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.render.fps = FPS
    s.render.film_transparent = True
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    s.render.image_settings.color_depth = '8'
    s.render.use_motion_blur = True
    s.render.motion_blur_shutter = .45
    c = s.cycles
    c.samples = 160
    c.use_adaptive_sampling = True
    c.adaptive_threshold = .02
    c.use_denoising = True
    c.max_bounces = 8
    c.glossy_bounces = 4
    c.transmission_bounces = 6
    c.transparent_max_bounces = 8
    c.caustics_reflective = False
    c.caustics_refractive = False
    c.blur_glossy = 1.0
    s.view_settings.view_transform = 'AgX'
    try: s.view_settings.look = 'AgX - Medium High Contrast'
    except Exception: pass
    world = bpy.data.worlds.new('night')
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (0.018, 0.028, 0.07, 1)
    bg.inputs[1].default_value = 1.0
    s.world = world
    return s

def use_gpu():
    """Metal on this Mac, OptiX (or CUDA) on the rented NVIDIA machine; the CPU if there is no GPU."""
    s = bpy.context.scene
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'METAL'):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        gpus = [d for d in prefs.devices if d.type == kind]
        if gpus:
            for d in prefs.devices: d.use = d.type == kind
            s.cycles.device = 'GPU'
            if kind == 'OPTIX': s.cycles.denoiser = 'OPTIX'
            else: s.cycles.denoiser = 'OPENIMAGEDENOISE'
            return kind
    s.cycles.device = 'CPU'
    return 'CPU'

def camera(loc, target, lens=50, name='Camera'):
    cam = bpy.data.cameras.new(name)
    cam.lens = lens
    cam.clip_start = .01
    o = bpy.data.objects.new(name, cam)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    aim(o, target)
    bpy.context.scene.camera = o
    return o

def aim(o, target):
    d = Vector(target) - o.location
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

def area_light(name, loc, target, energy, color, size=1.0, shape='DISK'):
    l = bpy.data.lights.new(name, 'AREA')
    l.energy = energy; l.color = color; l.shape = shape; l.size = size
    o = bpy.data.objects.new(name, l)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc; aim(o, target)
    return o

def studio(center=(0, 0, 0), scale=1.0, key=1.0, rim=1.0, fill=1.0):
    """The shared lighting: warm key upper left, cool moon rim behind right, soft fill low right."""
    c = Vector(center); k = scale
    area_light('Key', c + Vector((-2.6, -2.4, 3.0)) * k, c, 420 * key * k * k, (1.0, .80, .58), size=2.2 * k)
    area_light('Rim', c + Vector((2.8, 3.0, 2.2)) * k, c, 520 * rim * k * k, (.55, .68, 1.0), size=1.4 * k)
    area_light('Fill', c + Vector((3.0, -2.6, .6)) * k, c, 90 * fill * k * k, (.75, .82, 1.0), size=3.0 * k)

# ---------- materials ----------
def mat(name, color=(.8, .8, .8), rough=.5, metal=0.0, **kw):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*color, 1) if len(color) == 3 else color
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    for k, v in kw.items():
        key = k.replace('_', ' ').title()
        alias = {'Sheen': 'Sheen Weight', 'Coat': 'Coat Weight', 'Subsurface': 'Subsurface Weight', 'Emission': 'Emission Color',
                 'Transmission': 'Transmission Weight'}
        key = alias.get(key, key)
        if key in p.inputs:
            p.inputs[key].default_value = (*v, 1) if isinstance(v, tuple) and len(v) == 3 else v
    return m

def gold(name='Gold', rough=.22):
    return mat(name, (1.0, .74, .34), rough, 1.0)

def nodes(m):
    return m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes['Principled BSDF']

def noise_bump(m, scale=40.0, strength=.15, detail=8.0, distance=.002):
    """Fine surface grain (paper fibre, leather, wax), shared by many materials."""
    n, l, p = nodes(m)
    tc = n.new('ShaderNodeTexCoord')
    nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = detail
    bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = strength; bump.inputs['Distance'].default_value = distance
    l.new(tc.outputs['Object'], nz.inputs['Vector'])
    l.new(nz.outputs['Fac'], bump.inputs['Height'])
    l.new(bump.outputs['Normal'], p.inputs['Normal'])
    return nz

def assign(o, m):
    o.data.materials.clear(); o.data.materials.append(m)
    return o

# ---------- geometry helpers ----------
def link(o, parent=None):
    bpy.context.scene.collection.objects.link(o)
    if parent: o.parent = parent
    return o

def mesh_from(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces); me.update()
    return link(bpy.data.objects.new(name, me))

def empty(name, loc=(0, 0, 0), parent=None):
    o = bpy.data.objects.new(name, None)
    o.location = loc
    return link(o, parent)

def modifier(o, kind, **kw):
    md = o.modifiers.new(kind.lower(), kind)
    for k, v in kw.items(): setattr(md, k, v)
    return md

def smooth(o, angle=40):
    for poly in o.data.polygons: poly.use_smooth = True
    try:
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.shade_auto_smooth(angle=math.radians(angle))
        o.select_set(False)
    except Exception:
        pass
    return o

def text_mesh(name, body, font='serif', size=.2, depth=.004, align='CENTER', bevel=.0006):
    """Text turned into a mesh (so the .blend carries the letters, not the font)."""
    cu = bpy.data.curves.new(name, 'FONT')
    cu.body = body
    try: cu.font = bpy.data.fonts.load(FONTS.get(font, font), check_existing=True)
    except Exception: pass
    cu.size = size; cu.extrude = depth; cu.bevel_depth = bevel; cu.bevel_resolution = 1
    cu.align_x = align; cu.align_y = 'CENTER'
    o = link(bpy.data.objects.new(name, cu))
    bpy.context.view_layer.objects.active = o
    for x in bpy.context.selected_objects: x.select_set(False)
    o.select_set(True)
    bpy.ops.object.convert(target='MESH')
    o = bpy.context.view_layer.objects.active
    o.select_set(False)
    return o

# ---------- animation helpers ----------
def key(o, frame, loc=None, rot=None, scale=None, interp='BEZIER', ease=None):
    if loc is not None: o.location = loc; o.keyframe_insert('location', frame=frame)
    if rot is not None: o.rotation_euler = [math.radians(a) for a in rot]; o.keyframe_insert('rotation_euler', frame=frame)
    if scale is not None: o.scale = (scale,) * 3 if isinstance(scale, (int, float)) else scale; o.keyframe_insert('scale', frame=frame)

def screen_path(obj, frames):
    """Where an object is on screen at each frame, 0..1 from the top left, so the game can lay sparkles behind it."""
    from bpy_extras.object_utils import world_to_camera_view
    s = bpy.context.scene; out = []
    for f in frames:
        s.frame_set(f)
        p = world_to_camera_view(s, s.camera, obj.matrix_world.translation)
        out.append([round(p.x, 4), round(1 - p.y, 4), round(p.z, 3)])
    return out

# ---------- finishing ----------
def finish(name, frames, size, preview_frame=None):
    """Common end of every piece's script: set the frame range and size, then preview, save, or both."""
    s = bpy.context.scene
    s.frame_start, s.frame_end = frames
    s.render.resolution_x, s.render.resolution_y = size
    s.render.resolution_percentage = 100
    a = args()
    if a.get('save'):
        path = a['save'] if isinstance(a['save'], str) else os.path.join(HERE, 'out', name + '.blend')
        os.makedirs(os.path.dirname(path), exist_ok=True)
        bpy.ops.file.pack_all()
        bpy.ops.wm.save_as_mainfile(filepath=path, compress=True)
        print('SAVED', path)
    if a.get('preview'):
        dev = use_gpu()
        s.cycles.samples = int(a.get('samples', 48))
        s.render.resolution_percentage = int(a.get('pct', 50))
        s.frame_set(int(a.get('frame', preview_frame or frames[1])))
        s.render.filepath = a['preview']
        bpy.ops.render.render(write_still=True)
        print('PREVIEW', a['preview'], dev)
