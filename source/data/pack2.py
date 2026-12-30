# small streams -> compact file. TURN picks how distinctive a stretch must be.
import sys,glob,json,struct,os,gzip,numpy as np,shapely
sys.path.insert(0,'.'); os.environ['TURN']=sys.argv[2]; from streams import select,runs
src=open('pack.py').read(); a=src.index("@njit\ndef smooth");b=src.index("@njit\ndef one"); from numba import njit; import math; exec(src[a:b].replace("max(3.,.07*w[i])","w[i]")); a=src.index("def vi(a)");b=src.index("R_=[]"); exec(src[a:b])
C=json.load(open('ne/c.geojson'))['features'];cg=[shapely.geometry.shape(f['geometry']) for f in C];cn=[f['properties']['NAME_LONG'] for f in C];ct=shapely.STRtree(cg)
R=111319.49; nid={'':0};nl=[''];XY=[];N=[];NM=[];mid=[];km=0
for f in sorted(glob.glob('st/rv*.npz')):
    os.environ['TURN']=sys.argv[3] if 'rv' in f else sys.argv[2]
    d=np.load(f,allow_pickle=True);px,py,n,name=d['px'],d['py'],d['n'],d['name']; po=np.r_[0,np.cumsum(n)]
    if not len(px): continue
    s,e=runs(select(px,py,po,10.),po); w=np.searchsorted(po,s,side='right')-1; k0=km
    for a,z,j in zip(s.tolist(),e.tolist(),w.tolist()):
        if z-a<30: continue
        x,y=px[a:z],py[a:z]; sg=np.full(z-a,1.2); X=smooth(x,sig=sg);X=X+smooth(x-X,sg);Y=smooth(y,sg);Y=Y+smooth(y-Y,sg); k=math.cos(y[0]*math.pi/180)*R
        K=dp((X-x[0])*k,(Y-y[0])*R,np.full(z-a,2.6)); X=np.round(X[K]*1e5).astype(np.int64);Y=np.round(Y[K]*1e5).astype(np.int64)
        if np.abs(np.diff(X)).max()>50000: continue
        nm=str(name[j]); nm='' if nm=='None' else nm
        if nm not in nid: nid[nm]=len(nl);nl.append(nm)
        XY.append((X,Y));N.append(len(X));NM.append(nid[nm]);mid.append((X[len(X)//2]/1e5,Y[len(X)//2]/1e5));km+=(z-a)*.01
    print(f,round(km-k0),flush=True)
P=shapely.points(mid);cid=ct.nearest(P).tolist();i,j=ct.query(P,predicate='within')
for a,b in zip(i,j): cid[a]=int(b)
o=np.argsort(np.array(cid),kind='stable')
X=np.concatenate([np.diff(XY[k][0],prepend=0) for k in o]);Y=np.concatenate([np.diff(XY[k][1],prepend=0) for k in o]); xy=vi(np.stack([X,Y],1).ravel()); hd=vi(np.stack([np.array(N)[o],np.array(NM)[o],np.array(cid)[o]],1).ravel())
wd=bytes([round(math.log2(14/4)*21)])*int(sum(N)); meta=json.dumps({'names':nl,'countries':cn,'reaches':len(N),'points':int(sum(N)),'km':round(km)},ensure_ascii=False).encode()
b=struct.pack('<4I',len(meta),len(hd),len(xy),len(wd))+meta+hd+xy+wd; open(sys.argv[1],'wb').write(b); print('km',round(km),'reaches',len(N),'pts',sum(N),'gz MB',len(gzip.compress(b,6))/1e6)
