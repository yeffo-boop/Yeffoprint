"""Write the site's phone skin model data (geometry the designer + cut PDF use).
Usage: python3 export_data.py models.json OUT.json"""
import json, sys, importlib.util
spec = importlib.util.spec_from_file_location('bs', __file__.replace('export_data.py', 'build_skin.py'))
src = open(spec.origin).read().replace('\nmain()\n', '\n')
ns = {}; exec(compile(src, spec.origin, 'exec'), ns)
models = json.load(open(sys.argv[1])); out = {}
for key, m in models.items():
    pieces = {}
    for k, p in m['pieces'].items():
        g = ns['piece_geom'](p).simplify(0.03)
        d = ' '.join('M' + ' L'.join('%.2f %.2f' % pt for pt in r[:-1]) + ' Z' for r in ns['rings'](g))
        pieces[k] = {'label': p['label'], 'd': d}
    out[key] = {'name': m['name'], 'w': m['body']['w'], 'h': m['body']['h'], 'pieces': pieces, 'art': m.get('art', ''), 'top': m.get('top', '')}
json.dump(out, open(sys.argv[2], 'w'), indent=1)
print({k: [len(v['d']) for v in o['pieces'].values()] for k, o in out.items()})
