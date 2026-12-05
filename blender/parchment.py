"""The sheet of parchment the game's letter is written on (media/parchment.png), rendered on this Mac.

    blender -b --factory-startup -P blender/parchment.py -- --out media/parchment.png [--samples 128] [--pct 100]

Same material as the letter that rises out of the envelope (paper.parchment), lit by a soft, low light from the
upper left so the surface has a little relief, with the torn edge cut out in transparency.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from paper import parchment

W, H = 1.2, 1.6
s = reset()
s.view_settings.look = args().get('look', 'AgX - Medium High Contrast')   # the same look as the envelope, so the two sheets match
me = bpy.data.meshes.new('Sheet')
me.from_pydata([(-W / 2, -H / 2, 0), (W / 2, -H / 2, 0), (W / 2, H / 2, 0), (-W / 2, H / 2, 0)], [], [(0, 1, 2, 3)])
uv = me.uv_layers.new(name='UVMap')
for i, c in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]): uv.data[i].uv = c
sheet = link(bpy.data.objects.new('Sheet', me))
modifier(sheet, 'SUBSURF', subdivision_type='SIMPLE', levels=4, render_levels=4)
assign(sheet, parchment(aspect=W / H))

cam = camera((0, 0, 5), (0, 0, 0))
cam.data.type = 'ORTHO'; cam.data.ortho_scale = H * 1.015
# soft raking light from the upper left, a broad overhead fill, and the night world for the shadows
area_light('Rake', (-2.4, 1.8, 1.1), (0, 0, 0), 150 * float(args().get('k', 1)), (1.0, .84, .66), size=3.0, shape='RECTANGLE')
area_light('Top', (.4, -.3, 4.0), (0, 0, 0), 165 * float(args().get('k', 1)), (1.0, .88, .74), size=5.0, shape='RECTANGLE')
s.world.node_tree.nodes['Background'].inputs[1].default_value = .6

a = args()
s.render.resolution_x, s.render.resolution_y = 1200, 1600
s.render.resolution_percentage = int(a.get('pct', 100))
s.render.use_motion_blur = False
s.cycles.samples = int(a.get('samples', 128))
use_gpu()
s.cycles.use_denoising = a.get('denoise', 'no') != 'no'   # a still: enough samples instead, so the fine grain survives
s.render.filepath = os.path.abspath(a.get('out', os.path.join(HERE, '..', 'media', 'parchment.png')))
bpy.ops.render.render(write_still=True)
print('WROTE', s.render.filepath)
