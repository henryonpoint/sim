"""Three-seat linen sofa: 2.14 m wide, 0.94 m deep, seat at 0.45 m."""
import sys, os, math; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
out = sys.argv[1]
C = 'linen@#cfc5b3'
reset(); random.seed(4); parts = []
W, D = 2.14, 0.94
arm = 0.17
from mathutils import Euler
# Front faces -Y. Tight upholstery on the frame, loose filled cushions on top.
parts.append(pad('base', (W-2*arm+0.02, D-0.08, 0.16), (0, 0.01, 0.225), C, 0.022, seed=1))
for s in (-1, 1):
    parts.append(pad('arm', (arm, D-0.02, 0.47), (s*(W/2-arm/2), 0, 0.38), C, 0.045, seed=3+s, crown=0.014))
parts.append(pad('back', (W-2*arm+0.02, 0.17, 0.62), (0, D/2-0.115, 0.47), C, 0.05, Euler((-0.12, 0, 0)), seed=9))
sw = (W-2*arm)/2
for i, s in enumerate((-1, 1)):
    q = cushion('seat', (sw-0.006, 0.72, 0.135), C, puff=0.9, cells=0.026, seed=20+i, bend=0.9, hold=0.82, piping=0.0042); place(q, (s*sw/2, -0.10, 0.378)); parts.append(q)
    q = cushion('loose', (sw-0.03, 0.43, 0.12), C, puff=1.5, cells=0.023, seed=30+i, bend=0.4, corner=0.045, hold=0.38, piping=0.0036); place(q, (s*(sw/2-0.002), 0.225, 0.672), (math.pi/2-0.22, 0, 0.02*s)); parts.append(q)
for x in (-1, 1):
    for y in (-1, 1):
        parts.append(block('leg', (0.045, 0.045, 0.15), (x*(W/2-0.10), y*(D/2-0.10), 0.075), 'walnut@#8a6a52', 0.004, 2, along=2, taper=0.72))
parts.append(block('rail', (W-0.16, 0.04, 0.03), (0, -D/2+0.11, 0.135), 'walnut@#8a6a52', 0.003, 2, along=0))
o = join('sofa', parts); bake_shade(o, 0.45); export(out)
