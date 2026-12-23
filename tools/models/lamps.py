"""Floor lamp (1.55 m) or table lamp (0.62 m), both with linen drum shades. usage: lamps.py OUT floor|table"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
out, kind = sys.argv[1:3]
reset(); parts = []
def shade(r0, r1, h, z):
    t = 0.0012; p = [(r0, z), (r1, z+h)]
    # Two skins so the cloth has an inside; rolled hem at both rims.
    s = lathe('shade', [(r0, z), (r0+(r1-r0)*.5, z+h/2), (r1, z+h)], 'shade@#efe4cf', 72)
    parts.append(s)
    for r, zz in ((r0, z), (r1, z+h)): parts.append(tube('hem', [(r*math.cos(a), r*math.sin(a), zz) for a in [2*math.pi*i/72 for i in range(72)]], 0.0028, 'linen@#e6dac3', 7, True))
    # Spider fitting.
    zt = z+h-0.03; ri = r0+(r1-r0)*((h-0.03)/h)
    for a in (0, 2.094, 4.189): parts.append(tube('arm', [(0.012*math.cos(a), 0.012*math.sin(a), zt), (ri*math.cos(a), ri*math.sin(a), zt)], 0.0016, 'brass@#a98652', 6))
def bulb(z):
    parts.append(lathe('socket', [(0.0001, z-0.055), (0.016, z-0.055), (0.018, z-0.05), (0.018, z), (0.013, z+0.004), (0.0001, z+0.004)], 'brass@#a98652', 24))
    parts.append(lathe('bulb', [(0.012, z), (0.0135, z+0.012), (0.022, z+0.035), (0.0295, z+0.06), (0.029, z+0.075), (0.021, z+0.09), (0.0001, z+0.097)], 'bulb', 24))
if kind == 'floor':
    m = 'steel@#35332f'
    parts.append(lathe('foot', [(0.0001, 0), (0.138, 0), (0.142, 0.004), (0.142, 0.013), (0.137, 0.019), (0.03, 0.023), (0.016, 0.03), (0.012, 0.045), (0.0001, 0.045)], m, 64))
    parts.append(lathe('stem', [(0.0095, 0.03), (0.0095, 0.745), (0.0118, 0.748), (0.0125, 0.756), (0.0118, 0.764), (0.0085, 0.767), (0.0085, 1.24)], m, 24))
    parts.append(lathe('collar', [(0.0098, 0.745), (0.0132, 0.747), (0.0132, 0.767), (0.0098, 0.769)], 'brass@#a98652', 24))
    bulb(1.29); shade(0.215, 0.185, 0.27, 1.265)
    parts.append(lathe('finial', [(0.0045, 1.38), (0.0045, 1.515), (0.0095, 1.518), (0.0105, 1.527), (0.006, 1.537), (0.0001, 1.541)], 'brass@#a98652', 20))
    parts.append(tube('cord', [(0.0, 0.135, 0.006), (0.01, 0.2, 0.004), (0.05, 0.3, 0.004), (0.02, 0.42, 0.004), (-0.05, 0.5, 0.004)], 0.0028, 'plastic@#2e2b27', 6))
else:
    c = 'ceramic@#8fa096'
    prof = [(0.0001, 0), (0.062, 0), (0.066, 0.004), (0.066, 0.012)]
    body = [(0.055, 0.016), (0.072, 0.04), (0.093, 0.085), (0.103, 0.135), (0.099, 0.18), (0.08, 0.225), (0.052, 0.26), (0.033, 0.285), (0.026, 0.305), (0.028, 0.318), (0.0001, 0.32)]
    parts.append(lathe('foot', prof+[(0.06, 0.018), (0.0001, 0.018)], 'walnut@#8a6a52', 56)); 
    # Thrown by hand: faint throwing rings.
    fine = []
    for i in range(len(body)-1):
        for k in range(5):
            t = k/5; r = body[i][0]*(1-t)+body[i+1][0]*t; z = body[i][1]*(1-t)+body[i+1][1]*t
            s = 0.5-0.5*math.cos(math.pi*1); fine.append((max(0.0001, r+0.0005*math.sin(z*420)), z))
    parts.append(lathe('body', fine+[body[-1]], c, 64))
    parts.append(lathe('neck', [(0.0075, 0.318), (0.0075, 0.375)], 'brass@#a98652', 20))
    bulb(0.425); shade(0.19, 0.155, 0.235, 0.375)
    parts.append(lathe('finial', [(0.004, 0.52), (0.004, 0.612), (0.008, 0.615), (0.009, 0.623), (0.0001, 0.633)], 'brass@#a98652', 20))
o = join('lamp', parts); bake_shade(o, 0.25); export(out)
