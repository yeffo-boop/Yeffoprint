"""Converters for 3D print models that aren't laid out like the vial cases.

  python3 extra.py pen-station  "Fridge Pen Holder v5.3mf"   recon-station.ypb
  python3 extra.py travel-case  "Pen_Oil Travel Case v5.3mf" travel-pen.ypb

pen-station: one solid body (YeffoRecon Pen Station) -> a lid-less Base,
  set on the floor.
travel-case: Jeff's case layout, but the Insert is placed beside the case
  on the plate; it's moved into the base, resting on the 2.4 mm floor.
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from parse3mf import parts
from convert import ROLE, world, convert_parts


def load(src):
    out, _ = parts(src)
    return [(name,) + world(vs, ts, M) for name, vs, ts, M in out]


def pen_station(src, dst):
    got = {'Base': []}
    for name, V, T in load(src):
        V[:, 2] -= V[:, 2].min()
        got['Base'].append((name, V, T))
    convert_parts(got, dst)


def travel_case(src, dst, floor=2.4):
    got = {}
    for name, V, T in load(src):
        r = ROLE(name)
        if not r:
            print('skip', name)
            continue
        got.setdefault(r, []).append((name, V, T))
    base = got['Base'][0][1]
    for name, V, T in got.get('Insert', []):
        V[:, 0] += (base[:, 0].min() + base[:, 0].max()) / 2 - (V[:, 0].min() + V[:, 0].max()) / 2
        V[:, 1] += (base[:, 1].min() + base[:, 1].max()) / 2 - (V[:, 1].min() + V[:, 1].max()) / 2
        V[:, 2] += floor - V[:, 2].min()
    convert_parts(got, dst)


if __name__ == '__main__':
    {'pen-station': pen_station, 'travel-case': travel_case}[sys.argv[1]](sys.argv[2], sys.argv[3])
