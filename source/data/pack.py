# reaches with visible water -> compact file for the web page
import sys,json,pickle,struct,numpy as np,shapely,math
from numba import njit,prange
sys.path.insert(0,'/home/user'); from lib import *
src,outdir,THR,MINR=sys.argv[1],sys.argv[2],float(sys.argv[3]),float(sys.argv[4])
import glob
names=pickle.load(open(src+'.names','rb')); DS=20.
files=sorted(glob.glob(src+'.g*.npz'))
@njit
def med(a,h):
    n=len(a);o=np.empty(n)
    for i in range(n): o[i]=np.median(a[max(0,i-h):min(n,i+h+1)])
    return o
@njit
def smooth(a,sig):
    n=len(a);o=np.empty(n)
    for i in range(n):
        s=sig[i];h=int(3*s);h=min(h,i,n-1-i)   # symmetric window keeps ends fixed
        t=0.;q=0.
        for j in range(-h,h+1):
            g=math.exp(-j*j/(2*s*s+1e-9));t+=g*a[i+j];q+=g
        o[i]=t/q
    return o
@njit
def dp(x,y,w):
    n=len(x);keep=np.zeros(n,np.bool_);keep[0]=keep[n-1]=True;st=[(0,n-1)]
    while st:
        a,b=st.pop()
        if b-a<2: continue
        dx=x[b]-x[a];dy=y[b]-y[a];l=dx*dx+dy*dy;m=0.;k=-1
        for i in range(a+1,b):
            t=((x[i]-x[a])*dx+(y[i]-y[a])*dy)/l if l>0 else 0.
            t=min(1.,max(0.,t));e=math.hypot(x[i]-x[a]-t*dx,y[i]-y[a]-t*dy)/max(3.,.07*w[i])
            if e>m: m=e;k=i
        if m>1 or b-a>400: 
            if k<0 or m<=1: k=(a+b)//2
            keep[k]=True;st.append((a,k));st.append((k,b))
    return keep
@njit
def one(px,py,nx,ny,W):
    n=len(px);w=W[:,0]+W[:,1];x0=px[0];y0=py[0];x=np.empty(n);y=np.empty(n)
    idx=np.flatnonzero(w>0);ii=np.arange(n).astype(np.float64)
    ww=np.interp(ii,idx.astype(np.float64),w[idx].astype(np.float64)); sh=np.interp(ii,idx.astype(np.float64),((W[:,0]-W[:,1])*.5)[idx].astype(np.float64))
    ww=med(ww,6);sh=med(sh,3)
    for i in range(n):
        k=math.cos(py[i]*math.pi/180)
        x[i]=px[i]+sh[i]*nx[i]/(R*k); y[i]=py[i]+sh[i]*ny[i]/R
    sig=np.maximum(1.,.3*ww/DS)
    X=smooth(x,sig);x=X+smooth(x-X,sig);Y=smooth(y,sig);y=Y+smooth(y-Y,sig);ww=smooth(ww,np.full(n,4.))
    kk=math.cos(y0*math.pi/180)*R
    K=dp((x-x0)*kk,(y-y0)*R,ww)
    return x[K],y[K],ww[K]
C=json.load(open('ne/c.geojson'))['features'];cg=[shapely.geometry.shape(f['geometry']) for f in C];cn=[f['properties']['NAME_LONG'] for f in C];ct=shapely.STRtree(cg)
def vi(a):  # zigzag varint
    a=np.asarray(a,np.int64);z=((a<<1)^(a>>63)).astype(np.uint64);o=[]
    n=np.ones(len(z),int)
    for k in range(1,6): n+=z>=(1<<(7*k))
    buf=np.zeros((len(z),6),np.uint8)
    for k in range(6): buf[:,k]=((z>>np.uint64(7*k))&np.uint64(127))|((k<n-1)*128).astype(np.uint8)
    return buf[np.arange(6)[None]<n[:,None]].tobytes()
R_=[];km=0;pv=0
nid={'':0};nl=['']
XY=[];WD=[];N=[];NM=[];mid=[]
for f in files:
    g=np.load(f);px,py,nx,ny,W,way=[g[k] for k in('px','py','nx','ny','W','way')];w=W.sum(1);rs=reaches(w,g['roff'],THR,DS)
    for a,b in rs:
        if b-a<24: continue
        mw=np.median(w[a:b][w[a:b]>0])
        if (b-a)*DS/mw<MINR or (b-a)*DS<700: continue
        x,y,ww=one(px[a:b],py[a:b],nx[a:b],ny[a:b],W[a:b].astype(np.float64))
        if np.abs(np.diff(x)).max()>1: continue
        u,c=np.unique(way[a:b],return_counts=True); cc={}
        for i,q in zip(u,c):
            s=names[i]; 
            if s[0]: cc[s[0]]=cc.get(s[0],0)+q
        nm=max(cc,key=cc.get) if cc else ''
        if nm not in nid: nid[nm]=len(nl);nl.append(nm)
        X=np.round(x*1e5).astype(np.int64);Y=np.round(y*1e5).astype(np.int64)
        XY.append((X,Y));WD.append(np.clip(np.round(np.log2(np.clip(ww,4,16000)/4)*21),0,255).astype(np.uint8));N.append(len(X));NM.append(nid[nm]);mid.append((x[len(x)//2],y[len(x)//2]));km+=(b-a)*DS/1e3
    print(f,len(rs),len(N),round(km),flush=True)
# country of the midpoint, else nearest
P=shapely.points(mid);q=ct.nearest(P);cid=q.tolist(); 
i,j=ct.query(P,predicate='within')
for a,b in zip(i,j): cid[a]=int(b)
order=np.lexsort((np.array(cid),))   # keep countries together
X=np.concatenate([np.diff(XY[k][0],prepend=0) for k in order]);Y=np.concatenate([np.diff(XY[k][1],prepend=0) for k in order])
xy=vi(np.stack([X,Y],1).ravel());wd=np.concatenate([WD[k] for k in order]).tobytes()
hd=vi(np.stack([np.array(N)[order],np.array(NM)[order],np.array(cid)[order]],1).ravel())
import os;os.makedirs(outdir,exist_ok=True)
meta=json.dumps({'names':nl,'countries':cn,'reaches':len(N),'points':int(sum(N)),'km':round(km)},ensure_ascii=False).encode(); 
blob=struct.pack('<4I',len(meta),len(hd),len(xy),len(wd))+meta+hd+xy+wd
open(outdir+'/rivers.bin','wb').write(blob)
import gzip;print('kept',len(N),'km',round(km),'pts',sum(N),'MB',len(blob)/1e6,[len(q)/1e6 for q in(meta,hd,xy,wd)],'gz',len(gzip.compress(blob,6))/1e6)
