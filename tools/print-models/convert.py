import sys, json, struct, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from parse3mf import parts, xf

ROLE = lambda n: ('Base' if n in ('Box - Bottom', 'Box Waterproof') else 'Lid' if n == 'Box - Lid' else
                  'Latch' if n.startswith('Box - Latch') else 'Insert' if n == 'Insert' else 'Seal' if n == 'Box - Seal' else None)
CREASE = np.cos(np.radians(35))
SCALE = 0.02  # mm per int16 step

def world(vs, ts, M):
    V = np.array([xf(v, M) for v in vs], dtype=np.float64)
    return V, np.array(ts, dtype=np.int64)

def crease_mesh(V, T):
    # dedupe positions
    key = np.round(V / 1e-3).astype(np.int64)
    _, uniq, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    P = V[uniq]; T = inv.reshape(-1)[T]
    T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]
    a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]
    fn = np.cross(b - a, c - a)
    area = np.linalg.norm(fn, axis=1, keepdims=True)
    fnu = fn / np.maximum(area, 1e-12)
    inc = [[] for _ in range(len(P))]
    for f, tri in enumerate(T):
        for v in tri: inc[v].append(f)
    out_pos, out_n, idx, cache = [], [], [], {}
    for f, tri in enumerate(T):
        for v in tri:
            fs = inc[v]
            near = [g for g in fs if fnu[g] @ fnu[f] > CREASE]
            n = fn[near].sum(axis=0); n = n / max(np.linalg.norm(n), 1e-12)
            q = tuple(np.clip(np.round(n * 127), -127, 127).astype(int))
            k = (v, q)
            if k not in cache:
                cache[k] = len(out_pos); out_pos.append(P[v]); out_n.append(q)
            idx.append(cache[k])
    return np.array(out_pos), np.array(out_n, dtype=np.int8), np.array(idx, dtype=np.uint32)

def convert(src, dst):
    out, _ = parts(src)
    got = {}
    for name, vs, ts, M in out:
        r = ROLE(name)
        if not r: print('skip', name); continue
        V, T = world(vs, ts, M)
        got.setdefault(r, []).append((name, V, T))
    convert_parts(got, dst)

def convert_parts(got, dst):
    base = np.vstack([V for _, V, _ in got['Base']])
    cx = (base[:, 0].min() + base[:, 0].max()) / 2
    cy = (base[:, 1].min() + base[:, 1].max()) / 2
    bz = base[:, 2].max()
    if got.get('Lid'):
        lid = np.vstack([V for _, V, _ in got['Lid']])
        hy = (lid[:, 1].max() + base[:, 1].min()) / 2  # hinge line (3mf y)
    else:  # one-piece print (pen station): no lid, hinge unused
        hy = base[:, 1].max()
    # inserts placed below the bed in some files: drop them onto the floor
    for i, (n, V, T) in enumerate(got.get('Insert', [])):
        if V[:, 2].min() < 0: V[:, 2] += 3.9 - V[:, 2].min()
    hinge = [0.0, float(bz), float(-(hy - cy))]  # three.js coords
    header = {'parts': [], 'hinge': hinge, 'size': [float(base[:, 0].ptp() if hasattr(base[:,0],'ptp') else np.ptp(base[:, 0])), float(bz), float(np.ptp(base[:, 1]))], 'scale': SCALE}
    blobs = []; off = 0
    for role in ('Base', 'Insert', 'Seal', 'Lid', 'Latch'):
        for name, V, T in got.get(role, []):
            # 3mf (x,y,z) -> three (x, z, -y), centered on the base
            W = np.stack([V[:, 0] - cx, V[:, 2], -(V[:, 1] - cy)], axis=1)
            if role in ('Lid', 'Latch'):  # relative to the hinge pivot
                W = W - np.array(hinge)
            P, N, I = crease_mesh(W, T)
            Q = np.round(P / SCALE).astype(np.int16)
            big = len(P) > 65535
            Ib = I.astype(np.uint32 if big else np.uint16).tobytes()
            pb = Q.tobytes(); nb = N.tobytes()
            pad = lambda b: b + b'\0' * ((-len(b)) % 4)
            pb, nb, Ib = pad(pb), pad(nb), pad(Ib)
            header['parts'].append({'name': name, 'role': role, 'verts': len(P), 'count': len(I), 'u32': big,
                                    'pos': off, 'nrm': off + len(pb), 'idx': off + len(pb) + len(nb)})
            blobs += [pb, nb, Ib]; off += len(pb) + len(nb) + len(Ib)
    h = json.dumps(header).encode(); h += b' ' * ((-len(h)) % 4)
    with open(dst, 'wb') as f:
        f.write(b'YPB1'); f.write(struct.pack('<I', len(h))); f.write(h)
        for b in blobs: f.write(b)
    print(os.path.basename(dst), os.path.getsize(dst), [(p['role'], p['verts'], p['count'] // 3) for p in header['parts']], 'hinge', [round(x, 1) for x in hinge])

if __name__ == '__main__':
    for pair in sys.argv[1:]:
        s, d = pair.split('=>')
        convert(s, d)
