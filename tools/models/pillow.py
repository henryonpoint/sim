"""Knife-edge throw pillows, standing upright. usage: pillow.py OUT size color seed"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
out, size, color, seed = sys.argv[1:5]; size = float(size)
reset()
o = cushion('pillow', (size, size, 0.035), 'wool@#'+color, puff=2.4, cells=0.016, frames=30, seed=int(seed), bend=0.25, corner=0.02, hold=0.12)
place(o, (0, 0, size/2-0.02), (math.pi/2, 0, 0)); bake_shade(o, 0.3, floor=False); export(out)
