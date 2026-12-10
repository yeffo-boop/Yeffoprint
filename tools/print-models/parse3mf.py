import zipfile,sys,re
import xml.etree.ElementTree as ET
NS='{http://schemas.microsoft.com/3dmanufacturing/core/2015/02}'
def load(path):
    z=zipfile.ZipFile(path)
    models={n:ET.fromstring(z.read(n)) for n in z.namelist() if n.endswith('.model')}
    objs={}  # (file,id)->element
    for n,root in models.items():
        for o in root.iter(NS+'object'):
            objs[('/'+n,o.get('id'))]=o
    return z,models,objs
def mat(s):
    if not s: return [1,0,0,0,1,0,0,0,1,0,0,0]
    return [float(x) for x in s.split()]
def mul(a,b):  # 3mf 3x4 row-major: p' = p*M ; compose a then b
    A=[[a[0],a[1],a[2],0],[a[3],a[4],a[5],0],[a[6],a[7],a[8],0],[a[9],a[10],a[11],1]]
    B=[[b[0],b[1],b[2],0],[b[3],b[4],b[5],0],[b[6],b[7],b[8],0],[b[9],b[10],b[11],1]]
    C=[[sum(A[i][k]*B[k][j] for k in range(4)) for j in range(4)] for i in range(4)]
    return [C[0][0],C[0][1],C[0][2],C[1][0],C[1][1],C[1][2],C[2][0],C[2][1],C[2][2],C[3][0],C[3][1],C[3][2]]
def meshes(objs,key,M,out,name):
    o=objs[key]
    m=o.find(NS+'mesh')
    if m is not None:
        vs=[(float(v.get('x')),float(v.get('y')),float(v.get('z'))) for v in m.find(NS+'vertices')]
        ts=[(int(t.get('v1')),int(t.get('v2')),int(t.get('v3'))) for t in m.find(NS+'triangles')]
        out.append((name,vs,ts,M))
    comps=o.find(NS+'components')
    if comps is not None:
        for c in comps:
            p=c.get('{http://schemas.microsoft.com/3dmanufacturing/production/2015/06}path') or key[0]
            meshes(objs,(p,c.get('objectid')),mul(mat(c.get('transform')),M),out,name)
def parts(path):
    z,models,objs=load(path)
    root=models['3D/3dmodel.model']
    out=[]
    for it in root.iter(NS+'item'):
        oid=it.get('objectid'); o=objs[('/3D/3dmodel.model',oid)]
        nm=o.get('name') or oid
        meshes(objs,('/3D/3dmodel.model',oid),mat(it.get('transform')),out,nm)
    return out,z
def xf(v,M):
    x,y,z=v
    return (x*M[0]+y*M[3]+z*M[6]+M[9], x*M[1]+y*M[4]+z*M[7]+M[10], x*M[2]+y*M[5]+z*M[8]+M[11])
if __name__=='__main__':
    for f in sys.argv[1:]:
        out,z=parts(f)
        print('==',f.split('/')[-1])
        for nm,vs,ts,M in out:
            w=[xf(v,M) for v in vs]
            mn=[min(p[i] for p in w) for i in range(3)]; mx=[max(p[i] for p in w) for i in range(3)]
            print(f'  {nm[:40]:40s} tris={len(ts):7d} min={[round(a,1) for a in mn]} max={[round(a,1) for a in mx]}')
