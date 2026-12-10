# 10mL 80ct file is a print plate (parts laid out flat), not an assembly.
# Place each part the way the 40ct v4 file assembles (same design family).
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from parse3mf import parts, xf
from convert import convert_parts
src, dst = sys.argv[1], sys.argv[2]
out, _ = parts(src)
got = {}
lid_seen = 0
for n, vs, ts, M in out:
    V = np.array([xf(v, M) for v in vs]); T = np.array(ts)
    mn = V.min(0)
    if n == '11': role, sh = 'Base', (227.4, -40.65, 0)
    elif n == '13': role, sh = 'Insert', (-129.35, -135.9, 6.9)
    elif n == '9': role, sh = 'Seal', (186.35, -113.35, 43.4)
    elif n == '7': role, sh = 'Lid', (75.4, -185.15, 23.5)
    elif n in ('2', '4'): role, sh = 'Latch', (186.4, -113.35, 33.4)
    else: print('skip', n); continue
    got.setdefault(role, []).append((n, V + np.array(sh), T))
convert_parts(got, dst)
